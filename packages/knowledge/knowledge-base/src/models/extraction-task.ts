import type { BaseRecord, ParseTaskStatus } from '@ontology-harness/contracts';

/**
 * 异步本体抽取任务（需求 §2.2.7 B-09/B-10：抽取与建链在解析成功后异步执行，
 * 图存储不可用时降级跳过并记录，不阻塞文档索引状态）。
 * yaml 未建模该实体，按需求增补；沿用 ParseTaskRecord 的任务台账口径。
 */
export interface ExtractionTaskRecord extends BaseRecord {
  extractionTaskId: string;
  docCode: string;
  kbCode: string;
  modelCode: string;
  /** 入队时命中的可用发布版本；执行时版本已下线则留空并记录跳过原因 */
  releaseCode?: string;
  taskStatus: ParseTaskStatus;
  attemptCount: number;
  objectCount: number;
  linkCount: number;
  failureReason?: string;
  /** 降级/跳过原因（R-05 不再通过、图存储不可用），与失败原因互斥语义 */
  skipReason?: string;
  startedAt?: string;
  finishedAt?: string;
  /** 提交后事件发布失败的原因：ABox 已落库、任务仍为成功，只记告警不改终态（S-02） */
  eventPublishFailure?: string;
}
