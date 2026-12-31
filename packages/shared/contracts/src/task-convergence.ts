/**
 * 遗留异步任务的终态收敛口径（CR-01）。
 *
 * FUNC-10 级联作废会把「解析中/作废中」文档直接置已作废（聚合级联，非单文档状态机迁移），
 * 若不同步收敛这些文档遗留的待执行任务，任务将永远留在 pending 队列：
 * worker 单任务前置校验抛错 → drain 整体事务回滚整批 → 后续每次 drain 必然再抛（队列毒化）。
 *
 * 收敛口径与抽取任务 R-05 自愈范式一致：终态「成功」+ skipReason，不是「失败」——
 * 文档已作废时任务本就无需执行，不存在可重试的失败。provider 真实失败仍走各自的
 * 「失败 + failureReason」路径，不在此处掩盖。Host 与 Client 共用同一文案。
 */
export const KB_VOID_CASCADE_SKIP_REASON = '文档已随知识库作废，任务无需执行';
export const DOC_VOIDED_TASK_SKIP_REASON = '文档已作废，任务无需执行';
export const DOC_MISSING_TASK_SKIP_REASON = '文档不存在或已删除，任务无需执行';
export const STALE_TASK_SKIP_REASON = '文档状态或任务标识已变更，任务无需执行';
