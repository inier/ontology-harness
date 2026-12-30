import { describe, expect, it } from 'vitest';
import { REDACTED, redactEvidence, redactSecrets, redactUrlTokens } from '../lib/redact.mjs';

describe('证据脱敏', () => {
  it('抹掉已知会话凭据的全部出现', () => {
    expect(redactSecrets('url ?token=secret and secret again', ['secret'])).toBe(
      `url ?token=${REDACTED} and ${REDACTED} again`,
    );
  });

  it('忽略空与非字符串凭据', () => {
    expect(redactSecrets('keep', ['', undefined, null, 42])).toBe('keep');
  });

  it('兜底抹掉任意 token 查询参数', () => {
    expect(redactUrlTokens('http://h/?token=abc&x=1')).toBe(`http://h/?token=${REDACTED}&x=1`);
    expect(redactUrlTokens('http://h/?a=1&token=def')).toBe(`http://h/?a=1&token=${REDACTED}`);
    expect(redactUrlTokens('"url":"http://h/?token=ghi"')).toBe(`"url":"http://h/?token=${REDACTED}"`);
    expect(redactUrlTokens('http://h/?a=1')).toBe('http://h/?a=1');
  });

  it('组合脱敏同时覆盖已知凭据与未知 token', () => {
    const text = 'ready http://h/?token=known\nother http://h/?token=unknown';
    const result = redactEvidence(text, ['known']);
    expect(result).not.toContain('known');
    expect(result).not.toContain('unknown');
    expect(result).toContain(REDACTED);
  });
});