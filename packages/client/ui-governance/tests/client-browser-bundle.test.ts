import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import {
  BASELINE_EXTERNALS,
  BROWSER_ENTRY_RELATIVE,
  CLIENT_MODULE_ID,
  REMOTE_SPECIFIER,
  wrapClientFactory,
  workspaceSources,
} from '../scripts/build-client.mjs';
import { GOVERNANCE_UI_PLUGIN_ID, governanceClientManifest } from '../src/client.js';
import { uiGovernanceHostPlugin } from '../src/index.js';
import * as nodeBarrel from '../src/index.js';

const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packageJson = JSON.parse(readFileSync(path.join(PACKAGE_DIR, 'package.json'), 'utf8')) as {
  exports: Record<string, Record<string, string>>;
  dsh: { client: { platform: string; inject: string[] } };
  ontologyHarness: {
    client: { id: string; entry: string; menus: string[]; screens: string[] };
  };
  scripts: Record<string, string>;
};

const SCRATCH_DIR = mkdtempSync(path.join(tmpdir(), 'oh-gov-client-bundle-'));
const PRESENT_REMOTE = path.join(SCRATCH_DIR, 'present.remote-client.js');
const ABSENT_REMOTE = path.join(SCRATCH_DIR, 'absent.remote-client.js');
writeFileSync(PRESENT_REMOTE, 'export {};\n', 'utf8');

afterAll(() => {
  rmSync(SCRATCH_DIR, { recursive: true, force: true });
  delete (globalThis as { __ModuleLoader__?: unknown }).__ModuleLoader__;
});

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

type Resolved = { path?: string; errors?: { text: string }[] } | undefined;
type Resolver = (args: { path: string }) => Resolved;

/** 取出插件注册的 onResolve 回调，直接喂 specifier，不经 esbuild */
function resolverOf(remoteEntry?: string): Resolver {
  const plugin = remoteEntry === undefined ? workspaceSources() : workspaceSources({ remoteEntry });
  let resolver: Resolver | undefined;
  plugin.setup({
    onResolve: (_options: unknown, callback: Resolver) => {
      resolver = callback;
    },
  });
  if (resolver === undefined) throw new Error('workspaceSources 未注册 onResolve');
  return resolver;
}

describe('治理观测 Client 宿主装载声明（与本体/知识库域同口径）', () => {
  it('dsh.client 声明 platform=web 且 id/entry/menus/screens 与 manifest 一致', () => {
    expect(packageJson.dsh.client.platform).toBe('web');
    expect(governanceClientManifest.platform).toBe('web');
    expect(packageJson.ontologyHarness.client.id).toBe(GOVERNANCE_UI_PLUGIN_ID);
    expect(packageJson.ontologyHarness.client.entry).toBe(governanceClientManifest.entry);
    expect(packageJson.ontologyHarness.client.menus).toEqual(
      governanceClientManifest.menus.map((menu) => menu.menuId),
    );
    expect(packageJson.ontologyHarness.client.screens).toEqual(
      governanceClientManifest.screens.map((screen) => screen.screenId),
    );
  });

  it('exports["./client"].default 指向浏览器产物，Node 侧 import 仍指向 tsc 产物', () => {
    const clientExport = packageJson.exports['./client'] as Record<string, string>;
    expect(clientExport['default']).toBe('./' + BROWSER_ENTRY_RELATIVE);
    expect(packageJson.exports['.']?.['default']).toBe('./lib/index.js');
    expect(governanceClientManifest.browserEntry).toBe('./' + BROWSER_ENTRY_RELATIVE);
    expect(CLIENT_MODULE_ID).toBe('@ontology-harness/ui-governance');
  });

  it('构建脚本同时产出 tsc 与浏览器产物', () => {
    expect(packageJson.scripts['build']).toContain('scripts/bundle-package.mjs');
    expect(packageJson.scripts['build:client']).toBe('node scripts/build-client.mjs');
  });
});

describe('治理观测 Client closure-factory 外壳', () => {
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
    delete (globalThis as { __ModuleLoader__?: unknown }).__ModuleLoader__;
    expect(() => new Function(code)()).toThrowError(/__ModuleLoader__\.load 不可用/);
  });

  it('基线 external 恰为 React 与官方 primitives，自有源码一律内联', () => {
    expect(BASELINE_EXTERNALS).toEqual(['react', '@deepseek-ai/dsh-client-ui-primitives']);
  });
});

describe('workspace 源码精确映射（exact 而非前缀）', () => {
  it('三个 client-kit 身份各自解析到对应 src 入口且文件真实存在', () => {
    const resolve = resolverOf(PRESENT_REMOTE);
    const expected: Record<string, string> = {
      '@ontology-harness/client-kit': 'index.ts',
      '@ontology-harness/client-kit/browser': 'browser-kit.ts',
      '@ontology-harness/client-kit/testing': 'testing.ts',
    };
    for (const [specifier, file] of Object.entries(expected)) {
      const resolved = resolve({ path: specifier }) as { path: string };
      expect(resolved.path).toBe(path.resolve(PACKAGE_DIR, '..', 'client-kit', 'src', file));
      expect(existsSync(resolved.path)).toBe(true);
    }
  });

  it('未列入映射的自有子路径返回 undefined，不被前缀匹配吞掉', () => {
    const resolve = resolverOf(PRESENT_REMOTE);
    expect(resolve({ path: '@ontology-harness/client-kit/unknown' })).toBeUndefined();
    expect(resolve({ path: '@ontology-harness/governance-observability' })).toBeUndefined();
    expect(resolve({ path: '@ontology-harness/governance-observability/typert' })).toBeUndefined();
  });

  it('Host 侧 remote 生成物存在时解析到该文件', () => {
    const resolve = resolverOf(PRESENT_REMOTE);
    expect(resolve({ path: REMOTE_SPECIFIER })).toEqual({ path: PRESENT_REMOTE });
  });

  it('remote 生成物缺失时给出可执行中文错误，不产出半成品 bundle', () => {
    const resolve = resolverOf(ABSENT_REMOTE);
    const resolved = resolve({ path: REMOTE_SPECIFIER }) as { errors: { text: string }[] };
    expect(resolved.errors).toHaveLength(1);
    expect(resolved.errors[0]?.text).toContain('缺少 Typert 生成物');
    expect(resolved.errors[0]?.text).toContain(ABSENT_REMOTE);
    expect(resolved.errors[0]?.text).toContain('再打包 Client');
  });
});

describe('cordis 挂载入口（Node barrel）', () => {
  it('包根必须导出 default 插件对象，否则 registry.plugin 判 invalid plugin', () => {
    const plugin = (nodeBarrel as { default?: { name: string; apply: unknown } }).default;
    expect(plugin).toBe(uiGovernanceHostPlugin);
    expect(plugin?.name).toBe(GOVERNANCE_UI_PLUGIN_ID);
    expect(typeof plugin?.apply).toBe('function');
  });
});
