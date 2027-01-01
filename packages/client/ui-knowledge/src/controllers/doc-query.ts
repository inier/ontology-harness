import {
  DOC_STATUSES,
  DOC_TYPES,
  REP02_EXPORT_FORMATS,
  REP02_RESULT_COLUMNS,
  type DocExportView,
  type DocQueryCommand,
  type DocQueryView,
  type DocStatus,
  type DocType,
  type KnowledgeClientGatewayPort,
  type Rep02ExportFormat,
  type Rep02KbGroupSummary,
  type Rep02ResultColumn,
  type Rep02Row,
  type Rep02Summary,
} from '@ontology-harness/contracts';
import { KB_DOC_QUERY_SCREEN } from '../screens/kb-doc-query.js';
import {
  enumArray,
  optionalNumber,
  optionalText,
  runAction,
  uiPrecondition,
  type UiActionResult,
} from './support.js';

/** S08 查询条件：yaml C01~C06 + 需求 §5.2.2 增补 C07/C08/C09 */
export interface DocQueryConditions {
  kbCode?: string;
  dataSourceCode?: string;
  docStatus?: readonly DocStatus[];
  docType?: readonly DocType[];
  indexFrom?: string;
  indexTo?: string;
  keyword?: string;
  fileSizeFrom?: number;
  fileSizeTo?: number;
}

export interface DocQueryState {
  readonly conditions: DocQueryConditions;
  readonly columns: readonly Rep02ResultColumn[];
  readonly rows: readonly Rep02Row[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly totalPages: number;
  readonly summary: Rep02Summary;
  readonly groups: readonly Rep02KbGroupSummary[];
  readonly exportFormat: Rep02ExportFormat;
  readonly lastExport?: DocExportView;
}

const EMPTY_SUMMARY: Rep02Summary = {
  totalDocs: 0,
  indexedDocs: 0,
  parsingDocs: 0,
  failedDocs: 0,
  deletingDocs: 0,
};

const EXPORT_FORMAT_MESSAGE = '导出格式仅支持 XLSX 与 CSV';

function assertExportFormat(format: string): Rep02ExportFormat {
  if (!REP02_EXPORT_FORMATS.some((item) => item.format === format)) {
    throw uiPrecondition(EXPORT_FORMAT_MESSAGE, { format });
  }
  return format as Rep02ExportFormat;
}

/** S08 知识库查询：2 个行动点（Q-02 查询/导出），条件与分页为本地界面操作 */
export async function createDocQueryController(gateway: KnowledgeClientGatewayPort) {
  const screen = KB_DOC_QUERY_SCREEN;
  let state: DocQueryState = {
    conditions: {},
    columns: REP02_RESULT_COLUMNS,
    rows: [],
    total: 0,
    page: 1,
    pageSize: screen.pagination?.defaultPageSize ?? 20,
    totalPages: 0,
    summary: EMPTY_SUMMARY,
    groups: [],
    exportFormat: 'XLSX',
  };

  function command(page = state.page, pageSize = state.pageSize): DocQueryCommand {
    return { ...state.conditions, page, pageSize };
  }

  function applyView(view: DocQueryView): void {
    state = {
      ...state,
      columns: view.columns,
      rows: view.rows,
      total: view.total,
      page: view.page,
      pageSize: view.pageSize,
      totalPages: view.totalPages,
      summary: view.summary,
      groups: view.groups,
    };
  }

  return {
    screen,
    state: (): DocQueryState => state,
    setCondition(field: keyof DocQueryConditions, value: unknown): void {
      const conditions: DocQueryConditions = { ...state.conditions };
      switch (field) {
        case 'docStatus':
          conditions.docStatus = enumArray(value, DOC_STATUSES, '文档状态');
          break;
        case 'docType':
          conditions.docType = enumArray(value, DOC_TYPES, '文档类型');
          break;
        case 'fileSizeFrom':
          conditions.fileSizeFrom = optionalNumber({ fileSizeFrom: value }, 'fileSizeFrom');
          break;
        case 'fileSizeTo':
          conditions.fileSizeTo = optionalNumber({ fileSizeTo: value }, 'fileSizeTo');
          break;
        default:
          conditions[field] = optionalText({ [field]: value }, field);
      }
      state = { ...state, conditions };
    },
    setExportFormat(format: string): void {
      state = { ...state, exportFormat: assertExportFormat(format) };
    },
    async gotoPage(page: number): Promise<void> {
      applyView(await gateway.queryDocuments(command(page)));
    },
    async setPageSize(pageSize: number): Promise<void> {
      applyView(await gateway.queryDocuments(command(1, pageSize)));
    },
    async invoke(actionId: string, form: Readonly<Record<string, unknown>> = {}): Promise<UiActionResult> {
      return runAction(gateway, screen.actions, actionId, async () => {
        switch (actionId) {
          case 'actDocQuery': {
            const view = await gateway.queryDocuments(command());
            applyView(view);
            return {
              message: `查询完成：共 ${view.total} 条，第 ${view.page}/${Math.max(view.totalPages, 1)} 页；文档总数 ${view.summary.totalDocs}、已索引 ${view.summary.indexedDocs}、解析中 ${view.summary.parsingDocs}、解析失败 ${view.summary.failedDocs}、作废中 ${view.summary.deletingDocs}`,
              data: view,
            };
          }
          case 'actDocQueryExport': {
            const format = assertExportFormat(optionalText(form, 'format') ?? state.exportFormat);
            const exported = await gateway.exportDocuments({ ...command(), format });
            state = { ...state, lastExport: exported };
            return {
              message: `已导出 ${exported.rowCount} 行（${exported.format}）：${exported.fileName}`,
              data: exported,
            };
          }
          default:
            throw uiPrecondition('操作点未在本界面实现', { actionId });
        }
      });
    },
  };
}

export type DocQueryController = Awaited<ReturnType<typeof createDocQueryController>>;