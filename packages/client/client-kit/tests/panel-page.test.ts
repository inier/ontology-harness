import { describe, expect, it } from 'vitest';
import {
  createPanelPage,
  createPanelStore,
  type PanelActionDialog,
  type PanelActionResult,
  type PanelSpec,
  type PanelStore,
} from '../src/index.js';
import { collectNodes, createFakeClientRuntime, createTestReact, fakeComponentKit, nodeText, type RecordedNode } from '../src/testing.js';
import { createFakeAdapter, createFixturePanel, type FakeAdapter } from './fixture.js';

function setup(overrides: { adapters?: FakeAdapter[]; hash?: string; panel?: Partial<PanelSpec> } = {}) {
  const panel = createFixturePanel({
    ...(overrides.panel ?? {}),
    ...(overrides.adapters === undefined ? {} : { adapters: overrides.adapters }),
  });
  const store: PanelStore = createPanelStore(panel);
  const runtime = createFakeClientRuntime({ 'ontology/listModels': true });
  runtime.ctx.locale.register(panel.localeNamespace, panel.dictionaries);
  const written: string[] = [];
  const hashHost = {
    location: { hash: overrides.hash ?? '' },
    history: {
      replaceState(_data: unknown, _unused: string, url?: string | null) {
        written.push(String(url));
      },
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const { react, mount } = createTestReact();
  const page = createPanelPage({ react, kit: fakeComponentKit, contribution: {}, panel, ctx: runtime.ctx, store, hashHost });
  const renderer = mount(page);
  const adapters = panel.adapters as FakeAdapter[];
  const click = (predicate: (node: RecordedNode) => boolean): void => {
    const node = collectNodes(renderer.tree(), predicate)[0];
    if (node === undefined) throw new Error('未找到要点击的节点');
    (node.props['onClick'] as () => void)();
  };
  return { panel, store, runtime, renderer, adapters, written, click, hashHost };
}

const menuButton = (screenRef: string) => (node: RecordedNode) => node.props['data-screen-ref'] === screenRef;
const elementButton = (elementId: string) => (node: RecordedNode) => node.props['data-element-id'] === elementId && node.type === 'Button';

describe('一级入口整页组件', () => {
  it('首屏加载后就绪，二级导航选中态落在首个叶子', async () => {
    const { renderer, adapters, click } = setup();
    await renderer.settle();
    expect(adapters[0]?.calls).toContain('refresh');
    const leaves = collectNodes(renderer.tree(), (node) => node.props['data-menu-id'] !== undefined);
    expect(leaves).toHaveLength(3);
    expect(leaves[0]?.props['aria-current']).toBe('page');
    expect(leaves[1]?.props['aria-current']).toBeUndefined();
    expect(collectNodes(renderer.tree(), (node) => node.props['data-screen-id'] === 'frmFixtureList')).toHaveLength(1);
    expect(collectNodes(renderer.tree(), (node) => node.props['data-status'] === 'loading')).toHaveLength(0);
    click(menuButton('frmFixtureQuery'));
    await renderer.settle();
    expect(adapters[2]?.calls).toContain('refresh');
    expect(collectNodes(renderer.tree(), (node) => node.props['data-screen-id'] === 'frmFixtureQuery')).toHaveLength(1);
    renderer.unmount();
  });

  it('切换二级屏写入插件自有 hash', async () => {
    const { renderer, written, click } = setup();
    await renderer.settle();
    click(menuButton('frmFixtureMaster'));
    await renderer.settle();
    expect(written).toEqual(['#/fixture/frmFixtureMaster']);
    renderer.unmount();
  });

  it('行动点成功与失败都以 Host 原文消息呈现', async () => {
    const first = setup();
    await first.renderer.settle();
    first.click(elementButton('btnAdd'));
    await first.renderer.settle();
    expect(first.adapters[0]?.calls).toContain('invoke:actAdd');
    expect(nodeText(collectNodes(first.renderer.tree(), (node) => node.props['data-result'] === 'ok')[0])).toBe('操作成功');
    expect(collectNodes(first.renderer.tree(), (node) => node.type === 'Modal')).toHaveLength(1);
    first.renderer.unmount();

    const second = setup();
    const adapter = second.adapters[0];
    if (adapter !== undefined) {
      adapter.invokeOk = false;
      adapter.invokeMessage = '名称不能为空';
    }
    await second.renderer.settle();
    second.click(elementButton('btnAdd'));
    await second.renderer.settle();
    const failed = collectNodes(second.renderer.tree(), (node) => node.props['data-result'] === 'failed')[0];
    expect(nodeText(failed)).toBe('名称不能为空');
    second.renderer.unmount();
  });

  it('加载失败显示错误态并可重试', async () => {
    const { renderer, adapters, click } = setup();
    const adapter = adapters[0];
    if (adapter !== undefined) adapter.refreshError = new Error('网关不可用');
    await renderer.settle();
    const notice = collectNodes(renderer.tree(), (node) => node.type === 'FailureNotice')[0];
    expect(notice?.props['message']).toBe('网关不可用');
    if (adapter !== undefined) adapter.refreshError = undefined;
    (notice?.props['onRetry'] as () => void)();
    await renderer.settle();
    expect(collectNodes(renderer.tree(), (node) => node.type === 'FailureNotice')).toHaveLength(0);
    expect(adapter?.calls.filter((call) => call === 'refresh').length).toBe(2);
    renderer.unmount();
  });

  it('行动点抛异常时进入错误态而不是静默', async () => {
    const { renderer, adapters } = setup();
    await renderer.settle();
    const adapter = adapters[0];
    if (adapter !== undefined) {
      adapter.invoke = async () => {
        throw new Error('权限不足');
      };
    }
    const node = collectNodes(renderer.tree(), elementButton('btnAdd'))[0];
    (node?.props['onClick'] as () => void)();
    await renderer.settle();
    expect(collectNodes(renderer.tree(), (node) => node.type === 'FailureNotice')[0]?.props['message']).toBe('权限不足');
    renderer.unmount();
  });

  it('本地按钮：退出回会话页、取消关弹窗、增加行、重置清空条件', async () => {
    const { renderer, runtime, adapters, click } = setup();
    await renderer.settle();
    click(elementButton('btnExit'));
    expect(runtime.selected).toEqual([null]);
    click(elementButton('btnAdd'));
    await renderer.settle();
    click(elementButton('btnCancel'));
    expect(adapters[0]?.calls).toContain('closeDialog');
    renderer.unmount();

    const master = setup({ hash: '#/fixture/frmFixtureMaster' });
    master.store.select('frmFixtureMaster');
    await master.renderer.settle();
    master.click(elementButton('btnAddRow'));
    expect(master.adapters[1]?.calls).toContain('addRow');
    master.renderer.unmount();

    const query = setup();
    query.store.select('frmFixtureQuery');
    await query.renderer.settle();
    const adapter = query.adapters[2];
    adapter?.setField('keyword', '旧值');
    query.click(elementButton('btnReset'));
    expect(adapter?.calls).toContain('setField:keyword=');
    query.renderer.unmount();
  });

  it('对象引用弹出选择回填后关闭', async () => {
    const { renderer, adapters, click } = setup();
    await renderer.settle();
    const trigger = collectNodes(renderer.tree(), (node) => node.props['data-popup-for'] === 'ref')[0];
    (trigger?.props['onClick'] as () => void)();
    await renderer.settle();
    expect(collectNodes(renderer.tree(), (node) => node.props['data-popup-id'] === 'ref')).toHaveLength(1);
    click((node) => node.props['data-popup-option'] === '甲');
    await renderer.settle();
    expect(adapters[0]?.calls).toContain('setField:ref=甲');
    expect(collectNodes(renderer.tree(), (node) => node.props['data-popup-id'] === 'ref')).toHaveLength(0);
    renderer.unmount();
  });

  it('分页与表格内编辑经适配器回写', async () => {
    const { renderer, adapters, click } = setup();
    await renderer.settle();
    const adapter = adapters[0];
    if (adapter !== undefined) adapter.total = 9;
    renderer.rerender();
    click((node) => node.props['data-action'] === 'next');
    await renderer.settle();
    expect(adapter?.calls).toContain('setPage:2:2');
    renderer.unmount();

    const master = setup();
    master.store.select('frmFixtureMaster');
    const detail = master.adapters[1];
    if (detail !== undefined) detail.rows = [{ key: 'k', flag: 'true', num: '1', text: 't', kind: '对象类型' }];
    await master.renderer.settle();
    const cell = collectNodes(master.renderer.tree(), (node) => node.props['data-row'] === 0 && node.props['data-field'] === 'key')[0];
    (cell?.props['onChange'] as (event: { target: { value: string } }) => void)({ target: { value: '新' } });
    expect(detail?.calls).toContain('setCell:0:key=新');
    master.renderer.unmount();
  });

  it('空结果集呈现空态', async () => {
    const { renderer, store } = setup();
    store.select('frmFixtureQuery');
    await renderer.settle();
    expect(collectNodes(renderer.tree(), (node) => node.props['data-status'] === 'empty')).toHaveLength(1);
    renderer.unmount();
  });

  it('屏幕未接线时给出明确错误而不是空白页', async () => {
    const { renderer } = setup({ adapters: [] });
    await renderer.settle();
    expect(String(collectNodes(renderer.tree(), (node) => node.type === 'FailureNotice')[0]?.props['message'])).toContain('未接线');
    renderer.unmount();
  });

  it('行选择与行操作经适配器透传', async () => {
    const { renderer, adapters } = setup();
    await renderer.settle();
    const row = collectNodes(renderer.tree(), (node) => node.type === 'tr' && node.props['data-row-index'] === 0)[0];
    (row?.props['onClick'] as () => void)();
    expect(adapters[0]?.calls).toContain('select:甲');
    const rowAction = collectNodes(renderer.tree(), (node) => node.props['data-action-id'] === 'actEdit')[0];
    (rowAction?.props['onClick'] as () => void)();
    await renderer.settle();
    expect(adapters[0]?.calls).toContain('invoke:actEdit');
    renderer.unmount();
  });

  it('删除行走适配器 deleteRow', async () => {
    const { renderer, store, adapters } = setup();
    store.select('frmFixtureMaster');
    const detail = adapters[1];
    if (detail !== undefined) detail.rows = [{ key: 'k', flag: 'true', num: '1', text: 't', kind: '对象类型' }];
    await renderer.settle();
    const remove = collectNodes(renderer.tree(), (node) => node.props['data-delete-row'] === 0)[0];
    (remove?.props['onClick'] as () => void)();
    expect(detail?.calls).toContain('deleteRow:0');
    renderer.unmount();
  });

  it('适配器缺表格能力时本地增加行与单元格编辑安全无操作', async () => {
    const adapter = createFakeAdapter('frmFixtureMaster');
    delete adapter.setCell;
    delete adapter.addRow;
    delete adapter.deleteRow;
    const { renderer, store } = setup({ adapters: [createFakeAdapter('frmFixtureList'), adapter, createFakeAdapter('frmFixtureQuery')] });
    store.select('frmFixtureMaster');
    await renderer.settle();
    const node = collectNodes(renderer.tree(), elementButton('btnAddRow'))[0];
    expect(() => (node?.props['onClick'] as () => void)()).not.toThrow();
    renderer.unmount();
  });
});

/** 面板层参数弹窗夹具：只覆盖既有行动点 actEdit，不新增行动点、不进屏幕规格 dialogs。 */
const ACTION_DIALOG: PanelActionDialog = {
  screenId: 'frmFixtureList',
  actionId: 'actEdit',
  title: '发布本体模型',
  fields: [
    { binding: 'releaseVersionNo', label: '发布版本号', kind: 'text', required: true, sourceRef: 'FUNC-03' },
    { binding: 'releaseNote', label: '发布说明', kind: 'textarea', required: false, sourceRef: 'FUNC-03' },
    { binding: 'yamlText', label: '本体定义 YAML', kind: 'upload', required: true, accept: '.yaml,.yml', sourceRef: 'FUNC-05' },
  ],
  submitLabel: '确认发布',
  cancelLabel: '取消',
};

const DIALOG_PANEL: Partial<PanelSpec> = {
  actionDialogs: [ACTION_DIALOG],
  actionInputs: (screenId, actionId) =>
    screenId === 'frmFixtureList' && actionId === 'actEdit'
      ? [
          { binding: 'releaseVersionNo', kind: 'field', message: '发布版本号不能为空' },
          { binding: 'yamlText', kind: 'upload', message: '导入内容不能为空' },
        ]
      : [],
};

const CONTEXT_PANEL: Partial<PanelSpec> = {
  contextKeys: ['modelCode'],
  contextOf: (screenId, view) =>
    screenId === 'frmFixtureList' && view.selectedKey !== undefined ? { modelCode: view.selectedKey } : undefined,
};

const rowOf = (rowIndex: number) => (node: RecordedNode) => node.type === 'tr' && node.props['data-row-index'] === rowIndex;
const dialogNode = (node: RecordedNode) => node.props['data-action-dialog-for'] === 'actEdit';
const dialogField = (binding: string) => (node: RecordedNode) =>
  node.props['data-binding'] === binding && node.props['id'] === `actEdit-${binding}`;

describe('面板级跨屏上下文', () => {
  it('成为当前屏时先 activate 再取数，上下文变化触发重新取数', async () => {
    const { renderer, store, adapters } = setup({ panel: { contextKeys: ['modelCode'] } });
    await renderer.settle();
    expect(adapters[0]?.activated).toEqual([{}]);
    expect(adapters[0]?.calls.slice(0, 2)).toEqual(['activate:', 'refresh']);
    store.setContext({ modelCode: 'M-01' });
    await renderer.settle();
    expect(adapters[0]?.activated).toEqual([{}, { modelCode: 'M-01' }]);
    expect(adapters[0]?.calls.filter((call) => call === 'refresh')).toHaveLength(2);
    renderer.unmount();
  });

  it('选中行贡献上下文，切到不贡献的屏仍保留，并写进 hash', async () => {
    const { renderer, store, adapters, written, click } = setup({ panel: CONTEXT_PANEL });
    await renderer.settle();
    click(rowOf(0));
    await renderer.settle();
    expect(adapters[0]?.calls).toContain('select:甲');
    expect(store.context()).toEqual({ modelCode: '甲' });
    click(menuButton('frmFixtureMaster'));
    await renderer.settle();
    expect(store.context()).toEqual({ modelCode: '甲' });
    expect(written).toEqual(['#/fixture/frmFixtureMaster?modelCode=%E7%94%B2']);
    expect(adapters[1]?.activated).toEqual([{ modelCode: '甲' }]);
    renderer.unmount();
  });

  it('上下文未变时不重复取数', async () => {
    const { renderer, store, adapters, click } = setup({ panel: CONTEXT_PANEL });
    await renderer.settle();
    click(rowOf(0));
    await renderer.settle();
    const refreshes = adapters[0]?.calls.filter((call) => call === 'refresh').length;
    store.setContext({ modelCode: '甲' });
    await renderer.settle();
    expect(adapters[0]?.calls.filter((call) => call === 'refresh')).toHaveLength(refreshes ?? 0);
    renderer.unmount();
  });
});

describe('面板层参数弹窗', () => {
  it('命中声明的行动点先收集入参，提交时显式传 form', async () => {
    const { renderer, adapters, click } = setup({ panel: DIALOG_PANEL });
    await renderer.settle();
    click((node) => node.props['data-action-id'] === 'actEdit' && node.props['data-row-index'] === 0);
    await renderer.settle();
    const modal = collectNodes(renderer.tree(), dialogNode)[0];
    expect(modal?.type).toBe('Modal');
    expect(modal?.props['data-panel-layer']).toBe('true');
    expect(modal?.props['data-source-ref']).toBe('FUNC-03,FUNC-05');
    expect(modal?.props['title']).toBe('发布本体模型');
    expect(adapters[0]?.calls).not.toContain('invoke:actEdit');

    (collectNodes(renderer.tree(), dialogField('releaseVersionNo'))[0]?.props['onChange'] as (event: { target: { value: string } }) => void)({ target: { value: 'v1.0.0' } });
    (collectNodes(renderer.tree(), dialogField('releaseNote'))[0]?.props['onChange'] as (event: { target: { value: string } }) => void)({ target: { value: '首次发布' } });
    (collectNodes(renderer.tree(), (node) => node.props['data-upload-for'] === 'actEdit:yamlText')[0]?.props['onChange'] as (event: { target: { files: { text(): Promise<string> }[] } }) => void)({
      target: { files: [{ text: async () => 'elements: []' }] },
    });
    await renderer.settle();
    click((node) => node.props['data-action-dialog-submit'] === 'true');
    await renderer.settle();
    expect(adapters[0]?.calls).toContain('invoke:actEdit');
    expect(adapters[0]?.lastInvokeForm).toEqual({ releaseVersionNo: 'v1.0.0', releaseNote: '首次发布', yamlText: 'elements: []' });
    expect(collectNodes(renderer.tree(), dialogNode)).toHaveLength(0);
    expect(nodeText(collectNodes(renderer.tree(), (node) => node.props['data-result'] === 'ok')[0])).toBe('操作成功');
    renderer.unmount();
  });

  it('上传控件读文本后写入弹窗值，读取失败走错误态', async () => {
    const { renderer, adapters, click } = setup({ panel: DIALOG_PANEL });
    await renderer.settle();
    click((node) => node.props['data-action-id'] === 'actEdit' && node.props['data-row-index'] === 0);
    await renderer.settle();
    const upload = collectNodes(renderer.tree(), (node) => node.props['data-upload-for'] === 'actEdit:yamlText')[0];
    expect(upload?.type).toBe('input');
    expect(upload?.props['type']).toBe('file');
    expect(upload?.props['accept']).toBe('.yaml,.yml');
    (collectNodes(renderer.tree(), dialogField('releaseVersionNo'))[0]?.props['onChange'] as (event: { target: { value: string } }) => void)({ target: { value: 'v1.0.0' } });
    (upload?.props['onChange'] as (event: { target: { files: { text(): Promise<string> }[] } }) => void)({
      target: { files: [{ text: async () => 'elements: []' }] },
    });
    await renderer.settle();
    click((node) => node.props['data-action-dialog-submit'] === 'true');
    await renderer.settle();
    expect(adapters[0]?.lastInvokeForm).toEqual({ releaseVersionNo: 'v1.0.0', yamlText: 'elements: []' });
    renderer.unmount();

    const failing = setup({ panel: DIALOG_PANEL });
    await failing.renderer.settle();
    failing.click((node) => node.props['data-action-id'] === 'actEdit' && node.props['data-row-index'] === 0);
    await failing.renderer.settle();
    const broken = collectNodes(failing.renderer.tree(), (node) => node.props['data-upload-for'] === 'actEdit:yamlText')[0];
    (broken?.props['onChange'] as (event: { target: { files: { text(): Promise<string> }[] } }) => void)({
      target: { files: [{ text: () => Promise.reject(new Error('文件不可读')) }] },
    });
    await failing.renderer.settle();
    expect(collectNodes(failing.renderer.tree(), (node) => node.type === 'FailureNotice')[0]?.props['message']).toBe('读取上传文件失败：文件不可读');
    failing.renderer.unmount();
  });

  it('取消与切屏都关闭弹窗且不触发行行动点', async () => {
    const { renderer, adapters, click } = setup({ panel: DIALOG_PANEL });
    await renderer.settle();
    click((node) => node.props['data-action-id'] === 'actEdit' && node.props['data-row-index'] === 0);
    await renderer.settle();
    click((node) => node.props['data-action-dialog-cancel'] === 'true');
    await renderer.settle();
    expect(collectNodes(renderer.tree(), dialogNode)).toHaveLength(0);
    expect(adapters[0]?.calls).not.toContain('invoke:actEdit');

    click((node) => node.props['data-action-id'] === 'actEdit' && node.props['data-row-index'] === 0);
    await renderer.settle();
    click(menuButton('frmFixtureQuery'));
    await renderer.settle();
    expect(collectNodes(renderer.tree(), dialogNode)).toHaveLength(0);
    expect(adapters[0]?.calls).not.toContain('invoke:actEdit');
    renderer.unmount();
  });

  it('未声明弹窗的行动点仍直调，不弹面板层弹窗', async () => {
    const { renderer, adapters, click } = setup({ panel: DIALOG_PANEL });
    await renderer.settle();
    click(elementButton('btnAdd'));
    await renderer.settle();
    expect(adapters[0]?.calls).toContain('invoke:actAdd');
    expect(collectNodes(renderer.tree(), dialogNode)).toHaveLength(0);
    renderer.unmount();
  });
});

describe('面板层弹窗提交前校验与失败保留（CR 非阻塞②③）', () => {
  type Harness = ReturnType<typeof setup>;
  const submitButton = (node: RecordedNode) => node.props['data-action-dialog-submit'] === 'true';
  const dialogError = (node: RecordedNode) => node.props['data-action-dialog-error'] === 'true';

  const openDialog = async (h: Harness): Promise<void> => {
    await h.renderer.settle();
    h.click((node) => node.props['data-action-id'] === 'actEdit' && node.props['data-row-index'] === 0);
    await h.renderer.settle();
  };
  const fill = (h: Harness, binding: string, value: string): void => {
    const node = collectNodes(h.renderer.tree(), dialogField(binding))[0];
    (node?.props['onChange'] as (event: { target: { value: string } }) => void)({ target: { value } });
  };
  const upload = (h: Harness, text: string): void => {
    const node = collectNodes(h.renderer.tree(), (item) => item.props['data-upload-for'] === 'actEdit:yamlText')[0];
    (node?.props['onChange'] as (event: { target: { files: { text(): Promise<string> }[] } }) => void)({
      target: { files: [{ text: async () => text }] },
    });
  };

  it('必填项缺失时不提交不关弹窗，就地给出必填入参映射的中文原文', async () => {
    const h = setup({ panel: DIALOG_PANEL });
    await openDialog(h);
    fill(h, 'releaseNote', '只填了非必填项');
    await h.renderer.settle();
    h.click(submitButton);
    await h.renderer.settle();
    expect(h.adapters[0]?.calls).not.toContain('invoke:actEdit');
    expect(collectNodes(h.renderer.tree(), dialogNode)).toHaveLength(1);
    expect(collectNodes(h.renderer.tree(), dialogError)[0]?.props['message']).toBe('发布版本号不能为空');
    expect(collectNodes(h.renderer.tree(), dialogField('releaseNote'))[0]?.props['value']).toBe('只填了非必填项');
    h.renderer.unmount();
  });

  it('改值即清旧提示，仍缺的下一项按各自原文提示，补齐后才提交并关闭', async () => {
    const h = setup({ panel: DIALOG_PANEL });
    await openDialog(h);
    h.click(submitButton);
    await h.renderer.settle();
    expect(collectNodes(h.renderer.tree(), dialogError)[0]?.props['message']).toBe('发布版本号不能为空');
    fill(h, 'releaseVersionNo', 'v1.0.0');
    await h.renderer.settle();
    expect(collectNodes(h.renderer.tree(), dialogError)).toHaveLength(0);
    h.click(submitButton);
    await h.renderer.settle();
    expect(collectNodes(h.renderer.tree(), dialogError)[0]?.props['message']).toBe('导入内容不能为空');
    expect(h.adapters[0]?.calls).not.toContain('invoke:actEdit');
    upload(h, 'elements: []');
    await h.renderer.settle();
    h.click(submitButton);
    await h.renderer.settle();
    expect(h.adapters[0]?.calls).toContain('invoke:actEdit');
    expect(collectNodes(h.renderer.tree(), dialogNode)).toHaveLength(0);
    h.renderer.unmount();
  });

  it('纯空白按缺项处理，与控制器 requireText 同口径', async () => {
    const h = setup({ panel: DIALOG_PANEL });
    await openDialog(h);
    fill(h, 'releaseVersionNo', '   ');
    upload(h, 'elements: []');
    await h.renderer.settle();
    h.click(submitButton);
    await h.renderer.settle();
    expect(h.adapters[0]?.calls).not.toContain('invoke:actEdit');
    expect(collectNodes(h.renderer.tree(), dialogError)[0]?.props['message']).toBe('发布版本号不能为空');
    h.renderer.unmount();
  });

  it('提交返回失败时保留弹窗与已填值，消息走既有结果通道', async () => {
    const h = setup({ panel: DIALOG_PANEL });
    const adapter = h.adapters[0];
    if (adapter !== undefined) {
      adapter.invokeOk = false;
      adapter.invokeMessage = '发布版本号已存在';
    }
    await openDialog(h);
    fill(h, 'releaseVersionNo', 'v1.0.0');
    upload(h, 'elements: []');
    await h.renderer.settle();
    h.click(submitButton);
    await h.renderer.settle();
    expect(adapter?.calls).toContain('invoke:actEdit');
    expect(collectNodes(h.renderer.tree(), dialogNode)).toHaveLength(1);
    expect(collectNodes(h.renderer.tree(), dialogField('releaseVersionNo'))[0]?.props['value']).toBe('v1.0.0');
    expect(nodeText(collectNodes(h.renderer.tree(), (node) => node.props['data-result'] === 'failed')[0])).toBe('发布版本号已存在');
    h.renderer.unmount();
  });

  it('提交抛异常时保留弹窗与已填值，错误进既有错误态', async () => {
    const h = setup({ panel: DIALOG_PANEL });
    await openDialog(h);
    fill(h, 'releaseVersionNo', 'v1.0.0');
    upload(h, 'elements: []');
    await h.renderer.settle();
    const adapter = h.adapters[0];
    if (adapter !== undefined) {
      adapter.invoke = async () => {
        throw new Error('权限不足');
      };
    }
    h.click(submitButton);
    await h.renderer.settle();
    expect(collectNodes(h.renderer.tree(), dialogNode)).toHaveLength(1);
    expect(collectNodes(h.renderer.tree(), dialogField('releaseVersionNo'))[0]?.props['value']).toBe('v1.0.0');
    expect(collectNodes(h.renderer.tree(), (node) => node.type === 'FailureNotice')[0]?.props['message']).toBe('权限不足');
    h.renderer.unmount();
  });

  it('弹窗已关闭时改值与提交都安全无操作', async () => {
    const h = setup({ panel: DIALOG_PANEL });
    await openDialog(h);
    const change = collectNodes(h.renderer.tree(), dialogField('releaseVersionNo'))[0]?.props['onChange'] as (event: { target: { value: string } }) => void;
    const submit = collectNodes(h.renderer.tree(), submitButton)[0]?.props['onClick'] as () => void;
    h.click((node) => node.props['data-action-dialog-cancel'] === 'true');
    await h.renderer.settle();
    expect(collectNodes(h.renderer.tree(), dialogNode)).toHaveLength(0);
    expect(() => { change({ target: { value: '迟到改值' } }); }).not.toThrow();
    expect(() => { submit(); }).not.toThrow();
    await h.renderer.settle();
    expect(h.adapters[0]?.calls).not.toContain('invoke:actEdit');
    expect(collectNodes(h.renderer.tree(), dialogNode)).toHaveLength(0);
    h.renderer.unmount();
  });

  it('必填项在必填入参映射中无对应条目时，提示回落到弹窗字段标签', async () => {
    const h = setup({ panel: { actionDialogs: [ACTION_DIALOG], actionInputs: () => [] } });
    await openDialog(h);
    h.click(submitButton);
    await h.renderer.settle();
    expect(h.adapters[0]?.calls).not.toContain('invoke:actEdit');
    expect(collectNodes(h.renderer.tree(), dialogNode)).toHaveLength(1);
    expect(collectNodes(h.renderer.tree(), dialogError)[0]?.props['message']).toBe('发布版本号');
    h.renderer.unmount();
  });

  it('弹窗提交未决时撤收，resolve 后不写结果通道', async () => {
    const h = setup({ panel: DIALOG_PANEL });
    await openDialog(h);
    fill(h, 'releaseVersionNo', 'v1.0.0');
    upload(h, 'elements: []');
    await h.renderer.settle();
    let release: (() => void) | undefined;
    const adapter = h.adapters[0];
    if (adapter !== undefined) {
      adapter.invoke = () =>
        new Promise((resolve) => {
          release = () => { resolve({ actionId: 'actEdit', ok: true, message: '已发布版本 v1.0.0' }); };
        });
    }
    h.click(submitButton);
    const version = h.store.version();
    h.renderer.unmount();
    release?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(h.store.version()).toBe(version);
    expect(h.store.message()).toBeUndefined();
  });
});

describe('面板层弹窗在途重复提交守卫（CR-11）', () => {
  type Harness = ReturnType<typeof setup>;
  const submitButton = (node: RecordedNode) => node.props['data-action-dialog-submit'] === 'true';
  const cancelButton = (node: RecordedNode) => node.props['data-action-dialog-cancel'] === 'true';
  const rowAction = (node: RecordedNode) => node.props['data-action-id'] === 'actEdit' && node.props['data-row-index'] === 0;
  const submitNode = (h: Harness): RecordedNode | undefined => collectNodes(h.renderer.tree(), submitButton)[0];
  const invokeCount = (h: Harness): number =>
    h.adapters[0]?.calls.filter((call) => call === 'invoke:actEdit').length ?? 0;

  const fillRequired = (h: Harness): void => {
    const version = collectNodes(h.renderer.tree(), dialogField('releaseVersionNo'))[0];
    (version?.props['onChange'] as (event: { target: { value: string } }) => void)({ target: { value: 'v1.0.0' } });
    const upload = collectNodes(h.renderer.tree(), (node) => node.props['data-upload-for'] === 'actEdit:yamlText')[0];
    (upload?.props['onChange'] as (event: { target: { files: { text(): Promise<string> }[] } }) => void)({
      target: { files: [{ text: async () => 'elements: []' }] },
    });
  };
  const openFilled = async (h: Harness): Promise<void> => {
    await h.renderer.settle();
    h.click(rowAction);
    await h.renderer.settle();
    fillRequired(h);
    await h.renderer.settle();
  };

  /** 把 invoke 挂成未决 Promise：release() 收敛最近一次调用，outcome 决定成功/失败/抛异常 */
  const deferInvoke = (h: Harness, outcome: 'ok' | 'failed' | 'throw'): (() => void) => {
    const adapter = h.adapters[0];
    if (adapter === undefined) throw new Error('夹具缺少适配器');
    let release: (() => void) | undefined;
    adapter.invoke = (actionId, form) => {
      adapter.calls.push(`invoke:${actionId}`);
      adapter.lastInvokeForm = form;
      return new Promise<PanelActionResult>((resolve, reject) => {
        release = () => {
          if (outcome === 'throw') reject(new Error('权限不足'));
          else resolve({
            actionId,
            ok: outcome === 'ok',
            message: outcome === 'ok' ? '已发布版本 v1.0.0' : '发布版本号已存在',
          });
        };
      });
    };
    return () => {
      if (release === undefined) throw new Error('invoke 尚未发起，无可收敛的在途调用');
      release();
    };
  };

  it('在途时提交按钮禁用、取消仍可点，绕过禁用直触 onClick 也只 invoke 一次', async () => {
    const h = setup({ panel: DIALOG_PANEL });
    await openFilled(h);
    const release = deferInvoke(h, 'ok');
    h.click(submitButton);
    await h.renderer.settle();
    expect(submitNode(h)?.props['disabled']).toBe(true);
    expect(submitNode(h)?.props['aria-disabled']).toBe(true);
    const cancel = collectNodes(h.renderer.tree(), cancelButton)[0];
    expect(cancel?.props['disabled']).toBeUndefined();
    expect(cancel?.props['aria-disabled']).toBeUndefined();

    // 禁用只是呈现层：假运行时直接触发 onClick，模拟禁用被绕过时守卫仍须拦住
    h.click(submitButton);
    h.click(submitButton);
    await h.renderer.settle();
    expect(invokeCount(h)).toBe(1);

    release();
    await h.renderer.settle();
    expect(invokeCount(h)).toBe(1);
    expect(collectNodes(h.renderer.tree(), dialogNode)).toHaveLength(0);
    expect(nodeText(collectNodes(h.renderer.tree(), (node) => node.props['data-result'] === 'ok')[0])).toBe('已发布版本 v1.0.0');
    h.renderer.unmount();
  });

  it('同一 tick 内连点两次仍只 invoke 一次（守卫同步生效，不依赖重渲染）', async () => {
    const h = setup({ panel: DIALOG_PANEL });
    await openFilled(h);
    const release = deferInvoke(h, 'ok');
    const submit = submitNode(h)?.props['onClick'] as () => void;
    submit();
    submit();
    expect(invokeCount(h)).toBe(1);
    release();
    await h.renderer.settle();
    expect(invokeCount(h)).toBe(1);
    h.renderer.unmount();
  });

  it('返回失败收敛后守卫复位：弹窗与已填值保留，且可再次提交', async () => {
    const h = setup({ panel: DIALOG_PANEL });
    await openFilled(h);
    const release = deferInvoke(h, 'failed');
    h.click(submitButton);
    await h.renderer.settle();
    h.click(submitButton);
    await h.renderer.settle();
    expect(invokeCount(h)).toBe(1);

    release();
    await h.renderer.settle();
    expect(collectNodes(h.renderer.tree(), dialogNode)).toHaveLength(1);
    expect(collectNodes(h.renderer.tree(), dialogField('releaseVersionNo'))[0]?.props['value']).toBe('v1.0.0');
    expect(nodeText(collectNodes(h.renderer.tree(), (node) => node.props['data-result'] === 'failed')[0])).toBe('发布版本号已存在');
    expect(submitNode(h)?.props['disabled']).toBe(false);
    expect(submitNode(h)?.props['aria-disabled']).toBeUndefined();

    h.click(submitButton);
    await h.renderer.settle();
    expect(invokeCount(h)).toBe(2);
    release();
    await h.renderer.settle();
    h.renderer.unmount();
  });

  it('抛异常收敛后守卫复位：错误进既有错误态，弹窗保留且可再次提交', async () => {
    const h = setup({ panel: DIALOG_PANEL });
    await openFilled(h);
    const release = deferInvoke(h, 'throw');
    h.click(submitButton);
    await h.renderer.settle();
    h.click(submitButton);
    await h.renderer.settle();
    expect(invokeCount(h)).toBe(1);

    release();
    await h.renderer.settle();
    expect(collectNodes(h.renderer.tree(), (node) => node.type === 'FailureNotice')[0]?.props['message']).toBe('权限不足');
    expect(collectNodes(h.renderer.tree(), dialogNode)).toHaveLength(1);
    expect(collectNodes(h.renderer.tree(), dialogField('releaseVersionNo'))[0]?.props['value']).toBe('v1.0.0');
    expect(submitNode(h)?.props['disabled']).toBe(false);

    h.click(submitButton);
    await h.renderer.settle();
    expect(invokeCount(h)).toBe(2);
    release();
    await h.renderer.settle();
    h.renderer.unmount();
  });

  it('在途取消→重开→再提交仍被拒，直到上一次 invoke 收敛才放行', async () => {
    const h = setup({ panel: DIALOG_PANEL });
    await openFilled(h);
    const release = deferInvoke(h, 'ok');
    h.click(submitButton);
    await h.renderer.settle();
    h.click(cancelButton);
    await h.renderer.settle();
    expect(collectNodes(h.renderer.tree(), dialogNode)).toHaveLength(0);

    h.click(rowAction);
    await h.renderer.settle();
    fillRequired(h);
    await h.renderer.settle();
    h.click(submitButton);
    await h.renderer.settle();
    expect(invokeCount(h)).toBe(1);

    release();
    await h.renderer.settle();
    expect(invokeCount(h)).toBe(1);

    h.click(rowAction);
    await h.renderer.settle();
    fillRequired(h);
    await h.renderer.settle();
    h.click(submitButton);
    await h.renderer.settle();
    expect(invokeCount(h)).toBe(2);
    release();
    await h.renderer.settle();
    h.renderer.unmount();
  });
});

describe('撤收后的存活守卫', () => {
  it('行动点未决时撤收，resolve 后不再写 store', async () => {
    const { renderer, store, adapters, click } = setup();
    await renderer.settle();
    let release: (() => void) | undefined;
    const adapter = adapters[0];
    if (adapter !== undefined) {
      adapter.invoke = () =>
        new Promise((resolve) => {
          release = () => { resolve({ actionId: 'actAdd', ok: true, message: '操作成功' }); };
        });
    }
    click(elementButton('btnAdd'));
    const version = store.version();
    renderer.unmount();
    release?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(store.version()).toBe(version);
    expect(store.message()).toBeUndefined();
    expect(store.busy()).toBe(true);
  });

  it('行动点未决时撤收，reject 后不再写错误态', async () => {
    const { renderer, store, adapters, click } = setup();
    await renderer.settle();
    let reject: ((error: Error) => void) | undefined;
    const adapter = adapters[0];
    if (adapter !== undefined) {
      adapter.invoke = () =>
        new Promise((_resolve, fail) => {
          reject = fail;
        });
    }
    click(elementButton('btnAdd'));
    const version = store.version();
    renderer.unmount();
    reject?.(new Error('权限不足'));
    await Promise.resolve();
    await Promise.resolve();
    expect(store.version()).toBe(version);
    expect(store.error()).toBeUndefined();
  });
});

describe('最小 hook 运行时的收敛诊断（CR 非阻塞⑦）', () => {
  it('settle() 超 24 轮仍未静止时抛可诊断错误，不静默返回', async () => {
    const { react, mount } = createTestReact();
    let unstable = true;
    const renderer = mount(() => {
      const [tick, setTick] = react.useState(0);
      // 依赖 tick 的 effect 在 unstable 期间每轮都改状态，制造持续不收敛
      react.useEffect(() => {
        if (unstable) setTick(tick + 1);
      }, [tick]);
      return react.createElement('p', null, String(tick));
    });
    await expect(renderer.settle()).rejects.toThrowError(/settle\(\) 24 轮未静止/);
    unstable = false;
    await renderer.settle();
    expect(nodeText(renderer.tree())).not.toBe('0');
    renderer.unmount();
  });
});
/** 第二个面板层弹窗夹具：挂在主从屏既有行动点 actSave 上，用于验证守卫按行动点分键。
 *  仍不进 ClientScreenSpec.dialogs（MASTER_DETAIL_FORM 的 dialogs 保持 []），故不触碰规格弹窗约束。
 *  溯源取 FUNC-01（新建/维护本体模型，操作步骤含「录入模型名称…保存」），不是发布语义的 FUNC-03。 */
const MASTER_DIALOG: PanelActionDialog = {
  screenId: 'frmFixtureMaster',
  actionId: 'actSave',
  title: '保存主档',
  fields: [
    { binding: 'masterName', label: '主档名称', kind: 'text', required: true, sourceRef: 'FUNC-01' },
  ],
  submitLabel: '确认保存',
  cancelLabel: '取消',
};

const TWO_ACTION_PANEL: Partial<PanelSpec> = {
  actionDialogs: [ACTION_DIALOG, MASTER_DIALOG],
  actionInputs: (screenId, actionId) => {
    if (screenId === 'frmFixtureMaster' && actionId === 'actSave') {
      return [{ binding: 'masterName', kind: 'field', message: '主档名称不能为空' }];
    }
    return DIALOG_PANEL.actionInputs?.(screenId, actionId) ?? [];
  },
};

describe('弹窗陈旧收敛与跨行动点在途隔离（CR-N8 / CR-N9）', () => {
  type Harness = ReturnType<typeof setup>;
  const submitButton = (node: RecordedNode) => node.props['data-action-dialog-submit'] === 'true';
  const cancelButton = (node: RecordedNode) => node.props['data-action-dialog-cancel'] === 'true';
  const rowAction = (node: RecordedNode) => node.props['data-action-id'] === 'actEdit' && node.props['data-row-index'] === 0;
  const masterDialog = (node: RecordedNode) => node.props['data-action-dialog-for'] === 'actSave';
  const masterField = (node: RecordedNode) => node.props['id'] === 'actSave-masterName';
  const submitNode = (h: Harness): RecordedNode | undefined => collectNodes(h.renderer.tree(), submitButton)[0];
  const invokeCount = (h: Harness, index: number, actionId: string): number =>
    h.adapters[index]?.calls.filter((call) => call === `invoke:${actionId}`).length ?? 0;

  const setValue = (h: Harness, predicate: (node: RecordedNode) => boolean, next: string): void => {
    const node = collectNodes(h.renderer.tree(), predicate)[0];
    (node?.props['onChange'] as (event: { target: { value: string } }) => void)({ target: { value: next } });
  };
  const fillList = (h: Harness): void => {
    setValue(h, dialogField('releaseVersionNo'), 'v1.0.0');
    const upload = collectNodes(h.renderer.tree(), (node) => node.props['data-upload-for'] === 'actEdit:yamlText')[0];
    (upload?.props['onChange'] as (event: { target: { files: { text(): Promise<string> }[] } }) => void)({
      target: { files: [{ text: async () => 'elements: []' }] },
    });
  };
  const openList = async (h: Harness): Promise<void> => {
    await h.renderer.settle();
    h.click(rowAction);
    await h.renderer.settle();
    fillList(h);
    await h.renderer.settle();
  };
  const openMaster = async (h: Harness): Promise<void> => {
    h.click(menuButton('frmFixtureMaster'));
    await h.renderer.settle();
    h.click(elementButton('btnSave'));
    await h.renderer.settle();
    setValue(h, masterField, '主档甲');
    await h.renderer.settle();
  };

  /** 把指定适配器的 invoke 挂成未决成功 Promise：release() 收敛最近一次调用 */
  const deferOk = (h: Harness, index: number): (() => void) => {
    const adapter = h.adapters[index];
    if (adapter === undefined) throw new Error('夹具缺少适配器');
    let release: (() => void) | undefined;
    adapter.invoke = (actionId, form) => {
      adapter.calls.push(`invoke:${actionId}`);
      adapter.lastInvokeForm = form;
      return new Promise<PanelActionResult>((resolve) => {
        release = () => { resolve({ actionId, ok: true, message: '操作成功' }); };
      });
    };
    return () => {
      if (release === undefined) throw new Error('invoke 尚未发起，无可收敛的在途调用');
      release();
    };
  };

  it('在途取消后重开同一行动点：旧 invoke 成功收敛不关掉新弹窗，新填值保留', async () => {
    const h = setup({ panel: DIALOG_PANEL });
    await openList(h);
    const release = deferOk(h, 0);
    h.click(submitButton);
    await h.renderer.settle();
    h.click(cancelButton);
    await h.renderer.settle();
    h.click(rowAction);
    await h.renderer.settle();
    setValue(h, dialogField('releaseVersionNo'), 'v2.0.0');
    await h.renderer.settle();

    // 旧 invoke 未收敛前，重开的同一行动点仍被拒（与 CR-11 幂等口径一致）
    expect(submitNode(h)?.props['disabled']).toBe(true);
    h.click(submitButton);
    await h.renderer.settle();
    expect(invokeCount(h, 0, 'actEdit')).toBe(1);

    release();
    await h.renderer.settle();
    expect(collectNodes(h.renderer.tree(), dialogNode)).toHaveLength(1);
    expect(collectNodes(h.renderer.tree(), dialogField('releaseVersionNo'))[0]?.props['value']).toBe('v2.0.0');
    // 收敛后守卫按行动点复位：令牌只拦「关掉别人的弹窗」，不把已收敛的行动点继续锁死
    expect(submitNode(h)?.props['disabled']).toBe(false);
    expect(invokeCount(h, 0, 'actEdit')).toBe(1);
    h.renderer.unmount();
  });

  it('同一弹窗在途改值不算另开：成功收敛仍关窗，提交用的是点击时的入参快照', async () => {
    const h = setup({ panel: DIALOG_PANEL });
    await openList(h);
    const release = deferOk(h, 0);
    h.click(submitButton);
    await h.renderer.settle();
    setValue(h, dialogField('releaseNote'), '在途补充说明');
    await h.renderer.settle();
    expect(collectNodes(h.renderer.tree(), dialogField('releaseNote'))[0]?.props['value']).toBe('在途补充说明');

    release();
    await h.renderer.settle();
    expect(collectNodes(h.renderer.tree(), dialogNode)).toHaveLength(0);
    expect(h.adapters[0]?.lastInvokeForm).toEqual({ releaseVersionNo: 'v1.0.0', yamlText: 'elements: []' });
    h.renderer.unmount();
  });

  it('A 行动点在途时切屏提交 B 行动点照常放行，B 成功只关掉 B 的弹窗', async () => {
    const h = setup({ panel: TWO_ACTION_PANEL });
    await openList(h);
    const releaseList = deferOk(h, 0);
    h.click(submitButton);
    await h.renderer.settle();
    expect(invokeCount(h, 0, 'actEdit')).toBe(1);

    await openMaster(h);
    // 切屏清掉底屏弹窗，但 actEdit 的在途守卫不复位
    expect(collectNodes(h.renderer.tree(), dialogNode)).toHaveLength(0);
    expect(collectNodes(h.renderer.tree(), masterDialog)).toHaveLength(1);
    const releaseMaster = deferOk(h, 1);
    h.click(submitButton);
    await h.renderer.settle();
    expect(invokeCount(h, 1, 'actSave')).toBe(1);
    expect(submitNode(h)?.props['disabled']).toBe(true);

    releaseMaster();
    await h.renderer.settle();
    expect(collectNodes(h.renderer.tree(), masterDialog)).toHaveLength(0);
    expect(h.adapters[1]?.lastInvokeForm).toEqual({ masterName: '主档甲' });
    releaseList();
    await h.renderer.settle();
    h.renderer.unmount();
  });

  it('B 放行不是全局复位：切回原屏重开 A 仍被拒，直到 A 自己收敛才恢复', async () => {
    const h = setup({ panel: TWO_ACTION_PANEL });
    await openList(h);
    const releaseList = deferOk(h, 0);
    h.click(submitButton);
    await h.renderer.settle();

    await openMaster(h);
    const releaseMaster = deferOk(h, 1);
    h.click(submitButton);
    await h.renderer.settle();
    releaseMaster();
    await h.renderer.settle();
    expect(invokeCount(h, 1, 'actSave')).toBe(1);

    h.click(menuButton('frmFixtureList'));
    await h.renderer.settle();
    h.click(rowAction);
    await h.renderer.settle();
    fillList(h);
    await h.renderer.settle();
    h.click(submitButton);
    await h.renderer.settle();
    expect(invokeCount(h, 0, 'actEdit')).toBe(1);

    releaseList();
    await h.renderer.settle();
    h.click(submitButton);
    await h.renderer.settle();
    expect(invokeCount(h, 0, 'actEdit')).toBe(2);
    releaseList();
    await h.renderer.settle();
    h.renderer.unmount();
  });
});

describe('弹窗收敛的结果通道归属（CR-N12）', () => {
  type Harness = ReturnType<typeof setup>;
  const submitButton = (node: RecordedNode) => node.props['data-action-dialog-submit'] === 'true';
  const cancelButton = (node: RecordedNode) => node.props['data-action-dialog-cancel'] === 'true';
  const rowAction = (node: RecordedNode) => node.props['data-action-id'] === 'actEdit' && node.props['data-row-index'] === 0;
  const results = (h: Harness, kind: 'ok' | 'failed'): RecordedNode[] =>
    collectNodes(h.renderer.tree(), (node) => node.props['data-result'] === kind);
  const setValue = (h: Harness, binding: string, next: string): void => {
    const node = collectNodes(h.renderer.tree(), dialogField(binding))[0];
    (node?.props['onChange'] as (event: { target: { value: string } }) => void)({ target: { value: next } });
  };
  const uploadYaml = (h: Harness): void => {
    const node = collectNodes(h.renderer.tree(), (item) => item.props['data-upload-for'] === 'actEdit:yamlText')[0];
    (node?.props['onChange'] as (event: { target: { files: { text(): Promise<string> }[] } }) => void)({
      target: { files: [{ text: async () => 'elements: []' }] },
    });
  };
  const openFilled = async (h: Harness): Promise<void> => {
    await h.renderer.settle();
    h.click(rowAction);
    await h.renderer.settle();
    setValue(h, 'releaseVersionNo', 'v1.0.0');
    uploadYaml(h);
    await h.renderer.settle();
  };
  const reopen = async (h: Harness): Promise<void> => {
    h.click(rowAction);
    await h.renderer.settle();
  };

  /** 把 invoke 挂成未决 Promise：release() 以给定结果收敛最近一次调用 */
  const deferResult = (h: Harness, ok: boolean, message: string): (() => void) => {
    const adapter = h.adapters[0];
    if (adapter === undefined) throw new Error('夹具缺少适配器');
    let release: (() => void) | undefined;
    adapter.invoke = (actionId, form) => {
      adapter.calls.push(`invoke:${actionId}`);
      adapter.lastInvokeForm = form;
      return new Promise<PanelActionResult>((resolve) => {
        release = () => { resolve({ actionId, ok, message }); };
      });
    };
    return () => {
      if (release === undefined) throw new Error('invoke 尚未发起，无可收敛的在途调用');
      release();
    };
  };

  it('取消→重开：旧 invoke 成功收敛不写结果通道，新弹窗自己提交后消息才出现', async () => {
    const h = setup({ panel: DIALOG_PANEL });
    await openFilled(h);
    const release = deferResult(h, true, '已发布版本 v1.0.0');
    h.click(submitButton);
    await h.renderer.settle();
    h.click(cancelButton);
    await h.renderer.settle();
    await reopen(h);
    setValue(h, 'releaseVersionNo', 'v2.0.0');
    await h.renderer.settle();
    expect(results(h, 'ok')).toHaveLength(0);

    release();
    await h.renderer.settle();
    // 陈旧成功既不关新弹窗，也不把消息并置到新弹窗上
    expect(collectNodes(h.renderer.tree(), dialogNode)).toHaveLength(1);
    expect(collectNodes(h.renderer.tree(), dialogField('releaseVersionNo'))[0]?.props['value']).toBe('v2.0.0');
    expect(results(h, 'ok')).toHaveLength(0);
    expect(results(h, 'failed')).toHaveLength(0);

    // 新弹窗自己提交并收敛后，结果通道才出现这次提交的消息
    uploadYaml(h);
    await h.renderer.settle();
    h.click(submitButton);
    await h.renderer.settle();
    release();
    await h.renderer.settle();
    expect(collectNodes(h.renderer.tree(), dialogNode)).toHaveLength(0);
    expect(nodeText(results(h, 'ok')[0])).toBe('已发布版本 v1.0.0');
    h.renderer.unmount();
  });

  it('取消→重开：旧 invoke 失败收敛同样不污染新弹窗的结果通道', async () => {
    const h = setup({ panel: DIALOG_PANEL });
    await openFilled(h);
    const release = deferResult(h, false, '发布版本号已存在');
    h.click(submitButton);
    await h.renderer.settle();
    h.click(cancelButton);
    await h.renderer.settle();
    await reopen(h);
    setValue(h, 'releaseVersionNo', 'v2.0.0');
    await h.renderer.settle();

    release();
    await h.renderer.settle();
    expect(results(h, 'failed')).toHaveLength(0);
    expect(results(h, 'ok')).toHaveLength(0);
    expect(collectNodes(h.renderer.tree(), dialogNode)).toHaveLength(1);
    expect(collectNodes(h.renderer.tree(), dialogField('releaseVersionNo'))[0]?.props['value']).toBe('v2.0.0');
    h.renderer.unmount();
  });

  it('取消后未重开：迟到成功不再写结果通道（已放弃的交互没有归属上下文）', async () => {
    const h = setup({ panel: DIALOG_PANEL });
    await openFilled(h);
    const release = deferResult(h, true, '已发布版本 v1.0.0');
    h.click(submitButton);
    await h.renderer.settle();
    h.click(cancelButton);
    await h.renderer.settle();
    expect(collectNodes(h.renderer.tree(), dialogNode)).toHaveLength(0);

    release();
    await h.renderer.settle();
    expect(results(h, 'ok')).toHaveLength(0);
    expect(h.store.message()).toBeUndefined();
    h.renderer.unmount();
  });

  it('切屏后迟到成功不写新屏的结果通道', async () => {
    const h = setup({ panel: TWO_ACTION_PANEL });
    await openFilled(h);
    const release = deferResult(h, true, '已发布版本 v1.0.0');
    h.click(submitButton);
    await h.renderer.settle();
    h.click(menuButton('frmFixtureMaster'));
    await h.renderer.settle();
    expect(collectNodes(h.renderer.tree(), dialogNode)).toHaveLength(0);
    expect(collectNodes(h.renderer.tree(), elementButton('btnSave'))).toHaveLength(1);

    release();
    await h.renderer.settle();
    expect(results(h, 'ok')).toHaveLength(0);
    expect(h.store.message()).toBeUndefined();
    expect(collectNodes(h.renderer.tree(), elementButton('btnSave'))).toHaveLength(1);
    h.renderer.unmount();
  });

  it('同一弹窗在途改值后成功：结果通道仍写消息且关窗（不弱化既有呈现）', async () => {
    const h = setup({ panel: DIALOG_PANEL });
    await openFilled(h);
    const release = deferResult(h, true, '已发布版本 v1.0.0');
    h.click(submitButton);
    await h.renderer.settle();
    setValue(h, 'releaseNote', '在途补充说明');
    await h.renderer.settle();

    release();
    await h.renderer.settle();
    expect(collectNodes(h.renderer.tree(), dialogNode)).toHaveLength(0);
    expect(nodeText(results(h, 'ok')[0])).toBe('已发布版本 v1.0.0');
    h.renderer.unmount();
  });
});
