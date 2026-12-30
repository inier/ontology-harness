export const REDACTED = '***';

/** 证据落盘前统一脱敏：先抹掉已知会话凭据，再兜底抹掉任意 token 查询参数 */
export function redactSecrets(text, secrets = []) {
  let result = String(text);
  for (const secret of secrets) {
    if (typeof secret !== 'string' || secret.length === 0) continue;
    result = result.split(secret).join(REDACTED);
  }
  return result;
}

export function redactUrlTokens(text) {
  return String(text).replace(/([?&]token=)[^&\s"'<>]+/g, `$1${REDACTED}`);
}

export function redactEvidence(text, secrets = []) {
  return redactUrlTokens(redactSecrets(text, secrets));
}