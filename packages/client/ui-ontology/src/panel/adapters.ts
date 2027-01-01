import {
  REP01_SUMMARY_METRICS,
  type ClientDialogContribution,
  type ClientElementContribution,
  type ClientScreenSpec,
  type OntologyClientGatewayPort,
} from '@ontology-harness/contracts';
import type {
  PanelActionResult,
  PanelContext,
  PanelDialogView,
  ScreenAdapter,
  ScreenView,
} from '@ontology-harness/client-kit';
import { ONTOLOGY_MODEL_LIST_SCREEN } from '../screens/ontology-model-list.js';
import { ONTOLOGY_ELEMENT_EDIT_SCREEN } from '../screens/ontology-element-edit.js';
import { ONTOLOGY_RELEASE_LIST_SCREEN } from '../screens/ontology-release-list.js';
import { ONTOLOGY_QUERY_EXPORT_FORMATS, ONTOLOGY_QUERY_SCREEN } from '../screens/ontology-query.js';
import type { ModelListController } from '../controllers/model-list.js';
import type { ElementEditController, ElementRow } from '../controllers/element-edit.js';
import type { ReleaseListController } from '../controllers/release-list.js';
import type { QueryConditions, QueryController } from '../controllers/query.js';
import type { OntologyUiController } from '../controllers/index.js';
import { uiPrecondition } from '../controllers/support.js';

/**
 * 四个 ScreenAdapter：把既有控制器状态折成规格驱动渲染层的 ScreenView。
 * rows 键名逐字等于屏幕规格 grids[].columns[].field；
 * dialog 的 title/elementIds/submitActionId/cancelElementId 逐字取自屏幕规格，
 * values 键名是元素的 dataBinding（渲染层按 bindingOf 取值）。
 * 渲染层 invoke 不带 form：默认合并「界面表单暂存 + 当前对话框值」，调用方显式传入时优先。
 */

function bindingOf(element: ClientElementContribution): string {
  return element.dataBinding ?? element.id;
}

/** 界面输入元素（非按钮/表格/纯输出）的绑定值快照，供 ScreenView.form 使用 */
function inputFormOf(
  screen: ClientScreenSpec,
  local: Readonly<Record<string, string>>,
): Record<string, string> {
  const form: Record<string, string> = {};
  for (const element of screen.elements) {
    if (element.type === 'BUTTON' || element.type === 'GRID' || element.io === 'O') continue;
    const binding = bindingOf(element);
    form[binding] = local[binding] ?? '';
  }
  return form;
}

function dialogViewOf(
  spec: ClientDialogContribution | undefined,
  values: Readonly<Record<string, string>> | undefined,
): PanelDialogView | undefined {
  if (spec === undefined || values === undefined) return undefined;
  return {
    title: spec.title,
    elementIds: spec.elementIds,
    values: { ...values },
    submitActionId: spec.submitActionId,
    cancelElementId: spec.cancelElementId,
  };
}

/** S01 frmOntologyModelList：行键 = modelCode，与控制器选中键一致，直接透传 */
export function createModelListAdapter(
  gateway: OntologyClientGatewayPort,
  controller: ModelListController,
): ScreenAdapter {
  const screen = ONTOLOGY_MODEL_LIST_SCREEN;
  const dialogSpec = screen.dialogs[0];
  const view = (): ScreenView => {
    const state = controller.state();
    return {
      rows: state.rows.map((model) => ({
        modelCode: model.modelCode,
        modelName: model.modelName,
        businessDomain: model.businessDomain,
        currentStatus: model.currentStatus,
        currentVersionNo: model.currentVersionNo ?? '',
        latestValidationResult: model.latestValidationResult,
      })),
      total: state.total,
      page: state.page,
      pageSize: state.pageSize,
      totalPages: state.totalPages,
      permissions: gateway.actor.permissions,
      selectedKey: state.selectedModelCode,
      form: inputFormOf(screen, state.form),
      dialog: dialogViewOf(dialogSpec, state.dialog?.values),
    };
  };
  return {
    screenId: screen.screenId,
    view,
    refresh: () => controller.refresh(),
    setPage: (page, pageSize) => controller.refresh(page, pageSize),
    select: (key) => controller.select(key),
    setField: (field, value) => controller.setField(field, value),
    setDialogValue: (field, value) => controller.setDialogValue(field, value),
    closeDialog: () => controller.closeDialog(),
    async invoke(actionId: string, form?: Readonly<Record<string, string>>): Promise<PanelActionResult> {
      const merged = form ?? { ...view().form, ...(controller.state().dialog?.values ?? {}) };
      return controller.invoke(actionId, merged);
    },
  };
}

