export interface IndexChunkInput {
  readonly chunkCode: string;
  readonly chunkSeq: number;
  readonly chunkContent: string;
  readonly charCount: number;
}

export interface IndexUpsertRequest {
  readonly kbCode: string;
  readonly docCode: string;
  readonly chunks: readonly IndexChunkInput[];
}

export interface IndexUpsertResult {
  /** 对齐 jonex rag_doc_ids */
  readonly indexDocId: string;
  /** 与 chunks 一一对应的向量索引引用 */
  readonly indexRefs: readonly string[];
}

/** 向量索引 provider：可替换为 LightRAG/Milvus 类服务（接口对齐，不引入其代码） */
export interface IndexProvider {
  readonly name: string;
  available(): boolean;
  upsertDocument(request: IndexUpsertRequest): IndexUpsertResult;
  /** B-12 步骤 1：清理该文档的向量索引与索引文档标识 */
  removeDocument(docCode: string): void;
}
