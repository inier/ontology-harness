import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  InMemoryPluginEventSink,
  PLUGIN_CAPABILITY_SETTLED,
  type PluginListRowView,
  type PagedView,
  type ToolDefinitionLike,
} from '@ontology-harness/contracts';
import { PluginApi } from '../src/api/plugin-api.js';
import { LocalPluginManagerMock } from '../src/integrations/plugin-manager-mock.js';
import { DEFAULT_PLUGIN_DATA_FILE } from '../src/repository/json-file-store.js';
import { createMemoryPluginStore } from '../src/repository/repository.js';
import * as nodeBarrel from '../src/index.js';
import pluginExtensionPlugin, {
  DEFAULT_PLUGIN_PLUGIN_ACTOR,
  PLUGIN_EXTENSION_PLUGIN_INJECT,
  PLUGIN_EXTENSION_PLUGIN_NAME,
  PLUGIN_EXTENSION_SERVICE_KEY,
  createPluginExtensionPlugin,
} from '../src/plugin.js';
import {
  ACTOR,
  DEFAULT_SEED,
  createHarness,
  fakeCtx,
  type FakeCtx,
} from './helpers.js';

const PACKAGE_DIR = fileURLToPath(new URL('..', import.meta.url));
const SOURCE_DIR = join(PACKAGE_DIR, 'src');
const packageJson = JSON.parse(readFileSync(join(PACKAGE_DIR, 'package.json'), 'utf8')) as {
  name: string;
  scripts: Record<string, string>;
  exports: Record<string, unknown>;
  peerDependencies: Record<string, string>;
  peerDependenciesMeta: Record<string, { optional?: boolean }>;
  ontologyHarness: {
    plugin: { id: string; runtime: string; entry: string; provides: string[]; tools: string[] };
  };
};

function apiOf(fake: FakeCtx): PluginApi {
  return fake.provided.get(PLUGIN_EXTENSION_SERVICE_KEY) as PluginApi;
}

function toolOf(fake: FakeCtx, name: string): ToolDefinitionLike {
  const tool = fake.tools.find((item) => item.name === name);
  if (!tool) throw new Error(`工具未注册：${name}`);
  return tool;
}

function listSourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) files.push(...listSourceFiles(full));
    else if (full.endsWith('.ts')) files.push(full);
  }
  return files;
}

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true });
});

