import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  PLUGIN_CAPABILITY_SETTLED,
  type CordisContextLike,
  type PluginDomainEvent,
} from '@ontology-harness/contracts';
import {
  DEFAULT_PLUGIN_DATA_FILE,
  LocalPluginManagerMock,
  PLUGIN_EXTENSION_PLUGIN_INJECT,
  PLUGIN_EXTENSION_PLUGIN_NAME,
  PLUGIN_EXTENSION_SERVICE_KEY,
  createMemoryPluginStore,
  createPluginExtensionPlugin,
  inject as hostInject,
  type ActorContext,
  type PluginApi,
} from '@ontology-harness/plugin-extension';
import {
  PLUGIN_MENU,
  PLUGIN_PANEL_ID,
  PLUGIN_PANEL_ORDER,
  PLUGIN_SCREENS,
  PLUGIN_UI_PLUGIN_ID,
  PLUGIN_UI_SERVICE_KEY,
  pluginClientManifest,
  uiPluginPlugin,
} from '@ontology-harness/ui-plugin';
import {
  CORDIS_PATCH_FILE,
  EXISTING_FUNCTIONAL_BLOCK_SPECS,
  PLUGIN_DEMO_ACTOR,
  PLUGIN_DEMO_SEED,
  PLUGIN_EXTENSION_BUNDLE_ID,
  PLUGIN_EXTENSION_FUNCTIONAL_BLOCK_SPEC,
  assertFunctionalBlocksAudit,
  auditFunctionalBlocks,
  createFunctionalBlockSeed,
  mountPluginHost,
  parseCordisPatchRows,
  pluginExtensionBundle,
  resolveRepoRoot,
} from '../src/index.js';

interface BundleManifestJson {
  name: string;
  version: string;
  files: string[];
  exports: Record<string, unknown>;
  dsh: { bundle: { patch: string | string[] } };
  ontologyHarness: {
    bundle: {
      id: string;
      plugins: { package: string; runtime: string; version: string }[];
    };
  };
}

interface HostManifestJson {
  name: string;
  version: string;
  exports: Record<string, unknown>;
  ontologyHarness: {
    plugin: {
      id: string;
      runtime: string;
      entry: string;
      provides: string[];
      tools: string[];
    };
  };
}

interface ClientManifestJson {
  name: string;
  version: string;
  exports: Record<string, { types?: string; default?: string } | string>;
  dsh: { client: { platform: string; inject: string[] } };
  ontologyHarness: {
    client: {
      id: string;
      runtime: string;
      entry: string;
      menus: string[];
      screens: string[];
    };
  };
}

function readJson<T>(relativePath: string): T {
  const target = fileURLToPath(new URL(relativePath, import.meta.url));
  return JSON.parse(readFileSync(target, 'utf8')) as T;
}

const bundleJson = readJson<BundleManifestJson>('../package.json');
const hostJson = readJson<HostManifestJson>('../../../plugin/extension/package.json');
const clientJson = readJson<ClientManifestJson>('../../../client/ui-plugin/package.json');
const patchText = readFileSync(
  fileURLToPath(new URL(`../${CORDIS_PATCH_FILE}`, import.meta.url)),
  'utf8',
);
const insertedRows = parseCordisPatchRows(patchText);

