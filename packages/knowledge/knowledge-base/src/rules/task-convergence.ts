import {
  touchRecord,
  type BaseRecord,
  type ParseTaskStatus,
  type RecordContext,
} from '@ontology-harness/contracts';
import type { KnowledgeStore, Repository } from '../repository/repository.js';

/** 遗留异步任务的终态收敛实现（口径文案见 contracts/task-convergence.ts） */

/** 任务台账的最小共同形状（parse/void/extraction 三类任务同口径） */
interface PendingTaskRecord extends BaseRecord {
  docCode: string;
  taskStatus: ParseTaskStatus;
  failureReason?: string;
  skipReason?: string;
  finishedAt?: string;
}

export interface ConvergedTaskCounts {
  readonly parseTaskCount: number;
  readonly voidTaskCount: number;
  readonly extractionTaskCount: number;
}

function convergeCollection<T extends PendingTaskRecord>(
  repository: Repository<T>,
  ctx: RecordContext,
  now: string,
  docCode: string,
  skipReason: string,
): number {
  let converged = 0;
  for (const task of repository.list()) {
    if (task.docCode !== docCode || task.taskStatus !== '待执行') continue;
    repository.update(
      touchRecord(
        { ...task, taskStatus: '成功', finishedAt: now, failureReason: undefined, skipReason },
        ctx,
      ),
    );
    converged += 1;
  }
  return converged;
}

/**
 * 把某文档遗留的全部待执行任务收敛为终态（调用方持有事务，与级联作废同事务提交）。
 * 已作废文档也一并收敛：历史遗留的毒化任务同样需要被清理。
 */
export function convergePendingTasksOfDocument(
  store: KnowledgeStore,
  ctx: RecordContext,
  now: string,
  docCode: string,
  skipReason: string,
): ConvergedTaskCounts {
  return {
    parseTaskCount: convergeCollection(store.parseTasks, ctx, now, docCode, skipReason),
    voidTaskCount: convergeCollection(store.voidTasks, ctx, now, docCode, skipReason),
    extractionTaskCount: convergeCollection(store.extractionTasks, ctx, now, docCode, skipReason),
  };
}

/** 终态收敛结果的任务台账写入（worker drain 就地跳过时使用，不进 provider） */
export function convergeTask<T extends PendingTaskRecord>(
  repository: Repository<T>,
  task: T,
  ctx: RecordContext,
  now: string,
  skipReason: string,
): T {
  return repository.update(
    touchRecord(
      { ...task, taskStatus: '成功', finishedAt: now, failureReason: undefined, skipReason },
      ctx,
    ),
  );
}
