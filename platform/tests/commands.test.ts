import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { isDirectInvocation } from '../lib/cli.mjs';
import { main as installMain } from '../install.mjs';
import { main as startMain, waitForReady } from '../start.mjs';
import { main as stopMain } from '../stop.mjs';
import { main as smokeMain } from '../smoke.mjs';
import { REPO_ROOT, RUNTIME_VERSION, isSupportedNode } from '../lib/env.mjs';

const READY_LINE = 'dsh web: http://127.0.0.1:3080/?token=super-secret';
const NODE = 'v24.22.3';

function collector() {
  const lines: string[] = [];
  return { lines, log: (line: string) => lines.push(String(line)) };
}

describe('CLI 直接执行判定', () => {
  it('只有 argv[1] 指向本模块时才算直接执行', () => {
    expect(isDirectInvocation(import.meta.url, ['node', fileURLToPath(import.meta.url)])).toBe(true);
    expect(isDirectInvocation(import.meta.url, ['node', '/other/script.mjs'])).toBe(false);
    expect(isDirectInvocation(import.meta.url, ['node'])).toBe(false);
  });
});

describe('platform:install', () => {
  function harness({ mode = 'npm', fail = '' } = {}) {
    const { lines, log } = collector();
    const written: Record<string, string> = {};
    const calls: string[][] = [];
    const env: Record<string, string> =
      mode === 'source' ? { DSH_SOURCE_DIR: '/src/dsh' } : mode === 'bin' ? { DSH_BIN: '/opt/dsh' } : {};
    const run = vi.fn(async (spec: { args: string[] }) => {
      calls.push(spec.args);
      const isInstall = spec.args.includes('--save-exact');
      const isProfile = spec.args.includes('--from-default-profile');
      const isLink = spec.args.includes('add');
      const isDump = spec.args.includes('--dump-config') && !isProfile;
      if (fail === 'install' && isInstall) return { code: 1, stdout: '', stderr: 'network down' };
      if (fail === 'profile' && isProfile) return { code: 1, stdout: '', stderr: 'no template' };
      if (fail === 'link' && isLink && calls.length === 3) return { code: 1, stdout: '', stderr: 'bad spec' };
      if (fail === 'dump' && isDump) return { code: 1, stdout: '', stderr: 'dump failed' };
      return { code: 0, stdout: 'composed: tree', stderr: '' };
    });
    return {
      lines,
      written,
      calls,
      run,
      options: {
        env,
        nodeVersion: NODE,
        log,
        run,
        exists: (p: string) => p.endsWith('bin.js') || p.endsWith('bin.ts'),
        mkdir: vi.fn(),
        write: (file: string, data: string) => {
          written[file] = data;
        },
        npmCli: '/npm/bin/npm-cli.js',
      },
    };
  }

  it('npm 模式：隔离 manifest + 安装 + 建 profile + 全部 link + exporter + 落盘组合树', async () => {
    const h = harness();
    await expect(installMain(h.options)).resolves.toBe(0);
    expect(Object.keys(h.written).some((file) => file.endsWith('package.json'))).toBe(true);
    expect(Object.keys(h.written).some((file) => file.endsWith('dump-config.yml'))).toBe(true);
    const adds = RUNTIME_VERSION.linkedPackages.length + RUNTIME_VERSION.observabilityPackages.length;
    expect(h.run).toHaveBeenCalledTimes(1 + 1 + adds + 1);
    expect(h.calls.some((args) => args.includes('--save-exact'))).toBe(true);
    expect(h.calls.filter((args) => args.includes('add'))).toHaveLength(adds);
    expect(h.calls.some((args) => args.includes(RUNTIME_VERSION.observabilityPackages[0]))).toBe(true);
    expect(h.lines.join('\n')).toContain('平台安装完成');
  });

  it('link 清单覆盖 D1+D2+D3+D5 的组合包 / Host / Client，exporter 按锁定版本单独安装', async () => {
    const h = harness();
    await expect(installMain(h.options)).resolves.toBe(0);
    const specs = h.calls.filter((args) => args.includes('add')).map((args) => args[args.length - 1]);
    for (const dir of RUNTIME_VERSION.linkedPackages) {
      expect(specs).toContain(`link:${path.resolve(REPO_ROOT, dir)}`);
    }
    expect(specs.filter((spec) => spec.startsWith('link:'))).toHaveLength(RUNTIME_VERSION.linkedPackages.length);
    expect(specs).toContain(RUNTIME_VERSION.observabilityPackages[0]);
  });

  it('组合树导出叠加可观测性覆盖层，否则 exporter 行不在树里', async () => {
    const h = harness();
    await expect(installMain(h.options)).resolves.toBe(0);
    const dump = h.calls.find((args) => args.includes('--dump-config') && !args.includes('--from-default-profile'));
    expect(dump).toContain('--patch');
    expect(dump?.[dump.indexOf('--patch') + 1]).toContain('cordis.observability.yml');
  });

  it('源码模式跳过 npm 安装', async () => {
    const h = harness({ mode: 'source' });
    await expect(installMain(h.options)).resolves.toBe(0);
    expect(h.calls.some((args) => args.includes('--save-exact'))).toBe(false);
    expect(h.lines.join('\n')).toContain('模式=source');
  });

  it('bin 模式同样跳过 npm 安装', async () => {
    const h = harness({ mode: 'bin' });
    await expect(installMain(h.options)).resolves.toBe(0);
    expect(h.calls.some((args) => args.includes('--save-exact'))).toBe(false);
  });

  it('安装 / profile / link / dump 任一失败都非零退出', async () => {
    for (const fail of ['install', 'profile', 'link', 'dump']) {
      const h = harness({ fail });
      await expect(installMain(h.options)).resolves.toBe(1);
    }
  });

  it('profile 已存在时保留现有插件', async () => {
    const h = harness();
    const options = { ...h.options, exists: (p: string) => !p.endsWith('package.json') };
    await expect(installMain(options)).resolves.toBe(0);
    expect(h.calls.some((args) => args.includes('--from-default-profile'))).toBe(false);
    expect(h.lines.join('\n')).toContain('profile 已存在');
  });
});

