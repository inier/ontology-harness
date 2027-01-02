import type {
  BaseRecord,
  FreshnessRefreshScope,
  FreshnessTriggerType,
  ParseTaskStatus,
} from '@ontology-harness/contracts';

/**
 * 知识保鲜刷新任务台账（工单 10012 Slice 9 后续增强）。
 * 状态机复用 PARSE_TASK_STATUSES（待执行/执行中/成功/失败），由 RefreshWorker 对账重试。
 * 刷新范围：重新解析（复用 FUNC-08 + B-07）或重新抽取（复用 B-09/B-10）。
 */
export interface RefreshTaskRecord extends BaseRecord {
  refreshTaskId: string;
  docCode: string;
  kbCode: string;
  triggerType: FreshnessTriggerType;
  refreshScope: FreshnessRefreshScope;
  taskStatus: ParseTaskStatus;
  attemptCount: number;
  failureReason?: string;
  skipReason?: string;
  startedAt?: string;
  finishedAt?: string;
  /** 本次刷新标记受影响的资产标识清单（文档/分块/对象/链接） */
  assetIds: string[];
}