describe('插件扩展域 DSH 组合包声明一致性', () => {
  it('bundle id 与 package.json dsh.bundle 一致，插件清单逐项相同', () => {
    expect(PLUGIN_EXTENSION_BUNDLE_ID).toBe('plugin-extension');
    expect(bundleJson.name).toBe('@ontology-harness/plugin-extension-bundle');
    expect(bundleJson.ontologyHarness.bundle.id).toBe(pluginExtensionBundle.id);
    expect(bundleJson.ontologyHarness.bundle.plugins).toEqual([...pluginExtensionBundle.plugins]);
  });

  it('dsh.bundle.patch 指向随包发布的补丁文件并按约定导出子路径', () => {
    expect(pluginExtensionBundle.patch).toBe(`./${CORDIS_PATCH_FILE}`);
    expect(bundleJson.dsh.bundle.patch).toBe(pluginExtensionBundle.patch);
    expect(bundleJson.exports[`./${CORDIS_PATCH_FILE}`]).toBe(`./${CORDIS_PATCH_FILE}`);
    expect(bundleJson.files).toContain(CORDIS_PATCH_FILE);
    expect(bundleJson.files).toContain('lib');
    expect(bundleJson.files).toContain('src');
    expect(bundleJson.files).toContain('README.md');
    expect(existsSync(fileURLToPath(new URL(`../${CORDIS_PATCH_FILE}`, import.meta.url)))).toBe(true);
  });

  it('组合包只挂载 host 与 client 两个插件，版本与被挂载包一致', () => {
    expect(pluginExtensionBundle.plugins).toEqual([
      { package: hostJson.name, runtime: 'host', version: hostJson.version },
      { package: clientJson.name, runtime: 'client', version: clientJson.version },
    ]);
  });

  it('cordis.patch.yml 恰有两条 insert 行：id/name/dataFile 与清单一致且无多余字段', () => {
    expect(insertedRows).toHaveLength(2);
    expect(insertedRows.map((row) => row.id)).toEqual(['plugin-extension', 'ui-plugin']);
    expect(insertedRows.map((row) => row.name)).toEqual([
      '@ontology-harness/plugin-extension',
      '@ontology-harness/ui-plugin',
    ]);
    expect(insertedRows[0]?.config?.dataFile).toBe(DEFAULT_PLUGIN_DATA_FILE);
    expect(insertedRows[1]?.config).toBeUndefined();
    for (const row of insertedRows) {
      expect(Object.keys(row).sort()).toEqual(
        row.config === undefined ? ['id', 'name'] : ['config', 'id', 'name'],
      );
    }
    for (const row of insertedRows) {
      expect(Object.keys(row.config ?? {})).toEqual(row.config === undefined ? [] : ['dataFile']);
    }
  });

  it('Host 插件 manifest 声明的服务键与 8 个工具清单与实现一致', () => {
    expect(hostJson.name).toBe('@ontology-harness/plugin-extension');
    expect(hostJson.exports['.']).toEqual({
      types: './lib/types/index.d.ts',
      default: './lib/index.js',
    });
    expect(hostJson.ontologyHarness.plugin.id).toBe(PLUGIN_EXTENSION_PLUGIN_NAME);
    expect(hostJson.ontologyHarness.plugin.runtime).toBe('host');
    expect(hostJson.ontologyHarness.plugin.entry).toBe('./lib/index.js');
    expect(hostJson.ontologyHarness.plugin.provides).toEqual([PLUGIN_EXTENSION_SERVICE_KEY]);
    const host = mountPluginHost();
    expect(hostJson.ontologyHarness.plugin.tools).toEqual(host.tools.map((tool) => tool.name));
    expect(host.tools).toHaveLength(8);
    expect(host.tools.every((tool) => tool.name.startsWith('plugin_'))).toBe(true);
  });

  it('Host 插件按 cordis 口径声明 inject，createPluginExtensionPlugin/默认导出行为一致', () => {
    expect([...PLUGIN_EXTENSION_PLUGIN_INJECT]).toEqual(['tools']);
    expect(hostInject).toBe(PLUGIN_EXTENSION_PLUGIN_INJECT);
    const plugin = createPluginExtensionPlugin();
    expect(plugin.name).toBe(PLUGIN_EXTENSION_PLUGIN_NAME);
    expect(plugin.inject).toEqual(['tools']);
    expect(uiPluginPlugin.name).toBe(PLUGIN_UI_PLUGIN_ID);
    expect(pluginClientManifest.id).toBe(PLUGIN_UI_PLUGIN_ID);
  });

  it('Client 插件 manifest 的 web 平台、入口、菜单与两屏清单与代码一致', () => {
    expect(clientJson.name).toBe('@ontology-harness/ui-plugin');
    expect(clientJson.dsh.client.platform).toBe('web');
    expect(clientJson.dsh.client.platform).toBe(pluginClientManifest.platform);
    expect(clientJson.dsh.client.inject).toHaveLength(7);
    expect(clientJson.dsh.client.inject).toContain('@deepseek-ai/dsh-api-remote-access');
    expect(clientJson.ontologyHarness.client.id).toBe(PLUGIN_UI_PLUGIN_ID);
    expect(clientJson.ontologyHarness.client.runtime).toBe('client');
    expect(clientJson.ontologyHarness.client.entry).toBe(pluginClientManifest.entry);
    const clientExport = clientJson.exports['./client'];
    expect(typeof clientExport).toBe('object');
    expect((clientExport as { default?: string }).default).toBe('./lib/client.js');
    expect((clientExport as { types?: string }).types).toBe('./lib/types/client.d.ts');
    expect(pluginClientManifest.browserEntry).toBe('./lib/client.js');
    expect(clientJson.ontologyHarness.client.menus).toEqual(['menu-plugin']);
    expect(clientJson.ontologyHarness.client.menus).toEqual(
      pluginClientManifest.menus.map((menu) => menu.menuId),
    );
    expect(clientJson.ontologyHarness.client.screens).toEqual(
      PLUGIN_SCREENS.map((screen) => screen.screenId),
    );
    expect(PLUGIN_SCREENS.map((screen) => screen.screenId)).toEqual([
      'frmPluginManager',
      'frmPluginQuery',
    ]);
    expect(PLUGIN_MENU.menuId).toBe('menu-plugin');
    expect(PLUGIN_MENU.children.map((child) => child.screenRef)).toEqual([
      'frmPluginManager',
      'frmPluginQuery',
    ]);
    expect(PLUGIN_PANEL_ID).toBe('plugin-extension');
    expect(PLUGIN_PANEL_ORDER).toBe(60);
  });
});

