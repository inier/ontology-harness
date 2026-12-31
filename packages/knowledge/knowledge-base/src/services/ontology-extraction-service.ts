import {
  DomainError,
  ERROR_CODES,
  LINK_STATUS_DEFAULT,
  OBJECT_STATUS_DEFAULT,
  createBaseRecord,
  touchRecord,
  type ExtractionSchemaSnapshot,
  type RecordContext,
} from '@ontology-harness/contracts';
import type { ActorContext } from '../dtos/index.js';
import type { ExtractionOutcome } from '../contracts/extraction-provider.js';
import type { GraphStoreProvider } from '../contracts/graph-store-provider.js';
import type { KnowledgeBaseRecord } from '../models/knowledge-base.js';
import {
  assertObjectTransition,
  normalizeCanonicalName,
  objectMergeKey,
  parseAttributeValues,
  serializeAttributeValues,
  type OntologyObjectInstanceRecord,
} from '../models/ontology-object-instance.js';
import {
  assertLinkTransition,
  linkMergeKey,
  type OntologyLinkInstanceRecord,
} from '../models/ontology-link-instance.js';
import type { KnowledgeStore } from '../repository/repository.js';
import { checkInv18, checkInv19 } from '../rules/invariants.js';
import { throwIfViolations } from '../rules/types.js';
import { buildAboxProvenance, type AboxProvenanceContext } from './abox-provenance.js';
import { projectToGraph, type GraphProjectionOutcome } from './graph-projection.js';
import { contextOf, linkInstancesOfKb, objectInstancesOfKb, uniqueCode } from './support.js';

export interface AboxMergeInput {
  readonly kb: KnowledgeBaseRecord;
  readonly docCode: string;
  /** 必须来自「已发布且可用」版本的编译 Schema（B-09 步骤 1） */
  readonly schema: ExtractionSchemaSnapshot;
  readonly outcome: ExtractionOutcome;
  /** 上下文溯源事实来源：任务号/完成时间/来源文档版本/口径/置信度（工单 L25） */
  readonly provenance: AboxProvenanceContext;
}

export interface AboxMergeResult {
  /** 本次新增或合并更新的对象实例（含由失效复活为有效） */
  readonly objects: OntologyObjectInstanceRecord[];
  readonly links: OntologyLinkInstanceRecord[];
  /** 重解析后本文档不再提供来源、收敛为失效的既有实例 */
  readonly convergedObjectCodes: string[];
  readonly convergedLinkCodes: string[];
  readonly skippedLinkCount: number;
  readonly skippedReasons: string[];
  readonly graph: GraphProjectionOutcome;
}

/**
 * B-09 对象实例隔离合并 + B-10 链接实例去重建链（需求 §2.2.7，yaml/m1 INV-18 / INV-19）。
 *
 * 隔离合并：按 `(kbCode, objectTypeKey, canonicalName)` 查既有实例，存在则键级合并
 * `attributeValues`（新值覆盖同键）、刷新来源文档/分块与 `updatedAt`、状态回「有效」；
 * 不存在则本地生成编码新建。`modelCode` 必须等于知识库 `ontologyModelCode`（需求 §3.18 冗余一致性）。
 *
 * 幂等：同一文档重解析时，来源仍指向该文档但本次未再抽出的实例/链接收敛为「失效」，
 * 不产生物理删除、不产生重复行；链接按 `(kbCode, linkTypeKey, src, tgt)` 去重更新。
 *
 * 本服务只做权威记录写入与图投影镜像，**事务边界由调用方（extraction-worker）持有**：
 * B-09/B-10 同一事务，失败整体回滚 ABox 写入，但不回滚已成功的解析/索引。
 */
export class OntologyExtractionService {
  constructor(
    private readonly store: KnowledgeStore,
    private readonly graphStore?: GraphStoreProvider,
  ) {}

