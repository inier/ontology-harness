import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { runCli } from './lib/cli.mjs';
import { buildDshCommand, webStartArgs } from './lib/dsh-command.mjs';
import { childEnv, resolvePlatformEnv } from './lib/env.mjs';
import { isPidAlive, isPortInUse, readState, spawnDetached, writeState } from './lib/process.mjs';
import { parseReadyLine } from './lib/ready.mjs';

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function readOrEmpty(file, read) {
  try {
    return read(file, 'utf8');
  } catch {
    return '';
  }
}

/** 就绪判据只认 stdout 的 `dsh web: <url>?token=...` 行；进程先退出或超时都算失败 */
export async function waitForReady({
  file,
  read = readFileSync,
  sleep = defaultSleep,
  now = Date.now,
  isAlive,
  timeoutMs = 180000,
  intervalMs = 300,
}) {
  const deadline = now() + timeoutMs;
  for (;;) {
    const ready = parseReadyLine(readOrEmpty(file, read));
    if (ready) return { status: 'ready', ready };
    if (isAlive && !isAlive()) return { status: 'exited' };
    if (now() >= deadline) return { status: 'timeout' };
    await sleep(intervalMs);
  }
}

export async function main({
  env = process.env,
  nodeVersion = process.version,
  log = console.log,
  spawn = spawnDetached,
  read = readFileSync,
  exists = existsSync,
  mkdir = mkdirSync,
  write = writeFileSync,
  open = openSync,
  close = closeSync,
  sleep = defaultSleep,
  now = Date.now,
  kill = process.kill,
  portInUse = isPortInUse,
  writeState: writeStateImpl = writeState,
  readState: readStateImpl = readState,
  readyTimeoutMs = 180000,
} = {}) {
  const platformEnv = resolvePlatformEnv({ env, nodeVersion });
  const existing = readStateImpl(platformEnv.stateFile, { read });
  if (existing && isPidAlive(existing.pid, { kill })) {
    log(`平台已在运行（pid=${existing.pid}）：${existing.url}`);
    log('如需重启请先执行 pnpm platform:stop');
    return 0;
  }

  if (await portInUse(platformEnv.port)) {
    log(`端口 ${platformEnv.port} 已被占用，未启动。请释放该端口或设置 DSH_PORT 后重试（不静默换端口）`);
    return 1;
  }

  mkdir(platformEnv.logsDir, { recursive: true });
  const spec = buildDshCommand(platformEnv, webStartArgs(platformEnv.profileName, platformEnv.port, [platformEnv.observabilityPatch]), { exists });
  const stdoutFd = open(platformEnv.stdoutLog, 'w');
  const stderrFd = open(platformEnv.stderrLog, 'w');
  let child;
  try {
    child = spawn(spec, { env: childEnv(platformEnv, env), stdoutFd, stderrFd });
  } finally {
    close(stdoutFd);
    close(stderrFd);
  }
  if (!child?.pid) {
    log('DSH 子进程未能启动');
    return 1;
  }

  const outcome = await waitForReady({
    file: platformEnv.stdoutLog,
    read,
    sleep,
    now,
    isAlive: () => isPidAlive(child.pid, { kill }),
    timeoutMs: readyTimeoutMs,
  });

  if (outcome.status !== 'ready') {
    const stderrTail = readOrEmpty(platformEnv.stderrLog, read).split(/\r?\n/).slice(-15).join('\n');
    if (outcome.status === 'timeout') {
      kill(child.pid, 'SIGTERM');
      log(`等待就绪超时（${readyTimeoutMs}ms），已终止 pid=${child.pid}`);
    } else {
      log(`DSH 进程在就绪前退出（pid=${child.pid}）`);
    }
    if (stderrTail.trim()) log(stderrTail);
    return 1;
  }

  const { ready } = outcome;
  const pageUrl = new URL(ready.url);
  pageUrl.searchParams.delete('token');
  writeStateImpl(
    platformEnv.stateFile,
    {
      pid: child.pid,
      port: ready.port,
      url: pageUrl.href,
      mode: platformEnv.mode,
      startedAt: new Date(now()).toISOString(),
    },
    { mkdir, write },
  );
  log(`平台已就绪：${ready.url}`);
  log(`日志：${platformEnv.stdoutLog}`);
  log('停止：pnpm platform:stop；健康检查：pnpm platform:smoke');
  return 0;
}

await runCli(import.meta.url, main);