describe('可观测性覆盖层', () => {
  const overlay = readFileSync(new URL('../cordis.observability.yml', import.meta.url), 'utf8');
  // cordis ~4.3.0（0.4.0-rc.2 附带）是 ERROR=0 WARN=1 INFO=2 DEBUG=3；0.2 附带的 4.0.5-alpha.2 是 INFO=1 WARN=2，
  // 沿用旧阈值 1 会把 Host 的 info 注册回执全部滤掉。
  const INFO = 2;
  const DEBUG = 3;

  it('只插入 console exporter 一行，包名与锁定清单一致', () => {
    expect(overlay).toContain('id: logger-console');
    expect(overlay).toContain(`name: '${RUNTIME_VERSION.observabilityPackages[0].replace(/@[^@]*$/, '')}'`);
    expect(overlay.match(/- id:/g)).toHaveLength(1);
  });

  it('阈值放行 info 注册回执且抑制 debug', () => {
    const threshold = Number(/default:\s*(\d+)/.exec(overlay)?.[1]);
    expect(threshold).toBeGreaterThanOrEqual(INFO);
    expect(threshold).toBeLessThan(DEBUG);
  });
});

describe('就绪等待', () => {
  it('轮询到就绪行即返回', async () => {
    let reads = 0;
    const outcome = await waitForReady({
      file: '/log',
      read: () => {
        reads += 1;
        return reads < 2 ? 'noise\n' : `${READY_LINE}\n`;
      },
      sleep: async () => {},
      now: () => 0,
      timeoutMs: 1000,
    });
    expect(outcome.status).toBe('ready');
    expect(outcome.ready).toMatchObject({ token: 'super-secret' });
  });

  it('进程先退出返回 exited', async () => {
    const outcome = await waitForReady({
      file: '/log',
      read: () => '',
      sleep: async () => {},
      now: () => 0,
      isAlive: () => false,
    });
    expect(outcome.status).toBe('exited');
  });

  it('超时返回 timeout', async () => {
    let clock = 0;
    const outcome = await waitForReady({
      file: '/log',
      read: () => '',
      sleep: async () => {
        clock += 600;
      },
      now: () => clock,
      timeoutMs: 1000,
    });
    expect(outcome.status).toBe('timeout');
  });
});

