import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  BROWSER_ENTRY_RELATIVE,
  CLIENT_MODULE_ID,
  buildClientBundle,
  wrapClientFactory,
  writeClientBundle,
} from '../scripts/build-client.mjs';
import { ONTOLOGY_UI_PLUGIN_ID, ontologyClientManifest, uiOntologyPlugin } from '../src/client.js';
import * as nodeBarrel from '../src/index.js';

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

  it('writeClientBundle 落盘到 exports 声明的浏览器入口且内容与打包一致', async () => {
    const result = await writeClientBundle();
    expect(result.path).toBe(path.join(PACKAGE_DIR, BROWSER_ENTRY_RELATIVE));
    expect(result.bytes).toBeGreaterThan(0);
    const written = readFileSync(result.path, 'utf8');
    expect(Buffer.byteLength(written, 'utf8')).toBe(result.bytes);
    evaluate(written);
    expect((captured.at(-1) as Captured).id).toBe(CLIENT_MODULE_ID);
  }, 60000);

  it('直接执行分支在进程内也成立：argv[1] 指向本脚本即落盘并打印', async () => {
    const script = path.join(PACKAGE_DIR, 'scripts', 'build-client.mjs');
    const argv = process.argv;
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    process.argv = [argv[0] as string, script];
    try {
      // 查询串只用于绕开 ESM 模块缓存，fileURLToPath 会忽略它，故直接执行判定仍成立
      await import('../scripts/build-client.mjs?direct-invocation');
      // 成功打印与失败打印竞速：打包一报错就立刻结束等待，把 esbuild 原文交给下面的断言，
      // 而不是让固定长超时把真实失败掩盖成「等待超时」。成功判据不变。
      await vi.waitFor(() => {
        expect(log.mock.calls.length + error.mock.calls.length).toBeGreaterThan(0);
      }, { timeout: 60000 });
      expect(error.mock.calls.map((call) => call.map(String).join(' '))).toEqual([]);
      expect(String(log.mock.calls[0]?.[0])).toContain('client bundle:');
    } finally {
      process.argv = argv;
      log.mockRestore();
      error.mockRestore();
    }
  }, 60000);

  it('作为 CLI 直接执行时产出产物并打印落盘信息（pnpm build 走的就是这条路径）', async () => {
    const child = spawnSync(
      process.execPath,
      [path.join(PACKAGE_DIR, 'scripts', 'build-client.mjs')],
      { cwd: PACKAGE_DIR, encoding: 'utf8', shell: false },
    );
    expect(child.status).toBe(0);
    expect(child.stdout).toContain('client bundle:');
    expect(child.stdout).toContain(BROWSER_ENTRY_RELATIVE.split('/').join(path.sep));
  }, 60000);
});
describe('cordis 挂载入口（Node barrel）', () => {
  it('包根必须导出 default 插件对象，否则 registry.plugin 判 invalid plugin 且 entry 无 fiber', () => {
    const plugin = (nodeBarrel as { default?: { name: string; apply: unknown } }).default;
    expect(plugin).toBe(uiOntologyPlugin);
    expect(plugin?.name).toBe(ONTOLOGY_UI_PLUGIN_ID);
    expect(typeof plugin?.apply).toBe('function');
  });
});
