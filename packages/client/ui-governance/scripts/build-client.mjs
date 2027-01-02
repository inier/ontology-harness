import { build } from 'esbuild';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 浏览器模块身份必须等于包名：宿主按包名解析 Client 入口 */
export const CLIENT_MODULE_ID = '@ontology-harness/ui-governance';
export const BROWSER_ENTRY_RELATIVE = 'lib/client.js';

/** Host 侧 Typert 生成物：组合包挂载后 typert-loader 自动发现，Client 侧须内联同一份描述符 */
export const REMOTE_SPECIFIER = '@ontology-harness/governance-observability/remote';

const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONTRACTS_ENTRY = path.resolve(PACKAGE_DIR, '../../shared/contracts/src/index.ts');
const CLIENT_KIT_DIR = path.resolve(PACKAGE_DIR, '../client-kit');
const HOST_REMOTE_ENTRY = path.resolve(PACKAGE_DIR, '../../governance/observability/lib/typert.remote-client.js');

/**
 * 平台 module table 的基线身份。官方夹具 `apps/web/tests/fixtures/plugins/fixture-live-client`
 * 未声明任何 `dsh.client.external` 就能 `require('react')` 与
 * `require('@deepseek-ai/dsh-client-ui-primitives')`，故这两者属基线，不进 external 台账；
 * 但打包必须留给宿主，否则浏览器里会出现第二份 React 与第二套 primitives。
 */
export const BASELINE_EXTERNALS = ['react', '@deepseek-ai/dsh-client-ui-primitives'];

/**
 * 宿主 Loader 契约：`window.__ModuleLoader__.load({ id, factory })`，
 * factory 收到惰性 require 并返回该模块的 exports。
 * 自有 workspace 源码（contracts、client-kit、Host 生成的 remote 客户端）全部内联，
 * 只有基线身份 React / 官方 primitives 经 require 向 module table 取，避免重复实例。
 */
export function wrapClientFactory(moduleId, bundledCode, cssText = '') {
  return [
    ';(function () {',
    "  'use strict';",
    `  var MODULE_ID = ${JSON.stringify(moduleId)};`,
    ...(cssText === '' ? [] : [
      `  var CSS_TEXT = ${JSON.stringify(cssText)};`,
      "  if (typeof document !== 'undefined' && document.getElementById('ontology-harness-client-styles') === null) {",
      "    var style = document.createElement('style');",
      "    style.id = 'ontology-harness-client-styles';",
      '    style.textContent = CSS_TEXT;',
      '    document.head.appendChild(style);',
      '  }',
    ]),
    '  function factory(require) {',
    '    var module = { exports: {} };',
    '    var exports = module.exports;',
    bundledCode,
    '    return module.exports;',
    '  }',
    '  var loader = globalThis.__ModuleLoader__;',
    "  if (!loader || typeof loader.load !== 'function') {",
    "    throw new Error('[' + MODULE_ID + '] window.__ModuleLoader__.load 不可用，Client 入口无法注册');",
    '  }',
    '  loader.load({ id: MODULE_ID, factory: factory });',
    '})();',
    '',
  ].join('\n');
}

/** 精确 specifier → workspace 源码入口；esbuild alias 会前缀匹配子路径，故这里用 exact 映射 */
export function workspaceSources({ remoteEntry = HOST_REMOTE_ENTRY } = {}) {
  const entries = new Map([
    ['@ontology-harness/client-kit', path.join(CLIENT_KIT_DIR, 'src', 'index.ts')],
    ['@ontology-harness/client-kit/browser', path.join(CLIENT_KIT_DIR, 'src', 'browser-kit.ts')],
    ['@ontology-harness/client-kit/testing', path.join(CLIENT_KIT_DIR, 'src', 'testing.ts')],
    [REMOTE_SPECIFIER, remoteEntry],
  ]);
  return {
    name: 'ontology-harness-workspace-sources',
    setup(pluginBuild) {
      pluginBuild.onResolve({ filter: /^@ontology-harness\// }, (args) => {
        const target = entries.get(args.path);
        if (target === undefined) return undefined;
        if (args.path === REMOTE_SPECIFIER && !existsSync(target)) {
          return {
            errors: [{
              text: `缺少 Typert 生成物 ${target}：请先产出 Host 侧 exports["./remote"]，再打包 Client`,
            }],
          };
        }
        return { path: target };
      });
    },
  };
}

export async function buildClientBundle({ packageDir = PACKAGE_DIR } = {}) {
  const result = await build({
    absWorkingDir: packageDir,
    entryPoints: [path.join(packageDir, 'src', 'client.ts')],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'browser',
    target: 'es2022',
    legalComments: 'none',
    logLevel: 'silent',
    outdir: path.join(packageDir, 'lib'),
    entryNames: 'client',
    loader: { '.module.css': 'local-css' },
    external: BASELINE_EXTERNALS,
    plugins: [workspaceSources()],
    alias: { '@ontology-harness/contracts': CONTRACTS_ENTRY },
  });
  const output = result.outputFiles.find((file) => file.path.endsWith('.js'));
  if (!output) throw new Error('esbuild 未产出 Client 浏览器产物');
  const cssText = result.outputFiles.find((file) => file.path.endsWith('.css'))?.text ?? '';
  return wrapClientFactory(CLIENT_MODULE_ID, output.text, cssText);
}

export async function writeClientBundle(options = {}) {
  const packageDir = options.packageDir ?? PACKAGE_DIR;
  const code = await buildClientBundle(options);
  const target = path.join(packageDir, BROWSER_ENTRY_RELATIVE);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, code, 'utf8');
  return { path: target, bytes: Buffer.byteLength(code, 'utf8') };
}

const invokedDirectly =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  writeClientBundle()
    .then((result) => {
      console.log(`client bundle: ${result.path} (${result.bytes} bytes)`);
    })
    .catch((error) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    });
}