describe('Host 插件入口', () => {
  it('贡献 pluginExtension 服务并注册 8 个 plugin_* 工具，logger 回执含全部工具名', () => {
    const fake = fakeCtx();
    const plugin = createPluginExtensionPlugin({ store: createMemoryPluginStore(), actor: ACTOR });
    expect(plugin.name).toBe(PLUGIN_EXTENSION_PLUGIN_NAME);
    expect(PLUGIN_EXTENSION_PLUGIN_NAME).toBe('plugin-extension');
    expect(PLUGIN_EXTENSION_SERVICE_KEY).toBe('pluginExtension');
    expect(plugin.inject).toEqual(['tools']);
    plugin.apply(fake.ctx);
    expect(apiOf(fake)).toBeInstanceOf(PluginApi);
    expect(fake.tools).toHaveLength(8);
    expect(fake.tools.every((tool) => tool.name.startsWith('plugin_'))).toBe(true);
    expect(fake.logs).toHaveLength(1);
    const receipt = fake.logs[0] as string;
    expect(receipt.startsWith(`${PLUGIN_EXTENSION_PLUGIN_NAME}: registered tools: `)).toBe(true);
    for (const name of packageJson.ontologyHarness.plugin.tools) expect(receipt).toContain(name);
  });

  it('默认操作主体具备平台管理员与插件装载器角色，工具可直接刷新/安装/启停', () => {
    const fake = fakeCtx();
    const port = new LocalPluginManagerMock(DEFAULT_SEED);
    createPluginExtensionPlugin({ store: createMemoryPluginStore(), port }).apply(fake.ctx);
    expect(DEFAULT_PLUGIN_PLUGIN_ACTOR.roles).toEqual(['ROLE-05', 'ROLE-AUTO-04']);
    const refreshed = toolOf(fake, 'plugin_bundle_refresh').handler({}) as PagedView<PluginListRowView>;
    expect(refreshed.total).toBe(7);
    toolOf(fake, 'plugin_bundle_install').handler({ bundleName: 'skill-suite' });
    const toggled = toolOf(fake, 'plugin_toggle').handler({ pluginName: 'skill-runner', action: '启用' }) as {
      capabilityStatus: string;
      configSource: string;
    };
    expect(toggled.capabilityStatus).toBe('插件能力生效');
    expect(toggled.configSource).toBe('用户覆盖');
    expect(toolOf(fake, 'plugin_compat_config').handler({ pluginName: 'skill-runner' })).toMatchObject({
      pluginEnabledStatus: '启用',
      configSource: '用户覆盖',
    });
  });

  it('启用/停用经 ctx.emit 发出 PLUGIN_CAPABILITY_SETTLED（B-08）', () => {
    const fake = fakeCtx();
    const port = new LocalPluginManagerMock(DEFAULT_SEED);
    createPluginExtensionPlugin({ store: createMemoryPluginStore(), port, actor: ACTOR }).apply(fake.ctx);
    toolOf(fake, 'plugin_bundle_refresh').handler({});
    toolOf(fake, 'plugin_toggle').handler({ pluginName: 'core-graph', action: '启用' });
    expect(fake.emitted).toHaveLength(1);
    expect(fake.emitted[0]?.eventName).toBe(PLUGIN_CAPABILITY_SETTLED);
    expect(fake.emitted[0]?.payload).toMatchObject({
      eventName: PLUGIN_CAPABILITY_SETTLED,
      behaviorRef: 'B-08',
      triggeredBy: 'FUNC-25',
      pluginName: 'core-graph',
      enabledStatus: '启用',
      capabilityStatus: '插件能力生效',
      configSource: '用户覆盖',
    });
  });

  it('显式事件收集器优先于 ctx.emit；无 emit/tools/logger 的最小宿主也能装载并完成事件发布', () => {
    const events = new InMemoryPluginEventSink();
    const fake = fakeCtx();
    const port = new LocalPluginManagerMock(DEFAULT_SEED);
    createPluginExtensionPlugin({ store: createMemoryPluginStore(), port, actor: ACTOR, events }).apply(fake.ctx);
    toolOf(fake, 'plugin_bundle_refresh').handler({});
    toolOf(fake, 'plugin_toggle').handler({ pluginName: 'core-graph', action: '启用' });
    expect(events.events).toHaveLength(1);
    expect(events.events[0]?.behaviorRef).toBe('B-08');
    expect(fake.emitted).toHaveLength(0);

    const bare = fakeCtx({ emit: false, tools: false, logger: false });
    createPluginExtensionPlugin({ store: createMemoryPluginStore(), port, actor: ACTOR }).apply(bare.ctx);
    const api = apiOf(bare);
    expect(api).toBeInstanceOf(PluginApi);
    expect(bare.tools).toHaveLength(0);
    expect(bare.logs).toHaveLength(0);
    expect(api.refreshPluginList(ACTOR).total).toBe(7);
    expect(() => api.togglePlugin(ACTOR, { pluginName: 'core-graph', action: '启用' })).not.toThrow();
    expect(() => api.togglePlugin(ACTOR, { pluginName: 'core-graph', action: '停用' })).not.toThrow();
  });

  it('宿主无 logger 时回执落 console.info；无 tools 时不注册也不回执且不抛错', () => {
    const spy = vi.spyOn(console, 'info').mockImplementation(() => {});
    try {
      const fake = fakeCtx({ logger: false });
      createPluginExtensionPlugin({ store: createMemoryPluginStore() }).apply(fake.ctx);
      expect(fake.logs).toHaveLength(0);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(String(spy.mock.calls[0]?.[0])).toContain(`${PLUGIN_EXTENSION_PLUGIN_NAME}: registered tools: `);
      expect(String(spy.mock.calls[0]?.[0])).toContain('plugin_status_export');
    } finally {
      spy.mockRestore();
    }

    const noTools = fakeCtx({ tools: false });
    createPluginExtensionPlugin({ store: createMemoryPluginStore() }).apply(noTools.ctx);
    expect(noTools.tools).toHaveLength(0);
    expect(noTools.logs).toEqual([]);
    expect(apiOf(noTools)).toBeInstanceOf(PluginApi);
  });

  it('runtimeConfig 覆盖构造配置（主体、仓储与端口）', () => {
    const fake = fakeCtx();
    const constructorStore = createMemoryPluginStore();
    const runtimeStore = createMemoryPluginStore();
    const port = new LocalPluginManagerMock(DEFAULT_SEED);
    createPluginExtensionPlugin({
      store: constructorStore,
      actor: { actorId: 'constructor', roles: [] },
    }).apply(fake.ctx, {
      store: runtimeStore,
      port,
      actor: { actorId: 'runtime', roles: ['ROLE-05'] },
    });
    toolOf(fake, 'plugin_bundle_refresh').handler({});
    expect(constructorStore.bundles.list()).toEqual([]);
    expect(runtimeStore.bundles.list()).toHaveLength(4);
    expect(runtimeStore.bundles.list().every((item) => item.createdBy === 'runtime')).toBe(true);
    expect(runtimeStore.packages.list()).toHaveLength(7);
  });

  it('缺省 JSON 文件仓储按 dataFile 落盘并可跨实例复用', () => {
    const dir = mkdtempSync(join(tmpdir(), 'plugin-extension-'));
    dirs.push(dir);
    const dataFile = join(dir, 'plugin-extension.json');
    expect(DEFAULT_PLUGIN_DATA_FILE).toBe('data/plugin-extension.json');
    const first = fakeCtx();
    createPluginExtensionPlugin({
      dataFile,
      port: new LocalPluginManagerMock(DEFAULT_SEED),
      actor: ACTOR,
    }).apply(first.ctx);
    toolOf(first, 'plugin_bundle_refresh').handler({});
    toolOf(first, 'plugin_bundle_install').handler({ bundleName: 'skill-suite' });

    const second = fakeCtx();
    createPluginExtensionPlugin({ dataFile }).apply(second.ctx);
    const api = apiOf(second);
    const persisted = api.listPlugins(ACTOR);
    expect(persisted.total).toBe(7);
    expect(persisted.rows.find((row) => row.pluginName === 'skill-runner')?.installStatus).toBe('已安装');
  });

  it('ctx.effect 注册作用域销毁清理：dispose 注销 8 个工具并移除服务，重复销毁幂等', () => {
    const fake = fakeCtx();
    createPluginExtensionPlugin({
      store: createMemoryPluginStore(),
      port: new LocalPluginManagerMock(DEFAULT_SEED),
      actor: ACTOR,
    }).apply(fake.ctx);
    expect(fake.tools).toHaveLength(8);
    expect(fake.provided.has(PLUGIN_EXTENSION_SERVICE_KEY)).toBe(true);
    expect(fake.disposers).toHaveLength(1);

    fake.dispose();
    expect(fake.tools).toEqual([]);
    expect(fake.provided.has(PLUGIN_EXTENSION_SERVICE_KEY)).toBe(false);
    expect(fake.disposers).toEqual([]);

    expect(() => fake.dispose()).not.toThrow();
    expect(fake.tools).toEqual([]);
    expect(fake.provided.has(PLUGIN_EXTENSION_SERVICE_KEY)).toBe(false);
  });

  it('最小宿主缺少 effect/unregister/removeService 钩子时装载不抛错且保持既有注册行为', () => {
    const provided = new Map<string, unknown>();
    const tools: string[] = [];
    const minimal = {
      provide(name: string, service: unknown) {
        provided.set(name, service);
      },
      tools: {
        register(tool: ToolDefinitionLike) {
          tools.push(tool.name);
        },
      },
      logger: { info: () => {} },
    };
    expect(() =>
      createPluginExtensionPlugin({ store: createMemoryPluginStore() }).apply(minimal),
    ).not.toThrow();
    expect(provided.has(PLUGIN_EXTENSION_SERVICE_KEY)).toBe(true);
    expect(tools).toHaveLength(8);
  });

  it('默认导出即单例插件', () => {
    expect(pluginExtensionPlugin.name).toBe(PLUGIN_EXTENSION_PLUGIN_NAME);
    const fake = fakeCtx();
    pluginExtensionPlugin.apply(fake.ctx, { store: createMemoryPluginStore() });
    expect(apiOf(fake)).toBeInstanceOf(PluginApi);
    expect(fake.tools).toHaveLength(8);
  });
});

