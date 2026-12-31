import { DomainError, ERROR_CODES } from '@ontology-harness/contracts';
import type { GraphRetrievalProvider, RetrievalHit, RetrievalRequest } from '../contracts/retrieval-provider.js';

export const GRAPH_ENHANCEMENT_PENDING_REASON = '本体图谱增强检索当前不可用，已降级普通 RAG';

/**
 * 图谱增强检索「不可用」实现：用于宿主未装配图存储、或图存储故障时的降级路径。
 * 装配 LocalGraphStoreProvider 后增强检索可用；本实现保留为可注入的降级开关（需求 Q-3-01）。
 */
export class UnavailableGraphRetrievalProvider implements GraphRetrievalProvider {
  readonly name = 'graph-enhanced-unavailable';

  available(): boolean {
    return false;
  }

  unavailableReason(): string {
    return GRAPH_ENHANCEMENT_PENDING_REASON;
  }

  search(request: RetrievalRequest): readonly RetrievalHit[] {
    throw new DomainError(ERROR_CODES.PROVIDER_UNAVAILABLE, GRAPH_ENHANCEMENT_PENDING_REASON, {
      provider: this.name,
      kbCode: request.kbCode,
    });
  }
}