/** S02 从表列 field → 待保存行补丁：显式白名单，未知列拒绝写入 */
function rowPatch(field: string, value: string): Partial<ElementRow> {
  switch (field) {
    case 'elementType':
      return { elementType: value };
    case 'elementKey':
      return { elementKey: value };
    case 'elementName':
      return { elementName: value };
    case 'parentDefKey':
      return { parentDefKey: value };
    case 'relatedDefKey':
      return { relatedDefKey: value };
    case 'definitionContent':
      return { definitionContent: value };
    case 'enabledStatus':
      return { enabledStatus: value };
    default:
      throw uiPrecondition('从表列不在可编辑范围内', { field });
  }
}

/** 未选定模型的引导文案：逐字等于 element-edit 控制器 requireModel() 的原文，由单测守住不漂移 */
export const ELEMENT_EDIT_MODEL_REQUIRED = '请先选择要维护的本体模型';

/**
 * S02 frmOntologyElementEdit：主从表无分页无对话框；
 * 主表 io:'O' 字段由 state.master 提供，从表七列全部表格内编辑（本地待保存草稿）。
 * 行选中仅界面高亮（控制器无行选中语义），refresh 从 Host 重取当前模型（与校验后 reload 同口径）。
 * 模型上下文由面板层携带（S01 选中行 / hash query）：activate 只登记上下文，取数统一由 refresh 发起，
 * 故一次进入只取数一次（控制器 load() 是 state.modelCode 的唯一写入点，无「只设上下文」入口）。
 */
export function createElementEditAdapter(
  gateway: OntologyClientGatewayPort,
  controller: ElementEditController,
): ScreenAdapter {
  const screen = ONTOLOGY_ELEMENT_EDIT_SCREEN;
  let selectedKey: string | undefined;
  let contextModelCode: string | undefined;
  const view = (): ScreenView => {
    const state = controller.state();
    return {
      rows: state.rows.map((row) => ({ ...row })),
      total: state.rows.length,
      page: 1,
      pageSize: Math.max(state.rows.length, 1),
      permissions: gateway.actor.permissions,
      selectedKey,
      form: {
        modelName: state.master?.modelName ?? '',
        businessDomain: state.master?.businessDomain ?? '',
        businessOwner: state.master?.businessOwner ?? '',
        ...state.form,
      },
      // 未选定模型与「已选定但零元素」都归 empty，靠 guidance 区分呈现
      ...(state.modelCode === undefined
        ? { guidance: { code: 'model-required', message: ELEMENT_EDIT_MODEL_REQUIRED } }
        : {}),
    };
  };
  return {
    screenId: screen.screenId,
    view,
    activate(context: PanelContext): void {
      // 空值不覆盖已登记的上下文；本方法不取数，避免与随后的 refresh 双取数
      const modelCode = context['modelCode'];
      if (modelCode === undefined || modelCode === '') return;
      contextModelCode = modelCode;
    },
    async refresh(): Promise<void> {
      const modelCode = contextModelCode ?? controller.state().modelCode;
      // 未选定模型时不取数也不报错：由 view().guidance 呈现引导态，而非假空态
      if (modelCode !== undefined) await controller.load(modelCode);
    },
    async setPage(): Promise<void> {
      // S02 无分页：本地无操作
    },
    select(key: string): void {
      selectedKey = key;
    },
    setField(field: string, value: string): void {
      controller.setField(field, value);
    },
    setDialogValue(field: string): void {
      throw uiPrecondition('本界面没有对话框', { field });
    },
    closeDialog(): void {
      // S02 无对话框：本地无操作
    },
    async invoke(actionId: string, form?: Readonly<Record<string, string>>): Promise<PanelActionResult> {
      return controller.invoke(actionId, form ?? { ...view().form });
    },
    setCell(rowIndex: number, field: string, value: string): void {
      controller.updateRow(rowIndex, rowPatch(field, value));
    },
    addRow(): void {
      controller.addRow();
    },
    deleteRow(rowIndex: number): void {
      controller.deleteRow(rowIndex);
    },
  };
}

/** S03 对话框字段（dataBinding）：弹出选择 pslModel 选中后渲染层走 setField，需转投对话框值 */
const RELEASE_DIALOG_FIELDS: readonly string[] = ['modelCode', 'releaseVersionNo', 'releaseNote'];

/**
 * S03 frmOntologyReleaseList：表格首列是 releaseVersionNo（行键），
 * 控制器选中键是 releaseCode——在此做显式双向映射，不改控制器语义。
 */
