import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { CordisContextLike, ToolDefinitionLike } from '@ontology-harness/contracts';
import {
  DEFAULT_KNOWLEDGE_DATA_FILE,
  KNOWLEDGE_PLUGIN_NAME,
  KNOWLEDGE_SERVICE_KEY,
  createKnowledgePlugin,
  createMemoryKnowledgeStore,
} from '@ontology-harness/knowledge-base';
import {
  KNOWLEDGE_SCREENS,
  KNOWLEDGE_UI_PLUGIN_ID,
  KNOWLEDGE_UI_SERVICE_KEY,
  knowledgeClientManifest,
  uiKnowledgePlugin,
} from '@ontology-harness/ui-knowledge';
import { CORDIS_PATCH_FILE, KNOWLEDGE_BASE_BUNDLE_ID, knowledgeBaseBundle } from '../src/index.js';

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
 * 不复用 D1 的受限 YAML 编解码器，保持知识库域包独立性（C-03）。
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
  ontologyHarness: {
    bundle: {
      id: string;
      plugins: { package: string; runtime: string; version: string }[];
    };
  };
};
const hostJson = readJson('../../../knowledge/knowledge-base/package.json') as {
  name: string;
  version: string;
  dsh: { plugin: { id: string; runtime: string; entry: string; provides: string[]; tools: string[] } };
  ontologyHarness: {
    plugin: { id: string; runtime: string; entry: string; provides: string[]; tools: string[] };
  };
};
const clientJson = readJson('../../../client/ui-knowledge/package.json') as {
  name: string;
  version: string;
  exports: Record<string, { import?: string; default?: string }>;
  dsh: { client: { id: string; runtime: string; entry: string; menus: string[]; screens: string[] } };
  ontologyHarness: {
    client: { id: string; runtime: string; entry: string; menus: string[]; screens: string[] };
  };
};

const patch = parsePatch(
  readFileSync(fileURLToPath(new URL(`../${CORDIS_PATCH_FILE}`, import.meta.url)), 'utf8'),
);
const insertedRows = patch.flatMap((operation) => operation.insert ?? []);

describe('知识库域 DSH 组合包声明一致性', () => {
  it('bundle id 与 package.json dsh.bundle 一致，插件清单逐项相同', () => {
    expect(KNOWLEDGE_BASE_BUNDLE_ID).toBe('knowledge-base');
    expect(bundleJson.ontologyHarness.bundle.id).toBe(knowledgeBaseBundle.id);
    expect(bundleJson.ontologyHarness.bundle.plugins).toEqual([...knowledgeBaseBundle.plugins]);
    expect(bundleJson.name).toBe('@ontology-harness/knowledge-base-bundle');
  });

  it('dsh.bundle.patch 指向随包发布的补丁文件，并按 DSH 约定导出该子路径', () => {
    expect(knowledgeBaseBundle.patch).toBe(`./${CORDIS_PATCH_FILE}`);
    expect(bundleJson.dsh.bundle.patch).toBe(knowledgeBaseBundle.patch);
    expect(bundleJson.exports[`./${CORDIS_PATCH_FILE}`]).toBe(`./${CORDIS_PATCH_FILE}`);
    expect(bundleJson.files).toContain(CORDIS_PATCH_FILE);
  });

  it('组合包只挂载 host 与 client 两个插件，版本与被挂载包一致', () => {
    expect(knowledgeBaseBundle.plugins).toEqual([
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
    expect(insertedRows.map((row) => row.id)).toEqual([KNOWLEDGE_PLUGIN_NAME, KNOWLEDGE_UI_PLUGIN_ID]);
    expect(insertedRows.map((row) => row.name)).toEqual(
      knowledgeBaseBundle.plugins.map((plugin) => plugin.package),
    );
    expect(insertedRows[0]?.config?.dataFile).toBe(DEFAULT_KNOWLEDGE_DATA_FILE);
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

  it('Host 插件 manifest 声明的服务键与工具清单与实现一致', () => {
    expect(hostJson.ontologyHarness.plugin.id).toBe(KNOWLEDGE_PLUGIN_NAME);
    expect(hostJson.ontologyHarness.plugin.runtime).toBe('host');
    expect(hostJson.ontologyHarness.plugin.provides).toEqual([KNOWLEDGE_SERVICE_KEY]);
    const registered: ToolDefinitionLike[] = [];
    const ctx: CordisContextLike = {
      provide() {},
      tools: { register: (tool) => registered.push(tool) },
    };
    createKnowledgePlugin({ store: createMemoryKnowledgeStore() }).apply(ctx);
    expect(hostJson.ontologyHarness.plugin.tools).toEqual(registered.map((tool) => tool.name));
    expect(registered).toHaveLength(21);
  });

  it('Client 插件 manifest 的入口、菜单与屏幕清单与代码一致', () => {
    expect(clientJson.ontologyHarness.client.id).toBe(KNOWLEDGE_UI_PLUGIN_ID);
    expect(clientJson.ontologyHarness.client.runtime).toBe('client');
    expect(clientJson.ontologyHarness.client.entry).toBe(knowledgeClientManifest.entry);
    expect(clientJson.exports['./client']?.default).toBe(knowledgeClientManifest.entry);
    expect(clientJson.ontologyHarness.client.menus).toEqual(knowledgeClientManifest.menus.map((menu) => menu.menuId));
    expect(clientJson.ontologyHarness.client.screens).toEqual(KNOWLEDGE_SCREENS.map((screen) => screen.screenId));
  });
});

describe('知识库组合包装载（本地 DSH 契约桩，未在真实 DSH 运行时验证）', () => {
  it('两个插件同时装载后贡献两个服务并注册 21 个工具', () => {
    const provided = new Map<string, unknown>();
    const registered: ToolDefinitionLike[] = [];
    const ctx: CordisContextLike = {
      provide(name, service) {
        provided.set(name, service);
      },
      tools: { register: (tool) => registered.push(tool) },
    };
    createKnowledgePlugin({ store: createMemoryKnowledgeStore() }).apply(ctx);
    uiKnowledgePlugin.apply(ctx);
    expect([...provided.keys()]).toEqual([KNOWLEDGE_SERVICE_KEY, KNOWLEDGE_UI_SERVICE_KEY]);
    expect(registered).toHaveLength(21);
    expect(provided.get(KNOWLEDGE_UI_SERVICE_KEY)).toBe(knowledgeClientManifest);
  });

  it('cordis.patch.yml 的 config 作为运行时配置注入 Host 插件', () => {
    const provided = new Map<string, unknown>();
    const ctx: CordisContextLike = { provide: (name, service) => provided.set(name, service) };
    const store = createMemoryKnowledgeStore();
    createKnowledgePlugin().apply(ctx, { ...insertedRows[0]?.config, store });
    expect(provided.has(KNOWLEDGE_SERVICE_KEY)).toBe(true);
    expect(insertedRows[0]?.config?.dataFile).toBe(DEFAULT_KNOWLEDGE_DATA_FILE);
  });
});
