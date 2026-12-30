export interface IndexedChunk {
  readonly kbCode: string;
  readonly docCode: string;
  readonly chunkCode: string;
  readonly chunkSeq: number;
  readonly chunkContent: string;
  readonly indexRef: string;
  readonly tokens: readonly string[];
}

/** 检索分词：中英混排按非字母数字切分 + 中文逐字，保证本地可复算 */
export function tokenize(text: string): string[] {
  const tokens: string[] = [];
  for (const match of text.toLowerCase().matchAll(/[a-z0-9]+|[\u4e00-\u9fa5]/g)) {
    tokens.push(match[0]);
  }
  return tokens;
}

/** 本地向量索引存储：进程内、可复算，接口对齐 LightRAG/Milvus 类索引 */
export class LocalIndexStore {
  private readonly chunks = new Map<string, IndexedChunk>();
  private readonly docIndexIds = new Map<string, string>();

  upsert(docCode: string, indexDocId: string, chunks: readonly IndexedChunk[]): void {
    this.removeDocument(docCode);
    this.docIndexIds.set(docCode, indexDocId);
    for (const chunk of chunks) this.chunks.set(chunk.chunkCode, chunk);
  }

  removeDocument(docCode: string): void {
    for (const [code, chunk] of [...this.chunks]) {
      if (chunk.docCode === docCode) this.chunks.delete(code);
    }
    this.docIndexIds.delete(docCode);
  }

  indexDocIdOf(docCode: string): string | undefined {
    return this.docIndexIds.get(docCode);
  }

  list(kbCode?: string): IndexedChunk[] {
    return [...this.chunks.values()].filter((chunk) => kbCode === undefined || chunk.kbCode === kbCode);
  }
}
