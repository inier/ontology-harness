import {
  INVOCATION_POLICIES,
  REP03_EXPORT_FORMATS,
  REP03_FULL_RESULT_COLUMNS,
  SKILL_STATUSES,
  type InvocationPolicy,
  type Rep03ExportFormat,
  type Rep03FullResultColumn,
  type Rep03FullRow,
  type Rep03Summary,
  type SkillCatalogExportView,
  type SkillCatalogQueryCommand,
  type SkillCatalogQueryView,
  type SkillClientGateway,
  type SkillStatus,
} from '@ontology-harness/contracts';
import { SKILL_QUERY_SCREEN } from '../screens/skill-query.js';
import {
  enumArray,
  optionalText,
  optionalYesNo,
  runAction,
  uiPrecondition,
  type UiActionResult,
} from './support.js';

/** S13 查询条件：yaml C01~C04 + 需求 §5.2.3 增补 C05/C06 */
export interface SkillQueryConditions {
  sourceCode?: string;
  skillStatus?: readonly SkillStatus[];
  invocationPolicy?: readonly InvocationPolicy[];
  hasValidBinding?: boolean;
  boundAppCode?: string;
  keyword?: string;
}

export interface SkillQueryState {
  readonly conditions: SkillQueryConditions;
  readonly columns: readonly Rep03FullResultColumn[];
  readonly rows: readonly Rep03FullRow[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly totalPages: number;
  readonly summary: Rep03Summary;
  readonly exportFormat: Rep03ExportFormat;
  readonly lastExport?: SkillCatalogExportView;
}

const EMPTY_SUMMARY: Rep03Summary = { totalSkills: 0, enabledSkills: 0, boundSkills: 0 };

const EXPORT_FORMAT_MESSAGE = '导出格式仅支持 XLSX 与 CSV';

function assertExportFormat(format: string): Rep03ExportFormat {
  if (!REP03_EXPORT_FORMATS.some((item) => item.format === format)) {
    throw uiPrecondition(EXPORT_FORMAT_MESSAGE, { format });
  }
  return format as Rep03ExportFormat;
}

/** S13 技能绑定查询：2 个行动点（Q-03 查询/导出），条件与分页为本地界面操作 */
export function createSkillQueryController(gateway: SkillClientGateway) {
  const screen = SKILL_QUERY_SCREEN;
  let state: SkillQueryState = {
    conditions: {},
    columns: REP03_FULL_RESULT_COLUMNS,
    rows: [],
    total: 0,
    page: 1,
    pageSize: screen.pagination?.defaultPageSize ?? 20,
    totalPages: 0,
    summary: EMPTY_SUMMARY,
    exportFormat: 'XLSX',
  };

  function command(page = state.page, pageSize = state.pageSize): SkillCatalogQueryCommand {
    return { ...state.conditions, page, pageSize };
  }

  function applyView(view: SkillCatalogQueryView): void {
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
    state: (): SkillQueryState => state,
    setCondition(field: keyof SkillQueryConditions, value: unknown): void {
      const conditions: SkillQueryConditions = { ...state.conditions };
      switch (field) {
        case 'skillStatus':
          conditions.skillStatus = enumArray(value, SKILL_STATUSES, '技能状态');
          break;
        case 'invocationPolicy':
          conditions.invocationPolicy = enumArray(value, INVOCATION_POLICIES, '调用策略');
          break;
        case 'hasValidBinding':
          conditions.hasValidBinding = optionalYesNo(value, '是否被有效绑定');
          break;
        case 'keyword':
          // 关键词是检索词而非逐字内容，与 Host 的 trim 口径对齐后再入状态
          conditions.keyword = optionalText({ keyword: value }, 'keyword')?.trim();
          break;
        default:
          conditions[field] = optionalText({ [field]: value }, field);
      }
      state = { ...state, conditions };
    },
    setExportFormat(format: string): void {
      state = { ...state, exportFormat: assertExportFormat(format) };
    },
    gotoPage(page: number): void {
      applyView(gateway.querySkillCatalog(command(page)));
    },
    setPageSize(pageSize: number): void {
      applyView(gateway.querySkillCatalog(command(1, pageSize)));
    },
    invoke(actionId: string, form: Readonly<Record<string, unknown>> = {}): UiActionResult {
      return runAction(gateway, screen.actions, actionId, () => {
        switch (actionId) {
          case 'actSkillQuery': {
            const view = gateway.querySkillCatalog(command());
            applyView(view);
            return {
              message: `查询完成：共 ${view.total} 条，第 ${view.page}/${Math.max(view.totalPages, 1)} 页；技能总数 ${view.summary.totalSkills}、已启用 ${view.summary.enabledSkills}、被有效绑定 ${view.summary.boundSkills}`,
              data: view,
            };
          }
          case 'actSkillQueryExport': {
            const format = assertExportFormat(optionalText(form, 'format') ?? state.exportFormat);
            const exported = gateway.exportSkillCatalog({ ...command(), format });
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

export type SkillQueryController = ReturnType<typeof createSkillQueryController>;