  merge(actor: ActorContext, input: AboxMergeInput): AboxMergeResult {
    const { kb, docCode, schema, outcome, provenance } = input;
    if (kb.ontologyModelCode === undefined || kb.ontologyModelCode !== schema.modelCode) {
      throw new DomainError(
        ERROR_CODES.PRECONDITION_FAILED,
        '抽取 Schema 所属本体模型与知识库关联本体模型不一致',
        {
          behaviorRef: 'B-09',
          kbCode: kb.kbCode,
          modelCode: schema.modelCode,
          ontologyModelCode: kb.ontologyModelCode,
        },
      );
    }
    const ctx = contextOf(actor);
    const chunkOrdinals = new Map(
      this.store.chunks.list().map((chunk) => [chunk.chunkCode, chunk.chunkSeq]),
    );
    const objects = this.mergeObjects(ctx, kb, docCode, schema, outcome, provenance, chunkOrdinals);
    const links = this.mergeLinks(
      ctx,
      kb,
      docCode,
      schema,
      outcome,
      objects.codeByKey,
      provenance,
      chunkOrdinals,
    );
    const convergedLinks = this.convergeLinks(ctx, kb.kbCode, docCode, links.written);
    const convergedObjects = this.convergeObjects(ctx, kb.kbCode, docCode, outcome);

    return {
      objects: objects.written,
      links: links.written,
      convergedObjectCodes: convergedObjects.map((item) => item.objectInstanceCode),
      convergedLinkCodes: convergedLinks.map((item) => item.linkInstanceCode),
      skippedLinkCount: links.skippedCount,
      skippedReasons: links.skippedReasons,
      graph: projectToGraph(
        this.graphStore,
        kb.kbCode,
        [...objects.written, ...convergedObjects],
        [...links.written, ...convergedLinks],
      ),
    };
  }

  private mergeObjects(
    ctx: RecordContext,
    kb: KnowledgeBaseRecord,
    docCode: string,
    schema: ExtractionSchemaSnapshot,
    outcome: ExtractionOutcome,
    provenance: AboxProvenanceContext,
    chunkOrdinals: ReadonlyMap<string, number>,
  ): { written: OntologyObjectInstanceRecord[]; codeByKey: Map<string, string> } {
    const existing = objectInstancesOfKb(this.store, kb.kbCode);
    const byKey = new Map(
      existing.map((item) => [objectMergeKey(item.kbCode, item.objectTypeKey, item.canonicalName), item]),
    );
    const taken = new Set(this.store.objectInstances.listAll().map((item) => item.objectInstanceCode));
    const written: OntologyObjectInstanceRecord[] = [];
    const codeByKey = new Map<string, string>();

    for (const candidate of outcome.objects) {
      const canonicalName = normalizeCanonicalName(candidate.canonicalName);
      const key = objectMergeKey(kb.kbCode, candidate.objectTypeKey, canonicalName);
      const previous = byKey.get(key);
      let record: OntologyObjectInstanceRecord;
      if (previous) {
        const merged = { ...parseAttributeValues(previous.attributeValues), ...candidate.attributeValues };
        assertObjectTransition(previous.objectStatus, OBJECT_STATUS_DEFAULT, 'B-09');
        record = this.store.objectInstances.update(
          touchRecord(
            {
              ...previous,
              modelCode: schema.modelCode,
              attributeValues: attributeText(merged),
              sourceDocCode: docCode,
              sourceChunkCode: candidate.chunkCode,
              objectStatus: OBJECT_STATUS_DEFAULT,
              // latest-wins：溯源随最近一次成功抽取整体刷新，与来源文档/分块合并口径一致
              ...buildAboxProvenance(provenance, schema, {
                kbCode: kb.kbCode,
                docCode,
                chunkCode: candidate.chunkCode,
                chunkOrdinal: chunkOrdinals.get(candidate.chunkCode),
                instanceKind: 'OBJ',
                instanceCode: previous.objectInstanceCode,
              }),
            },
            ctx,
          ),
        );
      } else {
        throwIfViolations(
          checkInv18([...existing, ...written], kb.kbCode, candidate.objectTypeKey, canonicalName),
        );
        const objectInstanceCode = uniqueCode('OBJ', taken);
        taken.add(objectInstanceCode);
        record = this.store.objectInstances.insert({
          ...createBaseRecord(ctx, 'obj'),
          objectInstanceCode,
          kbCode: kb.kbCode,
          modelCode: schema.modelCode,
          objectTypeKey: candidate.objectTypeKey,
          canonicalName,
          attributeValues: attributeText(candidate.attributeValues),
          sourceDocCode: docCode,
          sourceChunkCode: candidate.chunkCode,
          objectStatus: OBJECT_STATUS_DEFAULT,
          ...buildAboxProvenance(provenance, schema, {
            kbCode: kb.kbCode,
            docCode,
            chunkCode: candidate.chunkCode,
            chunkOrdinal: chunkOrdinals.get(candidate.chunkCode),
            instanceKind: 'OBJ',
            instanceCode: objectInstanceCode,
          }),
        });
      }
      byKey.set(key, record);
      written.push(record);
      codeByKey.set(key, record.objectInstanceCode);
    }
    return { written, codeByKey };
  }

