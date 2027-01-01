import { describe, expect, it } from 'vitest';
import {
  optionsOf,
  panelDictionaries,
  renderScreen,
  type PanelActionDialog,
  type RenderHandlers,
  type RenderInput,
} from '../src/index.js';
import { collectNodes, fakeComponentKit, nodeText, recordingCreateElement } from '../src/testing.js';
import { LIST_SCREEN, MASTER_SCREEN, QUERY_SCREEN, createFakeAdapter, createFixturePanel } from './fixture.js';

/** 轨迹格式与 fixture 里的假适配器逐字一致，便于两处断言互相比对。 */
function handlers(): RenderHandlers & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    invoke: (actionId) => { calls.push(`invoke:${actionId}`); },
    invokeLocal: (elementId) => { calls.push(`invokeLocal:${elementId}`); },
    select: (key) => { calls.push(`select:${key}`); },
    setField: (field, value) => { calls.push(`setField:${field}=${value}`); },
    setDialogValue: (field, value) => { calls.push(`setDialogValue:${field}=${value}`); },
    setCell: (rowIndex, field, value) => { calls.push(`setCell:${rowIndex}:${field}=${value}`); },
    addRow: () => { calls.push('addRow'); },
    deleteRow: (rowIndex) => { calls.push(`deleteRow:${rowIndex}`); },
    closeDialog: () => { calls.push('closeDialog'); },
    setActionDialogValue: (binding, value) => { calls.push(`setActionDialogValue:${binding}=${value}`); },
    submitActionDialog: () => { calls.push('submitActionDialog'); },
    closeActionDialog: () => { calls.push('closeActionDialog'); },
    uploadFailed: (message) => { calls.push(`uploadFailed:${message}`); },
    refresh: () => { calls.push('refresh'); },
    setPage: (page, pageSize) => { calls.push(`setPage:${page},${pageSize}`); },
    openPopup: (elementId) => { calls.push(`openPopup:${elementId}`); },
    closePopup: () => { calls.push('closePopup'); },
  };
}

function input(overrides: Partial<RenderInput> = {}): RenderInput {
  const panel = createFixturePanel();
  const adapter = createFakeAdapter(LIST_SCREEN.screenId, [{ name: '甲', status: '草稿' }]);
  const dictionary = panelDictionaries('本体建模', 'Ontology')['zh'] ?? {};
  const t = (key: string, params?: Readonly<Record<string, unknown>>): string =>
    (dictionary[key] ?? key).replace(/\{(\w+)\}/g, (_match, name: string) => String(params?.[name] ?? ''));
  return {
    h: recordingCreateElement,
    kit: fakeComponentKit,
    panel,
    spec: LIST_SCREEN,
    view: adapter.view(),
    handlers: handlers(),
    status: 'ready',
    t,
    ...overrides,
  };
}

const byRegion = (tree: unknown, region: string) => collectNodes(tree, (node) => node.props['data-region'] === region);
const byElement = (tree: unknown, elementId: string) => collectNodes(tree, (node) => node.props['data-element-id'] === elementId);

