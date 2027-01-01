import { describe, expect, it } from 'vitest';
import { createPanelPage, createPanelStore, type PanelStore } from '../src/index.js';
import { collectNodes, createFakeClientRuntime, createTestReact, fakeComponentKit, nodeText, type RecordedNode } from '../src/testing.js';
import { createFakeAdapter, createFixturePanel, type FakeAdapter } from './fixture.js';

function setup(overrides: { adapters?: FakeAdapter[]; hash?: string } = {}) {
  const panel = createFixturePanel(overrides.adapters === undefined ? {} : { adapters: overrides.adapters });
  const store: PanelStore = createPanelStore(panel);
  const runtime = createFakeClientRuntime({ 'ontology/listModels': true });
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