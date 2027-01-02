import {
  DEFAULT_ANSWER_POLICY,
  DOC_TYPES,
  DomainError,
  ERROR_CODES,
  evaluateAnswerability,
  type AnswerPolicyConfig,
  type KbSearchHitView,
  type KbSearchView,
  summarizeEvidencePack,
  type RetrievalMode,
} from '@ontology-harness/contracts';
import type { KbSearchInput } from '../dtos/index.js';
import type { GraphRetrievalProvider, RetrievalProvider } from '../contracts/retrieval-provider.js';
import type { OntologyLinkInstanceRecord } from '../models/ontology-link-instance.js';
import type { OntologyObjectInstanceRecord } from '../models/ontology-object-instance.js';
import type { KnowledgeStore } from '../repository/repository.js';
import { linkContextEvidence, objectContextEvidence } from './abox-provenance.js';
import { requireKb, requireNonEmpty } from './support.js';

export const DEFAULT_SEARCH_TOP_K = 5;
export const MAX_SEARCH_TOP_K = 50;
const SUMMARY_LENGTH = 80;

/** FUNC-11 知识检索测试：普通 RAG；图谱增强不可用时降级（需求 Q-3-01） */
export class KnowledgeSearchService {
  constructor(
    private readonly store: KnowledgeStore,
    private readonly retrievalProvider: RetrievalProvider,
    private readonly graphProvider: GraphRetrievalProvider,
    /** SUPP-EVAL-01：缺省用默认策略，既有调用方无需改动 */
    private readonly answerPolicy: AnswerPolicyConfig = DEFAULT_ANSWER_POLICY,
  ) {}

  search(input: KbSearchInput): KbSearchView {
    const kb = requireKb(this.store, input.kbCode);
    if (kb.kbStatus !== '已启用') {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '仅已启用的知识库可执行检索测试', {
        behaviorRef: 'FUNC-11',
        kbCode: kb.kbCode,
        kbStatus: kb.kbStatus,
      });
    }
    const keyword = requireNonEmpty(input.keyword, '检索关键词不能为空', 'keyword');
    const topK = input.topK ?? DEFAULT_SEARCH_TOP_K;
    if (!Number.isInteger(topK) || topK < 1 || topK > MAX_SEARCH_TOP_K) {
      throw new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, `返回条数必须是 1～${MAX_SEARCH_TOP_K} 的整数`, {
        attribute: 'topK',
        value: topK,
      });
    }
    if (input.docType !== undefined && !DOC_TYPES.includes(input.docType)) {
      throw new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, '文档类型不在 DOC_TYPE 字典范围内', {
        attribute: 'docType',
        value: input.docType,
      });
    }

    const request = { kbCode: kb.kbCode, keyword, docType: input.docType, topK };
    let mode: RetrievalMode = '普通 RAG';
    let degraded = false;
    let degradeReason: string | undefined;
    let hits = this.retrievalProvider.search(request);
    if (input.graphEnhanced === true) {
      if (this.graphProvider.available()) {
        mode = '本体图谱增强';
        hits = this.graphProvider.search(request);
      } else {
        degraded = true;
        degradeReason = this.graphProvider.unavailableReason();
      }
    }

    const chunks = new Map(this.store.chunks.list().map((chunk) => [chunk.chunkCode, chunk]));
    const documents = new Map(this.store.documents.list().map((doc) => [doc.docCode, doc]));
    const evidenceIndex = this.evidenceIndex(kb.kbCode);
    const views: KbSearchHitView[] = [];
    for (const hit of hits) {
      const chunk = chunks.get(hit.chunkCode);
      const document = documents.get(hit.docCode);
      if (!chunk || !document || document.docStatus !== '已索引') continue;
      const summary = [...chunk.chunkContent];
      views.push({
        chunkCode: chunk.chunkCode,
        chunkSeq: chunk.chunkSeq,
        docCode: document.docCode,
        docName: document.docName,
        chunkSummary:
          summary.length > SUMMARY_LENGTH ? `${summary.slice(0, SUMMARY_LENGTH).join('')}…` : chunk.chunkContent,
        score: hit.score,
        indexRef: hit.indexRef,
        // 上下文证据包对普通 RAG 与图谱增强两条路径同口径返回（工单 L26）
        evidence: summarizeEvidencePack(
          (evidenceIndex.objectsByChunk.get(chunk.chunkCode) ?? []).map(objectContextEvidence),
          (evidenceIndex.linksByChunk.get(chunk.chunkCode) ?? []).map((link) =>
            linkContextEvidence(link, evidenceIndex.objectsByCode),
          ),
        ),
      });
    }
    // SUPP-EVAL-01：只在零命中时给中文拒答原因；命中项的溯源完整性仍由 evidence 如实透出，
    // 不在检索出口改判，避免改变既有普通 RAG / 图谱增强的业务语义。
    const decision = evaluateAnswerability(
      { hitCount: views.length, degraded, degradeReason },
      this.answerPolicy,
    );
    return {
      kbCode: kb.kbCode,
      keyword,
      hits: views,
      totalHits: views.length,
      retrievalMode: mode,
      degraded,
      degradeReason,
      ...(decision.refusal === undefined ? {} : { refusal: decision.refusal }),
    };
  }

  /**
   * 命中分块 → ABox 证据索引。只取本知识库「有效」实例：失效实例不构成当前可用证据，
   * 但溯源字段缺失（增补前落库的旧数据）仍原样透出并由完整性标记暴露，不回填。
   */
  private evidenceIndex(kbCode: string): {
    objectsByChunk: ReadonlyMap<string, readonly OntologyObjectInstanceRecord[]>;
    linksByChunk: ReadonlyMap<string, readonly OntologyLinkInstanceRecord[]>;
    objectsByCode: ReadonlyMap<string, OntologyObjectInstanceRecord>;
  } {
    const objects = this.store.objectInstances
      .list()
      .filter((object) => object.kbCode === kbCode && object.objectStatus === '有效');
    const objectsByChunk = new Map<string, OntologyObjectInstanceRecord[]>();
    for (const object of objects) {
      if (object.sourceChunkCode === undefined) continue;
      const bucket = objectsByChunk.get(object.sourceChunkCode);
      if (bucket) bucket.push(object);
      else objectsByChunk.set(object.sourceChunkCode, [object]);
    }
    const linksByChunk = new Map<string, OntologyLinkInstanceRecord[]>();
    for (const link of this.store.linkInstances.list()) {
      if (link.kbCode !== kbCode || link.linkStatus !== '有效' || link.sourceChunkCode === undefined) {
        continue;
      }
      const bucket = linksByChunk.get(link.sourceChunkCode);
      if (bucket) bucket.push(link);
      else linksByChunk.set(link.sourceChunkCode, [link]);
    }
    return {
      objectsByChunk,
      linksByChunk,
      objectsByCode: new Map(objects.map((object) => [object.objectInstanceCode, object])),
    };
  }
}
