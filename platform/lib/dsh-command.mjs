import { existsSync } from 'node:fs';
import path from 'node:path';
import { RUNTIME_VERSION } from './env.mjs';

/**
 * `dsh plugin add` 把参数原样转发给 profile 目录里的 pnpm。
 * 上游 install-spec 只接受绝对路径的 link:/file:，相对路径与 workspace:* 被拒；
 * link: 的 symlink realpath 落回本仓库 node_modules，包间 workspace:* 互依仍可解析。
 */
export function linkSpec(repoRoot, relativeDir) {
  return `link:${path.resolve(repoRoot, relativeDir)}`;
}

export function linkSpecs(repoRoot) {
  return RUNTIME_VERSION.linkedPackages.map((dir) => linkSpec(repoRoot, dir));
}

export function profileInitArgs(profileName, baseProfile) {
  return ['--profile', profileName, '--from-default-profile', baseProfile, '--dump-config'];
}

export function pluginAddArgs(profileName, spec) {
  return ['plugin', '--profile', profileName, 'add', spec];
}

/** --patch 可重复，叠加在 profile 自身补丁层之后 */
export function patchArgs(patches = []) {
  return patches.flatMap((file) => ['--patch', file]);
}

export function dumpConfigArgs(profileName, patches = []) {
  return ['--profile', profileName, '--dump-config', ...patchArgs(patches)];
}

/**
 * launcher 旗标止于第一个未知 token，其后全部转发给被启动的 app，
 * 故 --patch 必须排在 --no-open/--port 之前，否则 app 会报 unknown option。
 */
export function webStartArgs(profileName, port, patches = []) {
  return ['--profile', profileName, ...patchArgs(patches), '--no-open', '--port', String(port)];
}

/** npm 模式：在隔离目录内安装锁定版本，先写自己的 package.json 避免污染仓库根 */
export function runtimePackageJson() {
  return {
    name: 'ontology-harness-platform-runtime',
    version: '0.0.0',
    private: true,
    description: '隔离安装 DSH 运行时的目录，不属于 monorepo workspace',
  };
}

export function npmInstallArgs() {
  return [
    'install',
    '--no-audit',
    '--no-fund',
    '--save-exact',
    `${RUNTIME_VERSION.dshPackage}@${RUNTIME_VERSION.dshVersion}`,
  ];
}

/** 定位 npm 的 JS 入口，用 node 直接执行，避免 Windows 下 .cmd 需要 shell 的引号问题 */
export function resolveNpmCli({ env = process.env, execPath = process.execPath, exists = existsSync } = {}) {
  const candidates = [
    env.NPM_CLI_JS,
    path.join(path.dirname(execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(path.dirname(execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ].filter((candidate) => typeof candidate === 'string' && candidate.length > 0);
  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    if (exists(resolved)) return resolved;
  }
  throw new Error('未找到 npm-cli.js，请设置 NPM_CLI_JS 指向 npm 的 bin/npm-cli.js');
}

export function buildNpmInstallCommand(platformEnv, { execPath = process.execPath, npmCli } = {}) {
  return {
    command: execPath,
    args: [npmCli ?? resolveNpmCli(), ...npmInstallArgs()],
    cwd: platformEnv.runtimeDir,
  };
}

/** 组装 dsh 调用：bin / 本地只读源码 / npm 隔离安装三种模式 */
export function buildDshCommand(
  platformEnv,
  args,
  { execPath = process.execPath, exists = existsSync } = {},
) {
  if (platformEnv.mode === 'bin') {
    return { command: platformEnv.dshBin, args: [...args], cwd: platformEnv.repoRoot };
  }
  if (platformEnv.mode === 'source') {
    const entry = path.join(platformEnv.dshSourceDir, 'apps', 'cli', 'src', 'bin.ts');
    if (!exists(entry)) {
      throw new Error(`DSH_SOURCE_DIR 下缺少 apps/cli/src/bin.ts：${entry}`);
    }
    return {
      command: execPath,
      args: ['--import', 'tsx/esm', entry, ...args],
      cwd: platformEnv.dshSourceDir,
    };
  }
  const entry = path.join(
    platformEnv.runtimeDir,
    'node_modules',
    RUNTIME_VERSION.dshPackage,
    RUNTIME_VERSION.dshBinRelative,
  );
  if (!exists(entry)) {
    throw new Error(`未安装 DSH 运行时（缺 ${entry}），请先执行 pnpm platform:install`);
  }
  return { command: execPath, args: [entry, ...args], cwd: platformEnv.repoRoot };
}