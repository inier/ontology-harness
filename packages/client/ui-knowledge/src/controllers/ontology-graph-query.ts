import {
  LINK_STATUSES,
  OBJECT_STATUSES,
  REP06_EXPORT_FORMATS,
  REP06_RESULT_COLUMNS,
  REP06_SUPPLEMENT_PROVENANCE_COLUMNS,
  type GraphExportView,
  type GraphQueryCommand,
  type GraphQueryView,
  type KnowledgeClientGatewayPort,
  type LinkStatus,
  type ObjectStatus,
  type Rep06ExportFormat,
  type Rep06LinkRow,
  type Rep06ProvenanceColumn,
  type Rep06ResultColumn,
  type Rep06Row,
  type Rep06Summary,
} from '@ontology-harness/contracts';
import { ONTOLOGY_GRAPH_QUERY_SCREEN } from '../screens/ontology-graph-query.js';
import {
  enumArray,
  optionalText,
  runAction,
  uiPrecondition,
  type UiActionResult,
} from './support.js';

/** S10 查询条件：yaml C01~C06 + 需求 §5.2.6 增补 C07/C08/C09 */
export interface GraphQueryConditions {
  kbCode?: string;
  modelCode?: string;
  objectTypeKey?: string;
  canonicalName?: string;
  objectStatus?: readonly ObjectStatus[];
  linkTypeKey?: string;
  linkStatus?: readonly LinkStatus[];
  sourceDocKeyword?: string;
  keyword?: string;
}

export interface GraphQueryState {
  readonly conditions: GraphQueryConditions;
  readonly columns: readonly Rep06ResultColumn[];
  /** 溯源增补列（追加在基准列之后，S10 展示与导出同源） */
  readonly supplementColumns: readonly Rep06ProvenanceColumn[];
  readonly rows: readonly Rep06Row[];
  /** 过滤后全量链接实例明细：XLSX 第二工作表数据源，不进主表列 */
  readonly links: readonly Rep06LinkRow[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly totalPages: number;
  readonly summary: Rep06Summary;
  readonly exportFormat: Rep06ExportFormat;
  readonly lastExport?: GraphExportView;
}

const EMPTY_SUMMARY: Rep06Summary = {
  objectInstanceCount: 0,
  validLinkInstanceCount: 0,
};

const EXPORT_FORMAT_MESSAGE = '导出格式仅支持 XLSX 与 CSV';

function assertExportFormat(format: string): Rep06ExportFormat {
  if (!REP06_EXPORT_FORMATS.some((item) => item.format === format)) {
    throw uiPrecondition(EXPORT_FORMAT_MESSAGE, { format });
  }
  return format as Rep06ExportFormat;
}

/** S10 本体图谱查询：2 个行动点（Q-06 查询/导出），条件与分页为本地界面操作 */
export async function createOntologyGraphQueryController(gateway: KnowledgeClientGatewayPort) {
  const screen = ONTOLOGY_GRAPH_QUERY_SCREEN;
  let state: GraphQueryState = {
    conditions: {},
    columns: REP06_RESULT_COLUMNS,
    supplementColumns: REP06_SUPPLEMENT_PROVENANCE_COLUMNS,
    rows: [],
    links: [],
    total: 0,
    page: 1,
    pageSize: screen.pagination?.defaultPageSize ?? 20,
    totalPages: 0,
    summary: EMPTY_SUMMARY,
    exportFormat: 'XLSX',
  };

  function command(page = state.page, pageSize = state.pageSize): GraphQueryCommand {
    return { ...state.conditions, page, pageSize };
  }

  function applyView(view: GraphQueryView): void {
    state = {
      ...state,
      columns: view.columns,
      supplementColumns: view.supplementColumns,
      rows: view.rows,
      links: view.links,
      total: view.total,
      page: view.page,
      pageSize: view.pageSize,
      totalPages: view.totalPages,
      summary: view.summary,
    };
  }

  return {
    screen,
    state: (): GraphQueryState => state,
    setCondition(field: keyof GraphQueryConditions, value: unknown): void {
      const conditions: GraphQueryConditions = { ...state.conditions };
      switch (field) {
        case 'objectStatus':
          conditions.objectStatus = enumArray(value, OBJECT_STATUSES, '对象状态');
          break;
        case 'linkStatus':
          conditions.linkStatus = enumArray(value, LINK_STATUSES, '链接状态');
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
      applyView(await gateway.queryOntologyGraph(command(page)));
    },
    async setPageSize(pageSize: number): Promise<void> {
      applyView(await gateway.queryOntologyGraph(command(1, pageSize)));
    },
    async invoke(actionId: string, form: Readonly<Record<string, unknown>> = {}): Promise<UiActionResult> {
      return runAction(gateway, screen.actions, actionId, async () => {
        switch (actionId) {
          case 'actGraphQuery': {
            const view = await gateway.queryOntologyGraph(command());
            applyView(view);
            return {
              message: `查询完成：共 ${view.total} 条，第 ${view.page}/${Math.max(view.totalPages, 1)} 页；对象实例数 ${view.summary.objectInstanceCount}、有效链接实例数 ${view.summary.validLinkInstanceCount}`,
              data: view,
            };
          }
          case 'actGraphQueryExport': {
            const format = assertExportFormat(optionalText(form, 'format') ?? state.exportFormat);
            const exported = await gateway.exportOntologyGraph({ ...command(), format });
            state = { ...state, lastExport: exported };
            return {
              message: `已导出 ${exported.rowCount} 行对象实例与 ${exported.linkRowCount} 行链接实例（${exported.format}）：${exported.fileName}`,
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

export type OntologyGraphQueryController = Awaited<ReturnType<typeof createOntologyGraphQueryController>>;
