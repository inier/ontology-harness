import type { DocType } from '@ontology-harness/contracts';

export interface RetrievalRequest {
  readonly kbCode: string;
  readonly keyword: string;
  readonly docType?: DocType;
  readonly topK: number;
}

export interface RetrievalHit {
  readonly chunkCode: string;
  readonly docCode: string;
  readonly chunkSeq: number;
  readonly score: number;
  readonly indexRef?: string;
}

/** 普通 RAG 检索 provider */
export interface RetrievalProvider {
  readonly name: string;
  available(): boolean;
  search(request: RetrievalRequest): readonly RetrievalHit[];
}

/**
 * 本体图谱增强检索扩展点。
 * 不可用时降级普通 RAG，不阻塞检索（需求 Q-3-01）；
 * 缺省实现为 UnavailableGraphRetrievalProvider，装配 LocalGraphStoreProvider 后启用增强。
 */
export interface GraphRetrievalProvider {
  readonly name: string;
  available(): boolean;
  unavailableReason(): string;
  search(request: RetrievalRequest): readonly RetrievalHit[];
}
