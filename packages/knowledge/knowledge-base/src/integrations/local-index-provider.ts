import type { IndexProvider, IndexUpsertRequest, IndexUpsertResult } from '../contracts/index-provider.js';
import { LocalIndexStore, tokenize } from './local-index-store.js';

/** 本地向量索引适配器：写入进程内索引存储，返回可复算的 indexDocId / indexRef */
export class LocalVectorIndexProvider implements IndexProvider {
  readonly name = 'local-vector-index';

  constructor(private readonly store: LocalIndexStore = new LocalIndexStore()) {}

  available(): boolean {
    return true;
  }

  upsertDocument(request: IndexUpsertRequest): IndexUpsertResult {
    const indexDocId = `idx_${request.kbCode}_${request.docCode}`;
    const indexRefs = request.chunks.map((chunk) => `vec_${chunk.chunkCode}`);
    this.store.upsert(
      request.docCode,
      indexDocId,
      request.chunks.map((chunk, index) => ({
        kbCode: request.kbCode,
        docCode: request.docCode,
        chunkCode: chunk.chunkCode,
        chunkSeq: chunk.chunkSeq,
        chunkContent: chunk.chunkContent,
        indexRef: indexRefs[index] as string,
        tokens: tokenize(chunk.chunkContent),
      })),
    );
    return { indexDocId, indexRefs };
  }

  removeDocument(docCode: string): void {
    this.store.removeDocument(docCode);
  }
}
