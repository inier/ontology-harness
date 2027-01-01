import {
  DomainError,
  ERROR_CODES,
  REP02_SUMMARY_METRICS,
  REP06_SUMMARY_METRICS,
  type ClientDialogContribution,
  type ClientScreenSpec,
} from '@ontology-harness/contracts';
import type { PanelActionResult, PanelContext, PanelDialogView, ScreenAdapter, ScreenView } from '@ontology-harness/client-kit';
import type { DocQueryConditions } from '../controllers/doc-query.js';
import type { GraphQueryConditions } from '../controllers/ontology-graph-query.js';
import type { KnowledgeUiController } from '../controllers/index.js';

/**
 * S05~S10 六个二级屏的渲染适配器：把既有控制器状态归一化成 client-kit 的 ScreenView。
 * - rows 键名逐字等于屏幕规格 grids[].columns[].field，不自造键；
 * - dialog 的 elementIds / submitActionId / cancelElementId 逐字取自屏幕规格 dialogs[]；
 * - 选中键与表格首列 field 同口径：S06/S07 首列是 kbName 而控制器按 dataSourceCode/docCode
 *   选中，这里做显式映射（首列重名时取第一行，见 README 缺口披露）；
 * - 业务文案、权限守卫与状态机全部留在控制器，本层只做形状转换。
 */

function gridFields(screen: ClientScreenSpec): readonly string[] {
  return (screen.grids[0]?.columns ?? []).map((column) => column.field);
}

function pickRows(
  rows: readonly object[],
  fields: readonly string[],
): readonly Readonly<Record<string, unknown>>[] {
  return rows.map((row) => {
    const record: Record<string, unknown> = {};
    for (const field of fields) {
      record[field] = (row as Readonly<Record<string, unknown>>)[field];
    }
    return record;
  });
}

function stringOf(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (Array.isArray(value)) return value.join(',');
  return String(value);
}

/** 字段元素（非 BUTTON/GRID）的 dataBinding ?? id → 字符串值；只读输出元素由调用方补状态值 */
function formOf(
  screen: ClientScreenSpec,
  values: object,
): Readonly<Record<string, string>> {
  const record = values as Readonly<Record<string, unknown>>;
  const form: Record<string, string> = {};
  for (const element of screen.elements) {
    if (element.type === 'BUTTON' || element.type === 'GRID') continue;
    const binding = element.dataBinding ?? element.id;
    form[binding] = stringOf(record[binding]);
  }
  return form;
}

/** 枚举候选按既有 optionValues 口径给出（元素 id → 候选）；弹出选择无远端候选查询，见 README */
function optionsOf(screen: ClientScreenSpec): Readonly<Record<string, readonly string[]>> {
  const options: Record<string, readonly string[]> = {};
  for (const element of screen.elements) {
    if (element.optionValues !== undefined) options[element.id] = element.optionValues;
  }
  return options;
}

function dialogSpecOf(screen: ClientScreenSpec): ClientDialogContribution {
  const dialog = screen.dialogs[0];
  if (dialog === undefined) {
    throw new DomainError(ERROR_CODES.NOT_FOUND, '屏幕规格未声明对话框', { screenId: screen.screenId });
  }
  return dialog;
}

function dialogViewOf(screen: ClientScreenSpec, values: Readonly<Record<string, string>>): PanelDialogView {
  const dialog = dialogSpecOf(screen);
  return {
    title: dialog.title,
    elementIds: dialog.elementIds,
    values,
    submitActionId: dialog.submitActionId,
    cancelElementId: dialog.cancelElementId,
  };
}

/** 行动点失败结果 → 抛出（供 refresh 走错误态）；message 仍是 Host/控制器中文原文 */
function throwIfFailed(result: PanelActionResult): void {
  if (!result.ok) {
    throw new DomainError(result.code ?? ERROR_CODES.PRECONDITION_FAILED, result.message);
  }
}