describe('platform:start', () => {
  function harness(overrides: Record<string, unknown> = {}) {
    const { lines, log } = collector();
    const states: Record<string, unknown>[] = [];
    const kill = vi.fn();
    const options = {
      env: {},
      nodeVersion: NODE,
      log,
      spawn: () => ({ pid: 555 }),
      read: (file: string) => (file.endsWith('web-stdout.log') ? `${READY_LINE}\n` : ''),
      exists: () => true,
      mkdir: vi.fn(),
      write: vi.fn(),
      open: () => 3,
      close: vi.fn(),
      sleep: async () => {},
      now: () => 0,
      kill,
      portInUse: async () => false,
      writeState: (_file: string, state: Record<string, unknown>) => {
        states.push(state);
        return state;
      },
      readState: () => undefined,
      readyTimeoutMs: 1000,
      ...overrides,
    };
    return { lines, states, kill, options };
  }

  it('就绪后写状态并打印含 token 的访问地址', async () => {
    const h = harness();
    await expect(startMain(h.options)).resolves.toBe(0);
    expect(h.states[0]).toMatchObject({ pid: 555, port: 3080 });
    expect(String(h.states[0]?.['url'])).not.toContain('super-secret');
    expect(h.lines.join('\n')).toContain('super-secret');
  });

  it('启动参数把 --patch 排在 app 参数之前（launcher 旗标止于首个未知 token）', async () => {
    const specs: { args: string[] }[] = [];
    const h = harness({ spawn: (spec: { args: string[] }) => (specs.push(spec), { pid: 555 }) });
    await expect(startMain(h.options)).resolves.toBe(0);
    const args = specs[0].args;
    expect(args.indexOf('--patch')).toBeGreaterThan(-1);
    expect(args.indexOf('--patch')).toBeLessThan(args.indexOf('--no-open'));
    expect(args[args.indexOf('--patch') + 1]).toContain('cordis.observability.yml');
  });

  it('已在运行时提示先停止，不重复启动', async () => {
    const spawn = vi.fn();
    const h = harness({ readState: () => ({ pid: 1, url: 'http://h/' }), spawn });
    await expect(startMain(h.options)).resolves.toBe(0);
    expect(spawn).not.toHaveBeenCalled();
    expect(h.lines.join('\n')).toContain('platform:stop');
  });

  it('端口被占用时非零退出且不换端口', async () => {
    const spawn = vi.fn();
    const h = harness({ portInUse: async () => true, spawn });
    await expect(startMain(h.options)).resolves.toBe(1);
    expect(spawn).not.toHaveBeenCalled();
    expect(h.lines.join('\n')).toContain('不静默换端口');
  });

  it('子进程无 pid 时失败', async () => {
    const h = harness({ spawn: () => ({}) });
    await expect(startMain(h.options)).resolves.toBe(1);
    expect(h.lines.join('\n')).toContain('未能启动');
  });

  it('就绪超时杀子进程并输出 stderr 尾部', async () => {
    const h = harness({
      read: (file: string) => (file.endsWith('web-stderr.log') ? 'boom' : ''),
      sleep: async () => {},
      now: (() => {
        let clock = 0;
        return () => (clock += 600);
      })(),
    });
    await expect(startMain(h.options)).resolves.toBe(1);
    expect(h.kill).toHaveBeenCalledWith(555, 'SIGTERM');
    expect(h.lines.join('\n')).toContain('boom');
  });

  it('日志文件读不到时按空内容处理，不抛错', async () => {
    const h = harness({
      read: () => {
        throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      },
      kill: () => {
        throw Object.assign(new Error('gone'), { code: 'ESRCH' });
      },
    });
    await expect(startMain(h.options)).resolves.toBe(1);
    expect(h.lines.join('\n')).toContain('就绪前退出');
  });

  it('进程就绪前退出时失败', async () => {
    const h = harness({
      read: () => '',
      kill: () => {
        throw Object.assign(new Error('gone'), { code: 'ESRCH' });
      },
    });
    await expect(startMain(h.options)).resolves.toBe(1);
    expect(h.lines.join('\n')).toContain('就绪前退出');
  });
});