describe('规格驱动渲染器', () => {
  it('LIST_MAINTENANCE 渲染 toolbar/grid/pagination 三区并带每行控件数', () => {
    const tree = renderScreen(input());
    expect(byRegion(tree, 'toolbar')).toHaveLength(1);
    expect(byRegion(tree, 'grid')).toHaveLength(1);
    expect(byRegion(tree, 'pagination')).toHaveLength(1);
    expect(byRegion(tree, 'toolbar')[0]?.props['data-controls-per-row']).toBe(2);
    expect(collectNodes(tree, (node) => node.props['data-edit-via-dialog'] === 'true')).toHaveLength(1);
  });

  it('MASTER_DETAIL_FORM 渲染 master/detailGrid/actions 且不走弹窗', () => {
    const tree = renderScreen(input({ spec: MASTER_SCREEN, view: createFakeAdapter(MASTER_SCREEN.screenId, [{ key: 'k', flag: 'true', num: '1', text: 't', kind: '对象类型' }]).view() }));
    expect(byRegion(tree, 'master')).toHaveLength(1);
    expect(byRegion(tree, 'detailGrid')).toHaveLength(1);
    expect(byRegion(tree, 'actions')).toHaveLength(1);
    expect(byRegion(tree, 'master')[0]?.props['data-controls-per-row']).toBe(3);
    expect(collectNodes(tree, (node) => node.props['data-edit-via-dialog'] === 'false')).toHaveLength(1);
  });

  it('QUERY_LIST 渲染 conditions/grid/pagination', () => {
    const tree = renderScreen(input({ spec: QUERY_SCREEN, view: createFakeAdapter(QUERY_SCREEN.screenId).view() }));
    expect(byRegion(tree, 'conditions')).toHaveLength(1);
    expect(byRegion(tree, 'grid')).toHaveLength(1);
    expect(byRegion(tree, 'pagination')).toHaveLength(1);
  });

  it('强制控件映射：长文本/枚举/布尔/数值/日期/对象引用/只读输出', () => {
    const tree = renderScreen(input());
    const control = (id: string) => byElement(tree, id)[0];
    expect(control('note')?.type).toBe('textarea');
    expect(control('status')?.type).toBe('select');
    expect(control('enabled')?.type).toBe('Checkbox');
    expect(control('count')?.props['type']).toBe('number');
    expect(control('when')?.props['type']).toBe('datetime-local');
    expect(control('ref')?.props['data-popup-select']).toBe('ref');
    expect(control('readonlyOut')?.props['disabled']).toBe(true);
    expect(control('name')?.props['required']).toBe(true);
    expect(control('name')?.props['aria-required']).toBe(true);
    expect(collectNodes(tree, (node) => node.props['data-supplement-ref'] !== undefined)).toHaveLength(0);
  });

  it('枚举候选优先级：state.options > optionValues > optionsRef', () => {
    const adapter = createFakeAdapter(LIST_SCREEN.screenId);
    const view = { ...adapter.view(), options: { status: ['自定义'] } };
    expect(optionsOf({ id: 'status', optionsRef: 'MODEL_STATUSES' }, view)).toEqual(['自定义']);
    expect(optionsOf({ id: 'ref', optionValues: ['甲', '乙'] }, adapter.view())).toEqual(['甲', '乙']);
    expect(optionsOf({ id: 'status', optionsRef: 'MODEL_STATUSES' }, adapter.view())).toEqual(['草稿', '已发布', '已归档']);
    expect(optionsOf({ id: 'plain' }, adapter.view())).toEqual([]);
    const tree = renderScreen(input({ view }));
    expect(collectNodes(tree, (node) => node.type === 'option' && node.props['value'] === '自定义')).toHaveLength(1);
  });

  it('缺权限的行动点按钮禁用并给出中文提示', () => {
    const adapter = createFakeAdapter(LIST_SCREEN.screenId, [{ name: '甲' }]);
    adapter.permissions = [];
    const tree = renderScreen(input({ view: adapter.view() }));
    const add = byElement(tree, 'btnAdd')[0];
    expect(add?.props['disabled']).toBe(true);
    expect(add?.props['aria-disabled']).toBe(true);
    expect(String(add?.props['title'])).toContain('onto.write');
    expect(add?.props['data-behavior-ref']).toBe('B-01');
    const rowButton = collectNodes(tree, (node) => node.props['data-action-id'] === 'actEdit')[0];
    expect(rowButton?.props['disabled']).toBe(true);
  });

  it('本地按钮不挂行动点，点击走本地处理', () => {
    const spy = handlers();
    const tree = renderScreen(input({ handlers: spy }));
    const exit = byElement(tree, 'btnExit')[0];
    expect(exit?.props['data-local']).toBe(true);
    expect(exit?.props['data-action-id']).toBeUndefined();
    (exit?.props['onClick'] as () => void)();
    expect(spy.calls).toEqual(['invokeLocal:btnExit']);
    (byElement(tree, 'btnAdd')[0]?.props['onClick'] as () => void)();
    expect(spy.calls).toEqual(['invokeLocal:btnExit', 'invoke:actAdd']);
  });

  it('表格渲染列头、行、行操作与选中态', () => {
    const adapter = createFakeAdapter(LIST_SCREEN.screenId, [{ name: '甲', status: '草稿' }, { name: '乙', status: '已发布' }]);
    adapter.selectedKey = '乙';
    const spy = handlers();
    const tree = renderScreen(input({ view: adapter.view(), handlers: spy }));
    const rows = collectNodes(tree, (node) => node.type === 'tr' && node.props['data-row-index'] !== undefined);
    expect(rows).toHaveLength(2);
    expect(rows[1]?.props['data-selected']).toBe('true');
    expect(rows[1]?.props['aria-selected']).toBe(true);
    expect(rows[0]?.props['aria-selected']).toBe(false);
    (rows[0]?.props['onClick'] as () => void)();
    expect(spy.calls).toEqual(['select:甲']);
    const rowAction = collectNodes(tree, (node) => node.props['data-action-id'] === 'actEdit')[0];
    (rowAction?.props['onClick'] as () => void)();
    expect(spy.calls).toEqual(['select:甲', 'select:甲', 'invoke:actEdit']);
    expect(collectNodes(tree, (node) => node.type === 'th' && nodeText(node) === '名称')).toHaveLength(1);
  });

  it('表格内编辑列渲染可编辑控件并回写单元格', () => {
    const spy = handlers();
    const adapter = createFakeAdapter(MASTER_SCREEN.screenId, [{ key: 'k', flag: 'true', num: '2', text: '说明', kind: '对象类型' }]);
    const tree = renderScreen(input({ spec: MASTER_SCREEN, view: adapter.view(), handlers: spy }));
    const cells = collectNodes(tree, (node) => node.props['data-row'] === 0);
    expect(cells).toHaveLength(5);
    const key = cells.find((node) => node.props['data-field'] === 'key');
    (key?.props['onChange'] as (event: { target: { value: string } }) => void)({ target: { value: '新编码' } });
    expect(spy.calls).toEqual(['setCell:0:key=新编码']);
    const flag = cells.find((node) => node.props['data-field'] === 'flag');
    expect(flag?.type).toBe('Checkbox');
    (flag?.props['onChange'] as (next: boolean) => void)(false);
    expect(spy.calls).toEqual(['setCell:0:key=新编码', 'setCell:0:flag=false']);
    const kind = cells.find((node) => node.props['data-field'] === 'kind');
    expect(kind?.type).toBe('select');
    const num = cells.find((node) => node.props['data-field'] === 'num');
    (num?.props['onChange'] as (event: { target: { value: string } }) => void)({ target: { value: '9' } });
    const text = cells.find((node) => node.props['data-field'] === 'text');
    expect(text?.type).toBe('textarea');
    (text?.props['onChange'] as (event: { target: { value: string } }) => void)({ target: { value: '新说明' } });
    expect(spy.calls).toContain('setCell:0:num=9');
    expect(spy.calls).toContain('setCell:0:text=新说明');
    const remove = collectNodes(tree, (node) => node.props['data-delete-row'] === 0)[0];
    (remove?.props['onClick'] as () => void)();
    expect(spy.calls).toContain('deleteRow:0');
  });

  it('弹窗按规格渲染元素、提交与取消', () => {
    const adapter = createFakeAdapter(LIST_SCREEN.screenId);
    adapter.dialogOpen = true;
    adapter.dialogValues = { name: '甲' };
    const spy = handlers();
    const tree = renderScreen(input({ view: adapter.view(), handlers: spy }));
    const modal = collectNodes(tree, (node) => node.type === 'Modal')[0];
    expect(modal?.props['open']).toBe(true);
    expect(modal?.props['title']).toBe('编辑名称');
    expect(modal?.props['closeLabel']).toBe('关闭');
    (modal?.props['onClose'] as () => void)();
    expect(spy.calls).toEqual(['closeDialog']);
    const submit = collectNodes(tree, (node) => node.props['data-action-id'] === 'actSave')[0];
    (submit?.props['onClick'] as () => void)();
    expect(spy.calls).toEqual(['closeDialog', 'invoke:actSave']);
    const cancel = byElement(tree, 'btnCancel').at(-1);
    (cancel?.props['onClick'] as () => void)();
    expect(spy.calls).toContain('closeDialog');
    const nameField = collectNodes(tree, (node) => node.props['data-element-id'] === 'name' && node.type === 'Input')[0];
    (nameField?.props['onChange'] as (event: { target: { value: string } }) => void)({ target: { value: '乙' } });
    expect(spy.calls).toContain('setDialogValue:name=乙');
  });

  it('对象引用弹出选择列出候选并回填', () => {
    const spy = handlers();
    const tree = renderScreen(input({ handlers: spy, popupElementId: 'ref' }));
    const popup = collectNodes(tree, (node) => node.props['data-popup-id'] === 'ref')[0];
    expect(popup?.type).toBe('Modal');
    const options = collectNodes(tree, (node) => node.props['data-popup-option'] !== undefined);
    expect(options.map((node) => node.props['data-popup-option'])).toEqual(['甲', '乙']);
    (options[0]?.props['onClick'] as () => void)();
    expect(spy.calls).toEqual(['setField:ref=甲', 'closePopup']);
    (popup?.props['onClose'] as () => void)();
    expect(spy.calls).toContain('closePopup');
    const trigger = collectNodes(tree, (node) => node.props['data-popup-for'] === 'ref')[0];
    (trigger?.props['onClick'] as () => void)();
    expect(spy.calls).toContain('openPopup:ref');
  });

  it('候选为空或元素不存在时弹出层安全回落', () => {
    const adapter = createFakeAdapter(LIST_SCREEN.screenId);
    const view = { ...adapter.view(), options: { ref: [] } };
    const tree = renderScreen(input({ view, popupElementId: 'ref' }));
    expect(nodeText(collectNodes(tree, (node) => node.props['data-popup-id'] === 'ref')[0])).toContain('暂无数据');
    expect(renderScreen(input({ popupElementId: '不存在' }))).toBeDefined();
  });

  it('分页按钮边界禁用并回写页码与每页条数', () => {
    const adapter = createFakeAdapter(LIST_SCREEN.screenId, [{ name: '甲' }]);
    adapter.total = 7;
    adapter.page = 1;
    adapter.pageSize = 2;
    const spy = handlers();
    const tree = renderScreen(input({ view: adapter.view(), handlers: spy }));
    const prev = collectNodes(tree, (node) => node.props['data-action'] === 'prev')[0];
    const next = collectNodes(tree, (node) => node.props['data-action'] === 'next')[0];
    expect(prev?.props['disabled']).toBe(true);
    expect(next?.props['disabled']).toBe(false);
    (next?.props['onClick'] as () => void)();
    expect(spy.calls).toEqual(['setPage:2,2']);
    const size = collectNodes(tree, (node) => node.props['data-action'] === 'page-size')[0];
    (size?.props['onChange'] as (event: { target: { value: string } }) => void)({ target: { value: '5' } });
    expect(spy.calls).toContain('setPage:1,5');
    expect(nodeText(collectNodes(tree, (node) => node.props['data-total'] === 7)[0])).toContain('7');
    adapter.page = 4;
    const last = renderScreen(input({ view: adapter.view(), handlers: spy }));
    expect(collectNodes(last, (node) => node.props['data-action'] === 'next')[0]?.props['disabled']).toBe(true);
  });

  it('无分页规格的屏幕不渲染分页区', () => {
    const tree = renderScreen(input({ spec: MASTER_SCREEN, view: createFakeAdapter(MASTER_SCREEN.screenId).view() }));
    expect(byRegion(tree, 'pagination')).toHaveLength(0);
  });

  it('汇总按过滤后全量口径渲染', () => {
    const tree = renderScreen(input());
    const summary = byRegion(tree, 'summary')[0];
    expect(summary?.props['data-scope']).toBe('FILTERED_ALL');
    expect(collectNodes(tree, (node) => node.type === 'Pill')).toHaveLength(1);
    expect(nodeText(collectNodes(tree, (node) => node.type === 'Pill')[0])).toBe('总数：1');
  });

  it('四态壳：加载/错误/空/就绪与行动点消息', () => {
    const loading = renderScreen(input({ status: 'loading' }));
    expect(collectNodes(loading, (node) => node.props['data-status'] === 'loading')).toHaveLength(1);
    expect(collectNodes(loading, (node) => node.type === 'StateDot')[0]?.props['state']).toBe('ongoing');
    const failing = renderScreen(input({ status: 'error', error: '网关不可用' }));
    const notice = collectNodes(failing, (node) => node.type === 'FailureNotice')[0];
    expect(notice?.props['message']).toBe('网关不可用');
    expect(notice?.props['role']).toBe('alert');
    const spy = handlers();
    const retrying = renderScreen(input({ status: 'error', handlers: spy }));
    (collectNodes(retrying, (node) => node.type === 'FailureNotice')[0]?.props['onRetry'] as () => void)();
    expect(spy.calls).toEqual(['refresh']);
    const empty = renderScreen(input({ status: 'empty' }));
    expect(collectNodes(empty, (node) => node.props['data-status'] === 'empty')).toHaveLength(1);
    const failed = renderScreen(input({ message: '名称不能为空', messageOk: false }));
    expect(collectNodes(failed, (node) => node.props['data-result'] === 'failed')).toHaveLength(1);
    const ok = renderScreen(input({ message: '已保存' }));
    expect(collectNodes(ok, (node) => node.props['data-result'] === 'ok')).toHaveLength(1);
    expect(collectNodes(renderScreen(input()), (node) => node.props['data-message'] === 'true')).toHaveLength(0);
  });

  it('字段变更回写表单绑定名', () => {
    const spy = handlers();
    const tree = renderScreen(input({ handlers: spy }));
    const name = byElement(tree, 'name').find((node) => node.type === 'Input');
    (name?.props['onChange'] as (event: { target: { value: string } }) => void)({ target: { value: '新名称' } });
    expect(spy.calls).toEqual(['setField:name=新名称']);
    const note = byElement(tree, 'note')[0];
    (note?.props['onChange'] as (event: { target: { value: string } }) => void)({ target: { value: '长文本' } });
    expect(spy.calls).toContain('setField:note=长文本');
    const status = byElement(tree, 'status')[0];
    (status?.props['onChange'] as (event: { target: { value: string } }) => void)({ target: { value: '已发布' } });
    expect(spy.calls).toContain('setField:status=已发布');
    const enabled = byElement(tree, 'enabled')[0];
    (enabled?.props['onChange'] as (next: boolean) => void)(true);
    expect(spy.calls).toContain('setField:enabled=true');
  });

  it('无表格规格的屏幕不渲染表格', () => {
    const spec = { ...QUERY_SCREEN, grids: [] };
    const tree = renderScreen(input({ spec, view: createFakeAdapter(QUERY_SCREEN.screenId).view() }));
    expect(collectNodes(tree, (node) => node.type === 'table')).toHaveLength(0);
  });
});

