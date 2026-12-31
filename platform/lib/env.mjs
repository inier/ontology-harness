import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RUNTIME_VERSION = JSON.parse(
  readFileSync(new URL('../runtime-version.json', import.meta.url), 'utf8'),
);
export const PLATFORM_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REPO_ROOT = path.resolve(PLATFORM_DIR, '..');

/** 上游 engines.node `^24.22.3 || >=26.13.1`：24.x 与 26.x 各有下限，25 及更低 major 不在范围内 */
export function isSupportedNode(version) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(version));
  if (!match) return false;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (major === 24) return minor > 22 || (minor === 22 && patch >= 3);
  if (major === 26) return minor > 13 || (minor === 13 && patch >= 1);
  return major > 26;
}

export function assertSupportedNode(version) {
  if (!isSupportedNode(version)) {
    throw new Error(
      `Node ${version} 不受支持：DSH ${RUNTIME_VERSION.dshVersion} 要求 ${RUNTIME_VERSION.nodeRange}`,
    );
  }
  return version;
}

export function parsePort(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return RUNTIME_VERSION.defaultPort;
  }
  const text = String(raw).trim();
  if (!/^\d+$/.test(text)) {
    throw new Error(`DSH_PORT 必须是 1~65535 的整数，收到「${text}」`);
  }
  const port = Number(text);
  if (port < 1 || port > 65535) {
    throw new Error(`DSH_PORT 必须是 1~65535 的整数，收到「${text}」`);
  }
  return port;
}

/**
 * 解析平台运行环境。DSH_BIN 优先于 DSH_SOURCE_DIR；都未设置时走 npm 隔离安装模式。
 * 路径一律用 node:path 解析，不拼 shell 字符串，Windows 与 POSIX 行为一致。
 */
export function resolvePlatformEnv({
  env = process.env,
  repoRoot = REPO_ROOT,
  nodeVersion = process.version,
} = {}) {
  assertSupportedNode(nodeVersion);
  const root = path.resolve(repoRoot);
  const dshHome = env.DSH_HOME ? path.resolve(env.DSH_HOME) : path.join(root, '.dsh-home');
  const profileName = RUNTIME_VERSION.profileName;
  const dshBin = env.DSH_BIN ? path.resolve(env.DSH_BIN) : undefined;
  const dshSourceDir = env.DSH_SOURCE_DIR ? path.resolve(env.DSH_SOURCE_DIR) : undefined;
  const mode = dshBin ? 'bin' : dshSourceDir ? 'source' : 'npm';
  return {
    repoRoot: root,
    dshHome,
    profilesDir: path.join(dshHome, 'profiles'),
    profileDir: path.join(dshHome, 'profiles', profileName),
    logsDir: path.join(dshHome, 'logs'),
    stateFile: path.join(dshHome, 'runtime-state.json'),
    runtimeDir: path.join(PLATFORM_DIR, '.runtime'),
    observabilityPatch: path.join(PLATFORM_DIR, 'cordis.observability.yml'),
    stdoutLog: path.join(dshHome, 'logs', 'web-stdout.log'),
    stderrLog: path.join(dshHome, 'logs', 'web-stderr.log'),
    dumpConfigFile: path.join(dshHome, 'logs', 'dump-config.yml'),
    profileName,
    baseProfile: RUNTIME_VERSION.baseProfile,
    port: parsePort(env.DSH_PORT),
    mode,
    dshBin,
    dshSourceDir,
    nodeVersion,
  };
}

/** 传给 DSH 子进程的环境：只覆盖 DSH_HOME，不写入任何凭据 */
export function childEnv(platformEnv, baseEnv = process.env) {
  return { ...baseEnv, DSH_HOME: platformEnv.dshHome };
}