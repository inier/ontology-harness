import { readFileSync, rmSync } from 'node:fs';
import { runCli } from './lib/cli.mjs';
import { resolvePlatformEnv } from './lib/env.mjs';
import { clearState, isPortInUse, readState, stopProcess, waitForPortRelease } from './lib/process.mjs';

export async function main({
  env = process.env,
  nodeVersion = process.version,
  log = console.log,
  read = readFileSync,
  kill = process.kill,
  rm = rmSync,
  stop = stopProcess,
  portInUse = isPortInUse,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  portWaitMs = 10000,
  readState: readStateImpl = readState,
  clearState: clearStateImpl = clearState,
} = {}) {
  const platformEnv = resolvePlatformEnv({ env, nodeVersion });
  const state = readStateImpl(platformEnv.stateFile, { read });
  if (!state) {
    log('平台未在运行（无状态文件），无需停止');
    return 0;
  }

  const outcome = await stop(state.pid, { kill });
  if (outcome === 'timeout') {
    log(`pid=${state.pid} 未在超时内退出，状态文件保留以便重试`);
    return 1;
  }
  clearStateImpl(platformEnv.stateFile, { rm });
  if (outcome === 'not-running') {
    log(`pid=${state.pid} 已不存在（陈旧状态），已清理状态文件`);
  } else {
    log(`平台已停止（pid=${state.pid}）`);
  }

  const port = state.port ?? platformEnv.port;
  if (!(await waitForPortRelease(port, { portInUse, sleep, timeoutMs: portWaitMs }))) {
    log(`端口 ${port} 仍被占用，可能有其他进程持有`);
    return 1;
  }
  return 0;
}

await runCli(import.meta.url, main);