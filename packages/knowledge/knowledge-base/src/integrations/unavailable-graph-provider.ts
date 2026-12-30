import { DomainError, ERROR_CODES } from '@ontology-harness/contracts';
import type { GraphRetrievalProvider, RetrievalHit, RetrievalRequest } from '../contracts/retrieval-provider.js';

export const GRAPH_ENHANCEMENT_PENDING_REASON = '本体图谱增强检索属 Slice 4，当前不可用，已降级普通 RAG';

/**
 * 图谱增强检索默认实现：始终不可用。
 * 保留扩展点以便 Slice 4 注入真实图存储 provider；本切片用于验证降级开关。
 */
export class UnavailableGraphRetrievalProvider implements GraphRetrievalProvider {
  readonly name = 'graph-enhanced-pending';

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
