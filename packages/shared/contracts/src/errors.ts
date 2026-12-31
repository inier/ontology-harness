/** 统一错误结构：code / message / details（工单架构约束 5） */
export interface DomainErrorDetails {
  readonly [key: string]: unknown;
}

export const ERROR_CODES = {
  REF_01: 'REF_01_VIOLATION',
  REF_02: 'REF_02_VIOLATION',
  REF_03: 'REF_03_VIOLATION',
  INV_01: 'INV_01_VIOLATION',
  INV_02: 'INV_02_VIOLATION',
  INV_03: 'INV_03_VIOLATION',
  INV_04: 'INV_04_VIOLATION',
  INV_05: 'INV_05_VIOLATION',
  INV_06: 'INV_06_VIOLATION',
  INV_16: 'INV_16_VIOLATION',
  INV_17: 'INV_17_VIOLATION',
  REF_04: 'REF_04_VIOLATION',
  REF_05: 'REF_05_VIOLATION',
  REF_06: 'REF_06_VIOLATION',
  REF_07: 'REF_07_VIOLATION',
  REF_08: 'REF_08_VIOLATION',
  REF_09: 'REF_09_VIOLATION',
  INV_07: 'INV_07_VIOLATION',
  INV_08: 'INV_08_VIOLATION',
  INV_09: 'INV_09_VIOLATION',
  INV_10: 'INV_10_VIOLATION',
  INV_20: 'INV_20_VIOLATION',
  INV_18: 'INV_18_VIOLATION',
  INV_19: 'INV_19_VIOLATION',
  R06: 'R06_NOT_PASSED',
  R01: 'R01_NOT_PASSED',
  R05: 'R05_NOT_PASSED',
  INVALID_STATE_TRANSITION: 'INVALID_STATE_TRANSITION',
  PRECONDITION_FAILED: 'PRECONDITION_FAILED',
  REQUIRED_FIELD_MISSING: 'REQUIRED_FIELD_MISSING',
  DUPLICATE_CODE: 'DUPLICATE_CODE',
  NOT_FOUND: 'NOT_FOUND',
  PERMISSION_DENIED: 'PERMISSION_DENIED',
  INVALID_YAML: 'INVALID_YAML',
  INVALID_QUERY_PARAM: 'INVALID_QUERY_PARAM',
  /** 解析/索引/检索 provider 不可用或调用失败（B-07 失败分支、检索降级） */
  PROVIDER_UNAVAILABLE: 'PROVIDER_UNAVAILABLE',
  /** 数据源凭据缺失或无法解密 */
  CREDENTIAL_INVALID: 'CREDENTIAL_INVALID',
  /** API 推送接入的 ingest key 校验失败 */
  INGEST_KEY_INVALID: 'INGEST_KEY_INVALID',
  /** 不支持的接入方式（FUNC-34 仅支持 API 拉取/对象存储） */
  ACCESS_TYPE_UNSUPPORTED: 'ACCESS_TYPE_UNSUPPORTED',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export class DomainError extends Error {
  readonly code: string;
  readonly details: DomainErrorDetails;

  constructor(code: string, message: string, details: DomainErrorDetails = {}) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    this.details = details;
  }

  toJSON(): { code: string; message: string; details: DomainErrorDetails } {
    return { code: this.code, message: this.message, details: this.details };
  }
}

export function isDomainError(error: unknown): error is DomainError {
  return error instanceof DomainError;
}
