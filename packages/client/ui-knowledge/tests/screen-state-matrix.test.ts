import { describe, expect, it } from 'vitest';
import {
  DomainError,
  ERROR_CODES,
  KNOWLEDGE_REMOTE_NAMESPACE,
  type ClientScreenSpec,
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
import { createKnowledgeUiController } from '../src/controllers/index.js';
import { createKnowledgeScreenAdapters } from '../src/panel/adapters.js';
import { KNOWLEDGE_MENU } from '../src/menus.js';
import { KNOWLEDGE_SCREENS, KNOWLEDGE_PANEL_ORDER } from '../src/client.js';
import { actionIdOfElement, isLocalElement } from '../src/screens/action-bindings.js';
import { knowledgeActionInputs } from '../src/screens/action-inputs.js';
import { KNOWLEDGE_ACTION_DIALOGS } from '../src/panel/action-dialogs.js';
import { KNOWLEDGE_CONTEXT_KEYS, knowledgeContextOf } from '../src/panel/context.js';
import {
  createFakeKnowledgeGateway,
  seedIndexedKnowledgeBase,
  seedOntologyInstances,
  type FakeKnowledgeGateway,
} from './fake-gateway.js';

/**
 * S05~S10 四态矩阵：真实控制器 + 真实适配器 + 真实屏幕规格驱动 createPanelStore/renderScreen，
 * 逐屏断言 loading / ready / empty / error 四态；错误态文案必须是 Host 中文原文。
 */

type AdapterOf = (screenId: string) => ScreenAdapter;

interface ScreenCase {
  readonly screenId: string;
  readonly failMethod: string;
  readonly failMessage: string;
  readonly prepare: (fake: FakeKnowledgeGateway, of: AdapterOf) => Promise<void>;
  readonly populate: (adapter: ScreenAdapter) => Promise<unknown>;
}

const CASES: readonly ScreenCase[] = [
  {
    screenId: 'frmKbList',
    failMethod: 'listKnowledgeBases',
    failMessage: '缺少执行「新建/维护知识库」所需的权限',
    prepare: async (fake) => { fake.gateway.saveKnowledgeBase({ kbName: '供应商知识库', ontologyEnabled: '启用' }); },
    populate: (adapter) => adapter.refresh(),
  },
  {
    screenId: 'frmKbDataSourceList',
    failMethod: 'listDataSources',
    failMessage: '缺少访问知识数据源的权限',
    prepare: async (fake) => { seedIndexedKnowledgeBase(fake); },
    populate: (adapter) => adapter.refresh(),
  },
  {
    screenId: 'frmKbDocumentList',
    failMethod: 'listDocuments',
    failMessage: '缺少访问知识文档的权限',
    prepare: async (fake) => { seedIndexedKnowledgeBase(fake); },
    populate: (adapter) => adapter.refresh(),
  },
  {
    screenId: 'frmKbDocQuery',
    failMethod: 'queryDocuments',
    failMessage: '文档状态取值不在模型枚举范围内',
    prepare: async (fake) => { seedIndexedKnowledgeBase(fake); },
    populate: (adapter) => adapter.refresh(),
  },
  {
    screenId: 'frmKbSearchTest',
    failMethod: 'searchKnowledge',
    failMessage: '检索关键词不能为空',
    prepare: async (fake, of) => {
      const seeded = seedIndexedKnowledgeBase(fake);
      const adapter = of('frmKbSearchTest');
      adapter.setField('kbCode', seeded.kb.kbCode);
      adapter.setField('keyword', '供应商');
      await adapter.invoke('actKbSearch');
    },
    populate: (adapter) => adapter.refresh(),
  },
  {
    screenId: 'frmOntologyGraphQuery',
    failMethod: 'queryOntologyGraph',
    failMessage: '本体图谱查询条件不合法',
    prepare: async (fake) => {
      const seeded = seedIndexedKnowledgeBase(fake);
      seedOntologyInstances(fake, seeded.kb.kbCode, seeded.document.docCode);
    },
    populate: (adapter) => adapter.refresh(),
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
    setActionDialogValue: noop,
    submitActionDialog: noop,
    closeActionDialog: noop,
    uploadFailed: noop,
    refresh: () => { calls.push('refresh'); },
    setPage: noop,
    openPopup: noop,
    closePopup: noop,
  };
}

async function setup() {
  const fake = createFakeKnowledgeGateway();
  const controller = await createKnowledgeUiController(fake.gateway);
  const adapters = createKnowledgeScreenAdapters(controller, fake.gateway.actor.permissions);
  const panel: PanelSpec = {
    panelId: 'knowledge',
    order: KNOWLEDGE_PANEL_ORDER,
    namespace: KNOWLEDGE_REMOTE_NAMESPACE,
    localeNamespace: 'knowledge.ui',
    dictionaries: panelDictionaries('知识库', 'Knowledge Base'),
    labelKey: 'panel.label',
    accessEndpoint: 'knowledgeBase/listKnowledgeBases',
    hashPrefix: '/knowledge',
    menu: KNOWLEDGE_MENU,
    screens: KNOWLEDGE_SCREENS,
    adapters,
    actionIdOfElement,
    isLocalElement,
    contextKeys: KNOWLEDGE_CONTEXT_KEYS,
    contextOf: knowledgeContextOf,
    actionDialogs: KNOWLEDGE_ACTION_DIALOGS,
    actionInputs: knowledgeActionInputs,
    icon: {},
  };
  const store = createPanelStore(panel);
  const dictionary = panel.dictionaries['zh'] ?? {};
  const t = (key: string, params?: Readonly<Record<string, unknown>>): string =>
    (dictionary[key] ?? key).replace(/\{(\w+)\}/g, (_match, name: string) => String(params?.[name] ?? ''));
  const of: AdapterOf = (screenId) => {
    const adapter = adapters.find((item) => item.screenId === screenId);
    if (adapter === undefined) throw new Error(`缺少适配器：${screenId}`);
    return adapter;
  };
  const specOf = (screenId: string): ClientScreenSpec => {
    const spec = KNOWLEDGE_SCREENS.find((item) => item.screenId === screenId);
    if (spec === undefined) throw new Error(`缺少屏幕规格：${screenId}`);
    return spec;
  };
  // 渲染只读 store 当前状态：切屏会清空 error/message，故选中由用例显式先做
  const render = (screenId: string, spy = handlers()): { tree: unknown; spy: typeof spy } => {
    const view = of(screenId).view();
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
  return { fake, controller, panel, store, of, render };
}

const rowsOf = (tree: unknown) => collectNodes(tree, (node) => node.props['data-row-index'] !== undefined);
const stateNodes = (tree: unknown, status: string) =>
  collectNodes(tree, (node) => node.props['data-status'] === status);

describe('S05~S10 四态矩阵：每屏四态齐备', () => {
  it('六屏 × 四态共 24 个场景全部按真实规格渲染', async () => {
    const covered: string[] = [];
    for (const item of CASES) {
      const loading = await setup();
      loading.store.select(item.screenId);
      loading.store.beginLoad();
      expect(panelStatus(loading.store, loading.of(item.screenId).view().rows.length)).toBe('loading');
      const loadingTree = loading.render(item.screenId).tree;
      expect(stateNodes(loadingTree, 'loading')).toHaveLength(1);
      expect(collectNodes(loadingTree, (node) => node.type === 'StateDot')[0]?.props['state']).toBe('ongoing');
      covered.push(`${item.screenId}:loading`);

      const ready = await setup();
      ready.store.select(item.screenId);
      await item.prepare(ready.fake, ready.of);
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

      const failing = await setup();
      failing.store.select(item.screenId);
      await item.prepare(failing.fake, failing.of);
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
    expect(covered).toHaveLength(24);
    expect(new Set(covered).size).toBe(24);
  });
});

describe('四态矩阵：状态迁移与切屏回落', () => {
  it('ready → error → loading → ready 逐态迁移，切屏清空错误与消息', async () => {
    const { fake, store, of, render } = await setup();
    fake.gateway.saveKnowledgeBase({ kbName: '供应商知识库', ontologyEnabled: '启用' });
    store.select('frmKbList');
    store.beginLoad();
    await of('frmKbList').refresh();
    store.endLoad();
    expect(rowsOf(render('frmKbList').tree).length).toBeGreaterThan(0);

    fake.failOn('listKnowledgeBases', new DomainError(ERROR_CODES.PERMISSION_DENIED, '缺少执行「新建/维护知识库」所需的权限'));
    await expect(of('frmKbList').refresh()).rejects.toBeInstanceOf(DomainError);
    store.fail('缺少执行「新建/维护知识库」所需的权限');
    expect(stateNodes(render('frmKbList').tree, 'error')).toHaveLength(1);

    // 重试进入加载态：busy 优先于残留 error；取数结束后按现有行数回落 ready
    store.beginLoad();
    expect(stateNodes(render('frmKbList').tree, 'loading')).toHaveLength(1);
    store.endLoad();
    const recovered = render('frmKbList').tree;
    expect(stateNodes(recovered, 'error')).toHaveLength(0);
    expect(rowsOf(recovered).length).toBeGreaterThan(0);

    store.notify('知识库名称不能为空', false);
    expect(collectNodes(render('frmKbList').tree, (node) => node.props['data-result'] === 'failed')).toHaveLength(1);
    store.select('frmKbDocumentList');
    const switched = render('frmKbDocumentList').tree;
    expect(collectNodes(switched, (node) => node.props['data-message'] === 'true')).toHaveLength(0);
    expect(store.error()).toBeUndefined();
  });
});