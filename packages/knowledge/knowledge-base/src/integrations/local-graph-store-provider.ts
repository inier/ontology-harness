import { DomainError, ERROR_CODES } from '@ontology-harness/contracts';
import type { GraphLinkEdge, GraphObjectNode, GraphStoreProvider } from '../contracts/graph-store-provider.js';
import type { RetrievalHit, RetrievalRequest } from '../contracts/retrieval-provider.js';
import { LocalIndexStore, tokenize } from './local-index-store.js';
import type { DocTypeResolver } from './local-retrieval-provider.js';

export const GRAPH_STORE_UNAVAILABLE_REASON = '本体图存储不可用，已跳过图谱投影并降级普通 RAG';

/**
 * 本地本体图存储适配器：进程内节点/边投影 + 图谱增强检索，零外部依赖。
 *
 * 增强检索口径（可复算）：以关键词命中的有效对象实例为起点，沿**有效链接**做一跳扩展，
 * 把起点与邻居的规范名称词元并入查询词元集，再对向量索引分块按词元重合打分。
 * 扩展集是原查询词元集的超集，故普通 RAG 能命中的分块必然仍被命中，增强只增不减。
 *
 * `setAvailable(false)` 模拟图存储故障：投影写入抛 PROVIDER_UNAVAILABLE，
 * 调用方（B-09 worker / FUNC-11）先判 available() 再降级，主链路不受阻塞。
 */
export class LocalGraphStoreProvider implements GraphStoreProvider {
  readonly name = 'local-graph-store';

  private readonly nodes = new Map<string, GraphObjectNode>();
  private readonly edges = new Map<string, GraphLinkEdge>();
  private availableFlag = true;
  private reason = GRAPH_STORE_UNAVAILABLE_REASON;

  constructor(
    private readonly indexStore: LocalIndexStore = new LocalIndexStore(),
    private readonly resolveDocType: DocTypeResolver = () => undefined,
  ) {}

  available(): boolean {
    return this.availableFlag;
  }

  unavailableReason(): string {
    return this.reason;
  }

  setAvailable(available: boolean, reason: string = GRAPH_STORE_UNAVAILABLE_REASON): void {
    this.availableFlag = available;
    this.reason = reason;
  }

  upsertObjects(kbCode: string, objects: readonly GraphObjectNode[]): void {
    this.assertAvailable(kbCode);
    for (const object of objects) this.nodes.set(object.objectInstanceCode, { ...object, kbCode });
  }

  upsertLinks(kbCode: string, links: readonly GraphLinkEdge[]): void {
    this.assertAvailable(kbCode);
    for (const link of links) this.edges.set(link.linkInstanceCode, { ...link, kbCode });
  }

  listObjects(kbCode?: string): GraphObjectNode[] {
    return [...this.nodes.values()].filter((node) => kbCode === undefined || node.kbCode === kbCode);
  }

  listLinks(kbCode?: string): GraphLinkEdge[] {
    return [...this.edges.values()].filter((edge) => kbCode === undefined || edge.kbCode === kbCode);
  }

  search(request: RetrievalRequest): readonly RetrievalHit[] {
    this.assertAvailable(request.kbCode);
    const queryTokens = [...new Set(tokenize(request.keyword))];
    if (queryTokens.length === 0) return [];

    const nodes = this.listObjects(request.kbCode).filter((node) => node.objectStatus === '有效');
    const byCode = new Map(nodes.map((node) => [node.objectInstanceCode, node]));
    const seeds = nodes.filter((node) => overlap(queryTokens, nodeText(node)) > 0);
    const expanded = new Set(queryTokens);
    for (const seed of seeds) {
      tokenize(seed.canonicalName).forEach((token) => expanded.add(token));
      for (const neighbour of this.neighboursOf(seed.objectInstanceCode, request.kbCode)) {
        const node = byCode.get(neighbour);
        if (node) tokenize(node.canonicalName).forEach((token) => expanded.add(token));
      }
    }

    const effective = [...expanded];
    const hits: RetrievalHit[] = [];
    for (const chunk of this.indexStore.list(request.kbCode)) {
      if (request.docType !== undefined && this.resolveDocType(chunk.docCode) !== request.docType) {
        continue;
      }
      const matched = overlap(effective, chunk.tokens);
      if (matched === 0) continue;
      hits.push({
        chunkCode: chunk.chunkCode,
        docCode: chunk.docCode,
        chunkSeq: chunk.chunkSeq,
        score: matched / effective.length,
        indexRef: chunk.indexRef,
      });
    }
    return hits
      .sort((left, right) => right.score - left.score || left.chunkSeq - right.chunkSeq)
      .slice(0, request.topK);
  }

  /** 一跳邻居：只沿有效链接扩展，失效链接不参与增强 */
  private neighboursOf(objectInstanceCode: string, kbCode: string): string[] {
    const neighbours: string[] = [];
    for (const edge of this.listLinks(kbCode)) {
      if (edge.linkStatus !== '有效') continue;
      if (edge.srcObjectInstanceCode === objectInstanceCode) neighbours.push(edge.tgtObjectInstanceCode);
      else if (edge.tgtObjectInstanceCode === objectInstanceCode) neighbours.push(edge.srcObjectInstanceCode);
    }
    return neighbours;
  }

  private assertAvailable(kbCode: string): void {
    if (this.availableFlag) return;
    throw new DomainError(ERROR_CODES.PROVIDER_UNAVAILABLE, this.reason, {
      provider: this.name,
      kbCode,
    });
  }
}

function nodeText(node: GraphObjectNode): string {
  return `${node.canonicalName} ${node.attributeValues ?? ''}`;
}

function overlap(queryTokens: readonly string[], textTokens: readonly string[] | string): number {
  const tokens = new Set(typeof textTokens === 'string' ? tokenize(textTokens) : textTokens);
  return queryTokens.filter((token) => tokens.has(token)).length;
}
