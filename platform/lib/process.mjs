import { spawn as nodeSpawn } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 端口占用探测：被占用时不静默换端口，由调用方明确失败 */
export function isPortInUse(port, { host = '127.0.0.1', timeoutMs = 1000, connect = net.connect } = {}) {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    let settled = false;
    const done = (inUse) => {
      if (settled) return;
      settled = true;
      socket.destroy?.();
      resolve(inUse);
    };
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
    socket.setTimeout?.(timeoutMs, () => done(false));
  });
}

/**
 * 进程退出后监听套接字可能短暂仍被占用（Windows 上子进程/回收延迟），
 * 立即探测会把正常停止误判成失败，故做有界等待。
 */
export async function waitForPortRelease(
  port,
  { portInUse = isPortInUse, sleep = defaultSleep, now = Date.now, timeoutMs = 10000, intervalMs = 250 } = {},
) {
  const deadline = now() + timeoutMs;
  for (;;) {
    if (!(await portInUse(port))) return true;
    if (now() >= deadline) return false;
    await sleep(intervalMs);
  }
}

export function readState(stateFile, { read = readFileSync } = {}) {
  try {
    const parsed = JSON.parse(read(stateFile, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || !Number.isInteger(parsed.pid)) return undefined;
    return parsed;
  } catch {
    return undefined;
  }
}

export function writeState(stateFile, state, { mkdir = mkdirSync, write = writeFileSync } = {}) {
  mkdir(path.dirname(stateFile), { recursive: true });
  write(stateFile, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  return state;
}

export function clearState(stateFile, { rm = rmSync } = {}) {
  rm(stateFile, { force: true });
}

export function isPidAlive(pid, { kill = process.kill } = {}) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

/** 前台执行（安装 / dump-config）：收集输出并支持超时杀进程 */
export function runCommand(spec, { spawn = nodeSpawn, env, timeoutMs = 180000, onStdout, onStderr } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(spec.command, spec.args, {
      cwd: spec.cwd,
      env,
      shell: false,
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    let timer;
    const settle = (fn, arg) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      fn(arg);
    };
    child.stdout?.on('data', (chunk) => {
      const text = String(chunk);
      stdout += text;
      onStdout?.(text);
    });
    child.stderr?.on('data', (chunk) => {
      const text = String(chunk);
      stderr += text;
      onStderr?.(text);
    });
    child.once('error', (error) => settle(reject, error));
    child.once('close', (code, signal) => settle(resolve, { code, signal, stdout, stderr }));
    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        child.kill?.('SIGTERM');
        settle(reject, new Error(`命令超时（${timeoutMs}ms）：${spec.command}`));
      }, timeoutMs);
    }
  });
}

/** 后台启动：日志落文件，进程脱离当前脚本存活 */
export function spawnDetached(spec, { spawn = nodeSpawn, env, stdoutFd, stderrFd } = {}) {
  const child = spawn(spec.command, spec.args, {
    cwd: spec.cwd,
    env,
    shell: false,
    windowsHide: true,
    detached: true,
    stdio: ['ignore', stdoutFd ?? 'ignore', stderrFd ?? 'ignore'],
  });
  child.unref?.();
  return child;
}

/** 上游无 stop 子命令 / pid 文件 / 健康端点，停止由本层自行管理 */
export async function stopProcess(
  pid,
  {
    kill = process.kill,
    isAlive = (target) => isPidAlive(target, { kill }),
    sleep = defaultSleep,
    now = Date.now,
    timeoutMs = 15000,
    intervalMs = 200,
  } = {},
) {
  if (!isAlive(pid)) return 'not-running';
  kill(pid, 'SIGTERM');
  const deadline = now() + timeoutMs;
  while (now() < deadline) {
    if (!isAlive(pid)) return 'stopped';
    await sleep(intervalMs);
  }
  return isAlive(pid) ? 'timeout' : 'stopped';
}