describe('补丁子集解析器边界', () => {
  it('支持单引号/双引号、config 嵌套与无 config 行', () => {
    const rows = parseCordisPatchRows(
      [
        '- insert:',
        "    - id: host-a",
        "      name: '@scope/host-a'",
        '      config:',
        '        dataFile: "data/a.json"',
        '    - id: client-a',
        '      name: "@scope/client-a"',
      ].join('\n'),
    );
    expect(rows).toEqual([
      { id: 'host-a', name: '@scope/host-a', config: { dataFile: 'data/a.json' } },
      { id: 'client-a', name: '@scope/client-a' },
    ]);
  });

  it('顶层非 insert 操作或缺少顶层操作均显式报错', () => {
    expect(() => parseCordisPatchRows('- replace:\n    - id: a\n')).toThrowError(
      /仅支持顶层 - insert: 操作/,
    );
    expect(() => parseCordisPatchRows('    - id: a\n      name: b\n')).toThrowError(
      /缺少顶层 - insert:/,
    );
  });

  it('字段缺少所属行、缩进层级非法、缺分隔符、缺 id/name 均显式报错', () => {
    expect(() => parseCordisPatchRows('- insert:\n      id: orphan\n')).toThrowError(
      /字段缺少所属挂载行/,
    );
    expect(() =>
      parseCordisPatchRows('- insert:\n    - id: a\n      name: b\n          deep: c\n'),
    ).toThrowError(/不支持的缩进层级 10/);
    expect(() => parseCordisPatchRows('- insert:\n    - id a\n')).toThrowError(/缺少键值分隔符/);
    expect(() => parseCordisPatchRows('- insert:\n    - id: a\n')).toThrowError(
      /缺少 id 或 name/,
    );
  });
});

