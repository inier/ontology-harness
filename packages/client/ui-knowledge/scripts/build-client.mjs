import { build } from 'esbuild';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 浏览器模块身份必须等于包名：宿主按包名解析 Client 入口 */
export const CLIENT_MODULE_ID = '@ontology-harness/ui-knowledge';
export const BROWSER_ENTRY_RELATIVE = 'lib/client.js';

const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONTRACTS_ENTRY = path.resolve(PACKAGE_DIR, '../../shared/contracts/src/index.ts');

/**
 * 宿主 Loader 契约：`window.__ModuleLoader__.load({ id, factory })`，
 * factory 收到惰性 require 并返回该模块的 exports。
 * 本项目 Client 只依赖自有 contracts（纯 TS、无 node 内置依赖），全部内联、零 external，
 * 因此 factory 不需要向 module table 查任何外部身份。
 */
export function wrapClientFactory(moduleId, bundledCode) {
  return [
    ';(function () {',
    "  'use strict';",
    `  var MODULE_ID = ${JSON.stringify(moduleId)};`,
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
    alias: { '@ontology-harness/contracts': CONTRACTS_ENTRY },
  });
  const output = result.outputFiles[0];
  if (!output) throw new Error('esbuild 未产出 Client 浏览器产物');
  return wrapClientFactory(CLIENT_MODULE_ID, output.text);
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