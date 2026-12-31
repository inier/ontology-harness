import type { BaseRecord, ParseTaskStatus } from '@ontology-harness/contracts';

/**
 * 异步解析任务（需求 §2.2.7 B-07：任务标识/状态/重试次数/失败原因持久化与终态回写）。
 * yaml 未建模该实体，按需求增补；parseTaskId 即知识文档.parseTaskId（jonex rag_task_id）。
 */
export interface ParseTaskRecord extends BaseRecord {
  parseTaskId: string;
  docCode: string;
  kbCode: string;
  taskStatus: ParseTaskStatus;
  attemptCount: number;
  failureReason?: string;
  /** 任务无需执行的原因（文档已作废/状态失配时的终态收敛，CR-01） */
  skipReason?: string;
  startedAt?: string;
  finishedAt?: string;
  indexDocId?: string;
}