describe('cordis 挂载入口（Node barrel）与包声明', () => {
  it('包根导出 default 插件对象与 inject=[tools]', () => {
    expect(nodeBarrel.default).toBe(pluginExtensionPlugin);
    expect(nodeBarrel.default.name).toBe(PLUGIN_EXTENSION_PLUGIN_NAME);
    expect(nodeBarrel.default.inject).toEqual(['tools']);
    expect(typeof nodeBarrel.default.apply).toBe('function');
    expect(nodeBarrel.inject).toEqual(['tools']);
    expect(PLUGIN_EXTENSION_PLUGIN_INJECT).toEqual(['tools']);
    expect(createPluginExtensionPlugin().inject).toEqual(['tools']);
  });

  it('package.json 插件声明与运行时注册台账逐字一致', () => {
    const fake = fakeCtx();
    createPluginExtensionPlugin({ store: createMemoryPluginStore() }).apply(fake.ctx);
    expect(packageJson.name).toBe('@ontology-harness/plugin-extension');
    expect(packageJson.ontologyHarness.plugin.id).toBe(PLUGIN_EXTENSION_PLUGIN_NAME);
    expect(packageJson.ontologyHarness.plugin.runtime).toBe('host');
    expect(packageJson.ontologyHarness.plugin.entry).toBe('./lib/index.js');
    expect(packageJson.ontologyHarness.plugin.provides).toEqual([PLUGIN_EXTENSION_SERVICE_KEY]);
    expect(packageJson.ontologyHarness.plugin.tools).toHaveLength(8);
    expect(fake.tools.map((tool) => tool.name).sort()).toEqual([...packageJson.ontologyHarness.plugin.tools].sort());
    expect(packageJson.exports['./package.json']).toBe('./package.json');
    expect(packageJson.peerDependenciesMeta['@deepseek-ai/dsh']).toEqual({ optional: true });
    expect(packageJson.scripts.build).toBe('tsc -b && node ../../../scripts/bundle-package.mjs');
    expect(packageJson.scripts.test).toBe('vitest run');
  });

  it('C-03 域包独立性：src 仅依赖 @ontology-harness/contracts、相对路径与 node 内置模块', () => {
    const files = listSourceFiles(SOURCE_DIR);
    expect(files.length).toBeGreaterThan(5);
    const disallowed: string[] = [];
    let importCount = 0;
    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      const specifiers = [
        ...content.matchAll(/(?:from|import)\s+['"]([^'"]+)['"]/g),
        ...content.matchAll(/export\s+\*\s+from\s+['"]([^'"]+)['"]/g),
      ].map((match) => match[1] as string);
      for (const specifier of specifiers) {
        importCount += 1;
        const allowed =
          specifier === '@ontology-harness/contracts' ||
          specifier.startsWith('./') ||
          specifier.startsWith('../') ||
          specifier.startsWith('node:');
        if (!allowed) disallowed.push(`${file}: ${specifier}`);
      }
    }
    expect(importCount).toBeGreaterThan(20);
    expect(disallowed).toEqual([]);
    expect(files.some((file) => file.endsWith('plugin.ts'))).toBe(true);
  });
});
