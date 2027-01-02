import {
  ONTOLOGY_IMPACT_UNLABELED_RELEASE_ID,
  type KnowledgeOntologyImpactQueryPort,
  type OntologyImpactInstanceUsage,
  type OntologyImpactKnowledgeBaseItem,
} from '@ontology-harness/contracts';
import type { KnowledgeStore } from '../repository/repository.js';

/**
 * SUPP-D1-EVO-03 知识库域只读影响端口实现：供 D1 影响分析取数。
 * 只读 flag=0 记录，不触碰抽取/检索/状态机，也不回填实例的发布版本标注。
 * 计数口径为「有效」实例：失效实例已被 B-11 作废，不构成对类型层的占用。
 */
export class KnowledgeOntologyImpactQueryAdapter implements KnowledgeOntologyImpactQueryPort {
  readonly available = true;

  constructor(private readonly store: KnowledgeStore) {}

  listKnowledgeBasesByModel(modelCode: string): readonly OntologyImpactKnowledgeBaseItem[] {
    const objects = this.store.objectInstances.list().filter((item) => item.objectStatus === '有效');
    const links = this.store.linkInstances.list().filter((item) => item.linkStatus === '有效');
    return this.store.knowledgeBases
      .list()
      .filter((kb) => kb.ontologyModelCode === modelCode)
      .map((kb) => ({
        kbCode: kb.kbCode,
        kbName: kb.kbName,
        kbStatus: kb.kbStatus,
        ontologyEnabled: kb.ontologyEnabled === '启用',
        objectInstanceCount: objects.filter((item) => item.kbCode === kb.kbCode).length,
        linkInstanceCount: links.filter((item) => item.kbCode === kb.kbCode).length,
      }))
      .sort((left, right) => left.kbCode.localeCompare(right.kbCode));
  }

  listInstanceReleaseUsage(modelCode: string): readonly OntologyImpactInstanceUsage[] {
    const kbCodes = new Set(
      this.store.knowledgeBases
        .list()
        .filter((kb) => kb.ontologyModelCode === modelCode)
        .map((kb) => kb.kbCode),
    );
    interface Group {
      ontologyReleaseId: string;
      schemaDigest?: string;
      objectInstanceCount: number;
      linkInstanceCount: number;
    }
    const groups = new Map<string, Group>();
    const groupOf = (releaseId: string | undefined): Group => {
      const key = releaseId === undefined || releaseId.length === 0
        ? ONTOLOGY_IMPACT_UNLABELED_RELEASE_ID
        : releaseId;
      const existing = groups.get(key);
      if (existing) return existing;
      const created: Group = {
        ontologyReleaseId: key,
        objectInstanceCount: 0,
        linkInstanceCount: 0,
      };
      groups.set(key, created);
      return created;
    };
    for (const item of this.store.objectInstances.list()) {
      if (item.objectStatus !== '有效' || item.modelCode !== modelCode) continue;
      const group = groupOf(item.ontologyReleaseId);
      group.objectInstanceCount += 1;
      if (group.schemaDigest === undefined && item.schemaDigest !== undefined) {
        group.schemaDigest = item.schemaDigest;
      }
    }
    for (const item of this.store.linkInstances.list()) {
      if (item.linkStatus !== '有效' || !kbCodes.has(item.kbCode)) continue;
      const group = groupOf(item.ontologyReleaseId);
      group.linkInstanceCount += 1;
      if (group.schemaDigest === undefined && item.schemaDigest !== undefined) {
        group.schemaDigest = item.schemaDigest;
      }
    }
    return [...groups.values()]
      .sort((left, right) => left.ontologyReleaseId.localeCompare(right.ontologyReleaseId))
      .map((group) => ({
        ontologyReleaseId: group.ontologyReleaseId,
        ...(group.schemaDigest === undefined ? {} : { schemaDigest: group.schemaDigest }),
        objectInstanceCount: group.objectInstanceCount,
        linkInstanceCount: group.linkInstanceCount,
      }));
  }
}
