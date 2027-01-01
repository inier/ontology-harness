import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CordisContextLike } from '@ontology-harness/contracts';
import { createFakeClientRuntime, type FakeClientRuntime } from '@ontology-harness/client-kit/testing';
import {
  KNOWLEDGE_PANEL_ORDER,
  KNOWLEDGE_UI_PLUGIN_ID,
  KNOWLEDGE_UI_SERVICE_KEY,
  knowledgeClientManifest,
  uiKnowledgePlugin,
} from '../src/client.js';

/**
 * 插件入口单测：Node 台账口径只 provide 不注册卡位；seam 齐备时经 mountPanel 贡献
 * 一级导航（panelId/order/namespace/hashPrefix/accessEndpoint），dispose 经 ctx.effect 归属。
 * 浏览器依赖与 Remote 生成物以 vi.mock 替换（生成物由自测步产出，本步不手写）。
 */

vi.mock('@ontology-harness/client-kit/browser', async () => {
  const { createTestReact, fakeComponentKit } = await import('@ontology-harness/client-kit/testing');
  return {
    browserReact: createTestReact().react,
    browserComponentKit: fakeComponentKit,
    createGlyphIcon: (pathData: string) => ({ glyph: pathData }),
  };
});

vi.mock('../src/remote/contribution.js', () => ({
  loadKnowledgeRemoteContribution: async () => ({ mockedContribution: true }),
}));

const ACCESS_ENDPOINT = 'knowledgeBase/listKnowledgeBases';

const ACTOR = {
  actorId: 'dsh-host',
  roles: ['ROLE-02', 'ROLE-AUTO-02'],
  permissions: ['PERM-FUNC-06', 'PERM-FUNC-07', 'PERM-FUNC-08'],
};

function ok<T>(value: T) {
  return { ok: true as const, value };
}

const EMPTY_PAGE = { rows: [], total: 0, page: 1, pageSize: 20, totalPages: 0 };

/** 给假运行时的 knowledgeBase 命名空间填充最小可用 Remote 方法面。 */
function populateKnowledgeNamespace(runtime: FakeClientRuntime): void {
  const ns = runtime.ctx.remote.knowledgeBase as unknown as Record<string, unknown>;
  ns.actor = async () => ok(ACTOR);
  for (const method of [
    'listKnowledgeBases',
    'getKnowledgeBase',
    'saveKnowledgeBase',
    'toggleKnowledgeBase',
    'voidKnowledgeBase',
    'listDataSources',
    'saveDataSource',
    'toggleDataSource',
    'syncDataSource',
    'listDocuments',
    'getDocumentDetail',
    'uploadDocument',
    'triggerParse',
    'runParseTask',
    'voidKnowledgeDocument',
    'runVoidTask',
    'runExtractionTask',
    'pushDocument',
    'queryDocuments',
    'exportDocuments',
    'queryOntologyGraph',
    'exportOntologyGraph',
    'searchKnowledge',
  ]) {
    ns[method] = async () => ok(EMPTY_PAGE);
  }
}

interface Ledger {
  readonly ctx: CordisContextLike;
  readonly provided: Map<string, unknown>;
}

/** 假官方运行时 + provide 台账：不另造第二套假 ctx，seam 全部来自 createFakeClientRuntime。 */
function withLedger(runtime: FakeClientRuntime): Ledger {
  const provided = new Map<string, unknown>();
  const ctx: CordisContextLike = {
    ...runtime.ctx,
    provide(name, service) {
      provided.set(name, service);
    },
  };
  return { ctx, provided };
}

type GlobalWithBrowser = typeof globalThis & { location?: unknown; history?: unknown };

let originalLocation: unknown;
let originalHistory: unknown;

beforeEach(() => {
  const host = globalThis as GlobalWithBrowser;
  originalLocation = host.location;
  originalHistory = host.history;
  host.location = { hash: '#/knowledge' };
  host.history = { replaceState: () => {} };
});

afterEach(() => {
  const host = globalThis as GlobalWithBrowser;
  if (originalLocation === undefined) delete host.location;
  else host.location = originalLocation;
  if (originalHistory === undefined) delete host.history;
  else host.history = originalHistory;
});

