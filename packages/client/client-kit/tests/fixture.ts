import type { ClientScreenSpec } from '@ontology-harness/contracts';
import {
  panelDictionaries,
  serializePanelContext,
  type PanelContext,
  type PanelSpec,
  type ScreenAdapter,
  type ScreenGuidance,
  type ScreenView,
} from '../src/index.js';

/** 合成规格：覆盖三种 screenType 与全部控件类型，不复制任何业务 yaml 内容。 */
export const LIST_SCREEN: ClientScreenSpec = {
  screenId: 'frmFixtureList',
  name: '列表维护',
  screenType: 'LIST_MAINTENANCE',
  prototypeRef: 'S01',
  layout: 'toolbar/grid/pagination',
  layoutSourceRef: 'fixture',
  elements: [
    { id: 'btnAdd', type: 'BUTTON', label: '新增' },
    { id: 'btnCancel', type: 'BUTTON', label: '取消' },
    { id: 'btnExit', type: 'BUTTON', label: '退出' },
    { id: 'name', type: 'TEXTBOX', label: '名称', io: 'I_O', required: true, dataBinding: 'name' },
    { id: 'status', type: 'COMBO', label: '状态', io: 'I_O', optionsRef: 'MODEL_STATUSES' },
    { id: 'note', type: 'TEXTAREA', label: '备注', io: 'I_O' },
    { id: 'enabled', type: 'CHECKBOX', label: '启用', io: 'I_O' },
    { id: 'count', type: 'NUMBER', label: '数量', io: 'I_O' },
    { id: 'when', type: 'DATEPICKER', label: '时间', io: 'I_O' },
    { id: 'ref', type: 'POPUP_SELECT', label: '引用', io: 'I_O', optionValues: ['甲', '乙'] },
    { id: 'readonlyOut', type: 'TEXTBOX', label: '只读输出', io: 'O' },
  ],
  grids: [
    {
      elementId: 'gridList',
      columns: [
        { field: 'name', label: '名称' },
        { field: 'status', label: '状态', controlType: 'COMBO', optionsRef: 'MODEL_STATUSES' },
      ],
      rowActionIds: ['actEdit'],
      inlineEditable: false,
    },
  ],
  dialogs: [
    {
      dialogId: 'dlgEdit',
      title: '编辑名称',
      elementIds: ['name', 'status'],
      controlsPerRow: 2,
      openedByActionId: 'actAdd',
      submitActionId: 'actSave',
      cancelElementId: 'btnCancel',
    },
  ],
  pagination: { enabled: true, defaultPageSize: 2, pageSizeOptions: [2, 5], maxPageSize: 50 },
  summary: { metrics: [{ id: 'total', label: '总数', sourceRef: 'fixture' }], scope: 'FILTERED_ALL' },
  actions: [
    { actionId: 'actAdd', name: '新增', actionType: 'BUTTON', behaviorRef: 'B-01', permissionRef: ['onto.write'] },
    { actionId: 'actEdit', name: '编辑', actionType: 'BUTTON', behaviorRef: 'B-02', permissionRef: ['onto.write'] },
    { actionId: 'actSave', name: '保存', actionType: 'BUTTON', behaviorRef: 'B-03', permissionRef: ['onto.write'] },
  ],
};

export const MASTER_SCREEN: ClientScreenSpec = {
  screenId: 'frmFixtureMaster',
  name: '主从表',
  screenType: 'MASTER_DETAIL_FORM',
  prototypeRef: 'S02',
  layout: 'master/detailGrid/actions',
  layoutSourceRef: 'fixture',
  elements: [
    { id: 'masterName', type: 'TEXTBOX', label: '主表名称', io: 'I_O' },
    { id: 'btnSave', type: 'BUTTON', label: '保存' },
    { id: 'btnAddRow', type: 'BUTTON', label: '增加行' },
    { id: 'btnExit', type: 'BUTTON', label: '退出' },
  ],
  grids: [
    {
      elementId: 'gridDetail',
      columns: [
        { field: 'key', label: '编码', editable: true, required: true },
        { field: 'flag', label: '启用', controlType: 'CHECKBOX', editable: true },
        { field: 'num', label: '数量', controlType: 'NUMBER', editable: true },
        { field: 'text', label: '说明', controlType: 'TEXTAREA', editable: true },
        { field: 'kind', label: '类别', controlType: 'COMBO', editable: true, optionValues: ['对象类型', '属性类型'] },
      ],
      rowActionIds: [],
      inlineEditable: true,
      deleteRowLabel: '删除行',
    },
  ],
  dialogs: [],
  actions: [
    { actionId: 'actSave', name: '保存', actionType: 'BUTTON', behaviorRef: 'B-04', permissionRef: [] },
  ],
};

export const QUERY_SCREEN: ClientScreenSpec = {
  screenId: 'frmFixtureQuery',
  name: '查询列表',
  screenType: 'QUERY_LIST',
  prototypeRef: 'S04',
  layout: 'conditions/grid/pagination',
  layoutSourceRef: 'fixture',
  elements: [
    { id: 'keyword', type: 'TEXTBOX', label: '关键字', io: 'I' },
    { id: 'btnQuery', type: 'BUTTON', label: '查询' },
    { id: 'btnReset', type: 'BUTTON', label: '重置' },
    { id: 'btnExit', type: 'BUTTON', label: '退出' },
  ],
  grids: [
    { elementId: 'gridQuery', columns: [{ field: 'name', label: '名称' }], rowActionIds: [], inlineEditable: false },
  ],
  dialogs: [],
  pagination: { enabled: true, defaultPageSize: 5, pageSizeOptions: [5, 10], maxPageSize: 100 },
  actions: [
    { actionId: 'actQuery', name: '查询', actionType: 'BUTTON', behaviorRef: 'B-05', permissionRef: ['onto.read'] },
  ],
};

