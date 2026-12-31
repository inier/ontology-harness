import type { BaseRecord, ParseTaskStatus } from '@ontology-harness/contracts';

/**
 * 异步作废清理任务（需求 §2.2.7 B-12：清理向量索引与索引文档标识、失效 ABox 实例、
 * 回写知识库文档数量与已索引文档数，最后置文档为已作废；清理失败转解析失败）。
 * yaml 未建模该实体，按需求增补；沿用 ParseTaskRecord 的任务台账口径。
 */
export interface VoidTaskRecord extends BaseRecord {
  voidTaskId: string;
  docCode: string;
  kbCode: string;
  taskStatus: ParseTaskStatus;
  attemptCount: number;
  failureReason?: string;
  skipReason?: string;
  startedAt?: string;
  finishedAt?: string;
}
