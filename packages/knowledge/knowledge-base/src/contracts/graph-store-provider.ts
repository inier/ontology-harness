import type { LinkStatus, ObjectStatus } from '@ontology-harness/contracts';
import type { GraphRetrievalProvider } from './retrieval-provider.js';

/** 图存储中的对象节点投影（ABox 权威记录仍在知识库仓储，图存储只是投影） */
export interface GraphObjectNode {
  readonly objectInstanceCode: string;
  readonly kbCode: string;
  readonly objectTypeKey: string;
  readonly canonicalName: string;
  readonly attributeValues?: string;
  readonly sourceDocCode?: string;
  readonly sourceChunkCode?: string;
  readonly objectStatus: ObjectStatus;
}

/** 图存储中的链接边投影 */
export interface GraphLinkEdge {
  readonly linkInstanceCode: string;
  readonly kbCode: string;
  readonly linkTypeKey: string;
  readonly srcObjectInstanceCode: string;
  readonly tgtObjectInstanceCode: string;
  readonly sourceDocCode?: string;
  readonly sourceChunkCode?: string;
  readonly linkStatus: LinkStatus;
}

/**
 * 本体图存储 provider（B-09 步骤 4 的图谱投影侧）。
 * 继承图谱增强检索扩展点，故同一实现既写投影也供 FUNC-11 增强检索。
 * 投影写入以 upsert 表达：B-11/B-12 失效后的记录同样经 upsert 覆盖为「失效」，
 * 图存储始终镜像权威记录，不自行推导状态。
 * 不可用时调用方跳过投影并记录降级原因，**不阻塞**解析/索引/启用与作废主链路。
 * 可替换为 Neo4j 类图数据库；本仓库默认实现为进程内投影，零外部依赖。
 */
export interface GraphStoreProvider extends GraphRetrievalProvider {
  upsertObjects(kbCode: string, objects: readonly GraphObjectNode[]): void;
  upsertLinks(kbCode: string, links: readonly GraphLinkEdge[]): void;
}