export interface FakeAdapter extends ScreenAdapter {
  readonly calls: string[];
  rows: Readonly<Record<string, unknown>>[];
  form: Record<string, string>;
  dialogValues: Record<string, string>;
  dialogOpen: boolean;
  selectedKey: string | undefined;
  message: string | undefined;
  total: number;
  page: number;
  pageSize: number;
  refreshError: Error | undefined;
  invokeOk: boolean;
  invokeMessage: string;
  permissions: string[];
  /** 每次 activate 收到的面板上下文，按调用顺序留存 */
  activated: PanelContext[];
  guidance: ScreenGuidance | undefined;
  lastInvokeForm: Readonly<Record<string, string>> | undefined;
}

export function createFakeAdapter(screenId: string, rows: Readonly<Record<string, unknown>>[] = []): FakeAdapter {
  const calls: string[] = [];
  const adapter: FakeAdapter = {
    screenId,
    calls,
    rows,
    form: {},
    dialogValues: {},
    dialogOpen: false,
    selectedKey: undefined,
    message: undefined,
    total: rows.length,
    page: 1,
    pageSize: 2,
    refreshError: undefined,
    invokeOk: true,
    invokeMessage: '操作成功',
    permissions: ['onto.write', 'onto.read'],
    activated: [],
    guidance: undefined,
    lastInvokeForm: undefined,
    view(): ScreenView {
      return {
        rows: adapter.rows,
        total: adapter.total,
        page: adapter.page,
        pageSize: adapter.pageSize,
        permissions: adapter.permissions,
        form: adapter.form,
        ...(adapter.selectedKey === undefined ? {} : { selectedKey: adapter.selectedKey }),
        ...(adapter.dialogOpen
          ? {
              dialog: {
                title: '编辑名称',
                elementIds: ['name', 'status'],
                values: adapter.dialogValues,
                submitActionId: 'actSave',
                cancelElementId: 'btnCancel',
              },
            }
          : {}),
        ...(adapter.guidance === undefined ? {} : { guidance: adapter.guidance }),
        ...(adapter.message === undefined ? {} : { message: adapter.message }),
        summary: [{ label: '总数', value: String(adapter.total) }],
      };
    },
    async activate(context) {
      calls.push(`activate:${serializePanelContext(context)}`);
      adapter.activated.push(context);
    },
    async refresh() {
      calls.push('refresh');
      if (adapter.refreshError !== undefined) throw adapter.refreshError;
    },
    async setPage(page, pageSize) {
      calls.push(`setPage:${page}:${pageSize}`);
      adapter.page = page;
      adapter.pageSize = pageSize;
    },
    select(key) {
      calls.push(`select:${key}`);
      adapter.selectedKey = key;
    },
    setField(field, value) {
      calls.push(`setField:${field}=${value}`);
      adapter.form[field] = value;
    },
    setDialogValue(field, value) {
      calls.push(`setDialogValue:${field}=${value}`);
      adapter.dialogValues[field] = value;
    },
    closeDialog() {
      calls.push('closeDialog');
      adapter.dialogOpen = false;
    },
    async invoke(actionId, form) {
      calls.push(`invoke:${actionId}`);
      adapter.lastInvokeForm = form;
      if (actionId === 'actAdd') adapter.dialogOpen = true;
      return { actionId, ok: adapter.invokeOk, message: adapter.invokeMessage };
    },
    setCell(rowIndex, field, value) {
      calls.push(`setCell:${rowIndex}:${field}=${value}`);
    },
    addRow() {
      calls.push('addRow');
    },
    deleteRow(rowIndex) {
      calls.push(`deleteRow:${rowIndex}`);
    },
  };
  return adapter;
}

export function createFixturePanel(overrides: Partial<PanelSpec> = {}): PanelSpec {
  const screens = [LIST_SCREEN, MASTER_SCREEN, QUERY_SCREEN];
  return {
    panelId: 'fixture',
    order: 30,
    namespace: 'ontology',
    localeNamespace: 'fixture.ui',
    dictionaries: panelDictionaries('本体建模', 'Ontology'),
    labelKey: 'panel.label',
    accessEndpoint: 'ontology/listModels',
    hashPrefix: '/fixture',
    menu: {
      menuId: 'menu-fixture',
      name: '本体建模',
      children: screens.map((screen, index) => ({
        menuId: `menu-fixture-${index}`,
        name: screen.name,
        screenRef: screen.screenId,
      })),
    },
    screens,
    adapters: screens.map((screen) => createFakeAdapter(screen.screenId, screen.screenId === 'frmFixtureList' ? [{ name: '甲', status: '草稿' }] : [])),
    actionIdOfElement(screenId, elementId) {
      const table: Record<string, Record<string, string>> = {
        frmFixtureList: { btnAdd: 'actAdd' },
        frmFixtureMaster: { btnSave: 'actSave' },
        frmFixtureQuery: { btnQuery: 'actQuery' },
      };
      return table[screenId]?.[elementId];
    },
    isLocalElement(screenId, elementId) {
      const locals: Record<string, readonly string[]> = {
        frmFixtureList: ['btnCancel', 'btnExit'],
        frmFixtureMaster: ['btnAddRow', 'btnExit'],
        frmFixtureQuery: ['btnReset', 'btnExit'],
      };
      return locals[screenId]?.includes(elementId) ?? false;
    },
    actionInputs: () => [],
    icon: 'FixtureIcon',
    ...overrides,
  };
}