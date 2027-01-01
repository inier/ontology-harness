import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ONTOLOGY_SKILL_PROVIDER_NAME,
  SKILL_DISABLED,
  type CordisContextLike,
  type ToolDefinitionLike,
} from '@ontology-harness/contracts';
import {
  DEFAULT_SKILL_DATA_FILE,
  SKILL_PLUGIN_INJECT,
  SKILL_PLUGIN_NAME,
  SKILL_SERVICE_KEY,
  createMemorySkillStore,
  createSkillPlugin,
  inject,
} from '@ontology-harness/skill-management';
import {
  SKILL_SCREENS,
  SKILL_UI_PLUGIN_ID,
  SKILL_UI_SERVICE_KEY,
  skillClientManifest,
  uiSkillPlugin,
} from '@ontology-harness/ui-skill';
import {
  CORDIS_PATCH_FILE,
  SKILL_MANAGEMENT_BUNDLE_ID,
  mountSkillHost,
  skillManagementBundle,
} from '../src/index.js';

/** DSH 补丁行：id 标识 + name 为被挂载包名，runtime/entry 由被挂载包自身声明 */
interface PatchRow {
  id: string;
  name: string;
  config?: { dataFile?: string };
  disabled?: boolean;
}

interface PatchOperation {
  insert?: PatchRow[];
}

/**
 * 补丁解析：只解析本包用到的 `- insert:` 子集（行 id/name/config.dataFile）。
 * 不复用 D1 的受限 YAML 编解码器，保持技能管理域包独立性（C-03）。
 */
function parsePatch(text: string): PatchOperation[] {
  const operations: PatchOperation[] = [];
  let rows: PatchRow[] | undefined;
  let row: PatchRow | undefined;
  let nested: 'config' | undefined;

  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith('#')) continue;
    const indent = line.length - line.trimStart().length;
    if (indent === 0) {
      expect(trimmed).toBe('- insert:');
      rows = [];
      operations.push({ insert: rows });
      row = undefined;
      nested = undefined;
      continue;
    }
    if (!rows) throw new Error('补丁行缺少 insert 操作');
    if (indent === 4 && trimmed.startsWith('- ')) {
      const [key, value] = splitPair(trimmed.slice(2));
      row = { [key]: unquote(value) } as unknown as PatchRow;
      rows.push(row);
      nested = undefined;
      continue;
    }
    if (!row) throw new Error('补丁字段缺少所属行');
    const [key, value] = splitPair(trimmed);
    if (indent === 6) {
      if (value.length === 0) {
        expect(key).toBe('config');
        row.config = {};
        nested = 'config';
      } else {
        (row as unknown as Record<string, unknown>)[key] = unquote(value);
        nested = undefined;
      }
      continue;
    }
    if (indent === 8 && nested === 'config' && row.config) {
      row.config[key as 'dataFile'] = unquote(value);
    }
  }
  return operations;
}

function splitPair(text: string): [string, string] {
  const position = text.indexOf(':');
  return [text.slice(0, position).trim(), text.slice(position + 1).trim()];
}

function unquote(value: string): string {
  return value.replace(/^'(.*)'$/, '$1').replace(/^"(.*)"$/, '$1');
}

