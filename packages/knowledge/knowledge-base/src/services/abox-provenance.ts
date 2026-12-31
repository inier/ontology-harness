import {
  REP06_LINK_SUMMARY_ARROW,
  REP06_MISSING_FIELDS_SEPARATOR,
  assessProvenance,
  buildTracePath,
  type AboxContextEvidence,
  type AboxProvenance,
  type AboxProvenanceView,
  type ExtractionSchemaSnapshot,
  type Rep06ProvenanceCells,
} from '@ontology-harness/contracts';
import type { OntologyLinkInstanceRecord } from '../models/ontology-link-instance.js';
import type { OntologyObjectInstanceRecord } from '../models/ontology-object-instance.js';

/**
 * ABox 上下文溯源的写入与读出共用口径（契约登记见 contracts/abox-provenance.ts）。
 *
 * 写入侧只落「本次抽取确实知道」的事实：Schema 快照提供发布版本与 digest，
 * 任务提供任务号与完成时间，分块提供序号，文档提供来源版本。
 * 任一事实不可得时留空，由读出侧的完整性标记显式暴露，不回填、不伪造。
 */
export interface AboxProvenanceContext {
  readonly extractionTaskId: string;
  readonly extractedAt: string;
  /** 来源文档版本：本次抽取所依据的文档索引时间（缺失时回退 updatedAt） */
  readonly sourceVersion?: string;
  /** provider 未声明口径/置信度时留空，由完整性标记显式暴露 */
  readonly sourceCaliber?: string;
  readonly confidence?: number;
}

/** 抽取落库时构造增补溯源字段（latest-wins：每次成功抽取整体刷新） */
export function buildAboxProvenance(
  context: AboxProvenanceContext,
  schema: ExtractionSchemaSnapshot,
  source: {
    readonly kbCode: string;
    readonly docCode: string;
    readonly chunkCode?: string;
    readonly chunkOrdinal?: number;
    readonly instanceKind: 'OBJ' | 'LINK';
    readonly instanceCode: string;
  },
): AboxProvenance {
  return {
    ontologyReleaseId: schema.releaseCode,
    ontologyReleaseVersionNo: schema.releaseVersionNo,
    schemaDigest: schema.schemaDigest,
    chunkOrdinal: source.chunkOrdinal,
    sourceCaliber: context.sourceCaliber,
    sourceVersion: context.sourceVersion,
    extractedAt: context.extractedAt,
    confidence: context.confidence,
    extractionTaskId: context.extractionTaskId,
    tracePath: buildTracePath([
      `KB:${source.kbCode}`,
      `DOC:${source.docCode}`,
      `CHUNK:${source.chunkCode ?? '未记录'}`,
      `EXT:${context.extractionTaskId}`,
      `${source.instanceKind}:${source.instanceCode}`,
    ]),
  };
}

/** 对象实例溯源视图：类型标识/规范名称/来源文档分块取 yaml 既有字段 */
export function objectProvenanceView(object: OntologyObjectInstanceRecord): AboxProvenanceView {
  return {
    ontologyReleaseId: object.ontologyReleaseId,
    ontologyReleaseVersionNo: object.ontologyReleaseVersionNo,
    schemaDigest: object.schemaDigest,
    typeKey: object.objectTypeKey,
    canonicalName: object.canonicalName,
    sourceDocId: object.sourceDocCode,
    sourceChunkId: object.sourceChunkCode,
    chunkOrdinal: object.chunkOrdinal,
    sourceCaliber: object.sourceCaliber,
    sourceVersion: object.sourceVersion,
    extractedAt: object.extractedAt,
    confidence: object.confidence,
    extractionTaskId: object.extractionTaskId,
    tracePath: object.tracePath,
  };
}

/**
 * 链接实例溯源视图：yaml 链接实例无 canonicalName，按端点规范名称拼接
 * （口径与 REP-06 链接摘要的 '→' 分隔符一致）；端点缺失时留空并计入缺失字段。
 */
export function linkProvenanceView(
  link: OntologyLinkInstanceRecord,
  objectsByCode: ReadonlyMap<string, OntologyObjectInstanceRecord>,
): AboxProvenanceView {
  const src = objectsByCode.get(link.srcObjectInstanceCode)?.canonicalName;
  const tgt = objectsByCode.get(link.tgtObjectInstanceCode)?.canonicalName;
  return {
    ontologyReleaseId: link.ontologyReleaseId,
    ontologyReleaseVersionNo: link.ontologyReleaseVersionNo,
    schemaDigest: link.schemaDigest,
    typeKey: link.linkTypeKey,
    canonicalName:
      src === undefined || tgt === undefined ? undefined : `${src}${REP06_LINK_SUMMARY_ARROW}${tgt}`,
    sourceDocId: link.sourceDocCode,
    sourceChunkId: link.sourceChunkCode,
    chunkOrdinal: link.chunkOrdinal,
    sourceCaliber: link.sourceCaliber,
    sourceVersion: link.sourceVersion,
    extractedAt: link.extractedAt,
    confidence: link.confidence,
    extractionTaskId: link.extractionTaskId,
    tracePath: link.tracePath,
  };
}

export function objectContextEvidence(object: OntologyObjectInstanceRecord): AboxContextEvidence {
  const provenance = objectProvenanceView(object);
  const assessment = assessProvenance(provenance);
  return {
    evidenceKind: '对象实例',
    instanceCode: object.objectInstanceCode,
    kbCode: object.kbCode,
    provenance,
    completeness: assessment.completeness,
    missingProvenanceFields: assessment.missingProvenanceFields,
  };
}

export function linkContextEvidence(
  link: OntologyLinkInstanceRecord,
  objectsByCode: ReadonlyMap<string, OntologyObjectInstanceRecord>,
): AboxContextEvidence {
  const provenance = linkProvenanceView(link, objectsByCode);
  const assessment = assessProvenance(provenance);
  return {
    evidenceKind: '链接实例',
    instanceCode: link.linkInstanceCode,
    kbCode: link.kbCode,
    provenance,
    completeness: assessment.completeness,
    missingProvenanceFields: assessment.missingProvenanceFields,
  };
}

/** 溯源视图 → REP-06 增补列单元格：缺失落 null，完整性与缺失清单显式成列 */
export function provenanceCells(view: AboxProvenanceView): Rep06ProvenanceCells {
  const assessment = assessProvenance(view);
  return {
    ontologyReleaseId: view.ontologyReleaseId ?? null,
    ontologyReleaseVersionNo: view.ontologyReleaseVersionNo ?? null,
    schemaDigest: view.schemaDigest ?? null,
    sourceCaliber: view.sourceCaliber ?? null,
    sourceVersion: view.sourceVersion ?? null,
    extractedAt: view.extractedAt ?? null,
    confidence: view.confidence ?? null,
    extractionTaskId: view.extractionTaskId ?? null,
    tracePath: view.tracePath ?? null,
    provenanceCompleteness: assessment.completeness,
    missingProvenanceFields:
      assessment.missingProvenanceFields.length === 0
        ? null
        : assessment.missingProvenanceFields.join(REP06_MISSING_FIELDS_SEPARATOR),
  };
}
