const SENSITIVE_KEY = /(key|secret|token|password|credential|passwd)/i;
const MASK = '***';

function maskValue(key: string, value: unknown): unknown {
  if (SENSITIVE_KEY.test(key)) return MASK;
  if (value !== null && typeof value === 'object') return maskObject(value);
  return value;
}

function maskObject(input: object): unknown {
  if (Array.isArray(input)) return input.map((item) => (typeof item === 'object' && item !== null ? maskObject(item) : item));
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    result[key] = maskValue(key, value);
  }
  return result;
}

/**
 * 接入配置脱敏展示：JSON 对象按键名脱敏，`k=v` 串按段脱敏，
 * 其余无法识别结构的配置整体脱敏，避免凭据泄漏到界面。
 */
export function maskAccessConfig(plain: string): string {
  const trimmed = plain.trim();
  if (trimmed.length === 0) return '';
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return JSON.stringify(maskObject(JSON.parse(trimmed) as object));
    } catch {
      return MASK;
    }
  }
  if (trimmed.includes('=')) {
    return trimmed
      .split(/[;&\n]/)
      .map((segment) => {
        const index = segment.indexOf('=');
        if (index < 0) return segment;
        const key = segment.slice(0, index);
        return SENSITIVE_KEY.test(key) ? `${key}=${MASK}` : segment;
      })
      .join(';');
  }
  return MASK;
}
