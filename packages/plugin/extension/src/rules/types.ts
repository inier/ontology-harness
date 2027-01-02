import { DomainError, type DomainErrorDetails } from '@ontology-harness/contracts';

/** 规则只输出判断结果，不修改对象状态（需求 2.3.3 / 2.3.4） */
export interface RuleViolation {
  code: string;
  message: string;
  details: DomainErrorDetails;
}

export function violationsToError(violations: readonly RuleViolation[], behaviorRef?: string): DomainError {
  const first = violations[0];
  if (!first) {
    throw new Error('violationsToError 需要至少一条违反项');
  }
  return new DomainError(first.code, first.message, {
    ...first.details,
    ...(behaviorRef === undefined ? {} : { behaviorRef }),
    violations,
  });
}

export function throwIfViolations(violations: readonly RuleViolation[], behaviorRef?: string): void {
  if (violations.length > 0) {
    throw violationsToError(violations, behaviorRef);
  }
}

export function messagesOf(violations: readonly RuleViolation[]): string[] {
  return violations.map((violation) => violation.message);
}
