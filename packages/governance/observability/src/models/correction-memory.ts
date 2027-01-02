import type { BaseRecord, CorrectionMemoryStatus, CorrectionMemoryType } from '@ontology-harness/contracts';

/** 纠错记忆台账记录（AGG-GOVERNANCE-OBSERVABILITY 子实体） */
export interface CorrectionMemoryRecord extends BaseRecord {
  memoryId: string;
  question: string;
  wrongAnswer: string;
  correction: string;
  memoryType: CorrectionMemoryType;
  memoryStatus: CorrectionMemoryStatus;
  ontologyReleaseId?: string;
  schemaDigest?: string;
  sourceDocCode?: string;
  sourceChunkCode?: string;
  submitterId: string;
  submitterRole: string;
  reuseCount: number;
  lastReusedAt?: string;
}