describe('功能块组合包装配核对与 D5-OPEN-05', () => {
  it('三个既有功能块声明核对通过且只读不改动声明', () => {
    const report = auditFunctionalBlocks();
    expect(report.passed).toBe(true);
    expect(report.issues).toEqual([]);
    expect(report.blocks.map((block) => block.blockId)).toEqual([
      'ontology-modeling',
      'knowledge-base',
      'skill-management',
    ]);
    expect(report.blocks.map((block) => block.name)).toEqual(['本体建模', '知识库', '技能管理']);
    expect(report.blocks.map((block) => block.hostTools.length)).toEqual([7, 16, 9]);
    expect(report.blocks.every((block) => block.passed && block.issues.length === 0)).toBe(true);
    expect(report.blocks.every((block) => block.clientScreens.length > 0)).toBe(true);
    expect(EXISTING_FUNCTIONAL_BLOCK_SPECS).toHaveLength(3);
  });

  it('插件扩展域组合包声明核对通过并纳入统一 profile 台账', () => {
    const report = auditFunctionalBlocks();
    expect(report.pluginExtension.blockId).toBe('plugin-extension');
    expect(report.pluginExtension.passed).toBe(true);
    expect(report.pluginExtension.bundlePackage).toBe('@ontology-harness/plugin-extension-bundle');
    expect(report.pluginExtension.hostTools).toHaveLength(8);
    expect(report.pluginExtension.hostTools.every((tool) => tool.startsWith('plugin_'))).toBe(true);
    expect(report.pluginExtension.clientScreens).toEqual(['frmPluginManager', 'frmPluginQuery']);
    expect(report.pluginExtension.hostProvides).toEqual([PLUGIN_EXTENSION_SERVICE_KEY]);
    expect(report.profile.bundlePackagesIncluded).toBe(true);
    expect(report.profile.clientPackagesIncluded).toBe(true);
    expect(report.profile.hostRowIdsIncluded).toBe(true);
    expect(report.profile.clientRowIdsIncluded).toBe(true);
    expect(report.profile.linkedPackagesIncluded).toBe(true);
    expect(report.profile.expectedToolsIncluded).toBe(true);
    expect(report.profile.hostToolsCount).toBe(40);
    expect(report.profile.issues).toEqual([]);
    expect(PLUGIN_EXTENSION_FUNCTIONAL_BLOCK_SPEC.blockId).toBe('plugin-extension');
    expect(() => assertFunctionalBlocksAudit(report)).not.toThrow();
  });

  it('D4 Agent 应用功能块缺失登记 D5-OPEN-05，不虚构包名也不写入统一清单', () => {
    const report = auditFunctionalBlocks();
    expect(report.absentBlocks).toHaveLength(1);
    expect(report.absentBlocks[0]).toMatchObject({
      blockId: 'agent',
      name: 'Agent 应用',
      openItem: 'D5-OPEN-05',
    });
    expect(report.absentBlocks[0]?.note).toContain('不虚构包名');
    expect(EXISTING_FUNCTIONAL_BLOCK_SPECS.map((spec) => spec.blockId)).not.toContain('agent');
    const runtimeJson = readJson<{
      bundlePackages: string[];
      clientPackages: string[];
      hostRowIds: string[];
      clientRowIds: string[];
      expectedTools: string[];
    }>('../../../../platform/runtime-version.json');
    expect(runtimeJson.bundlePackages.some((name) => name.includes('agent'))).toBe(false);
    expect(runtimeJson.clientPackages.some((name) => name.includes('agent'))).toBe(false);
    expect(runtimeJson.hostRowIds).not.toContain('agent');
    expect(runtimeJson.clientRowIds).not.toContain('agent');
    expect(runtimeJson.expectedTools.some((name) => name.startsWith('agent_'))).toBe(false);
  });

  it('契约桩种子只含三个既有功能块（3 组合包 / 6 插件项）且无 Agent 包', () => {
    const report = auditFunctionalBlocks();
    const seed = createFunctionalBlockSeed(report);
    expect(seed.bundles).toHaveLength(3);
    expect(seed.plugins).toHaveLength(6);
    expect(seed.profileEnablement).toHaveLength(3);
    expect(seed.bundles?.map((bundle) => bundle.bundleName)).toEqual([
      '@ontology-harness/ontology-harness-bundle',
      '@ontology-harness/knowledge-base-bundle',
      '@ontology-harness/skill-management-bundle',
    ]);
    expect(seed.plugins?.every((plugin) => plugin.compatStatus === '兼容')).toBe(true);
    expect([...(seed.bundles ?? []), ...(seed.plugins ?? [])].every((item) => !JSON.stringify(item).includes('agent'))).toBe(
      true,
    );
  });

  it('assertFunctionalBlocksAudit 对未通过报告抛出中文汇总错误', () => {
    const report = auditFunctionalBlocks();
    expect(() =>
      assertFunctionalBlocksAudit({ ...report, passed: false, issues: ['示例问题'] }),
    ).toThrowError('功能块装配核对未通过：示例问题');
  });

  it('resolveRepoRoot 定位到含 pnpm-workspace.yaml 与 contracts 的仓库根', () => {
    const repoRoot = resolveRepoRoot();
    expect(existsSync(path.join(repoRoot, 'pnpm-workspace.yaml'))).toBe(true);
    expect(existsSync(path.join(repoRoot, 'packages/shared/contracts/package.json'))).toBe(true);
    expect(existsSync(path.join(repoRoot, 'platform/runtime-version.json'))).toBe(true);
  });
});

