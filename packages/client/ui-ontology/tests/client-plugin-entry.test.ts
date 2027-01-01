import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CordisContextLike, OntologyRemoteNamespace } from '@ontology-harness/contracts';
import { createFakeClientRuntime } from '@ontology-harness/client-kit/testing';
import type { PanelSpec } from '@ontology-harness/client-kit';
import { ONTOLOGY_ACTION_DIALOGS } from '../src/panel/action-dialogs.js';
import { ontologyContextOf } from '../src/panel/context.js';
import { ontologyActionInputs } from '../src/screens/action-inputs.js';
import {
  ONTOLOGY_SCREENS,
  ONTOLOGY_UI_PLUGIN_ID,
  ONTOLOGY_UI_SERVICE_KEY,
  ontologyClientManifest,
  uiOntologyPlugin,
} from '../src/client.js';
import { ONTOLOGY_MENU } from '../src/menus.js';
import { createFakeGateway } from './fake-gateway.js';
import { createFakeRemoteNamespace } from './fake-remote.js';

/**
 * 插件入口用例：用 client-kit/testing 的 createFakeClientRuntime 驱动真实 mountPanel，
 * 浏览器依赖与 Typert 生成物以 vi.mock 拦截动态 import（生成物由自测步产出）。
 */
const panelMocks = vi.hoisted(() => ({ mountPanel: vi.fn() }));

vi.mock('@ontology-harness/client-kit', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  // 默认委托真实 mountPanel：既捕获 spec 又走真实规格自检与卡位注册
  panelMocks.mountPanel.mockImplementation(actual['mountPanel'] as (...args: unknown[]) => unknown);
  return { ...actual, mountPanel: panelMocks.mountPanel };
});

vi.mock('@ontology-harness/client-kit/browser', () => ({
  browserReact: {
    createElement: (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]) => ({
      type,
      props: props ?? {},
      children: children.flat(Infinity),
    }),
  },
  browserComponentKit: {
    Button: 'Button',
    Input: 'Input',
    Checkbox: 'Checkbox',
    Modal: 'Modal',
    FailureNotice: 'FailureNotice',
    StateDot: 'StateDot',
    Pill: 'Pill',
  },
  createGlyphIcon: (pathData: string) => ({ glyph: pathData }),
}));

vi.mock('../src/remote/contribution.js', () => ({
  loadOntologyRemoteContribution: async () => ({ fixture: 'ontology-remote-contribution' }),
}));

const ACCESS_ENDPOINT = 'ontology/listModels';

function attachLedger(ctx: object): { ctx: CordisContextLike; provided: Map<string, unknown> } {
  const provided = new Map<string, unknown>();
  const withProvide = Object.assign(ctx, {
    provide(name: string, service: unknown): void {
      provided.set(name, service);
    },
  });
  return { ctx: withProvide as unknown as CordisContextLike, provided };
}

function attachRemote(ctx: object, namespace: OntologyRemoteNamespace): void {
  Object.assign((ctx as { remote: object }).remote, { ontology: namespace });
}

beforeEach(() => {
  panelMocks.mountPanel.mockClear();
  // bindHashRoute 缺省读真实浏览器宿主：Node 下补最小 location/history（空 hash 不命中前缀）
  vi.stubGlobal('location', { hash: '' });
  vi.stubGlobal('history', { replaceState: () => {} });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Node 台账口径', () => {
  it('seam 缺席时只 provide 清单，不做半套注册', async () => {
    const provided = new Map<string, unknown>();
    const ctx: CordisContextLike = {
      provide(name, service) {
        provided.set(name, service);
      },
    };
    await uiOntologyPlugin.apply(ctx);
    expect(provided.get(ONTOLOGY_UI_SERVICE_KEY)).toBe(ontologyClientManifest);
    expect(panelMocks.mountPanel).not.toHaveBeenCalled();
  });

  it('inject 声明 remote 与 remote:ontology 及四个官方 seam', () => {
    expect(uiOntologyPlugin.inject).toEqual([
      'remote',
      'slots',
      'locale',
      'layout',
      'remoteAccess',
    ]);
  });
});