describe('platform:stop', () => {
  function harness(state: unknown, outcome: string, busy = false) {
    const { lines, log } = collector();
    const cleared: string[] = [];
    return {
      lines,
      cleared,
      options: {
        env: {},
        nodeVersion: NODE,
        log,
        read: () => '',
        kill: vi.fn(),
        rm: vi.fn(),
        stop: async () => outcome,
        portInUse: async () => busy,
        sleep: async () => {},
        portWaitMs: 0,
        readState: () => state,
        clearState: (file: string) => cleared.push(file),
      },
    };
  }

  it('无状态文件时幂等成功', async () => {
    const h = harness(undefined, 'stopped');
    await expect(stopMain(h.options)).resolves.toBe(0);
    expect(h.lines.join('\n')).toContain('无需停止');
  });

  it('正常停止后清理状态并校验端口释放', async () => {
    const h = harness({ pid: 9, port: 3080 }, 'stopped');
    await expect(stopMain(h.options)).resolves.toBe(0);
    expect(h.cleared).toHaveLength(1);
    expect(h.lines.join('\n')).toContain('平台已停止');
  });

  it('陈旧 pid 也清理状态', async () => {
    const h = harness({ pid: 9, port: 3080 }, 'not-running');
    await expect(stopMain(h.options)).resolves.toBe(0);
    expect(h.lines.join('\n')).toContain('陈旧状态');
  });

  it('超时保留状态并非零退出', async () => {
    const h = harness({ pid: 9, port: 3080 }, 'timeout');
    await expect(stopMain(h.options)).resolves.toBe(1);
    expect(h.cleared).toHaveLength(0);
  });

  it('端口仍被占用时非零退出', async () => {
    const h = harness({ pid: 9, port: 3080 }, 'stopped', true);
    await expect(stopMain(h.options)).resolves.toBe(1);
    expect(h.lines.join('\n')).toContain('仍被占用');
  });

  it('套接字延迟释放时等待后仍算停止成功', async () => {
    const h = harness({ pid: 9, port: 3080 }, 'stopped');
    let probes = 0;
    const options = {
      ...h.options,
      portWaitMs: 1000,
      portInUse: async () => (probes += 1) < 3,
    };
    await expect(stopMain(options)).resolves.toBe(0);
    expect(probes).toBe(3);
  });
});

