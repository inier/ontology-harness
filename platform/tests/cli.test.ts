import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isDirectInvocation, runCli } from '../lib/cli.mjs';

const SELF = fileURLToPath(import.meta.url);
const originalArgv = process.argv;
const originalExitCode = process.exitCode;

/** vitest 下 argv[1] 指向 vitest 入口，必须临时改写才能触发直接执行分支 */
async function asDirect(main: () => Promise<unknown>) {
  process.argv = [originalArgv[0] as string, SELF];
  try {
    await runCli(import.meta.url, main);
  } finally {
    process.argv = originalArgv;
  }
}

afterEach(() => {
  process.argv = originalArgv;
  process.exitCode = originalExitCode;
  vi.restoreAllMocks();
});

describe('runCli', () => {
  it('非直接执行时不调用 main，也不改退出码', async () => {
    const main = vi.fn();
    process.exitCode = 0;
    await runCli(import.meta.url, main);
    expect(main).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(0);
  });

  it('直接执行时把 main 的返回码写入 exitCode', async () => {
    process.exitCode = 0;
    await asDirect(async () => 1);
    expect(process.exitCode).toBe(1);
  });

  it('main 返回 undefined 视为成功', async () => {
    process.exitCode = 7;
    await asDirect(async () => undefined);
    expect(process.exitCode).toBe(0);
  });

  it('main 抛错时打印消息并置 1', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await asDirect(async () => {
      throw new Error('装配失败');
    });
    expect(error).toHaveBeenCalledWith('装配失败');
    expect(process.exitCode).toBe(1);
  });

  it('非 Error 抛出物按字符串打印', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await asDirect(async () => {
      throw '裸字符串';
    });
    expect(error).toHaveBeenCalledWith('裸字符串');
    expect(process.exitCode).toBe(1);
  });
});

describe('isDirectInvocation', () => {
  it('argv[1] 解析后等于本模块路径才算直接执行', () => {
    expect(isDirectInvocation(import.meta.url, ['node', SELF])).toBe(true);
    expect(isDirectInvocation(import.meta.url, ['node', '/other/script.mjs'])).toBe(false);
    expect(isDirectInvocation(import.meta.url, ['node'])).toBe(false);
  });
});