  private mergeLinks(
    ctx: RecordContext,
    kb: KnowledgeBaseRecord,
    docCode: string,
    schema: ExtractionSchemaSnapshot,
    outcome: ExtractionOutcome,
    codeByKey: ReadonlyMap<string, string>,
    provenance: AboxProvenanceContext,
    chunkOrdinals: ReadonlyMap<string, number>,
  ): { written: OntologyLinkInstanceRecord[]; skippedCount: number; skippedReasons: string[] } {
    const existing = linkInstancesOfKb(this.store, kb.kbCode);
    const byKey = new Map(
      existing.map((item) => [
        linkMergeKey(item.kbCode, item.linkTypeKey, item.srcObjectInstanceCode, item.tgtObjectInstanceCode),
        item,
      ]),
    );
    const endpoints = objectInstancesOfKb(this.store, kb.kbCode);
    const taken = new Set(this.store.linkInstances.listAll().map((item) => item.linkInstanceCode));
    const written: OntologyLinkInstanceRecord[] = [];
    const skipped = new Map<string, number>();
    const skip = (reason: string): void => {
      skipped.set(reason, (skipped.get(reason) ?? 0) + 1);
    };

    for (const candidate of outcome.links) {
      const relation = schema.relationTypes.find((item) => item.linkKey === candidate.linkTypeKey);
      if (relation === undefined || relation.enabledStatus !== '启用') {
        skip(`链接类型「${candidate.linkTypeKey}」未在可用发布版本中定义或已停用`);
        continue;
      }
      if (
        relation.sourceObjectKey !== candidate.sourceObjectKey ||
        relation.targetObjectKey !== candidate.targetObjectKey
      ) {
        skip(`链接「${candidate.linkTypeKey}」端点对象类型与 Schema 定义不一致`);
        continue;
      }
      const srcCode = codeByKey.get(
        objectMergeKey(kb.kbCode, candidate.sourceObjectKey, candidate.sourceCanonicalName),
      );
      const tgtCode = codeByKey.get(
        objectMergeKey(kb.kbCode, candidate.targetObjectKey, candidate.targetCanonicalName),
      );
      if (srcCode === undefined || tgtCode === undefined) {
        skip(`链接「${candidate.linkTypeKey}」端点对象实例不存在`);
        continue;
      }
      const key = linkMergeKey(kb.kbCode, candidate.linkTypeKey, srcCode, tgtCode);
      const previous = byKey.get(key);
      const linkInstanceCode = previous?.linkInstanceCode ?? uniqueCode('LNK', taken);
      throwIfViolations(
        checkInv19(
          {
            linkInstanceCode,
            kbCode: kb.kbCode,
            srcObjectInstanceCode: srcCode,
            tgtObjectInstanceCode: tgtCode,
          },
          endpoints,
        ),
      );
      let record: OntologyLinkInstanceRecord;
      if (previous) {
        assertLinkTransition(previous.linkStatus, LINK_STATUS_DEFAULT, 'B-10');
        record = this.store.linkInstances.update(
          touchRecord(
            {
              ...previous,
              sourceDocCode: docCode,
              sourceChunkCode: candidate.chunkCode,
              linkStatus: LINK_STATUS_DEFAULT,
              ...buildAboxProvenance(provenance, schema, {
                kbCode: kb.kbCode,
                docCode,
                chunkCode: candidate.chunkCode,
                chunkOrdinal: chunkOrdinals.get(candidate.chunkCode),
                instanceKind: 'LINK',
                instanceCode: linkInstanceCode,
              }),
            },
            ctx,
          ),
        );
      } else {
        taken.add(linkInstanceCode);
        record = this.store.linkInstances.insert({
          ...createBaseRecord(ctx, 'lnk'),
          linkInstanceCode,
          kbCode: kb.kbCode,
          linkTypeKey: candidate.linkTypeKey,
          srcObjectInstanceCode: srcCode,
          tgtObjectInstanceCode: tgtCode,
          sourceDocCode: docCode,
          sourceChunkCode: candidate.chunkCode,
          linkStatus: LINK_STATUS_DEFAULT,
          ...buildAboxProvenance(provenance, schema, {
            kbCode: kb.kbCode,
            docCode,
            chunkCode: candidate.chunkCode,
            chunkOrdinal: chunkOrdinals.get(candidate.chunkCode),
            instanceKind: 'LINK',
            instanceCode: linkInstanceCode,
          }),
        });
      }
      byKey.set(key, record);
      written.push(record);
    }

    return {
      written,
      skippedCount: [...skipped.values()].reduce((total, count) => total + count, 0),
      skippedReasons: [...skipped.entries()].map(([reason, count]) => `${reason}（${count} 条）`),
    };
  }