/** S05 知识库维护：首列 kbCode 与控制器选中键同口径 */
function kbListAdapter(
  controller: KnowledgeUiController['kbList'],
  permissions: readonly string[],
): ScreenAdapter {
  const screen = controller.screen;
  const fields = gridFields(screen);
  const view = (): ScreenView => {
    const state = controller.state();
    const values = state.dialog?.values ?? {};
    return {
      rows: pickRows(state.rows, fields),
      total: state.total,
      page: state.page,
      pageSize: state.pageSize,
      totalPages: state.totalPages,
      permissions,
      selectedKey: state.selectedKbCode,
      form: {
        ...formOf(screen, values),
        kbCode: values.kbCode ?? state.selectedKbCode ?? '',
        voidConfirmMessage: state.voidConfirmMessage ?? '',
      },
      dialog: state.dialog === undefined ? undefined : dialogViewOf(screen, state.dialog.values),
      options: optionsOf(screen),
    };
  };
  return {
    screenId: screen.screenId,
    view,
    refresh: () => controller.refresh(),
    async setPage(page: number, pageSize: number): Promise<void> {
      if (pageSize !== controller.state().pageSize) await controller.setPageSize(pageSize);
      if (page !== controller.state().page) await controller.gotoPage(page);
    },
    select(key: string): void {
      controller.select(key);
    },
    setField(field: string, value: string): void {
      // 可编辑字段都在对话框内；工具栏只读输出不落表单
      if (controller.state().dialog !== undefined) controller.setDialogValue(field, value);
    },
    setDialogValue(field: string, value: string): void {
      controller.setDialogValue(field, value);
    },
    closeDialog(): void {
      controller.closeDialog();
    },
    invoke(actionId: string): Promise<PanelActionResult> {
      return controller.invoke(actionId);
    },
  };
}

/** S06 知识数据源：首列 kbName ↔ 控制器 dataSourceCode 的显式选中键映射 */
function dataSourceListAdapter(
  controller: KnowledgeUiController['dataSourceList'],
  permissions: readonly string[],
): ScreenAdapter {
  const screen = controller.screen;
  const fields = gridFields(screen);
  const view = (): ScreenView => {
    const state = controller.state();
    const values = state.dialog?.values ?? {};
    const selectedRow = state.rows.find((row) => row.dataSourceCode === state.selectedDataSourceCode);
    return {
      rows: pickRows(state.rows, fields),
      total: state.total,
      page: state.page,
      pageSize: state.pageSize,
      totalPages: state.totalPages,
      permissions,
      selectedKey: selectedRow?.kbName,
      form: formOf(screen, values),
      dialog: state.dialog === undefined ? undefined : dialogViewOf(screen, state.dialog.values),
      options: optionsOf(screen),
    };
  };
  return {
    screenId: screen.screenId,
    view,
    refresh: () => controller.refresh(),
    async setPage(page: number, pageSize: number): Promise<void> {
      if (pageSize !== controller.state().pageSize) await controller.setPageSize(pageSize);
      if (page !== controller.state().page) await controller.gotoPage(page);
    },
    select(key: string): void {
      const row = controller.state().rows.find((item) => item.kbName === key);
      controller.select(row?.dataSourceCode);
    },
    setField(field: string, value: string): void {
      if (controller.state().dialog !== undefined) controller.setDialogValue(field, value);
    },
    setDialogValue(field: string, value: string): void {
      controller.setDialogValue(field, value);
    },
    closeDialog(): void {
      controller.closeDialog();
    },
    invoke(actionId: string): Promise<PanelActionResult> {
      return controller.invoke(actionId);
    },
  };
}

