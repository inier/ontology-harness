import { EventEmitter } from 'node:events';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  clearState,
  isPidAlive,
  isPortInUse,
  readState,
  runCommand,
  spawnDetached,
  stopProcess,
  waitForPortRelease,
  writeState,
} from '../lib/process.mjs';

function fakeSocket() {
  const socket = new EventEmitter() as EventEmitter & {
    destroy: () => void;
    setTimeout: (ms: number, cb: () => void) => void;
    timer?: () => void;
  };
  socket.destroy = vi.fn();
  socket.setTimeout = (_ms, cb) => {
    socket.timer = cb;
  };
  return socket;
}

function fakeChild(pid = 4321) {
  const child = new EventEmitter() as EventEmitter & Record<string, unknown>;
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.pid = pid;
  child.kill = vi.fn();
  child.unref = vi.fn();
  return child;
}

describe('端口占用探测', () => {
  it('connect 视为占用，error 视为空闲', async () => {
    const busy = fakeSocket();
    const busyPromise = isPortInUse(3080, { connect: () => busy });
    busy.emit('connect');
    await expect(busyPromise).resolves.toBe(true);
    expect(busy.destroy).toHaveBeenCalled();

    const free = fakeSocket();
    const freePromise = isPortInUse(3080, { connect: () => free });
    free.emit('error', new Error('ECONNREFUSED'));
    await expect(freePromise).resolves.toBe(false);
  });

  it('超时按空闲处理且只结算一次', async () => {
    const socket = fakeSocket();
    const promise = isPortInUse(3080, { connect: () => socket, timeoutMs: 5 });
    socket.timer?.();
    socket.emit('connect');
    await expect(promise).resolves.toBe(false);
  });
});

describe('状态文件', () => {
  it('读取合法状态，损坏/缺失/无 pid 均视为无状态', () => {
    const read = () => JSON.stringify({ pid: 123, port: 3080, url: 'http://h/' });
    expect(readState('/state.json', { read })).toMatchObject({ pid: 123 });
    expect(readState('/state.json', { read: () => '{bad json' })).toBeUndefined();
    expect(readState('/state.json', { read: () => '{"port":3080}' })).toBeUndefined();
    expect(
      readState('/state.json', {
        read: () => {
          throw new Error('ENOENT');
        },
      }),
    ).toBeUndefined();
  });

  it('写入前建目录，清理走 force', () => {
    const mkdir = vi.fn();
    const write = vi.fn();
    const state = { pid: 1, port: 3080, url: 'http://h/' };
    expect(writeState('/home/runtime-state.json', state, { mkdir, write })).toBe(state);
    expect(mkdir).toHaveBeenCalledWith(path.dirname('/home/runtime-state.json'), { recursive: true });
    expect(String(write.mock.calls[0]?.[1])).toContain('"pid": 1');
    const rm = vi.fn();
    clearState('/home/runtime-state.json', { rm });
    expect(rm).toHaveBeenCalledWith('/home/runtime-state.json', { force: true });
  });
});

describe('pid 存活判定', () => {
  it('信号 0 成功即存活，ESRCH 即已退出，EPERM 视为存活', () => {
    expect(isPidAlive(10, { kill: () => true })).toBe(true);
    expect(
      isPidAlive(10, {
        kill: () => {
          throw Object.assign(new Error('no such process'), { code: 'ESRCH' });
        },
      }),
    ).toBe(false);
    expect(
      isPidAlive(10, {
        kill: () => {
          throw Object.assign(new Error('permission'), { code: 'EPERM' });
        },
      }),
    ).toBe(true);
  });

  it('非法 pid 直接判否，不发信号', () => {
    const kill = vi.fn();
    expect(isPidAlive(0, { kill })).toBe(false);
    expect(isPidAlive(-1, { kill })).toBe(false);
    expect(isPidAlive(1.5, { kill })).toBe(false);
    expect(kill).not.toHaveBeenCalled();
  });
});