export function createReleaseListAdapter(
  gateway: OntologyClientGatewayPort,
  controller: ReleaseListController,
): ScreenAdapter {
  const screen = ONTOLOGY_RELEASE_LIST_SCREEN;
  const dialogSpec = screen.dialogs[0];
  const view = (): ScreenView => {
    const state = controller.state();
    const selected = state.rows.find((row) => row.releaseCode === state.selectedReleaseCode);
    return {
      rows: state.rows.map((release) => ({
        releaseVersionNo: release.releaseVersionNo,
        modelName: release.modelName,
        releaseTime: release.releaseTime,
        releaseStatus: release.releaseStatus,
        releaseNote: release.releaseNote ?? '',
      })),
      total: state.total,
      page: state.page,
      pageSize: state.pageSize,
      totalPages: state.totalPages,
      permissions: gateway.actor.permissions,
      selectedKey: selected?.releaseVersionNo,
      form: inputFormOf(screen, state.form),
      dialog: dialogViewOf(dialogSpec, state.dialog?.values),
      options: { pslModel: (state.dialog?.candidates ?? []).map((model) => model.modelCode) },
    };
  };
  return {
    screenId: screen.screenId,
    view,
    refresh: () => controller.refresh(),
    setPage: (page, pageSize) => controller.refresh(page, pageSize),
    select(key: string): void {
      const found = controller.state().rows.find((row) => row.releaseVersionNo === key);
      controller.select(found?.releaseCode);
    },
    setField(field: string, value: string): void {
      if (controller.state().dialog !== undefined && RELEASE_DIALOG_FIELDS.includes(field)) {
        controller.setDialogValue(field, value);
        return;
      }
      controller.setField(field, value);
    },
    setDialogValue: (field, value) => controller.setDialogValue(field, value),
    closeDialog: () => controller.closeDialog(),
    async invoke(actionId: string, form?: Readonly<Record<string, string>>): Promise<PanelActionResult> {
      const merged = form ?? { ...view().form, ...(controller.state().dialog?.values ?? {}) };
      return controller.invoke(actionId, merged);
    },
  };
}

/** S04 文本/日期条件绑定白名单（键名与 QueryConditions 一致） */
const QUERY_TEXT_FIELDS: readonly string[] = [
  'modelKeyword',
  'businessDomain',
  'createdFrom',
  'createdTo',
  'releasedFrom',
  'releasedTo',
];

/**
 * S04 frmOntologyQuery：条件写入控制器 conditions，导出格式写入 exportFormat；
 * btnReset 由渲染层对每个输入绑定 setField('')——空串即清空该条件（format 空串保持现值）。
 */
export function createQueryAdapter(
  gateway: OntologyClientGatewayPort,
  controller: QueryController,
): ScreenAdapter {
  const screen = ONTOLOGY_QUERY_SCREEN;
  let selectedKey: string | undefined;
  const view = (): ScreenView => {
    const state = controller.state();
    const conditions = state.conditions;
    return {
      rows: state.rows.map((row) => ({ ...row })),
      total: state.total,
      page: state.page,
      pageSize: state.pageSize,
      totalPages: state.totalPages,
      permissions: gateway.actor.permissions,
      selectedKey,
      form: {
        modelKeyword: conditions.modelKeyword ?? '',
        businessDomain: conditions.businessDomain ?? '',
        currentStatus: conditions.currentStatus?.[0] ?? '',
        latestValidationResult: conditions.latestValidationResult?.[0] ?? '',
        createdFrom: conditions.createdFrom ?? '',
        createdTo: conditions.createdTo ?? '',
        releasedFrom: conditions.releasedFrom ?? '',
        releasedTo: conditions.releasedTo ?? '',
        format: state.exportFormat,
      },
      summary: REP01_SUMMARY_METRICS.map((metric) => ({
        label: metric.label,
        value: String(state.summary[metric.id]),
      })),
      options: { cboExportFormat: ONTOLOGY_QUERY_EXPORT_FORMATS },
    };
  };
  return {
    screenId: screen.screenId,
    view,
    refresh: () => controller.gotoPage(controller.state().page),
    async setPage(page: number, pageSize: number): Promise<void> {
      if (pageSize !== controller.state().pageSize) await controller.setPageSize(pageSize);
      else await controller.gotoPage(page);
    },
    select(key: string): void {
      selectedKey = key;
    },
    setField(field: string, value: string): void {
      if (field === 'format') {
        // btnReset 会给所有输入绑定写空串：导出格式必选，空串保持现值
        if (value !== '') controller.setExportFormat(value);
        return;
      }
      if (field === 'currentStatus' || field === 'latestValidationResult') {
        controller.setCondition(field, value === '' ? undefined : value);
        return;
      }
      if (QUERY_TEXT_FIELDS.includes(field)) {
        controller.setCondition(field as keyof QueryConditions, value);
      }
    },
    setDialogValue(field: string): void {
      throw uiPrecondition('本界面没有对话框', { field });
    },
    closeDialog(): void {
      // S04 无对话框：本地无操作
    },
    async invoke(actionId: string, form?: Readonly<Record<string, string>>): Promise<PanelActionResult> {
      return controller.invoke(actionId, form ?? { ...view().form });
    },
  };
}

/** 一次性构建 S01~S04 四个适配器，顺序与 ONTOLOGY_MENU 叶子一致 */
export function createOntologyScreenAdapters(
  gateway: OntologyClientGatewayPort,
  ui: OntologyUiController,
): readonly ScreenAdapter[] {
  return [
    createModelListAdapter(gateway, ui.modelList),
    createElementEditAdapter(gateway, ui.elementEdit),
    createReleaseListAdapter(gateway, ui.releaseList),
    createQueryAdapter(gateway, ui.query),
  ];
}