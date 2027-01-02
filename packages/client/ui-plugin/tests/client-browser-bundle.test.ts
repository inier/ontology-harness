import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BROWSER_ENTRY_RELATIVE,
  CLIENT_MODULE_ID,
  buildClientBundle,
  wrapClientFactory,
  writeClientBundle,
} from '../scripts/build-client.mjs';
import { PLUGIN_UI_PLUGIN_ID, PLUGIN_UI_SERVICE_KEY, pluginClientManifest } from '../src/client.js';

const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packageJson = JSON.parse(readFileSync(path.join(PACKAGE_DIR, 'package.json'), 'utf8')) as {
  exports: Record<string, Record<string, string>>;
  scripts: Record<string, string>;
  ontologyHarness: { client: { id: string; screens: string[] } };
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
        throw new Error('外壳单测不应触发外部 require：' + id);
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

afterEach(() => {
  delete (globalThis as { __ModuleLoader__?: unknown }).__ModuleLoader__;
  captured.length = 0;
});

describe('插件扩展域 Client 宿主装载声明与打包外壳', () => {
  it('exports["./client"].default 指向浏览器产物且模块身份等于包名', () => {
    expect(CLIENT_MODULE_ID).toBe('@ontology-harness/ui-plugin');
    expect(BROWSER_ENTRY_RELATIVE).toBe('lib/client.js');
    expect(packageJson.exports['./client']?.default).toBe('./' + BROWSER_ENTRY_RELATIVE);
    expect(pluginClientManifest.browserEntry).toBe('./' + BROWSER_ENTRY_RELATIVE);
    expect(packageJson.scripts['build:client']).toBe('node scripts/build-client.mjs');
    expect(packageJson.ontologyHarness.client.id).toBe(PLUGIN_UI_PLUGIN_ID);
    expect(packageJson.ontologyHarness.client.screens).toEqual(
      pluginClientManifest.screens.map((screen) => screen.screenId),
    );
  });

  it('按 window.__ModuleLoader__.load({id,factory}) 注册，factory 返回 exports', () => {
    const code = wrapClientFactory(CLIENT_MODULE_ID, 'module.exports = { marker: 42 };');
    expect(code).toContain('loader.load({ id: MODULE_ID, factory: factory })');
    evaluate(code);
    const entry = captured.at(-1) as Captured;
    expect(entry.id).toBe(CLIENT_MODULE_ID);
    expect(entry.exports).toEqual({ marker: 42 });
  });

  it('加载器缺失时显式抛错，不静默失败', () => {
    const code = wrapClientFactory(CLIENT_MODULE_ID, 'module.exports = {};');
    expect(() => new Function(code)()).toThrowError(/__ModuleLoader__\.load 不可用/);
  });

  it('buildClientBundle 产出可装载的单文件 IIFE，factory 导出插件对象与清单', async () => {
    const code = await buildClientBundle();
    expect(code).toContain(CLIENT_MODULE_ID);
    expect(code).toContain('window.__ModuleLoader__');
    evaluate(code);
    const entry = captured.at(-1) as Captured;
    expect(entry.id).toBe(CLIENT_MODULE_ID);
    const provided = new Map<string, unknown>();
    const plugin = entry.exports.default as {
      name: string;
      apply(ctx: { provide(name: string, service: unknown): void }): void;
    };
    expect(typeof plugin.apply).toBe('function');
    plugin.apply({
      provide(name, service) {
        provided.set(name, service);
      },
    });
    expect(plugin.name).toBe(PLUGIN_UI_PLUGIN_ID);
    expect(provided.get(PLUGIN_UI_SERVICE_KEY)).toEqual(pluginClientManifest);
  }, 60000);

  it('writeClientBundle 落盘到 exports 声明的浏览器入口且内容与打包一致', async () => {
    const result = await writeClientBundle();
    expect(result.path).toBe(path.join(PACKAGE_DIR, BROWSER_ENTRY_RELATIVE));
    expect(result.bytes).toBeGreaterThan(0);
    const code = readFileSync(result.path, 'utf8');
    expect(code).toBe(await buildClientBundle());
    evaluate(code);
    expect((captured.at(-1) as Captured).id).toBe(CLIENT_MODULE_ID);
  }, 60000);

  it('直接执行构建脚本时打印产物路径与字节数', () => {
    const stdout = execFileSync(process.execPath, [path.join(PACKAGE_DIR, 'scripts', 'build-client.mjs')], {
      cwd: PACKAGE_DIR,
      encoding: 'utf8',
    });
    expect(stdout).toContain('client bundle:');
    expect(stdout).toContain(path.join(PACKAGE_DIR, BROWSER_ENTRY_RELATIVE));
  }, 60000);
});