/** S07 知识文档：首列 kbName ↔ 控制器 docCode 的显式选中键映射；上传载荷经 invoke form 传入 */
function documentListAdapter(
  controller: KnowledgeUiController['documentList'],
  permissions: readonly string[],
): ScreenAdapter {
  const screen = controller.screen;
  const fields = gridFields(screen);
  const view = (): ScreenView => {
    const state = controller.state();
    const values = state.dialog?.values ?? {};
    const selectedRow = state.rows.find((row) => row.docCode === state.selectedDocCode);
    return {
      rows: pickRows(state.rows, fields),
      total: state.total,
      page: state.page,
      pageSize: state.pageSize,
      totalPages: state.totalPages,
      permissions,
      selectedKey: selectedRow?.kbName,
      form: {
        ...formOf(screen, values),
        voidConfirmMessage: state.voidConfirmMessage ?? '',
      },
      dialog: state.dialog === undefined ? undefined : dialogViewOf(screen, state.dialog.values),
      options: optionsOf(screen),
    };
  };
  return {
    screenId: screen.screenId,
    view,
    refresh: () => controller.refresh(),
    async setPage(page: number, pageSize: number): Promise<void> {
      if (pageSize !== controller.state().pageSize) await controller.setPageSize(pageSize);
      if (page !== controller.state().page) await controller.gotoPage(page);
    },
    select(key: string): void {
      const row = controller.state().rows.find((item) => item.kbName === key);
      controller.select(row?.docCode);
    },
    setField(field: string, value: string): void {
      if (controller.state().dialog !== undefined) controller.setDialogValue(field, value);
    },
    setDialogValue(field: string, value: string): void {
      controller.setDialogValue(field, value);
    },
    closeDialog(): void {
      controller.closeDialog();
    },
    invoke(actionId: string, form?: Readonly<Record<string, string>>): Promise<PanelActionResult> {
      // 缺省 form = 当前表单 + 对话框值（fileSizeKb/content 等上传载荷由调用方显式传入）
      const current = view();
      const effective = form ?? { ...current.form, ...(current.dialog?.values ?? {}) };
      return controller.invoke(actionId, effective);
    },
  };
}

/** S08 知识库查询：条件/导出格式为本地表单，刷新即执行 Q-02 查询 */
function docQueryAdapter(
  controller: KnowledgeUiController['docQuery'],
  permissions: readonly string[],
): ScreenAdapter {
  const screen = controller.screen;
  const fields = gridFields(screen);
  const view = (): ScreenView => {
    const state = controller.state();
    return {
      rows: pickRows(state.rows, fields),
      total: state.total,
      page: state.page,
      pageSize: state.pageSize,
      totalPages: state.totalPages,
      permissions,
      form: { ...formOf(screen, state.conditions), format: state.exportFormat },
      summary: REP02_SUMMARY_METRICS.map((metric) => ({
        label: metric.label,
        value: String(state.summary[metric.id]),
      })),
      options: optionsOf(screen),
    };
  };
  return {
    screenId: screen.screenId,
    view,
    async refresh(): Promise<void> {
      throwIfFailed(await controller.invoke('actDocQuery'));
    },
    async setPage(page: number, pageSize: number): Promise<void> {
      if (pageSize !== controller.state().pageSize) await controller.setPageSize(pageSize);
      if (page !== controller.state().page) await controller.gotoPage(page);
    },
    select(): void {
      // 查询屏无行选择语义（rowActionIds 为空）
    },
    setField(field: string, value: string): void {
      if (field === 'format') {
        controller.setExportFormat(value);
        return;
      }
      controller.setCondition(field as keyof DocQueryConditions, value);
    },
    setDialogValue(): void {
      // 查询屏无对话框
    },
    closeDialog(): void {
      // 查询屏无对话框
    },
    invoke(actionId: string, form?: Readonly<Record<string, string>>): Promise<PanelActionResult> {
      return controller.invoke(actionId, form ?? view().form);
    },
  };
}

