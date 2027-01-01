import { describe, expect, it } from 'vitest';
import {
  DomainError,
  ERROR_CODES,
  ONTOLOGY_REMOTE_NAMESPACE,
  type ClientScreenSpec,
  type OntologyElementCommand,
} from '@ontology-harness/contracts';
import {
  createPanelStore,
  panelDictionaries,
  panelStatus,
  renderScreen,
  type PanelSpec,
  type RenderHandlers,
  type RenderInput,
  type ScreenAdapter,
} from '@ontology-harness/client-kit';
import {
  collectNodes,
  fakeComponentKit,
  recordingCreateElement,
} from '@ontology-harness/client-kit/testing';
import { createOntologyUiController, type OntologyUiController } from '../src/controllers/index.js';
import { createOntologyScreenAdapters } from '../src/panel/adapters.js';
import { ONTOLOGY_MENU } from '../src/menus.js';
import { ONTOLOGY_SCREENS, ONTOLOGY_PANEL_ORDER } from '../src/client.js';
import { actionIdOfElement, isLocalElement } from '../src/screens/action-bindings.js';
import { createFakeGateway, FULL_PERMISSIONS, type FakeGateway } from './fake-gateway.js';

/**
 * S01~S04 四态矩阵：真实控制器 + 真实适配器 + 真实屏幕规格驱动 createPanelStore/renderScreen，
 * 逐屏断言 loading / ready / empty / error 四态；错误态文案必须是 Host 中文原文。
 */

const ELEMENT: OntologyElementCommand = {
  elementType: '对象类型',
  elementKey: 'Supplier',
  elementName: '供应商',
  definitionContent: '供应商对象类型',
  enabledStatus: '启用',
};

function seedDraft(fake: FakeGateway) {
  return fake.gateway.createModel({
    modelName: '供应商本体',
    businessDomain: '供应链',
    businessOwner: '张三',
    elementDefinitions: [ELEMENT],
  });
}

function seedPublished(fake: FakeGateway) {
  const model = seedDraft(fake);
  fake.gateway.validateModel({ modelCode: model.modelCode });
  return fake.gateway.publishModel({ modelCode: model.modelCode, releaseVersionNo: 'V1.0.0', releaseNote: '首次发布' });
}

function seedAssets(fake: FakeGateway): void {
  seedPublished(fake);
  const failed = fake.gateway.createModel({ modelName: '物料本体', businessDomain: '供应链' });
  fake.gateway.validateModel({ modelCode: failed.modelCode });
  fake.gateway.createModel({ modelName: '客户本体', businessDomain: '销售域' });
}

interface ScreenCase {
  readonly screenId: string;
  readonly failMethod: string;
  readonly failMessage: string;
  readonly prepare: (fake: FakeGateway, ui: OntologyUiController) => Promise<void>;
  readonly populate: (adapter: ScreenAdapter) => Promise<unknown>;
}

const CASES: readonly ScreenCase[] = [
  {
    screenId: 'frmOntologyModelList',
    failMethod: 'listModels',
    failMessage: '缺少访问本体建模域的权限',
    prepare: async (fake) => { seedDraft(fake); },
    populate: (adapter) => adapter.refresh(),
  },
  {
    screenId: 'frmOntologyElementEdit',
    failMethod: 'getModelDetail',
    failMessage: '本体模型不存在或已删除',
    prepare: async (fake, ui) => { await ui.elementEdit.load(seedDraft(fake).modelCode); },
    populate: (adapter) => adapter.refresh(),
  },
  {
    screenId: 'frmOntologyReleaseList',
    failMethod: 'listReleases',
    failMessage: '发布版本查询失败',
    prepare: async (fake) => { seedPublished(fake); },
    populate: (adapter) => adapter.refresh(),
  },
  {
    screenId: 'frmOntologyQuery',
    failMethod: 'queryAssetList',
    failMessage: '文档状态取值不在模型枚举范围内',
    prepare: async (fake) => { seedAssets(fake); },
    populate: (adapter) => adapter.invoke('actOntoQuery'),
  },
];

