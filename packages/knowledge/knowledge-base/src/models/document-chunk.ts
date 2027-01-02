import type { BaseRecord, KnowledgeFreshness } from '@ontology-harness/contracts';

/** 子实体 文档分块（yaml/m1 DocumentChunk，OBJ-08） */
export interface DocumentChunkRecord extends BaseRecord {
  chunkCode: string;
  docCode: string;
  kbCode: string;
  chunkSeq: number;
  chunkContent: string;
  charCount: number;
  indexRef?: string;
  freshness?: KnowledgeFreshness;
}
