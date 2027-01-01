import {
  MODEL_STATUSES,
  REP01_EXPORT_FORMATS,
  REP01_RESULT_COLUMNS,
  VALIDATION_RESULTS,
  type AssetExportView,
  type AssetQueryCommand,
  type AssetQueryView,
  type ModelStatus,
  type OntologyClientGatewayPort,
  type Rep01ExportFormat,
  type Rep01ResultColumn,
  type Rep01Row,
  type Rep01Summary,
  type ValidationResult,
} from '@ontology-harness/contracts';
import { ONTOLOGY_QUERY_SCREEN } from '../screens/ontology-query.js';
import {
  optionalText,
  runAction,
  uiPrecondition,
  type UiActionResult,
} from './support.js';

/** S04 查询条件：yaml C01~C06 + 需求增补 C07/C08（OPEN-01/02） */
export interface QueryConditions {
  modelKeyword?: string;
  businessDomain?: string;
  currentStatus?: readonly ModelStatus[];
  latestValidationResult?: readonly ValidationResult[];
  createdFrom?: string;
  createdTo?: string;
  releasedFrom?: string;
  releasedTo?: string;
}

export interface QueryState {
  readonly conditions: QueryConditions;
  readonly columns: readonly Rep01ResultColumn[];
  readonly rows: readonly Rep01Row[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly totalPages: number;
  readonly summary: Rep01Summary;
  readonly exportFormat: Rep01ExportFormat;
  readonly lastExport?: AssetExportView;
}

const EMPTY_SUMMARY: Rep01Summary = {
  totalModels: 0,
  publishedModels: 0,
  validationFailedModels: 0,
};

function enumArray<T extends string>(
  value: unknown,
  allowed: readonly T[],
  label: string,
): readonly T[] | undefined {
  if (value === undefined || value === null) return undefined;
  const list = Array.isArray(value) ? value : [value];
  if (list.length === 0) return undefined;
  for (const item of list) {
    if (typeof item !== 'string' || !allowed.includes(item as T)) {
      throw uiPrecondition(`${label}取值不在模型枚举范围内`, { value: item });
    }
  }
  return list as readonly T[];
}

/** S04 本体资产查询：2 个行动点（Q-01 查询/导出）+ 重置为本地操作。网关端口异步化，业务语义不变。 */
export async function createQueryController(gateway: OntologyClientGatewayPort) {
  const screen = ONTOLOGY_QUERY_SCREEN;
  let state: QueryState = {
    conditions: {},
    columns: REP01_RESULT_COLUMNS,
    rows: [],
    total: 0,
    page: 1,
    pageSize: screen.pagination?.defaultPageSize ?? 20,
    totalPages: 0,
    summary: EMPTY_SUMMARY,
    exportFormat: 'XLSX',
  };

  function command(page = state.page, pageSize = state.pageSize): AssetQueryCommand {
    return { ...state.conditions, page, pageSize };
  }

  function applyView(view: AssetQueryView): void {
    state = {
      ...state,
      columns: view.columns,
      rows: view.rows,
      total: view.total,
      page: view.page,
      pageSize: view.pageSize,
      totalPages: view.totalPages,
      summary: view.summary,
    };
  }

  return {
    screen,
    state: (): QueryState => state,
    setCondition(field: keyof QueryConditions, value: unknown): void {
      const conditions: QueryConditions = { ...state.conditions };
      switch (field) {
        case 'currentStatus':
          conditions.currentStatus = enumArray(value, MODEL_STATUSES, '当前状态');
          break;
        case 'latestValidationResult':
          conditions.latestValidationResult = enumArray(value, VALIDATION_RESULTS, '最近校验结论');
          break;
        default:
          conditions[field] = optionalText({ [field]: value }, field);
      }
      state = { ...state, conditions };
    },
    setExportFormat(format: string): void {
      if (!REP01_EXPORT_FORMATS.some((item) => item.format === format)) {
        throw uiPrecondition('导出格式只支持 XLSX 或 CSV', { format });
      }
      state = { ...state, exportFormat: format as Rep01ExportFormat };
    },
    /** btnReset：清空全部条件并回到首页，重新查询 */
    async reset(): Promise<void> {
      state = { ...state, conditions: {}, page: 1 };
      applyView(await gateway.queryAssetList(command(1)));
    },
    async gotoPage(page: number): Promise<void> {
      applyView(await gateway.queryAssetList(command(page)));
    },
    async setPageSize(pageSize: number): Promise<void> {
      applyView(await gateway.queryAssetList(command(1, pageSize)));
    },
    async invoke(actionId: string, form: Readonly<Record<string, unknown>> = {}): Promise<UiActionResult> {
      return runAction(gateway, screen.actions, actionId, async () => {
        switch (actionId) {
          case 'actOntoQuery': {
            const view = await gateway.queryAssetList(command());
            applyView(view);
            return {
              message: `查询完成：共 ${view.total} 条，第 ${view.page}/${Math.max(view.totalPages, 1)} 页；模型总数 ${view.summary.totalModels}、已发布模型数 ${view.summary.publishedModels}、最近校验不通过模型数 ${view.summary.validationFailedModels}`,
              data: view,
            };
          }
          case 'actOntoQueryExport': {
            const format = optionalText(form, 'format') ?? state.exportFormat;
            if (!REP01_EXPORT_FORMATS.some((item) => item.format === format)) {
              throw uiPrecondition('导出格式只支持 XLSX 或 CSV', { format });
            }
            const exported = await gateway.exportAssetList({
              ...command(),
              format: format as Rep01ExportFormat,
            });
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

export type QueryController = Awaited<ReturnType<typeof createQueryController>>;