describe('浏览器 seam 齐备时的一级导航贡献', () => {
  it('mountPanel 收到正确 spec：panelId/order/namespace/hashPrefix/accessEndpoint 与四屏适配器', async () => {
    const runtime = createFakeClientRuntime({ [ACCESS_ENDPOINT]: true });
    const fake = createFakeGateway();
    attachRemote(runtime.ctx, createFakeRemoteNamespace(fake.gateway).namespace);
    const { ctx, provided } = attachLedger(runtime.ctx);
    await uiOntologyPlugin.apply(ctx);

    expect(provided.get(ONTOLOGY_UI_SERVICE_KEY)).toBe(ontologyClientManifest);
    expect(panelMocks.mountPanel).toHaveBeenCalledTimes(1);
    const call = panelMocks.mountPanel.mock.calls[0] as unknown[];
    const spec = call[1] as PanelSpec;
    expect(spec.panelId).toBe('ontology');
    expect(spec.order).toBe(30);
    expect(spec.namespace).toBe('ontology');
    expect(spec.localeNamespace).toBe('ontology.ui');
    expect(spec.labelKey).toBe('panel.label');
    expect(spec.accessEndpoint).toBe(ACCESS_ENDPOINT);
    expect(spec.hashPrefix).toBe('/ontology');
    expect(spec.menu).toBe(ONTOLOGY_MENU);
    expect(spec.screens).toBe(ONTOLOGY_SCREENS);
    expect(spec.adapters.map((adapter) => adapter.screenId)).toEqual([
      'frmOntologyModelList',
      'frmOntologyElementEdit',
      'frmOntologyReleaseList',
      'frmOntologyQuery',
    ]);
    expect(spec.actionIdOfElement('frmOntologyModelList', 'btnAdd')).toBe('actOntoModelAdd');
    expect(spec.isLocalElement('frmOntologyModelList', 'btnCancel')).toBe(true);
    expect(spec.dictionaries['zh']?.['panel.label']).toBe('本体建模');
    expect(spec.dictionaries['en']?.['panel.label']).toBe('Ontology');
    // 跨屏上下文、面板层弹窗与必填入参映射必须真的接进 spec，而不是只存在于模块里
    expect(spec.contextKeys).toEqual(['modelCode']);
    expect(spec.contextOf).toBe(ontologyContextOf);
    expect(spec.actionDialogs).toBe(ONTOLOGY_ACTION_DIALOGS);
    expect(spec.actionInputs).toBe(ontologyActionInputs);
    expect(spec.actionInputs('frmOntologyElementEdit', 'actElementPublish')).toEqual([
      { binding: 'modelCode', kind: 'context', message: '请先选择要维护的本体模型' },
      { binding: 'releaseVersionNo', kind: 'field', message: '发布版本号不能为空' },
    ]);
    // 激活即经 Remote 命名空间取 actor 与首屏数据
    expect(fake.calls).toContain('listModels');
    expect(fake.calls).toContain('listReleases');
  });

  it('Remote contribution 经 $mount 挂载，卡位与导航行按规格注册', async () => {
    const runtime = createFakeClientRuntime({ [ACCESS_ENDPOINT]: true });
    attachRemote(runtime.ctx, createFakeRemoteNamespace(createFakeGateway().gateway).namespace);
    const { ctx } = attachLedger(runtime.ctx);
    await uiOntologyPlugin.apply(ctx);

    expect(runtime.mountedContributions).toHaveLength(1);
    expect(runtime.mountedContributions[0]).toEqual({
      fixture: 'ontology-remote-contribution',
    });
    const main = runtime.registrations.find((entry) => entry.name === 'main');
    expect(main?.options['key']).toBe('ontology');
    const nav = runtime.registrations.find((entry) => entry.name === 'sidebar.panellist');
    expect(nav?.options['id']).toBe('ontology');
    expect(nav?.options['order']).toBe(30);
    expect((nav?.options['label'] as () => string)()).toBe('本体建模');
    expect(runtime.dictionaries['ontology.ui']?.['panel.label']).toBe('本体建模');
  });

  it('呈现门禁未授予时不注册卡位，授予后注册（Remote 已挂载）', async () => {
    const runtime = createFakeClientRuntime({});
    attachRemote(runtime.ctx, createFakeRemoteNamespace(createFakeGateway().gateway).namespace);
    const { ctx } = attachLedger(runtime.ctx);
    await uiOntologyPlugin.apply(ctx);
    expect(runtime.mountedContributions).toHaveLength(1);
    expect(runtime.registrations).toHaveLength(0);
    runtime.setAccess(ACCESS_ENDPOINT, true);
    expect(runtime.registrations.map((entry) => entry.name)).toEqual(['main', 'sidebar.panellist']);
  });

  it('dispose 经 ctx.effect 归属：作用域销毁先撤 UI 再撤 Remote', async () => {
    const runtime = createFakeClientRuntime({ [ACCESS_ENDPOINT]: true });
    attachRemote(runtime.ctx, createFakeRemoteNamespace(createFakeGateway().gateway).namespace);
    const { ctx } = attachLedger(runtime.ctx);
    await uiOntologyPlugin.apply(ctx);
    expect(runtime.registrations.length).toBeGreaterThan(0);
    expect(runtime.unmountCount).toBe(0);
    await runtime.dispose();
    expect(runtime.registrations).toHaveLength(0);
    expect(runtime.unmountCount).toBe(1);
    expect(runtime.dictionaries['ontology.ui']).toBeUndefined();
  });

  it('actor() 失败即激活失败，保留 Host code 与中文原文，不挂载面板', async () => {
    const runtime = createFakeClientRuntime({ [ACCESS_ENDPOINT]: true });
    const base = createFakeRemoteNamespace(createFakeGateway().gateway).namespace;
    attachRemote(runtime.ctx, {
      ...base,
      actor: async () => ({
        ok: false,
        error: { code: 'PERMISSION_DENIED', message: '缺少访问本体建模域的权限' },
      }),
    });
    const { ctx } = attachLedger(runtime.ctx);
    await expect(uiOntologyPlugin.apply(ctx)).rejects.toMatchObject({
      code: 'PERMISSION_DENIED',
      message: '缺少访问本体建模域的权限',
    });
    expect(panelMocks.mountPanel).not.toHaveBeenCalled();
    expect(runtime.mountedContributions).toHaveLength(1);
    expect(runtime.unmountCount).toBe(1);
  });

  it('插件名与默认导出保持既有台账口径', () => {
    expect(uiOntologyPlugin.name).toBe(ONTOLOGY_UI_PLUGIN_ID);
  });
});