import {
  DomainError,
  ERROR_CODES,
  type ClientDialogContribution,
  type ClientScreenSpec,
} from '@ontology-harness/contracts';
import type { PanelActionResult, PanelDialogView, ScreenAdapter, ScreenView } from '@ontology-harness/client-kit';
import type { GovernanceUiController } from '../controllers/index.js';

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

function formOf(screen: ClientScreenSpec, values: object): Readonly<Record<string, string>> {
  const record = values as Readonly<Record<string, unknown>>;
  const form: Record<string, string> = {};
  for (const element of screen.elements) {
    if (element.type === 'BUTTON' || element.type === 'GRID') continue;
    const binding = element.dataBinding ?? element.id;
    form[binding] = stringOf(record[binding]);
  }
  return form;
}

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

function dashboardAdapter(
  controller: GovernanceUiController['dashboard'],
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
      form: formOf(screen, {}),
      options: optionsOf(screen),
    };
  };
  return {
    screenId: screen.screenId,
    view,
    refresh: () => controller.refresh(),
    async setPage(page: number, pageSize: number): Promise<void> {
      if (pageSize !== controller.state().pageSize) controller.setPageSize(pageSize);
      if (page !== controller.state().page) controller.gotoPage(page);
    },
    select(): void {
      // 总览指标无行选择语义
    },
    setField(): void {
      // 总览屏无表单输入
    },
    setDialogValue(): void {
      // 总览屏无对话框
    },
    closeDialog(): void {
      // 总览屏无对话框
    },
    invoke(actionId: string): Promise<PanelActionResult> {
      return controller.invoke(actionId);
    },
  };
}

function freshnessAdapter(
  controller: GovernanceUiController['freshness'],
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
      selectedKey: state.selectedAssetId,
      form: formOf(screen, {
        assetType: state.conditions.assetType ?? '',
        status: state.conditions.status ?? '',
        keyword: state.conditions.keyword ?? '',
        kbCode: state.conditions.kbCode ?? '',
        format: state.exportFormat,
      }),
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
      controller.select(key === '' ? undefined : key);
    },
    setField(field: string, value: string): void {
      if (field === 'format') {
        controller.setExportFormat(value.trim() === '' ? 'CSV' : value);
        return;
      }
      if (field === 'assetType' || field === 'status' || field === 'keyword' || field === 'kbCode') {
        controller.setCondition(field, value);
      }
    },
    setDialogValue(): void {
      // 保鲜清单无对话框
    },
    closeDialog(): void {
      // 保鲜清单无对话框
    },
    invoke(actionId: string, form?: Readonly<Record<string, string>>): Promise<PanelActionResult> {
      const current = view();
      const effective = {
        ...current.form,
        assetId: controller.state().selectedAssetId ?? '',
        ...(form ?? {}),
      };
      return controller.invoke(actionId, effective);
    },
  };
}

function correctionMemoryAdapter(
  controller: GovernanceUiController['correctionMemory'],
  permissions: readonly string[],
): ScreenAdapter {
  const screen = controller.screen;
  const fields = gridFields(screen);
  const view = (): ScreenView => {
    const state = controller.state();
    const dialogValues = state.dialog?.values ?? {};
    const form: Record<string, string> = {
      ...formOf(screen, {
        ...dialogValues,
        filterMemoryType: state.conditions.memoryType ?? '',
        filterMemoryStatus: state.conditions.memoryStatus ?? '',
        filterKeyword: state.conditions.keyword ?? '',
        reuseQuestion: state.reuseQuestion,
        format: state.exportFormat,
      }),
    };
    form.memoryId = dialogValues.memoryId ?? state.selectedMemoryId ?? '';
    return {
      rows: pickRows(state.rows, fields),
      total: state.total,
      page: state.page,
      pageSize: state.pageSize,
      totalPages: state.totalPages,
      permissions,
      selectedKey: state.selectedMemoryId,
      form,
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
      controller.select(key === '' ? undefined : key);
    },
    setField(field: string, value: string): void {
      switch (field) {
        case 'filterMemoryType':
          controller.setCondition('memoryType', value);
          return;
        case 'filterMemoryStatus':
          controller.setCondition('memoryStatus', value);
          return;
        case 'filterKeyword':
          controller.setCondition('keyword', value);
          return;
        case 'reuseQuestion':
          controller.setReuseQuestion(value);
          return;
        case 'format':
          controller.setExportFormat(value.trim() === '' ? 'CSV' : value);
          return;
        default:
          if (controller.state().dialog !== undefined) controller.setDialogValue(field, value);
      }
    },
    setDialogValue(field: string, value: string): void {
      controller.setDialogValue(field, value);
    },
    closeDialog(): void {
      controller.closeDialog();
    },
    invoke(actionId: string, form?: Readonly<Record<string, string>>): Promise<PanelActionResult> {
      return controller.invoke(actionId, form ?? view().form);
    },
  };
}

export function createGovernanceScreenAdapters(
  controller: GovernanceUiController,
  permissions: readonly string[],
): ScreenAdapter[] {
  return [
    dashboardAdapter(controller.dashboard, permissions),
    freshnessAdapter(controller.freshness, permissions),
    correctionMemoryAdapter(controller.correctionMemory, permissions),
  ];
}
