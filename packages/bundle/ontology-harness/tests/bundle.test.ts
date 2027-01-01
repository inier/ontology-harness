import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { CordisContextLike, ToolDefinitionLike } from '@ontology-harness/contracts';
import {
  DEFAULT_DATA_FILE,
  ONTOLOGY_PLUGIN_NAME,
  ONTOLOGY_SERVICE_KEY,
  createMemoryStore,
  createOntologyPlugin,
  parseRestrictedYaml,
} from '@ontology-harness/ontology-modeling';
import {
  ONTOLOGY_UI_PLUGIN_ID,
  ONTOLOGY_UI_SERVICE_KEY,
  ontologyClientManifest,
  uiOntologyPlugin,
} from '@ontology-harness/ui-ontology';
import { CORDIS_PATCH_FILE, ONTOLOGY_HARNESS_BUNDLE_ID, ontologyHarnessBundle } from '../src/index.js';

/** DSH 补丁行：id 标识 + name 为被挂载包名，runtime/entry 由被挂载包自身声明 */
interface PatchRow {
  id: string;
  name: string;
  config?: { dataFile?: string };
  disabled?: boolean;
}

interface PatchOperation {
  insert?: PatchRow[];
  id?: string;
  config?: Record<string, unknown>;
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
const hostJson = readJson('../../../ontology/modeling/package.json') as {
  name: string;
  version: string;
  dsh: { plugin: { id: string; runtime: string; entry: string; provides: string[]; tools: string[] } };
};
const clientJson = readJson('../../../client/ui-ontology/package.json') as {
  name: string;
  version: string;
  dsh: { client: { id: string; runtime: string; entry: string } };
};

const patch = parseRestrictedYaml(
  readFileSync(fileURLToPath(new URL(`../${CORDIS_PATCH_FILE}`, import.meta.url)), 'utf8'),
) as PatchOperation[];
const insertedRows = patch.flatMap((operation) => operation.insert ?? []);

describe('DSH 组合包声明一致性', () => {
  it('bundle id 与 package.json dsh.bundle 一致，插件清单逐项相同', () => {
    expect(ONTOLOGY_HARNESS_BUNDLE_ID).toBe('ontology-harness');
    expect(bundleJson.ontologyHarness.bundle.id).toBe(ontologyHarnessBundle.id);
    expect(bundleJson.ontologyHarness.bundle.plugins).toEqual([...ontologyHarnessBundle.plugins]);
    expect(bundleJson.name).toBe('@ontology-harness/ontology-harness-bundle');
  });

  it('dsh.bundle.patch 指向随包发布的补丁文件，并按 DSH 约定导出该子路径', () => {
    expect(ontologyHarnessBundle.patch).toBe(`./${CORDIS_PATCH_FILE}`);
    expect(bundleJson.dsh.bundle.patch).toBe(ontologyHarnessBundle.patch);
    expect(bundleJson.exports[`./${CORDIS_PATCH_FILE}`]).toBe(`./${CORDIS_PATCH_FILE}`);
    expect(bundleJson.files).toContain(CORDIS_PATCH_FILE);
  });

  it('组合包只挂载 host 与 client 两个插件，版本与被挂载包一致', () => {
    expect(ontologyHarnessBundle.plugins).toEqual([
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
    expect(insertedRows.map((row) => row.id)).toEqual([ONTOLOGY_PLUGIN_NAME, ONTOLOGY_UI_PLUGIN_ID]);
    expect(insertedRows.map((row) => row.name)).toEqual(
      ontologyHarnessBundle.plugins.map((plugin) => plugin.package),
    );
    expect(insertedRows[0]?.config?.dataFile).toBe(DEFAULT_DATA_FILE);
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
    expect(hostJson.ontologyHarness.plugin.id).toBe(ONTOLOGY_PLUGIN_NAME);
    expect(hostJson.ontologyHarness.plugin.runtime).toBe('host');
    expect(hostJson.ontologyHarness.plugin.provides).toEqual([ONTOLOGY_SERVICE_KEY]);
    const store = createMemoryStore();
    const registered: ToolDefinitionLike[] = [];
    const ctx: CordisContextLike = {
      provide() {},
      tools: { register: (tool) => registered.push(tool) },
    };
    createOntologyPlugin({ store }).apply(ctx);
    expect(hostJson.ontologyHarness.plugin.tools).toEqual(registered.map((tool) => tool.name));
  });

  it('Client 插件 manifest 的入口与代码清单一致', () => {
    expect(clientJson.ontologyHarness.client.id).toBe(ONTOLOGY_UI_PLUGIN_ID);
    expect(clientJson.ontologyHarness.client.runtime).toBe('client');
    expect(clientJson.ontologyHarness.client.entry).toBe(ontologyClientManifest.entry);
  });
});

describe('组合包装载（本地 DSH 契约桩，未在真实 DSH 运行时验证）', () => {
  it('两个插件同时装载后贡献两个服务并注册 7 个工具', () => {
    const provided = new Map<string, unknown>();
    const registered: ToolDefinitionLike[] = [];
    const ctx: CordisContextLike = {
      provide(name, service) {
        provided.set(name, service);
      },
      tools: { register: (tool) => registered.push(tool) },
    };
    createOntologyPlugin({ store: createMemoryStore() }).apply(ctx);
    uiOntologyPlugin.apply(ctx);
    expect([...provided.keys()]).toEqual([ONTOLOGY_SERVICE_KEY, ONTOLOGY_UI_SERVICE_KEY]);
    expect(registered).toHaveLength(7);
    expect(provided.get(ONTOLOGY_UI_SERVICE_KEY)).toBe(ontologyClientManifest);
  });
});