  /** 重解析收敛：来源仍指向本文档但本次未再抽出的链接置失效（先链接后对象，与 B-11 同序） */
  private convergeLinks(
    ctx: RecordContext,
    kbCode: string,
    docCode: string,
    written: readonly OntologyLinkInstanceRecord[],
  ): OntologyLinkInstanceRecord[] {
    const kept = new Set(
      written.map((item) =>
        linkMergeKey(item.kbCode, item.linkTypeKey, item.srcObjectInstanceCode, item.tgtObjectInstanceCode),
      ),
    );
    const converged: OntologyLinkInstanceRecord[] = [];
    for (const link of linkInstancesOfKb(this.store, kbCode)) {
      if (link.sourceDocCode !== docCode || link.linkStatus !== '有效') continue;
      const key = linkMergeKey(link.kbCode, link.linkTypeKey, link.srcObjectInstanceCode, link.tgtObjectInstanceCode);
      if (kept.has(key)) continue;
      assertLinkTransition(link.linkStatus, '失效', 'B-09');
      converged.push(this.store.linkInstances.update(touchRecord({ ...link, linkStatus: '失效' }, ctx)));
    }
    return converged;
  }

  private convergeObjects(
    ctx: RecordContext,
    kbCode: string,
    docCode: string,
    outcome: ExtractionOutcome,
  ): OntologyObjectInstanceRecord[] {
    const kept = new Set(
      outcome.objects.map((item) => objectMergeKey(kbCode, item.objectTypeKey, item.canonicalName)),
    );
    const converged: OntologyObjectInstanceRecord[] = [];
    for (const object of objectInstancesOfKb(this.store, kbCode)) {
      if (object.sourceDocCode !== docCode || object.objectStatus !== '有效') continue;
      if (kept.has(objectMergeKey(object.kbCode, object.objectTypeKey, object.canonicalName))) continue;
      assertObjectTransition(object.objectStatus, '失效', 'B-09');
      converged.push(this.store.objectInstances.update(touchRecord({ ...object, objectStatus: '失效' }, ctx)));
    }
    return converged;
  }
}

/** yaml attributeValues 为可选 String：无属性时不写空串 */
function attributeText(values: Readonly<Record<string, string>>): string | undefined {
  const text = serializeAttributeValues(values);
  return text.length === 0 ? undefined : text;
}
