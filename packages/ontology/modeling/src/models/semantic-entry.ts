import {
  DomainError,
  ERROR_CODES,
  type BaseRecord,
  type ElementType,
  type EntryStatus,
} from '@ontology-harness/contracts';

/** AGG-SEMANTIC-ENTRY（yaml/m1 L265~L329） */
export interface SemanticEntryRecord extends BaseRecord {
  entryCode: string;
  releaseCode: string;
  modelCode: string;
  elementType: ElementType;
  semanticName: string;
  semanticKey: string;
  semanticDescription?: string;
  entryStatus: EntryStatus;
}

/** 状态机：有效→失效（随所属版本已停用/已归档），不可恢复 */
export const ENTRY_TRANSITIONS: Readonly<Record<EntryStatus, readonly EntryStatus[]>> = {
  有效: ['失效'],
  失效: [],
};

export function assertEntryTransition(
  from: EntryStatus,
  to: EntryStatus,
  behaviorRef: string,
): void {
  if (!ENTRY_TRANSITIONS[from].includes(to)) {
    throw new DomainError(
      ERROR_CODES.INVALID_STATE_TRANSITION,
      `语义注册表条目不允许从「${from}」迁移到「${to}」`,
      { aggregate: 'AGG-SEMANTIC-ENTRY', behaviorRef, from, to },
    );
  }
}