describe('Node 台账口径（官方 seam 不齐备）', () => {
  it('apply 只 provide knowledge-ui 清单，不做半套界面注册', async () => {
    const provided = new Map<string, unknown>();
    const ctx: CordisContextLike = {
      provide(name, service) {
        provided.set(name, service);
      },
    };
    await uiKnowledgePlugin.apply(ctx);
    expect(provided.get(KNOWLEDGE_UI_SERVICE_KEY)).toBe(knowledgeClientManifest);
    expect(provided.size).toBe(1);
  });

  it('inject 声明 remote 与 remote:knowledgeBase 及四个官方 seam', () => {
    expect(uiKnowledgePlugin.inject).toEqual([
      'remote',
      'remote:knowledgeBase',
      'slots',
      'locale',
      'layout',
      'remoteAccess',
    ]);
  });
});

describe('浏览器口径（seam 齐备，createFakeClientRuntime 驱动）', () => {
  it('mountPanel 贡献一级导航：panelId/order/namespace/hashPrefix/accessEndpoint 正确', async () => {
    const runtime = createFakeClientRuntime({ [ACCESS_ENDPOINT]: true });
    populateKnowledgeNamespace(runtime);
    const { ctx, provided } = withLedger(runtime);
    await uiKnowledgePlugin.apply(ctx);

    expect(provided.get(KNOWLEDGE_UI_SERVICE_KEY)).toBe(knowledgeClientManifest);
    // Remote 生成物经 $mount 挂载
    expect(runtime.mountedContributions).toEqual([{ mockedContribution: true }]);
    // 导航行：sidebar.panellist 卡位，id=knowledge、order=40
    const nav = runtime.registrations.find((entry) => entry.name === 'sidebar.panellist');
    expect(nav?.options.id).toBe('knowledge');
    expect(nav?.options.order).toBe(KNOWLEDGE_PANEL_ORDER);
    expect(KNOWLEDGE_PANEL_ORDER).toBe(40);
    expect(nav?.options.locale).toBe('knowledge.ui');
    // 主卡位：key=knowledge
    const main = runtime.registrations.find((entry) => entry.name === 'main');
    expect(main?.options.key).toBe('knowledge');
    // 词典：panel.label 中文「知识库」
    expect(runtime.dictionaries['knowledge.ui']?.['panel.label']).toBe('知识库');
    // hash 前缀 /knowledge 命中即选中面板（壳层选中态经 layout.selectPanel）
    expect(runtime.selected).toContain('knowledge');
  });

  it('呈现门禁关闭时不注册卡位，授权后注册、撤权后撤除', async () => {
    const runtime = createFakeClientRuntime();
    populateKnowledgeNamespace(runtime);
    const { ctx } = withLedger(runtime);
    await uiKnowledgePlugin.apply(ctx);
    // Remote 已挂载，但门禁未授权 → 无卡位注册
    expect(runtime.mountedContributions).toHaveLength(1);
    expect(runtime.registrations).toHaveLength(0);

    runtime.setAccess(ACCESS_ENDPOINT, true);
    expect(runtime.registrations.some((entry) => entry.name === 'sidebar.panellist')).toBe(true);
    expect(runtime.registrations.some((entry) => entry.name === 'main')).toBe(true);

    runtime.setAccess(ACCESS_ENDPOINT, false);
    expect(runtime.registrations).toHaveLength(0);
  });

  it('dispose 经 ctx.effect 归属：先撤 UI 再撤 Remote，导航行与词典随之撤除', async () => {
    const runtime = createFakeClientRuntime({ [ACCESS_ENDPOINT]: true });
    populateKnowledgeNamespace(runtime);
    const { ctx } = withLedger(runtime);
    await uiKnowledgePlugin.apply(ctx);
    expect(runtime.registrations.length).toBeGreaterThan(0);
    expect(runtime.unmountCount).toBe(0);

    await runtime.dispose();
    expect(runtime.registrations).toHaveLength(0);
    expect(runtime.dictionaries['knowledge.ui']).toBeUndefined();
    expect(runtime.unmountCount).toBe(1);
  });

  it('hash 未命中前缀时不抢壳层选中态', async () => {
    (globalThis as GlobalWithBrowser).location = { hash: '#/other' };
    const runtime = createFakeClientRuntime({ [ACCESS_ENDPOINT]: true });
    populateKnowledgeNamespace(runtime);
    const { ctx } = withLedger(runtime);
    await uiKnowledgePlugin.apply(ctx);
    expect(runtime.selected).not.toContain('knowledge');
    expect(runtime.registrations.some((entry) => entry.name === 'sidebar.panellist')).toBe(true);
  });
});