import { describe, expect, it } from 'vitest';
import { createReadyWatcher, parseReadyLine } from '../lib/ready.mjs';

describe('就绪行解析', () => {
  it('识别带 token 的就绪行并解析端口', () => {
    const ready = parseReadyLine('dsh web: http://127.0.0.1:3080/?token=abc123');
    expect(ready).toEqual({
      url: 'http://127.0.0.1:3080/?token=abc123',
      origin: 'http://127.0.0.1:3080',
      port: 3080,
      token: 'abc123',
    });
  });

  it('忽略同号前缀的噪声行', () => {
    const noise = [
      'dsh web: listening on 127.0.0.1 over plain HTTP; restrict this port',
      'dsh web: opening the default browser; pass --no-open to disable',
      'some other output',
    ].join('\n');
    expect(parseReadyLine(noise)).toBeUndefined();
    expect(parseReadyLine(`${noise}\ndsh web: http://127.0.0.1:8080/?token=t\n`)).toMatchObject({ port: 8080 });
  });

  it('无 token 时 token 为 undefined；默认端口按协议推断', () => {
    expect(parseReadyLine('dsh web: http://127.0.0.1:3080/')).toMatchObject({ token: undefined, port: 3080 });
    expect(parseReadyLine('dsh web: https://example.com/')).toMatchObject({ port: 443 });
    expect(parseReadyLine('dsh web: http://example.com/')).toMatchObject({ port: 80 });
  });

  it('非法 URL 与空输入不视为就绪', () => {
    expect(parseReadyLine('dsh web: http://[invalid')).toBeUndefined();
    expect(parseReadyLine('')).toBeUndefined();
    expect(parseReadyLine('dsh web: ftp://127.0.0.1:3080/')).toBeUndefined();
  });
});

describe('流式就绪监视', () => {
  it('半行留到下个 chunk，完整后才判定就绪', () => {
    const watcher = createReadyWatcher();
    expect(watcher.push('dsh web: http://127.0.0.1:3080/?tok')).toBeUndefined();
    expect(watcher.ready()).toBeUndefined();
    expect(watcher.push('en=xyz\n')).toMatchObject({ token: 'xyz' });
    expect(watcher.ready()).toMatchObject({ port: 3080 });
  });

  it('就绪后幂等返回同一结果', () => {
    const watcher = createReadyWatcher();
    watcher.push('dsh web: http://127.0.0.1:3080/?token=a\n');
    const first = watcher.ready();
    expect(watcher.push('dsh web: http://127.0.0.1:9999/?token=b\n')).toBe(first);
  });

  it('噪声行不会误判就绪', () => {
    const watcher = createReadyWatcher();
    expect(watcher.push('dsh web: opening the default browser\n')).toBeUndefined();
    expect(watcher.push('plain noise\n')).toBeUndefined();
  });
});
describe('就绪行 URL 解析边界', () => {
  it('形式匹配但 URL 非法时跳过该行，继续找下一行', () => {
    const text = ['dsh web: http://[invalid', 'dsh web: http://127.0.0.1:3080/?token=super-secret'].join('\n');
    expect(parseReadyLine(text)).toMatchObject({ port: 3080, token: 'super-secret' });
  });

  it('只有非法 URL 时返回 undefined', () => {
    expect(parseReadyLine('dsh web: http://')).toBeUndefined();
  });

  it('未显式写端口时按协议取默认端口', () => {
    expect(parseReadyLine('dsh web: https://example.com/?token=t')).toMatchObject({ port: 443 });
    expect(parseReadyLine('dsh web: http://example.com/?token=t')).toMatchObject({ port: 80 });
  });
});
