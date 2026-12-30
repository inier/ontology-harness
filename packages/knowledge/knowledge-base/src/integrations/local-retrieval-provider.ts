import type { DocType } from '@ontology-harness/contracts';
import type {
  RetrievalHit,
  RetrievalProvider,
  RetrievalRequest,
} from '../contracts/retrieval-provider.js';
import { LocalIndexStore, tokenize } from './local-index-store.js';

/** 文档类型过滤器：由调用方按 docCode 提供 docType 映射，保持 provider 与仓储解耦 */
export type DocTypeResolver = (docCode: string) => DocType | undefined;

/** 本地普通 RAG 检索：词项重叠打分，命中率高者优先，同分按分块序号升序 */
export class LocalRetrievalProvider implements RetrievalProvider {
  readonly name = 'local-plain-rag';

  constructor(
    private readonly store: LocalIndexStore,
    private readonly resolveDocType: DocTypeResolver = () => undefined,
  ) {}

  available(): boolean {
    return true;
  }

  search(request: RetrievalRequest): readonly RetrievalHit[] {
    const queryTokens = [...new Set(tokenize(request.keyword))];
    if (queryTokens.length === 0) return [];
    const hits: RetrievalHit[] = [];
    for (const chunk of this.store.list(request.kbCode)) {
      if (request.docType !== undefined && this.resolveDocType(chunk.docCode) !== request.docType) {
        continue;
      }
      const chunkTokens = new Set(chunk.tokens);
      const matched = queryTokens.filter((token) => chunkTokens.has(token)).length;
      if (matched === 0) continue;
      hits.push({
        chunkCode: chunk.chunkCode,
        docCode: chunk.docCode,
        chunkSeq: chunk.chunkSeq,
        score: matched / queryTokens.length,
        indexRef: chunk.indexRef,
      });
    }
    return hits
      .sort((left, right) => right.score - left.score || left.chunkSeq - right.chunkSeq)
      .slice(0, request.topK);
  }
}