function handlers(): RenderHandlers & { calls: string[] } {
  const calls: string[] = [];
  const noop = (): void => {};
  return {
    calls,
    invoke: (actionId) => { calls.push(`invoke:${actionId}`); },
    invokeLocal: noop,
    select: noop,
    setField: noop,
    setDialogValue: noop,
    setCell: noop,
    addRow: noop,
    deleteRow: noop,
    closeDialog: noop,
    refresh: () => { calls.push('refresh'); },
    setPage: noop,
    openPopup: noop,
    closePopup: noop,
  };
}

async function setup() {
  const fake = createFakeGateway({ permissions: FULL_PERMISSIONS });
  const ui = await createOntologyUiController(fake.gateway);
  const adapters = createOntologyScreenAdapters(fake.gateway, ui);
  const panel: PanelSpec = {
    panelId: 'ontology',
    order: ONTOLOGY_PANEL_ORDER,
    namespace: ONTOLOGY_REMOTE_NAMESPACE,
    localeNamespace: 'ontology.ui',
    dictionaries: panelDictionaries('本体建模', 'Ontology'),
    labelKey: 'panel.label',
    accessEndpoint: 'ontology/listModels',
    hashPrefix: '/ontology',
    menu: ONTOLOGY_MENU,
    screens: ONTOLOGY_SCREENS,
    adapters,
    actionIdOfElement,
    isLocalElement,
    icon: {},
  };
  const store = createPanelStore(panel);
  const dictionary = panel.dictionaries['zh'] ?? {};
  const t = (key: string, params?: Readonly<Record<string, unknown>>): string =>
    (dictionary[key] ?? key).replace(/\{(\w+)\}/g, (_match, name: string) => String(params?.[name] ?? ''));
  const of = (screenId: string): ScreenAdapter => {
    const adapter = adapters.find((item) => item.screenId === screenId);
    if (adapter === undefined) throw new Error(`缺少适配器：${screenId}`);
    return adapter;
  };
  const specOf = (screenId: string): ClientScreenSpec => {
    const spec = ONTOLOGY_SCREENS.find((item) => item.screenId === screenId);
    if (spec === undefined) throw new Error(`缺少屏幕规格：${screenId}`);
    return spec;
  };
  // 渲染只读 store 当前状态：切屏会清空 error/message，故选中由用例显式先做
  const render = (screenId: string, spy = handlers()): { tree: unknown; spy: typeof spy } => {
    const adapter = of(screenId);
    const view = adapter.view();
    const input: RenderInput = {
      h: recordingCreateElement,
      kit: fakeComponentKit,
      panel,
      spec: specOf(screenId),
      view,
      handlers: spy,
      status: panelStatus(store, view.rows.length),
      ...(store.error() === undefined ? {} : { error: store.error() }),
      ...(store.message() === undefined ? {} : { message: store.message(), messageOk: store.messageOk() }),
      t,
    };
    return { tree: renderScreen(input), spy };
  };
  return { fake, ui, panel, store, of, render };
}

const rowsOf = (tree: unknown) => collectNodes(tree, (node) => node.props['data-row-index'] !== undefined);
const stateNodes = (tree: unknown, status: string) =>
  collectNodes(tree, (node) => node.props['data-status'] === status);

