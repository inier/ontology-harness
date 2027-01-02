import {
  DOC_MISSING_TASK_SKIP_REASON,
  DOC_VOIDED_TASK_SKIP_REASON,
  DomainError,
  ERROR_CODES,
  STALE_TASK_SKIP_REASON,
  isDomainError,
  touchRecord,
} from '@ontology-harness/contracts';
import type { ActorContext } from '../dtos/index.js';
import type { KnowledgeBaseRecord } from '../models/knowledge-base.js';
import type { KnowledgeDocumentRecord } from '../models/knowledge-document.js';
import type { RefreshTaskRecord } from '../models/refresh-task.js';
import type { KnowledgeStore } from '../repository/repository.js';
import { convergeTask } from '../rules/task-convergence.js';
import { KnowledgeFreshnessService } from '../services/knowledge-freshness-service.js';
import {
  contextOf,
  nowOf,
  requireDocument,
  requireKb,
  requireRefreshTask,
} from '../services/support.js';

export type RefreshRunOutcome =
  | {
      readonly outcome: '已刷新';
      readonly releaseCode?: string;
      readonly schemaDigest?: string;
    }
  | { readonly outcome: '跳过'; readonly skipReason: string }
  | { readonly outcome: '失败'; readonly failureReason: string };

/** 刷新执行器：由知识库 API 注入，复用 FUNC-08 重解析 / B-09/B-10 重抽取 */
export type RefreshRunner = (
  actor: ActorContext,
  task: RefreshTaskRecord,
  document: KnowledgeDocumentRecord,
  kb: KnowledgeBaseRecord,
) => RefreshRunOutcome;

export interface RefreshExecutionResult {
  readonly task: RefreshTaskRecord;
  readonly refreshed: boolean;
  readonly skipped: boolean;
  readonly failed: boolean;
  readonly affectedAssetCount: number;
}

/**
 * 知识保鲜刷新任务执行器（工单 10012 §4.1）。
 * 状态机复用 PARSE_TASK_STATUSES；drain 对失去执行前提的任务就地终态收敛（convergeTask），
 * execute 失败只记任务失败并保留资产「待刷新」，可重试；刷新成功统一回写新鲜基线。
 */
export class RefreshWorker {
  constructor(
    private readonly store: KnowledgeStore,
    private readonly runner: RefreshRunner,
  ) {}

  pendingTasks(): RefreshTaskRecord[] {
    return this.store.refreshTasks.list().filter((task) => task.taskStatus === '待执行');
  }

  private staleReason(task: RefreshTaskRecord): string | undefined {
    const document = this.store.documents.list().find((item) => item.docCode === task.docCode);
    if (document === undefined) return DOC_MISSING_TASK_SKIP_REASON;
    if (document.docStatus === '已作废') return DOC_VOIDED_TASK_SKIP_REASON;
    if (
      document.docStatus !== '已索引' &&
      document.docStatus !== '待解析' &&
      document.docStatus !== '解析失败'
    ) {
      return STALE_TASK_SKIP_REASON;
    }
    const kb = this.store.knowledgeBases.list().find((item) => item.kbCode === task.kbCode);
    if (kb === undefined || kb.kbStatus === '已作废') return STALE_TASK_SKIP_REASON;
    return undefined;
  }

  /** 排空待执行刷新任务：失去前提的就地收敛为终态跳过，其余逐个执行 */
  drain(actor: ActorContext): RefreshExecutionResult[] {
    const ctx = contextOf(actor);
    const now = nowOf(actor);
    const results: RefreshExecutionResult[] = [];
    for (const task of this.pendingTasks()) {
      const skipReason = this.staleReason(task);
      if (skipReason !== undefined) {
        const converged = convergeTask(this.store.refreshTasks, task, ctx, now, skipReason);
        results.push({
          task: converged,
          refreshed: false,
          skipped: true,
          failed: false,
          affectedAssetCount: 0,
        });
        continue;
      }
      results.push(this.execute(actor, task.refreshTaskId));
    }
    return results;
  }

  execute(actor: ActorContext, refreshTaskId: string): RefreshExecutionResult {
    const task = requireRefreshTask(this.store, refreshTaskId);
    if (task.taskStatus !== '待执行') {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '知识保鲜刷新任务不处于待执行状态', {
        behaviorRef: 'GOV-02',
        refreshTaskId,
        taskStatus: task.taskStatus,
      });
    }
    const document = requireDocument(this.store, task.docCode);
    const kb = requireKb(this.store, task.kbCode);
    if (kb.kbStatus === '已作废' || document.docStatus === '解析中' || document.docStatus === '作废中' || document.docStatus === '已作废') {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '文档或知识库当前状态不允许刷新', {
        behaviorRef: 'GOV-02',
        refreshTaskId,
        docCode: document.docCode,
        docStatus: document.docStatus,
        kbStatus: kb.kbStatus,
      });
    }
    const ctx = contextOf(actor);
    const now = nowOf(actor);
    let running = this.store.refreshTasks.update(
      touchRecord(
        { ...task, taskStatus: '执行中', startedAt: now, attemptCount: task.attemptCount + 1 },
        ctx,
      ),
    );
    try {
      const outcome = this.runner(actor, running, document, kb);
      if (outcome.outcome === '已刷新') {
        const service = new KnowledgeFreshnessService(this.store);
        service.markDocumentFresh(actor, document.docCode, now, {
          ...(outcome.releaseCode === undefined ? {} : { releaseCode: outcome.releaseCode }),
          ...(outcome.schemaDigest === undefined ? {} : { schemaDigest: outcome.schemaDigest }),
        });
        running = this.store.refreshTasks.update(
          touchRecord(
            {
              ...running,
              taskStatus: '成功',
              finishedAt: now,
              failureReason: undefined,
              skipReason: undefined,
            },
            ctx,
          ),
        );
        return {
          task: running,
          refreshed: true,
          skipped: false,
          failed: false,
          affectedAssetCount: task.assetIds.length,
        };
      }
      if (outcome.outcome === '跳过') {
        running = this.store.refreshTasks.update(
          touchRecord(
            {
              ...running,
              taskStatus: '成功',
              finishedAt: now,
              failureReason: undefined,
              skipReason: outcome.skipReason,
            },
            ctx,
          ),
        );
        return {
          task: running,
          refreshed: false,
          skipped: true,
          failed: false,
          affectedAssetCount: task.assetIds.length,
        };
      }
      running = this.store.refreshTasks.update(
        touchRecord(
          { ...running, taskStatus: '失败', finishedAt: now, failureReason: outcome.failureReason },
          ctx,
        ),
      );
      return {
        task: running,
        refreshed: false,
        skipped: false,
        failed: true,
        affectedAssetCount: task.assetIds.length,
      };
    } catch (error) {
      const reason = isDomainError(error)
        ? error.message
        : error instanceof Error
          ? error.message
          : String(error);
      running = this.store.refreshTasks.update(
        touchRecord({ ...running, taskStatus: '失败', finishedAt: now, failureReason: reason }, ctx),
      );
      return {
        task: running,
        refreshed: false,
        skipped: false,
        failed: true,
        affectedAssetCount: task.assetIds.length,
      };
    }
  }
}