describe('前台命令执行', () => {
  it('收集 stdout/stderr 并回调，close 后返回退出码', async () => {
    const child = fakeChild();
    const onStdout = vi.fn();
    const onStderr = vi.fn();
    const promise = runCommand({ command: 'node', args: ['x'], cwd: '/repo' }, {
      spawn: () => child,
      onStdout,
      onStderr,
    });
    (child.stdout as EventEmitter).emit('data', 'out');
    (child.stderr as EventEmitter).emit('data', 'err');
    child.emit('close', 0, null);
    await expect(promise).resolves.toEqual({ code: 0, signal: null, stdout: 'out', stderr: 'err' });
    expect(onStdout).toHaveBeenCalledWith('out');
    expect(onStderr).toHaveBeenCalledWith('err');
  });

  it('spawn error 直接拒绝', async () => {
    const child = fakeChild();
    const promise = runCommand({ command: 'missing', args: [], cwd: '/repo' }, { spawn: () => child });
    child.emit('error', new Error('ENOENT'));
    await expect(promise).rejects.toThrowError('ENOENT');
  });

  it('超时杀进程并拒绝，且只结算一次', async () => {
    const child = fakeChild();
    const promise = runCommand({ command: 'node', args: [], cwd: '/repo' }, {
      spawn: () => child,
      timeoutMs: 5,
    });
    await expect(promise).rejects.toThrowError(/超时/);
    expect(child.kill).toHaveBeenCalledWith('SIGTERM');
    child.emit('close', 0, null);
  });
});

describe('后台启动', () => {
  it('日志走文件描述符，进程 detached 且 unref', () => {
    const child = fakeChild(777);
    const spawn = vi.fn(() => child);
    const result = spawnDetached({ command: 'node', args: ['bin.js'], cwd: '/repo' }, {
      spawn,
      env: { DSH_HOME: '/home' },
      stdoutFd: 11,
      stderrFd: 12,
    });
    expect(result).toBe(child);
    const options = spawn.mock.calls[0]?.[2] as Record<string, unknown>;
    expect(options['detached']).toBe(true);
    expect(options['shell']).toBe(false);
    expect(options['stdio']).toEqual(['ignore', 11, 12]);
    expect(child.unref).toHaveBeenCalled();
  });
});

describe('停止流程', () => {
  it('进程不存在时返回 not-running，不发信号', async () => {
    const kill = vi.fn();
    await expect(stopProcess(1, { kill, isAlive: () => false })).resolves.toBe('not-running');
    expect(kill).not.toHaveBeenCalled();
  });

  it('SIGTERM 后退出返回 stopped', async () => {
    const kill = vi.fn();
    let alive = true;
    const outcome = await stopProcess(9, {
      kill,
      isAlive: () => alive,
      sleep: async () => {
        alive = false;
      },
      now: () => 0,
      timeoutMs: 1000,
    });
    expect(outcome).toBe('stopped');
    expect(kill).toHaveBeenCalledWith(9, 'SIGTERM');
  });

  it('超时未退出返回 timeout', async () => {
    let clock = 0;
    const outcome = await stopProcess(9, {
      kill: vi.fn(),
      isAlive: () => true,
      sleep: async () => {
        clock += 600;
      },
      now: () => clock,
      timeoutMs: 1000,
    });
    expect(outcome).toBe('timeout');
  });
});
describe('停止后端口释放等待', () => {
  it('立即释放时只探测一次', async () => {
    const portInUse = vi.fn(async () => false);
    const sleep = vi.fn(async () => {});
    await expect(waitForPortRelease(3080, { portInUse, sleep, now: () => 0 })).resolves.toBe(true);
    expect(portInUse).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('延迟释放时轮询到空闲为止', async () => {
    let probes = 0;
    const slept: number[] = [];
    const released = await waitForPortRelease(3080, {
      portInUse: async () => (probes += 1) < 3,
      sleep: async (ms: number) => {
        slept.push(ms);
      },
      now: () => probes * 100,
      timeoutMs: 1000,
      intervalMs: 250,
    });
    expect(released).toBe(true);
    expect(slept).toEqual([250, 250]);
  });

  it('超时仍被占用则返回 false，不无限等待', async () => {
    let clock = 0;
    const released = await waitForPortRelease(3080, {
      portInUse: async () => true,
      sleep: async () => {
        clock += 400;
      },
      now: () => clock,
      timeoutMs: 1000,
      intervalMs: 250,
    });
    expect(released).toBe(false);
    expect(clock).toBe(1200);
  });
});