describe('platform:smoke', () => {
  function harness(report: { ok: boolean; checks: unknown[] }, state: unknown = { pid: 1, url: 'http://127.0.0.1:3080/' }) {
    const { lines, log } = collector();
    const written: Record<string, string> = {};
    const smoke = vi.fn(async () => report);
    return {
      lines,
      written,
      smoke,
      options: {
        env: {},
        nodeVersion: NODE,
        log,
        read: (file: string) => (file.endsWith('web-stdout.log') ? `${READY_LINE}\n` : ''),
        mkdir: vi.fn(),
        write: (file: string, data: string) => {
          written[file] = data;
        },
        smoke,
        readState: () => state,
        reportFile: '/reports/smoke.json',
      },
    };
  }

  it('全部通过时退出 0，报告脱敏后落盘', async () => {
    const h = harness({
      ok: true,
      checks: [{ name: 'http-index', ok: true, detail: `${READY_LINE.replace('dsh web: ', '')} 200` }],
    });
    await expect(smokeMain(h.options)).resolves.toBe(0);
    expect(h.smoke).toHaveBeenCalledWith(expect.objectContaining({ token: 'super-secret' }));
    const report = h.written['/reports/smoke.json'] as string;
    expect(report).not.toContain('super-secret');
    expect(report).toContain('***');
    expect(h.lines.join('\n')).toContain('PASS http-index');
  });

  it('有失败项时退出 1 并打印 FAIL', async () => {
    const h = harness({ ok: false, checks: [{ name: 'host-tools', ok: false, detail: 'missing' }] });
    await expect(smokeMain(h.options)).resolves.toBe(1);
    expect(h.lines.join('\n')).toContain('FAIL host-tools');
  });

  it('未启动时直接失败', async () => {
    const h = harness({ ok: true, checks: [] }, null);
    await expect(smokeMain(h.options)).resolves.toBe(1);
    expect(h.smoke).not.toHaveBeenCalled();
    expect(h.lines.join('\n')).toContain('platform:start');
  });

  it('日志缺失时退回状态文件里的地址', async () => {
    const h = harness({ ok: true, checks: [] });
    const options = { ...h.options, read: () => '' };
    await expect(smokeMain(options)).resolves.toBe(0);
    expect(h.smoke).toHaveBeenCalledWith(
      expect.objectContaining({ baseUrl: 'http://127.0.0.1:3080/', token: undefined }),
    );
  });

  it('stdout 日志读取抛错时同样退回状态文件地址', async () => {
    const h = harness({ ok: true, checks: [] });
    const options = {
      ...h.options,
      read: () => {
        throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      },
    };
    await expect(smokeMain(options)).resolves.toBe(0);
    expect(h.smoke).toHaveBeenCalledWith(
      expect.objectContaining({ baseUrl: 'http://127.0.0.1:3080/', token: undefined }),
    );
  });
});

describe('命令入口的 Node 门禁', () => {
  const entries = [
    ['platform:install', installMain],
    ['platform:start', startMain],
    ['platform:stop', stopMain],
    ['platform:smoke', smokeMain],
  ] as const;

  it('低于 engines 下限的 Node 在四个入口都立即报错，且不产生任何副作用', async () => {
    for (const version of ['v24.22.2', 'v24.20.0', 'v22.23.5', 'v26.13.0']) {
      for (const [name, main] of entries) {
        const run = vi.fn();
        const spawn = vi.fn();
        const kill = vi.fn();
        const smoke = vi.fn();
        await expect(
          main({
            env: {},
            nodeVersion: version,
            log: () => {},
            run,
            spawn,
            kill,
            smoke,
            read: () => '',
            readState: () => ({ pid: 1, url: 'http://127.0.0.1:3080/' }),
          }),
        ).rejects.toThrowError(/\^24\.22\.3 \|\| >=26\.13\.1/);
        expect(run, name).not.toHaveBeenCalled();
        expect(spawn, name).not.toHaveBeenCalled();
        expect(kill, name).not.toHaveBeenCalled();
        expect(smoke, name).not.toHaveBeenCalled();
      }
    }
  });

  it('省略 nodeVersion 时按真实 process.version 判定，注入不绕过门禁', async () => {
    const attempt = stopMain({ env: {}, log: () => {}, read: () => '', readState: () => undefined });
    if (isSupportedNode(process.version)) {
      await expect(attempt).resolves.toBe(0);
    } else {
      await expect(attempt).rejects.toThrowError(/不受支持/);
    }
  });
});