const ACTION_DIALOG: PanelActionDialog = {
  screenId: LIST_SCREEN.screenId,
  actionId: 'actSave',
  title: '发布本体模型',
  fields: [
    { binding: 'releaseVersionNo', label: '发布版本号', kind: 'text', required: true, sourceRef: 'FUNC-03' },
    { binding: 'releaseNote', label: '发布说明', kind: 'textarea', required: false, sourceRef: 'FUNC-03' },
    { binding: 'yamlText', label: '本体定义 YAML', kind: 'upload', required: true, accept: '.yaml,.yml', sourceRef: 'FUNC-05' },
  ],
  submitLabel: '确认发布',
  cancelLabel: '取消',
};

describe('空态语义与未选定上下文引导态', () => {
  it('有 guidance 时状态仍是 empty，但带引导标记与原文', () => {
    const adapter = createFakeAdapter(MASTER_SCREEN.screenId);
    adapter.guidance = { code: 'model-required', message: '请先选择要维护的本体模型' };
    const tree = renderScreen(input({ spec: MASTER_SCREEN, view: adapter.view(), status: 'empty' }));
    const banner = collectNodes(tree, (node) => node.props['data-status'] === 'empty')[0];
    expect(banner?.props['data-guidance']).toBe('model-required');
    expect(banner?.props['role']).toBe('status');
    expect(nodeText(banner)).toContain('请先选择要维护的本体模型');
    expect(nodeText(banner)).toContain('请先在上一屏选中一行');
    expect(nodeText(banner)).not.toContain('暂无数据');
  });

  it('已取数但零行时是纯空态，不带引导标记', () => {
    const tree = renderScreen(input({ spec: MASTER_SCREEN, view: createFakeAdapter(MASTER_SCREEN.screenId).view(), status: 'empty' }));
    const banner = collectNodes(tree, (node) => node.props['data-status'] === 'empty')[0];
    expect(banner?.props['data-guidance']).toBeUndefined();
    expect(nodeText(banner)).toContain('暂无数据');
  });

  it('加载态与错误态不受 guidance 影响', () => {
    const adapter = createFakeAdapter(MASTER_SCREEN.screenId);
    adapter.guidance = { code: 'model-required', message: '请先选择要维护的本体模型' };
    const loading = renderScreen(input({ spec: MASTER_SCREEN, view: adapter.view(), status: 'loading' }));
    expect(collectNodes(loading, (node) => node.props['data-guidance'] !== undefined)).toHaveLength(0);
    const failed = renderScreen(input({ spec: MASTER_SCREEN, view: adapter.view(), status: 'error', error: '网关不可用' }));
    expect(collectNodes(failed, (node) => node.props['data-guidance'] !== undefined)).toHaveLength(0);
    expect(collectNodes(failed, (node) => node.type === 'FailureNotice')[0]?.props['message']).toBe('网关不可用');
  });
});