describe('S01~S04 四态矩阵：每屏四态齐备', () => {
  it('四屏 × 四态共 16 个场景全部按真实规格渲染', async () => {
    const covered: string[] = [];
    for (const item of CASES) {
      // loading：取数进行中，四态壳给加载态而非空态
      const loading = await setup();
      loading.store.select(item.screenId);
      loading.store.beginLoad();
      expect(panelStatus(loading.store, loading.of(item.screenId).view().rows.length)).toBe('loading');
      const loadingTree = loading.render(item.screenId).tree;
      expect(stateNodes(loadingTree, 'loading')).toHaveLength(1);
      expect(collectNodes(loadingTree, (node) => node.type === 'StateDot')[0]?.props['state']).toBe('ongoing');
      covered.push(`${item.screenId}:loading`);

      // ready：真实种子数据 + 真实取数，表格出行且区域齐备
      const ready = await setup();
      ready.store.select(item.screenId);
      await item.prepare(ready.fake, ready.ui);
      ready.store.beginLoad();
      await item.populate(ready.of(item.screenId));
      ready.store.endLoad();
      const readyView = ready.of(item.screenId).view();
      expect(readyView.rows.length, item.screenId).toBeGreaterThan(0);
      expect(panelStatus(ready.store, readyView.rows.length)).toBe('ready');
      const readyTree = ready.render(item.screenId).tree;
      expect(rowsOf(readyTree).length, item.screenId).toBeGreaterThan(0);
      expect(collectNodes(readyTree, (node) => node.props['data-screen-id'] === item.screenId)).toHaveLength(1);
      expect(stateNodes(readyTree, 'loading')).toHaveLength(0);
      expect(stateNodes(readyTree, 'error')).toHaveLength(0);
      covered.push(`${item.screenId}:ready`);

      // empty：无种子数据，取数成功但零行
      const empty = await setup();
      empty.store.select(item.screenId);
      empty.store.beginLoad();
      await item.populate(empty.of(item.screenId));
      empty.store.endLoad();
      expect(empty.of(item.screenId).view().rows.length, item.screenId).toBe(0);
      expect(panelStatus(empty.store, 0)).toBe('empty');
      const emptyTree = empty.render(item.screenId).tree;
      expect(stateNodes(emptyTree, 'empty')).toHaveLength(1);
      expect(rowsOf(emptyTree)).toHaveLength(0);
      covered.push(`${item.screenId}:empty`);

      // error：Host 抛中文 DomainError，四态壳原文透出且重试接回 refresh
      const failing = await setup();
      failing.store.select(item.screenId);
      await item.prepare(failing.fake, failing.ui);
      failing.fake.failOn(item.failMethod, new DomainError(ERROR_CODES.PERMISSION_DENIED, item.failMessage));
      failing.store.beginLoad();
      await expect(failing.of(item.screenId).refresh()).rejects.toMatchObject({ message: item.failMessage });
      failing.store.fail(item.failMessage);
      expect(panelStatus(failing.store, failing.of(item.screenId).view().rows.length)).toBe('error');
      const { tree: errorTree, spy } = failing.render(item.screenId);
      const notice = collectNodes(errorTree, (node) => node.type === 'FailureNotice')[0];
      expect(notice?.props['message']).toBe(item.failMessage);
      expect(notice?.props['role']).toBe('alert');
      (notice?.props['onRetry'] as () => void)();
      expect(spy.calls).toEqual(['refresh']);
      covered.push(`${item.screenId}:error`);
    }
    expect(covered).toHaveLength(16);
    expect(new Set(covered).size).toBe(16);
  });
});

describe('四态矩阵：状态迁移与切屏回落', () => {
  it('ready → error → loading → ready 逐态迁移，切屏清空错误与消息', async () => {
    const { fake, store, of, render } = await setup();
    seedDraft(fake);
    store.select('frmOntologyModelList');
    store.beginLoad();
    await of('frmOntologyModelList').refresh();
    store.endLoad();
    expect(rowsOf(render('frmOntologyModelList').tree).length).toBeGreaterThan(0);

    fake.failOn('listModels', new DomainError(ERROR_CODES.PERMISSION_DENIED, '缺少访问本体建模域的权限'));
    await expect(of('frmOntologyModelList').refresh()).rejects.toBeInstanceOf(DomainError);
    store.fail('缺少访问本体建模域的权限');
    expect(stateNodes(render('frmOntologyModelList').tree, 'error')).toHaveLength(1);

    // 重试进入加载态：busy 优先于残留 error；取数结束后按现有行数回落 ready
    store.beginLoad();
    expect(stateNodes(render('frmOntologyModelList').tree, 'loading')).toHaveLength(1);
    store.endLoad();
    const recovered = render('frmOntologyModelList').tree;
    expect(stateNodes(recovered, 'error')).toHaveLength(0);
    expect(rowsOf(recovered).length).toBeGreaterThan(0);

    store.notify('名称不能为空', false);
    expect(collectNodes(render('frmOntologyModelList').tree, (node) => node.props['data-result'] === 'failed')).toHaveLength(1);
    store.select('frmOntologyReleaseList');
    const switched = render('frmOntologyReleaseList').tree;
    expect(collectNodes(switched, (node) => node.props['data-message'] === 'true')).toHaveLength(0);
    expect(store.error()).toBeUndefined();
  });
});