/** S09 知识检索测试：命中分页是本地切片；未检索前刷新为空操作，不自动发检索 */
function searchTestAdapter(
  controller: KnowledgeUiController['searchTest'],
  permissions: readonly string[],
): ScreenAdapter {
  const screen = controller.screen;
  const fields = gridFields(screen);
  const view = (): ScreenView => {
    const state = controller.state();
    return {
      rows: pickRows(state.rows, fields),
      total: state.total,
      page: state.page,
      pageSize: state.pageSize,
      totalPages: state.totalPages,
      permissions,
      form: formOf(screen, {
        kbCode: state.kbCode,
        keyword: state.keyword,
        docType: state.docType,
        graphEnhanced: state.graphEnhanced ? 'true' : 'false',
      }),
      options: optionsOf(screen),
    };
  };
  return {
    screenId: screen.screenId,
    view,
    activate(context: PanelContext): void {
      // 知识库编码由 S05 选中行或 hash query 带入；空值不覆盖用户已选的知识库
      const kbCode = context['kbCode'];
      if (kbCode === undefined || kbCode === '') return;
      if (controller.state().kbCode !== kbCode) controller.setKb(kbCode);
    },
    async refresh(): Promise<void> {
      if (controller.state().lastResult === undefined) return;
      throwIfFailed(await controller.invoke('actKbSearch'));
    },
    async setPage(page: number, pageSize: number): Promise<void> {
      // Host 一次返回 topK 条，分页由控制器本地切片（同步），此处仅转发
      if (pageSize !== controller.state().pageSize) controller.setPageSize(pageSize);
      if (page !== controller.state().page) controller.gotoPage(page);
    },
    select(): void {
      // 查询屏无行选择语义
    },
    setField(field: string, value: string): void {
      switch (field) {
        case 'kbCode':
          controller.setKb(value);
          break;
        case 'keyword':
          controller.setKeyword(value);
          break;
        case 'docType':
          controller.setDocType(value);
          break;
        case 'graphEnhanced':
          controller.setGraphEnhanced(value === 'true');
          break;
        default:
          break;
      }
    },
    setDialogValue(): void {
      // 检索屏无对话框
    },
    closeDialog(): void {
      // 检索屏无对话框
    },
    invoke(actionId: string): Promise<PanelActionResult> {
      return controller.invoke(actionId);
    },
  };
}

/** S10 本体图谱查询：条件/导出格式为本地表单，刷新即执行 Q-06 查询 */
function ontologyGraphQueryAdapter(
  controller: KnowledgeUiController['ontologyGraphQuery'],
  permissions: readonly string[],
): ScreenAdapter {
  const screen = controller.screen;
  const fields = gridFields(screen);
  const view = (): ScreenView => {
    const state = controller.state();
    return {
      rows: pickRows(state.rows, fields),
      total: state.total,
      page: state.page,
      pageSize: state.pageSize,
      totalPages: state.totalPages,
      permissions,
      form: { ...formOf(screen, state.conditions), format: state.exportFormat },
      summary: REP06_SUMMARY_METRICS.map((metric) => ({
        label: metric.label,
        value: String(state.summary[metric.id]),
      })),
      options: optionsOf(screen),
    };
  };
  return {
    screenId: screen.screenId,
    view,
    async refresh(): Promise<void> {
      throwIfFailed(await controller.invoke('actGraphQuery'));
    },
    async setPage(page: number, pageSize: number): Promise<void> {
      if (pageSize !== controller.state().pageSize) await controller.setPageSize(pageSize);
      if (page !== controller.state().page) await controller.gotoPage(page);
    },
    select(): void {
      // 查询屏无行选择语义
    },
    setField(field: string, value: string): void {
      if (field === 'format') {
        controller.setExportFormat(value);
        return;
      }
      controller.setCondition(field as keyof GraphQueryConditions, value);
    },
    setDialogValue(): void {
      // 查询屏无对话框
    },
    closeDialog(): void {
      // 查询屏无对话框
    },
    invoke(actionId: string, form?: Readonly<Record<string, string>>): Promise<PanelActionResult> {
      return controller.invoke(actionId, form ?? view().form);
    },
  };
}

/** 六屏适配器工厂：permissions 取 gateway.actor.permissions，按钮可用性仍按 permissionRef 判定 */
export function createKnowledgeScreenAdapters(
  controller: KnowledgeUiController,
  permissions: readonly string[],
): ScreenAdapter[] {
  return [
    kbListAdapter(controller.kbList, permissions),
    dataSourceListAdapter(controller.dataSourceList, permissions),
    documentListAdapter(controller.documentList, permissions),
    docQueryAdapter(controller.docQuery, permissions),
    searchTestAdapter(controller.searchTest, permissions),
    ontologyGraphQueryAdapter(controller.ontologyGraphQuery, permissions),
  ];
}