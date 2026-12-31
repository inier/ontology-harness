import { touchRecord } from '@ontology-harness/contracts';
import type { ActorContext } from '../dtos/index.js';
import type { GraphStoreProvider } from '../contracts/graph-store-provider.js';
import { assertLinkTransition, type OntologyLinkInstanceRecord } from '../models/ontology-link-instance.js';
import { assertObjectTransition, type OntologyObjectInstanceRecord } from '../models/ontology-object-instance.js';
import type { KnowledgeStore } from '../repository/repository.js';
import { contextOf } from './support.js';
import { projectToGraph, type GraphProjectionOutcome } from './graph-projection.js';

export interface InvalidationOutcome {
  /** 本次由有效置失效的对象实例编码（已失效的不重复计入） */
  readonly objectInstanceCodes: string[];
  readonly linkInstanceCodes: string[];
  readonly graph: GraphProjectionOutcome;
}

/**
 * B-11 本体实例失效（yaml/m2 L736~L750，需求 §2.2.7 B-11，LJ-11 / LJ-12）。
 *
 * 步骤 1：查找来源文档=该文档（或所属知识库=该知识库）的本体链接实例并置失效。
 * 步骤 2：对应本体对象实例**无其他有效来源**时置失效 —— 判定口径为「是否仍被任一有效链接
 *         引用为源或目标」；仍被引用说明存在其他文档提供的有效来源，保留有效。
 *
 * 知识库级作废会失效该库全部链接，故该库全部对象实例随之失效。
 * 本服务只改 ABox 状态并镜像图投影，不改文档/知识库状态（由 FUNC-10 / B-12 负责）。
 */
export class OntologyInvalidationService {
  constructor(
    private readonly store: KnowledgeStore,
    private readonly graphStore?: GraphStoreProvider,
  ) {}

  /** LJ-12：文档作废完成后失效该文档来源的实例（B-12 步骤 2 调用） */
  invalidateByDocument(actor: ActorContext, kbCode: string, docCode: string): InvalidationOutcome {
    return this.invalidate(actor, kbCode, docCode);
  }

  /** LJ-11：知识库作废后失效该库全部实例（FUNC-10 级联调用） */
  invalidateByKnowledgeBase(actor: ActorContext, kbCode: string): InvalidationOutcome {
    return this.invalidate(actor, kbCode, undefined);
  }

  private invalidate(
    actor: ActorContext,
    kbCode: string,
    docCode: string | undefined,
  ): InvalidationOutcome {
    const ctx = contextOf(actor);
    const inScope = (record: { kbCode: string; sourceDocCode?: string }): boolean =>
      record.kbCode === kbCode && (docCode === undefined || record.sourceDocCode === docCode);

    const changedLinks: OntologyLinkInstanceRecord[] = [];
    for (const link of this.store.linkInstances.list()) {
      if (!inScope(link) || link.linkStatus !== '有效') continue;
      assertLinkTransition(link.linkStatus, '失效', 'B-11');
      changedLinks.push(
        this.store.linkInstances.update(touchRecord({ ...link, linkStatus: '失效' }, ctx)),
      );
    }

    // 步骤 2 的「其他有效来源」以本次失效后的剩余有效链接为准
    const stillReferenced = new Set<string>();
    for (const link of this.store.linkInstances.list()) {
      if (link.kbCode !== kbCode || link.linkStatus !== '有效') continue;
      stillReferenced.add(link.srcObjectInstanceCode);
      stillReferenced.add(link.tgtObjectInstanceCode);
    }

    const changedObjects: OntologyObjectInstanceRecord[] = [];
    for (const object of this.store.objectInstances.list()) {
      if (!inScope(object) || object.objectStatus !== '有效') continue;
      if (stillReferenced.has(object.objectInstanceCode)) continue;
      assertObjectTransition(object.objectStatus, '失效', 'B-11');
      changedObjects.push(
        this.store.objectInstances.update(touchRecord({ ...object, objectStatus: '失效' }, ctx)),
      );
    }

    return {
      objectInstanceCodes: changedObjects.map((item) => item.objectInstanceCode),
      linkInstanceCodes: changedLinks.map((item) => item.linkInstanceCode),
      graph: projectToGraph(this.graphStore, kbCode, changedObjects, changedLinks),
    };
  }
}
