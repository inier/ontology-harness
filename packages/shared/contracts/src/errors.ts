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
  R06: 'R06_NOT_PASSED',
  INVALID_STATE_TRANSITION: 'INVALID_STATE_TRANSITION',
  PRECONDITION_FAILED: 'PRECONDITION_FAILED',
  REQUIRED_FIELD_MISSING: 'REQUIRED_FIELD_MISSING',
  DUPLICATE_CODE: 'DUPLICATE_CODE',
  NOT_FOUND: 'NOT_FOUND',
  PERMISSION_DENIED: 'PERMISSION_DENIED',
  INVALID_YAML: 'INVALID_YAML',
  INVALID_QUERY_PARAM: 'INVALID_QUERY_PARAM',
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