function readJson(relativePath: string): Record<string, unknown> {
  return JSON.parse(readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8')) as Record<string, unknown>;
}

const bundleJson = readJson('../package.json') as {
  name: string;
  files: string[];
  exports: Record<string, unknown>;
  dsh: {
    bundle: {
      id: string;
      patch: string | string[];
      plugins: { package: string; runtime: string; version: string }[];
    };
  };
};
const hostJson = readJson('../../../skill/management/package.json') as {
  name: string;
  version: string;
  dsh: { plugin: { id: string; runtime: string; entry: string; provides: string[]; tools: string[] } };
};
const clientJson = readJson('../../../client/ui-skill/package.json') as {
  name: string;
  version: string;
  exports: Record<string, { import: string; default?: string }>;
  dsh: {
    client: {
      id: string;
      platform: string;
      runtime: string;
      entry: string;
      menus: string[];
      screens: string[];
    };
  };
};

const patch = parsePatch(
  readFileSync(fileURLToPath(new URL(`../${CORDIS_PATCH_FILE}`, import.meta.url)), 'utf8'),
);
const insertedRows = patch.flatMap((operation) => operation.insert ?? []);

describe('技能管理域 DSH 组合包声明一致性', () => {
  it('bundle id 与 package.json dsh.bundle 一致，插件清单逐项相同', () => {
    expect(SKILL_MANAGEMENT_BUNDLE_ID).toBe('skill-management');
    expect(bundleJson.ontologyHarness.bundle.id).toBe(skillManagementBundle.id);
    expect(bundleJson.ontologyHarness.bundle.plugins).toEqual([...skillManagementBundle.plugins]);
    expect(bundleJson.name).toBe('@ontology-harness/skill-management-bundle');
  });

  it('dsh.bundle.patch 指向随包发布的补丁文件，并按 DSH 约定导出该子路径', () => {
    expect(skillManagementBundle.patch).toBe(`./${CORDIS_PATCH_FILE}`);
    expect(bundleJson.dsh.bundle.patch).toBe(skillManagementBundle.patch);
    expect(bundleJson.exports[`./${CORDIS_PATCH_FILE}`]).toBe(`./${CORDIS_PATCH_FILE}`);
    expect(bundleJson.files).toContain(CORDIS_PATCH_FILE);
  });

  it('组合包只挂载 host 与 client 两个插件，版本与被挂载包一致', () => {
    expect(skillManagementBundle.plugins).toEqual([
      { package: hostJson.name, runtime: 'host', version: hostJson.version },
      { package: clientJson.name, runtime: 'client', version: clientJson.version },
    ]);
  });

  it('cordis.patch.yml 是 DSH 操作数组：一次 insert 两行，行 id/name 与清单一致', () => {
    expect(CORDIS_PATCH_FILE).toBe('cordis.patch.yml');
    expect(existsSync(fileURLToPath(new URL(`../${CORDIS_PATCH_FILE}`, import.meta.url)))).toBe(true);
    expect(Array.isArray(patch)).toBe(true);
    expect(patch).toHaveLength(1);
    expect(patch[0]?.insert).toHaveLength(2);
    expect(insertedRows.map((row) => row.id)).toEqual([SKILL_PLUGIN_NAME, SKILL_UI_PLUGIN_ID]);
    expect(insertedRows.map((row) => row.name)).toEqual(
      skillManagementBundle.plugins.map((plugin) => plugin.package),
    );
    expect(insertedRows[0]?.config?.dataFile).toBe(DEFAULT_SKILL_DATA_FILE);
    expect(insertedRows[1]?.config).toBeUndefined();
    expect(insertedRows.every((row) => row.disabled === undefined)).toBe(true);
  });

  it('补丁行不携带 runtime/entry/package 等非 DSH 字段', () => {
    for (const row of insertedRows) {
      expect(Object.keys(row).sort()).toEqual(
        row.config === undefined ? ['id', 'name'] : ['config', 'id', 'name'],
      );
    }
    for (const operation of patch) {
      expect(Object.keys(operation)).toEqual(['insert']);
    }
  });

  it('Host 插件 manifest 声明的服务键与 9 个工具清单与实现一致', () => {
    expect(hostJson.ontologyHarness.plugin.id).toBe(SKILL_PLUGIN_NAME);
    expect(hostJson.ontologyHarness.plugin.runtime).toBe('host');
    expect(hostJson.ontologyHarness.plugin.provides).toEqual([SKILL_SERVICE_KEY]);
    const host = mountSkillHost();
    expect(hostJson.ontologyHarness.plugin.tools).toEqual(host.tools.map((tool) => tool.name));
    expect(host.tools).toHaveLength(9);
    expect(host.tools.every((tool) => tool.name.startsWith('skill_'))).toBe(true);
  });

  it('Host 插件按 cordis 口径声明 inject，ctx.tools 与 ctx.skills 缺一即静默失效', () => {
    expect([...SKILL_PLUGIN_INJECT]).toEqual(['tools', 'skills']);
    expect(inject).toBe(SKILL_PLUGIN_INJECT);
    expect(createSkillPlugin().inject).toBe(SKILL_PLUGIN_INJECT);
  });

  it('Client 插件 manifest 的 web 平台、入口、菜单与屏幕清单与代码一致', () => {
    expect(clientJson.ontologyHarness.client.id).toBe(SKILL_UI_PLUGIN_ID);
    expect(clientJson.dsh.client.platform).toBe('web');
    expect(clientJson.dsh.client.platform).toBe(skillClientManifest.platform);
    expect(clientJson.ontologyHarness.client.runtime).toBe('client');
    expect(clientJson.ontologyHarness.client.entry).toBe(skillClientManifest.entry);
    expect(clientJson.exports['./client']?.default).toBe(skillClientManifest.entry);
    expect(clientJson.exports['./client']?.default).toBe(skillClientManifest.browserEntry);
    expect(clientJson.ontologyHarness.client.menus).toEqual(skillClientManifest.menus.map((menu) => menu.menuId));
    expect(clientJson.ontologyHarness.client.screens).toEqual(SKILL_SCREENS.map((screen) => screen.screenId));
    expect(SKILL_SCREENS.map((screen) => screen.screenId)).toEqual([
      'frmSkillSourceList',
      'frmSkillList',
      'frmSkillQuery',
    ]);
  });
});

describe('技能管理组合包装载（本地 DSH 契约桩，未在真实 DSH 运行时验证）', () => {
  it('两个插件同时装载后贡献两个服务、注册 9 个工具与唯一自定义 provider', () => {
    const host = mountSkillHost();
    const provided = host.services as Map<string, unknown>;
    uiSkillPlugin.apply({ provide: (name, service) => provided.set(name, service) });
    expect([...provided.keys()]).toEqual([SKILL_SERVICE_KEY, SKILL_UI_SERVICE_KEY]);
    expect(host.tools).toHaveLength(9);
    expect(provided.get(SKILL_UI_SERVICE_KEY)).toBe(skillClientManifest);
    expect(host.registry.providerNames()).toEqual([ONTOLOGY_SKILL_PROVIDER_NAME]);
    expect(host.logs).toEqual([
      `${SKILL_PLUGIN_NAME}: registered tools: ${host.tools.map((tool) => tool.name).join(', ')}`,
      `${SKILL_PLUGIN_NAME}: registered skill provider: ${ONTOLOGY_SKILL_PROVIDER_NAME}`,
    ]);
  });

  it('cordis.patch.yml 的 config 作为运行时配置注入 Host 插件', () => {
    const provided = new Map<string, unknown>();
    const ctx: CordisContextLike = { provide: (name, service) => provided.set(name, service) };
    const store = createMemorySkillStore();
    createSkillPlugin().apply(ctx, { ...insertedRows[0]?.config, store });
    expect(provided.has(SKILL_SERVICE_KEY)).toBe(true);
    expect(insertedRows[0]?.config?.dataFile).toBe(DEFAULT_SKILL_DATA_FILE);
  });

  it('运行期配置覆盖组合期配置（后续补丁层按 id 覆盖整行 config）', async () => {
    const composed = createMemorySkillStore();
    const overridden = createMemorySkillStore();
    const registered: ToolDefinitionLike[] = [];
    createSkillPlugin({ store: composed, actor: { actorId: 'composed', roles: ['ROLE-03'] } }).apply(
      { provide() {}, tools: { register: (tool) => registered.push(tool) } },
      { store: overridden, actor: { actorId: 'runtime', roles: ['ROLE-03'] } },
    );
    const source = registered.find((tool) => tool.name === 'skill_source_save');
    await source?.execute({
      sourceName: '运行期主体来源',
      sourceType: '项目目录',
      sourcePath: '.dsh/skills',
    });
    expect(overridden.sources.list()[0]?.createdBy).toBe('runtime');
    expect(overridden.sources.list()).toHaveLength(1);
    expect(composed.sources.list()).toHaveLength(0);
  });

  it('未注入 events 时改走 ctx.emit 事件通道', async () => {
    const host = mountSkillHost({ useContextEmit: true });
    const actor = { actorId: 'emit-actor', roles: ['ROLE-03', 'ROLE-AUTO-03'] };
    const saved = host.api.saveSkillSource(actor, {
      sourceName: '事件通道来源',
      sourceType: '项目目录',
      sourcePath: '.dsh/skills',
    });
    const imported = host.api.importSkill(actor, {
      sourceCode: saved.sourceCode,
      skillKey: 'emit-probe',
      displayName: '事件通道技能',
      skillDescription: '核对 ctx.emit 适配',
      versionNo: '1.0.0',
      instructionContent: '# 事件通道技能',
    });
    host.api.toggleSkill(actor, { skillCode: imported.skill.skillCode, action: '启用' });
    expect(await host.registry.list()).toHaveLength(1);
    host.api.toggleSkill(actor, { skillCode: imported.skill.skillCode, action: '停用' });
    expect(host.events.map((event) => event.eventName)).toContain(SKILL_DISABLED);
    expect(await host.registry.list()).toHaveLength(0);
  });

  it('作用域销毁执行 ctx.effect 收集的 disposer，注销 provider 注册', async () => {
    const host = mountSkillHost();
    expect(host.registry.providerNames()).toHaveLength(1);
    host.dispose();
    expect(host.registry.providerNames()).toHaveLength(0);
    expect(await host.registry.list()).toHaveLength(0);
  });
});