describe('宿主替身装载与 cordis 配置注入', () => {
  it('mountPluginHost 通过 ctx.provide 暴露 pluginExtension 服务并注册 8 个工具', () => {
    const host = mountPluginHost();
    expect(host.tools.map((tool) => tool.name)).toEqual(hostJson.ontologyHarness.plugin.tools);
    expect(host.logs).toEqual([
      `${PLUGIN_EXTENSION_PLUGIN_NAME}: registered tools: ${hostJson.ontologyHarness.plugin.tools.join(', ')}`,
    ]);
    expect(host.api).toBe(host.services.get(PLUGIN_EXTENSION_SERVICE_KEY));
    expect(host.events).toEqual([]);
    host.dispose();
  });

  it('patch 行 config.dataFile 与运行期配置经 apply 第二参合并注入', () => {
    const provided = new Map<string, unknown>();
    const tools: string[] = [];
    const store = createMemoryPluginStore();
    const ctx: CordisContextLike = {
      provide(name, service) {
        provided.set(name, service);
      },
      tools: { register: (tool) => void tools.push(tool.name) },
      logger: { info: () => {} },
    };
    const patchedConfig = insertedRows[0]?.config ?? {};
    const plugin = createPluginExtensionPlugin({ store });
    plugin.apply(ctx, { ...patchedConfig, port: new LocalPluginManagerMock(PLUGIN_DEMO_SEED) });
    expect(provided.get(PLUGIN_EXTENSION_SERVICE_KEY)).toBeDefined();
    expect(tools).toHaveLength(8);
    const api = provided.get(PLUGIN_EXTENSION_SERVICE_KEY) as PluginApi;
    const actor: ActorContext = { ...PLUGIN_DEMO_ACTOR, roles: ['ROLE-05'] };
    expect(api.listPlugins(actor).total).toBe(0);
    expect(api.refreshPluginList(actor).total).toBe(7);
  });

  it('不注入 events 时走 ctx.emit 事件适配通道（B-08）', () => {
    const host = mountPluginHost({ useContextEmit: true });
    const actor: ActorContext = { ...PLUGIN_DEMO_ACTOR, roles: ['ROLE-05'] };
    host.api.refreshPluginList(actor);
    host.api.installBundle(actor, { bundleName: 'skill-suite' });
    host.api.togglePlugin(actor, { pluginName: 'skill-runner', action: '启用' });
    const events = host.events.filter(
      (event): event is Extract<PluginDomainEvent, { eventName: typeof PLUGIN_CAPABILITY_SETTLED }> =>
        event.eventName === PLUGIN_CAPABILITY_SETTLED,
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      eventName: PLUGIN_CAPABILITY_SETTLED,
      behaviorRef: 'B-08',
      triggeredBy: 'FUNC-25',
      pluginName: 'skill-runner',
      enabledStatus: '启用',
      capabilityStatus: '插件能力生效',
      configSource: '用户覆盖',
      occurredAt: PLUGIN_DEMO_ACTOR.now,
    });
    host.dispose();
  });

  it('Client 插件对象提供 plugin-ui 服务且不修改宿主其他服务', () => {
    const provided = new Map<string, unknown>();
    uiPluginPlugin.apply?.({
      provide(name, service) {
        provided.set(name, service);
      },
    });
    expect(provided.get(PLUGIN_UI_SERVICE_KEY)).toBe(pluginClientManifest);
    expect(provided.size).toBe(1);
  });
});
