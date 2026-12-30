import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import {
  BROWSER_ENTRY_RELATIVE,
  CLIENT_MODULE_ID,
  buildClientBundle,
  wrapClientFactory,
} from '../scripts/build-client.mjs';
import { ONTOLOGY_UI_PLUGIN_ID, ontologyClientManifest } from '../src/client.js';

const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packageJson = JSON.parse(readFileSync(path.join(PACKAGE_DIR, 'package.json'), 'utf8')) as {
  exports: Record<string, Record<string, string>>;
  dsh: { client: { id: string; platform: string; entry: string } };
  scripts: Record<string, string>;
};

interface Captured {
  id: string;
  exports: Record<string, unknown>;
}

const captured: Captured[] = [];
const loader = {
  load(entry: { id: string; factory: (require: (id: string) => unknown) => Record<string, unknown> }) {
    captured.push({
      id: entry.id,
      exports: entry.factory((id: string) => {
        throw new Error(`本项目 Client 不应存在外部模块依赖：${id}`);
      }),
    });
  },
};

function evaluate(code: string): void {
  (globalThis as { __ModuleLoader__?: unknown }).__ModuleLoader__ = loader;
  try {
    new Function(code)();
  } finally {
    delete (globalThis as { __ModuleLoader__?: unknown }).__ModuleLoader__;
  }
}

afterAll(() => {
  delete (globalThis as { __ModuleLoader__?: unknown }).__ModuleLoader__;
});

describe('Client 宿主装载声明（GAP-01/02）', () => {
  it('dsh.client 声明 platform=web，缺省会被上游 parseDshClient 拒绝', () => {
    expect(packageJson.dsh.client.platform).toBe('web');
    expect(ontologyClientManifest.platform).toBe('web');
    expect(packageJson.dsh.client.id).toBe(ONTOLOGY_UI_PLUGIN_ID);
  });

  it('exports["./client"].default 指向浏览器产物，Node 侧 import 仍指向 tsc 产物', () => {
    const clientExport = packageJson.exports['./client'] as Record<string, string>;
    expect(clientExport['default']).toBe(`./${BROWSER_ENTRY_RELATIVE}`);
    expect(clientExport['import']).toBe(ontologyClientManifest.entry);
    expect(ontologyClientManifest.browserEntry).toBe(`./${BROWSER_ENTRY_RELATIVE}`);
    expect(packageJson.dsh.client.entry).toBe(ontologyClientManifest.entry);
  });

  it('构建脚本同时产出 tsc 与浏览器产物', () => {
    expect(packageJson.scripts['build']).toContain('scripts/build-client.mjs');
    expect(packageJson.scripts['build:client']).toBe('node scripts/build-client.mjs');
  });
});

describe('Client 浏览器 closure-factory 产物（GAP-03）', () => {
  it('外壳按 window.__ModuleLoader__.load({id,factory}) 注册，factory 返回 exports', () => {
    const code = wrapClientFactory(CLIENT_MODULE_ID, 'module.exports = { marker: 42 };');
    expect(code).toContain('__ModuleLoader__');
    expect(code).toContain('loader.load({ id: MODULE_ID, factory: factory })');
    evaluate(code);
    const entry = captured.at(-1) as Captured;
    expect(entry.id).toBe(CLIENT_MODULE_ID);
    expect(entry.exports).toEqual({ marker: 42 });
  });

  it('加载器缺失时显式抛错，不静默失败', () => {
    const code = wrapClientFactory(CLIENT_MODULE_ID, 'module.exports = {};');
    delete (globalThis as { __ModuleLoader__?: unknown }).__ModuleLoader__;
    expect(() => new Function(code)()).toThrowError(/__ModuleLoader__\.load 不可用/);
  });

  it('真实打包内联全部依赖，浏览器侧无需外部 require', async () => {
    const code = await buildClientBundle();
    expect(code).toContain(CLIENT_MODULE_ID);
    expect(code).not.toMatch(/require\(["']@ontology-harness\//);
    expect(code).not.toMatch(/require\(["']node:/);
    evaluate(code);
    const entry = captured.at(-1) as Captured;
    expect(entry.id).toBe(CLIENT_MODULE_ID);
    const plugin = entry.exports['default'] as { name: string; apply: unknown };
    expect(plugin.name).toBe(ONTOLOGY_UI_PLUGIN_ID);
    expect(typeof plugin.apply).toBe('function');
    const manifest = entry.exports['ontologyClientManifest'] as { platform: string; screens: unknown[] };
    expect(manifest.platform).toBe('web');
    expect(manifest.screens).toHaveLength(4);
  }, 60000);
});