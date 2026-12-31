import { isDomainError } from '@ontology-harness/contracts';
import type { GraphStoreProvider } from '../contracts/graph-store-provider.js';
import type { OntologyLinkInstanceRecord } from '../models/ontology-link-instance.js';
import type { OntologyObjectInstanceRecord } from '../models/ontology-object-instance.js';

export const GRAPH_STORE_NOT_CONFIGURED_REASON = '未装配本体图存储，已跳过图谱投影';

export interface GraphProjectionOutcome {
  projected: boolean;
  objectCount: number;
  linkCount: number;
  skipReason?: string;
}

/**
 * 把 ABox 权威记录镜像到图存储投影（B-09 步骤 4 / B-11 / B-12 共用）。
 * 图存储未装配、不可用或写入失败时**跳过并记录原因**，不抛错、不回滚权威记录：
 * 图谱是增强投影，不得阻塞解析/索引/启用与作废主链路（需求 §2.2.7 B-09 步骤 4）。
 */
export function projectToGraph(
  graphStore: GraphStoreProvider | undefined,
  kbCode: string,
  objects: readonly OntologyObjectInstanceRecord[],
  links: readonly OntologyLinkInstanceRecord[],
): GraphProjectionOutcome {
  const skipped = (skipReason: string): GraphProjectionOutcome => ({
    projected: false,
    objectCount: 0,
    linkCount: 0,
    skipReason,
  });
  if (!graphStore) return skipped(GRAPH_STORE_NOT_CONFIGURED_REASON);
  if (!graphStore.available()) return skipped(graphStore.unavailableReason());
  try {
    graphStore.upsertObjects(kbCode, objects);
    graphStore.upsertLinks(kbCode, links);
  } catch (error) {
    return skipped(isDomainError(error) ? error.message : error instanceof Error ? error.message : String(error));
  }
  return { projected: true, objectCount: objects.length, linkCount: links.length };
}
