import {
  CORRECTION_MEMORY_STATUSES,
  CORRECTION_MEMORY_TYPES,
  type CorrectionMemoryQueryCommand,
  type CorrectionMemoryReuseDecision,
  type CorrectionMemoryStatus,
  type CorrectionMemoryType,
  type CorrectionMemoryView,
  type GovernanceClientGatewayPort,
  type GovernanceExportFormat,
  type GovernanceReportExportView,
  type PagedView,
} from '@ontology-harness/contracts';
import { CORRECTION_MEMORY_LIST_SCREEN } from '../screens/correction-memory-list.js';
import {
  assertGovernanceExportFormat,
  enumValue,
  optionalText,
  requireEnum,
  requireSelection,
  requireText,
  runAction,
  uiPrecondition,
  type UiActionResult,
} from './support.js';

export interface CorrectionMemoryConditions {
  memoryType?: CorrectionMemoryType;
  memoryStatus?: CorrectionMemoryStatus;
  keyword?: string;
}

export interface CorrectionMemoryDialogState {
  readonly values: Record<string, string>;
}

export interface CorrectionMemoryState {
  readonly conditions: CorrectionMemoryConditions;
  readonly rows: readonly CorrectionMemoryView[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly totalPages: number;
  readonly selectedMemoryId?: string;
  readonly dialog?: CorrectionMemoryDialogState;
  readonly reuseQuestion: string;
  readonly exportFormat: GovernanceExportFormat;
  readonly lastSave?: CorrectionMemoryView;
  readonly lastVoid?: CorrectionMemoryView;
  readonly lastReuse?: CorrectionMemoryReuseDecision;
  readonly lastExport?: GovernanceReportExportView;
}

export async function createCorrectionMemoryController(gateway: GovernanceClientGatewayPort) {
  const screen = CORRECTION_MEMORY_LIST_SCREEN;
  let state: CorrectionMemoryState = {
    conditions: {},
    rows: [],
    total: 0,
    page: 1,
    pageSize: screen.pagination?.defaultPageSize ?? 20,
    totalPages: 0,
    reuseQuestion: '',
    exportFormat: 'CSV',
  };

  function command(page = state.page, pageSize = state.pageSize): CorrectionMemoryQueryCommand {
    const { memoryType, memoryStatus, keyword } = state.conditions;
    return {
      page,
      pageSize,
      ...(memoryType === undefined ? {} : { memoryType }),
      ...(memoryStatus === undefined ? {} : { memoryStatus }),
      ...(keyword === undefined ? {} : { keyword }),
    };
  }

  function applyView(view: PagedView<CorrectionMemoryView>): void {
    state = {
      ...state,
      rows: view.rows,
      total: view.total,
      page: view.page,
      pageSize: view.pageSize,
      totalPages: view.totalPages,
    };
  }

  async function refresh(page = state.page, pageSize = state.pageSize): Promise<void> {
    applyView(await gateway.listCorrectionMemories(command(page, pageSize)));
  }

  function dialogValues(): Record<string, string> {
    if (state.dialog === undefined) {
      throw uiPrecondition('请先打开新增或编辑纠错记忆对话框');
    }
    return state.dialog.values;
  }

  await refresh();

  return {
    screen,
    state: (): CorrectionMemoryState => state,
    refresh,
    async gotoPage(page: number): Promise<void> {
      await refresh(page);
    },
    async setPageSize(pageSize: number): Promise<void> {
      applyView(await gateway.listCorrectionMemories(command(1, pageSize)));
    },
    select(memoryId: string | undefined): void {
      state = { ...state, selectedMemoryId: memoryId };
    },
    setCondition(field: keyof CorrectionMemoryConditions, value: unknown): void {
      const conditions: CorrectionMemoryConditions = { ...state.conditions };
      switch (field) {
        case 'memoryType':
          conditions.memoryType = enumValue(value, CORRECTION_MEMORY_TYPES, '记忆类型');
          break;
        case 'memoryStatus':
          conditions.memoryStatus = enumValue(value, CORRECTION_MEMORY_STATUSES, '记忆状态');
          break;
        case 'keyword':
          conditions.keyword = optionalText({ keyword: value }, 'keyword');
          break;
        default:
          break;
      }
      state = { ...state, conditions };
    },
    setReuseQuestion(value: string): void {
      state = { ...state, reuseQuestion: value };
    },
    setExportFormat(value: string): void {
      state = { ...state, exportFormat: assertGovernanceExportFormat(value) };
    },
    setDialogValue(field: string, value: string): void {
      const values = dialogValues();
      state = { ...state, dialog: { values: { ...values, [field]: value } } };
    },
    closeDialog(): void {
      state = { ...state, dialog: undefined };
    },
    async invoke(
      actionId: string,
      form: Readonly<Record<string, unknown>> = {},
    ): Promise<UiActionResult> {
      return runAction(gateway, screen.actions, actionId, async () => {
        switch (actionId) {
          case 'actCorrectionAdd': {
            state = {
              ...state,
              dialog: {
                values: {
                  memoryId: '',
                  question: '',
                  wrongAnswer: '',
                  correction: '',
                  memoryType: '纠错',
                  memoryStatus: '生效',
                },
              },
            };
            return { message: '已打开新增纠错记忆对话框' };
          }
          case 'actCorrectionSave': {
            const values: Readonly<Record<string, unknown>> = dialogValues();
            const question = requireText(values, 'question', '问题不能为空');
            const wrongAnswer = requireText(values, 'wrongAnswer', '错误答案不能为空');
            const correction = requireText(values, 'correction', '纠正结果不能为空');
            const memoryType = requireEnum(values.memoryType, CORRECTION_MEMORY_TYPES, '记忆类型');
            const memoryStatus = enumValue(values.memoryStatus, CORRECTION_MEMORY_STATUSES, '记忆状态');
            const memoryId = optionalText(values, 'memoryId');
            const saved = await gateway.saveCorrectionMemory({
              ...(memoryId === undefined ? {} : { memoryId }),
              question,
              wrongAnswer,
              correction,
              memoryType,
              ...(memoryStatus === undefined ? {} : { memoryStatus }),
            });
            state = { ...state, dialog: undefined, selectedMemoryId: saved.memoryId, lastSave: saved };
            await refresh();
            return { message: `纠错记忆已保存：${saved.memoryId}`, data: saved };
          }
          case 'actCorrectionVoid': {
            const memoryId = requireSelection(
              optionalText(form, 'memoryId') ?? state.selectedMemoryId,
              '请先在列表中选择一行纠错记忆',
            );
            const voided = await gateway.voidCorrectionMemory({ memoryId });
            state = { ...state, lastVoid: voided, selectedMemoryId: voided.memoryId };
            await refresh();
            return { message: `纠错记忆已停用：${voided.memoryId}`, data: voided };
          }
          case 'actCorrectionQuery': {
            const view = await gateway.listCorrectionMemories(command());
            applyView(view);
            return {
              message: `查询完成：共 ${view.total} 条，第 ${view.page}/${Math.max(view.totalPages, 1)} 页`,
              data: view,
            };
          }
          case 'actCorrectionReuse': {
            const fromForm = optionalText(form, 'reuseQuestion');
            const raw =
              fromForm ?? (state.reuseQuestion.trim().length > 0 ? state.reuseQuestion : undefined);
            const question = requireText({ reuseQuestion: raw }, 'reuseQuestion', '请输入用于复用测试的问题');
            const decision = await gateway.reuseCorrectionMemory({ question });
            state = { ...state, lastReuse: decision };
            const hitNote = decision.hit === undefined
              ? ''
              : `（命中 ${decision.hit.memory.memoryId}，score=${decision.hit.score}）`;
            return {
              message: `复用决策：${decision.action}${hitNote}；${decision.reason}`,
              data: decision,
            };
          }
          case 'actCorrectionExport': {
            const format = assertGovernanceExportFormat(
              optionalText(form, 'format') ?? state.exportFormat,
            );
            const exported = await gateway.exportGovernanceReport({
              reportId: 'REP-SUPP-S9-03',
              format,
            });
            state = { ...state, lastExport: exported };
            return {
              message: `已导出纠错记忆台账（${exported.format}）：${exported.fileName}，共 ${exported.rowCount} 行`,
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

export type CorrectionMemoryController = Awaited<ReturnType<typeof createCorrectionMemoryController>>;
