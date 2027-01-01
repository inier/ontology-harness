import {
  CONTEXT_EVIDENCE_UNAVAILABLE_REASON,
  DOC_TYPES,
  REP06_MISSING_FIELDS_SEPARATOR,
  type ContextEvidencePack,
  type DocType,
  type KbSearchHitView,
  type KbSearchView,
  type KnowledgeClientGatewayPort,
  type ProvenanceCompleteness,
  type RetrievalMode,
} from '@ontology-harness/contracts';
import { KB_SEARCH_TEST_SCREEN } from '../screens/kb-search-test.js';
import {
  enumValue,
  requireSelection,
  requireText,
  runAction,
  uiPrecondition,
  type UiActionResult,
} from './support.js';

/** S09 结果行：命中原字段 + 上下文证据包展平出的溯源列（缺失显式标记，不伪造） */
export interface SearchHitRow extends KbSearchHitView {
  readonly provenanceCompleteness: ProvenanceCompleteness;
  readonly missingProvenanceFields: string;
  readonly evidenceTrace: string;
}

/** 证据包 → 展示行：无证据时给出原因文案，有证据时逐条列出实例编码与溯源路径 */
export function toSearchHitRow(hit: KbSearchHitView): SearchHitRow {
  const evidence: ContextEvidencePack | undefined = hit.evidence;
  const items = [...(evidence?.objects ?? []), ...(evidence?.links ?? [])];
  return {
    ...hit,
    provenanceCompleteness: evidence?.completeness ?? '缺失',
    missingProvenanceFields: (evidence?.missingProvenanceFields ?? []).join(REP06_MISSING_FIELDS_SEPARATOR),
    evidenceTrace:
      items.length === 0
        ? (evidence?.missingReason ?? CONTEXT_EVIDENCE_UNAVAILABLE_REASON)
        : items
            .map(
              (item) =>
                `${item.instanceCode}（${item.evidenceKind}）${item.provenance.tracePath ?? '溯源路径缺失'}`,
            )
            .join('；'),
  };
}

export interface SearchTestState {
  readonly kbCode?: string;
  readonly keyword?: string;
  readonly docType?: DocType;
  readonly graphEnhanced: boolean;
  readonly topK?: number;
  /** Host 一次返回的全部命中（topK 条），分页由界面本地切片 */
  readonly hits: readonly KbSearchHitView[];
  readonly rows: readonly SearchHitRow[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly totalPages: number;
  readonly retrievalMode?: RetrievalMode;
  readonly degraded: boolean;
  readonly degradeReason?: string;
  readonly lastResult?: KbSearchView;
}

const MAX_TOP_K = 50;

/** S09 知识检索测试：1 个行动点（FUNC-11），条件、返回条数与本地分页为界面操作 */
export async function createSearchTestController(gateway: KnowledgeClientGatewayPort) {
  const screen = KB_SEARCH_TEST_SCREEN;
  let state: SearchTestState = {
    graphEnhanced: false,
    hits: [],
    rows: [],
    total: 0,
    page: 1,
    pageSize: screen.pagination?.defaultPageSize ?? 20,
    totalPages: 0,
    degraded: false,
  };

  function applyResult(view: KbSearchView, page: number, pageSize: number): void {
    const total = view.hits.length;
    state = {
      ...state,
      lastResult: view,
      hits: view.hits,
      rows: view.hits.slice((page - 1) * pageSize, page * pageSize).map(toSearchHitRow),
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
      retrievalMode: view.retrievalMode,
      degraded: view.degraded,
      degradeReason: view.degradeReason,
    };
  }

  function lastResult(): KbSearchView {
    if (!state.lastResult) {
      throw uiPrecondition('请先执行检索');
    }
    return state.lastResult;
  }

  return {
    screen,
    state: (): SearchTestState => state,
    setKb(kbCode: string | undefined): void {
      state = { ...state, kbCode };
    },
    setKeyword(keyword: string | undefined): void {
      state = { ...state, keyword };
    },
    setDocType(value: unknown): void {
      state = { ...state, docType: enumValue(value, DOC_TYPES, '文档类型') };
    },
    setGraphEnhanced(graphEnhanced: boolean): void {
      state = { ...state, graphEnhanced };
    },
    setTopK(topK: number): void {
      if (!Number.isInteger(topK) || topK < 1 || topK > MAX_TOP_K) {
        throw uiPrecondition(`返回条数必须是 1～${MAX_TOP_K} 的整数`, { topK });
      }
      state = { ...state, topK };
    },
    gotoPage(page: number): void {
      applyResult(lastResult(), page, state.pageSize);
    },
    setPageSize(pageSize: number): void {
      applyResult(lastResult(), 1, pageSize);
    },
    async invoke(actionId: string): Promise<UiActionResult> {
      return runAction(gateway, screen.actions, actionId, async () => {
        switch (actionId) {
          case 'actKbSearch': {
            const kbCode = requireSelection(state.kbCode, '请先选择知识库');
            const keyword = requireText({ keyword: state.keyword }, 'keyword', '检索关键词不能为空');
            const view = await gateway.searchKnowledge({
              kbCode,
              keyword,
              ...(state.docType === undefined ? {} : { docType: state.docType }),
              ...(state.topK === undefined ? {} : { topK: state.topK }),
              graphEnhanced: state.graphEnhanced,
            });
            applyResult(view, 1, state.pageSize);
            const degradation = view.degraded ? `；已降级普通 RAG：${view.degradeReason ?? '图存储不可用'}` : '';
            return {
              message: `检索完成：${view.keyword}，命中 ${view.totalHits} 条（${view.retrievalMode}）${degradation}`,
              data: view,
            };
          }
          default:
            throw uiPrecondition('操作点未在本界面实现', { actionId });
        }
      });
    },
  };
}

export type SearchTestController = Awaited<ReturnType<typeof createSearchTestController>>;