describe('面板层参数弹窗渲染', () => {
  it('与规格弹窗区分标记，三类控件各按强制映射渲染', () => {
    const tree = renderScreen(input({ actionDialog: { dialog: ACTION_DIALOG, values: { releaseVersionNo: 'v1.0.0' } } }));
    const modal = collectNodes(tree, (node) => node.props['data-action-dialog-for'] === 'actSave')[0];
    expect(modal?.type).toBe('Modal');
    expect(modal?.props['data-panel-layer']).toBe('true');
    expect(modal?.props['data-source-ref']).toBe('FUNC-03,FUNC-05');
    expect(modal?.props['data-dialog-id']).toBeUndefined();
    const version = collectNodes(tree, (node) => node.props['id'] === 'actSave-releaseVersionNo')[0];
    expect(version?.type).toBe('Input');
    expect(version?.props['value']).toBe('v1.0.0');
    expect(version?.props['required']).toBe(true);
    expect(version?.props['aria-required']).toBe(true);
    const note = collectNodes(tree, (node) => node.props['id'] === 'actSave-releaseNote')[0];
    expect(note?.type).toBe('textarea');
    expect(note?.props['required']).toBeUndefined();
    const upload = collectNodes(tree, (node) => node.props['data-upload-for'] === 'actSave:yamlText')[0];
    expect(upload?.type).toBe('input');
    expect(upload?.props['accept']).toBe('.yaml,.yml');
    expect(collectNodes(tree, (node) => node.props['data-source-ref'] === 'FUNC-03').length).toBeGreaterThan(0);
  });

  it('输入、提交、取消与上传失败都经 handlers 透传', () => {
    const trace = handlers();
    const tree = renderScreen(input({ handlers: trace, actionDialog: { dialog: ACTION_DIALOG, values: {} } }));
    const change = (id: string, value: string): void => {
      const node = collectNodes(tree, (node) => node.props['id'] === id)[0];
      (node?.props['onChange'] as (event: { target: { value: string } }) => void)({ target: { value } });
    };
    change('actSave-releaseVersionNo', 'v2.0.0');
    change('actSave-releaseNote', '第二次发布');
    expect(trace.calls).toContain('setActionDialogValue:releaseVersionNo=v2.0.0');
    expect(trace.calls).toContain('setActionDialogValue:releaseNote=第二次发布');
    (collectNodes(tree, (node) => node.props['data-action-dialog-submit'] === 'true')[0]?.props['onClick'] as () => void)();
    (collectNodes(tree, (node) => node.props['data-action-dialog-cancel'] === 'true')[0]?.props['onClick'] as () => void)();
    (collectNodes(tree, (node) => node.props['data-action-dialog-for'] === 'actSave')[0]?.props['onClose'] as () => void)();
    expect(trace.calls).toContain('submitActionDialog');
    expect(trace.calls.filter((call) => call === 'closeActionDialog')).toHaveLength(2);
    expect(trace.calls).not.toContain('invoke:actSave');
  });

  it('未打开弹窗时不渲染任何面板层覆盖层', () => {
    const tree = renderScreen(input());
    expect(collectNodes(tree, (node) => node.props['data-panel-layer'] !== undefined)).toHaveLength(0);
  });

  it('上传控件：空 files 不写值不报错，读取失败按拒绝值类型透传原文', async () => {
    const trace = handlers();
    const tree = renderScreen(input({ handlers: trace, actionDialog: { dialog: ACTION_DIALOG, values: {} } }));
    const upload = collectNodes(tree, (node) => node.props['data-upload-for'] === 'actSave:yamlText')[0];
    const onChange = upload?.props['onChange'] as (event: { target: { files?: readonly { text(): Promise<string> }[] | null } }) => void;
    const flush = async (): Promise<void> => { await Promise.resolve(); await Promise.resolve(); };

    // 取消文件选择时浏览器给空列表/null，缺 files 键也不能抛错
    onChange({ target: { files: [] } });
    onChange({ target: { files: null } });
    onChange({ target: {} });
    await flush();
    expect(trace.calls).toEqual([]);

    onChange({ target: { files: [{ text: async () => 'elements: []' }] } });
    await flush();
    expect(trace.calls).toEqual(['setActionDialogValue:yamlText=elements: []']);

    onChange({ target: { files: [{ text: () => Promise.reject(new Error('文件过大')) }] } });
    await flush();
    expect(trace.calls.at(-1)).toBe('uploadFailed:读取上传文件失败：文件过大');

    // 拒绝值不是 Error 时按 String 兜底，仍走既有 uploadFailed 通道
    onChange({ target: { files: [{ text: () => Promise.reject('磁盘已满') }] } });
    await flush();
    expect(trace.calls.at(-1)).toBe('uploadFailed:读取上传文件失败：磁盘已满');
  });
});
