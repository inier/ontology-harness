import { describe, expect, it } from 'vitest';
import {
  DOC_MISSING_TASK_SKIP_REASON,
  DOC_VOIDED_TASK_SKIP_REASON,
  ERROR_CODES,
  KB_VOID_CASCADE_SKIP_REASON,
  STALE_TASK_SKIP_REASON,
} from '@ontology-harness/contracts';
import type { IndexProvider } from '../src/contracts/index-provider.js';
import { LocalRuleExtractionProvider } from '../src/integrations/local-rule-extraction-provider.js';
import { convergePendingTasksOfDocument } from '../src/rules/task-convergence.js';
import { ExtractionWorker } from '../src/workers/extraction-worker.js';
import {
  StubExtractionSchemaPort,
  createOntologyKb,
  createSlice4Harness,
  enqueueVoidTask,
  parseIndexedDoc,
  type Slice4Harness,
} from './abox-helpers.js';
import { ACTOR, INDEXER, codeOf, messageOf, patchDoc, uploadDoc } from './helpers.js';

/**
 * 已索引文档 + 待执行抽取任务 + 待执行重解析任务 + 待执行作废清理任务（三类队列各一条）。
 * 解析成功时已留下一条终态解析任务与一条终态抽取任务（LJ-09 内联抽取），
 * 因此断言必须锁定本次登记的待执行任务标识，不能按 docCode 或下标取任务。
 */
function pendingTriple(
  harness: Slice4Harness,
  kbCode: string,
): { docCode: string; parseTaskId: string; voidTaskId: string; extractionTaskId: string } {
  const parsed = parseIndexedDoc(harness, kbCode);
  const docCode = parsed.document.docCode;
  const extractionTask = workerOf(harness).enqueueAfterParse(INDEXER, docCode);
  patchDoc(harness, docCode, { docStatus: '解析失败', parseFailureReason: '人工重置' });
  const parseTask = harness.api.triggerParse(ACTOR, { docCode }).task;
  const voidTask = enqueueVoidTask(harness, docCode, kbCode);
  return {
    docCode,
    parseTaskId: parseTask.parseTaskId,
    voidTaskId: voidTask.voidTaskId,
    extractionTaskId: extractionTask.extractionTaskId,
  };
}

function workerOf(harness: Slice4Harness): ExtractionWorker {
  return new ExtractionWorker(
    harness.store,
    new StubExtractionSchemaPort(),
    new LocalRuleExtractionProvider(),
    harness.graph,
    harness.events,
  );
}

describe('CR-01 遗留待执行任务终态收敛（同事务）', () => {
  it('三类任务一并收敛为「成功 + skipReason」，其他文档与非待执行任务不受影响', () => {
    const harness = createSlice4Harness();
    const kb = createOntologyKb(harness);
    const pending = pendingTriple(harness, kb.kbCode);
    const other = uploadDoc(harness, kb.kbCode, { docName: '另一篇.pdf' });
    const otherTask = harness.api.triggerParse(ACTOR, { docCode: other.docCode }).task;
    const finished = parseIndexedDoc(harness, kb.kbCode, '已完成正文', '已完成.pdf');

    const counts = convergePendingTasksOfDocument(
      harness.store,
      { actorId: INDEXER.actorId, now: INDEXER.now },
      INDEXER.now as string,
      pending.docCode,
      KB_VOID_CASCADE_SKIP_REASON,
    );

    expect(counts).toEqual({ parseTaskCount: 1, voidTaskCount: 1, extractionTaskCount: 1 });
    const convergedTasks = [
      harness.store.parseTasks.list().find((task) => task.parseTaskId === pending.parseTaskId),
      harness.store.voidTasks.list().find((task) => task.voidTaskId === pending.voidTaskId),
      harness.store.extractionTasks.list().find((task) => task.extractionTaskId === pending.extractionTaskId),
    ];
    for (const task of convergedTasks) {
      expect(task?.taskStatus).toBe('成功');
      expect(task?.skipReason).toBe(KB_VOID_CASCADE_SKIP_REASON);
      expect(task?.finishedAt).toBe(INDEXER.now);
      expect(task?.failureReason).toBeUndefined();
    }
    expect(harness.store.parseTasks.list().find((task) => task.parseTaskId === otherTask.parseTaskId)?.taskStatus).toBe(
      '待执行',
    );
    expect(harness.store.parseTasks.list().find((task) => task.docCode === finished.document.docCode)?.finishedAt).toBe(
      INDEXER.now,
    );
    expect(
      harness.store.parseTasks.list().find((task) => task.docCode === finished.document.docCode)?.skipReason,
    ).toBeUndefined();
  });

  it('FUNC-10 级联作废同事务收敛遗留任务并透出 convergedTaskCount，随后三条 drain 均不再抛错', () => {
    const harness = createSlice4Harness();
    const kb = createOntologyKb(harness);
    const pending = pendingTriple(harness, kb.kbCode);
    harness.api.toggleKnowledgeBase(ACTOR, { kbCode: kb.kbCode, action: '停用' });

    const result = harness.api.voidKnowledgeBase(ACTOR, { kbCode: kb.kbCode });

    expect(result.convergedTaskCount).toBe(3);
    expect(result.voidedDocumentCount).toBe(1);
    expect(harness.store.parseTasks.list().filter((task) => task.taskStatus === '待执行')).toEqual([]);
    expect(harness.store.voidTasks.list().filter((task) => task.taskStatus === '待执行')).toEqual([]);
    expect(harness.store.extractionTasks.list().filter((task) => task.taskStatus === '待执行')).toEqual([]);
    expect(harness.store.parseTasks.list().find((task) => task.parseTaskId === pending.parseTaskId)?.skipReason).toBe(
      KB_VOID_CASCADE_SKIP_REASON,
    );
    expect(harness.api.drainParseTasks(INDEXER)).toEqual([]);
    expect(harness.api.drainVoidTasks(INDEXER)).toEqual([]);
    expect(harness.api.drainExtractionTasks(INDEXER)).toEqual([]);
    expect(harness.store.documents.list().find((doc) => doc.docCode === pending.docCode)?.docStatus).toBe('已作废');
  });

  it('级联中途失败 → 已收敛的任务随事务回滚为待执行，重试后仍可被收敛', () => {
    const harness = createSlice4Harness();
    const kb = createOntologyKb(harness);
    const pending = pendingTriple(harness, kb.kbCode);
    harness.api.toggleKnowledgeBase(ACTOR, { kbCode: kb.kbCode, action: '停用' });
    const repository = harness.store.objectInstances;
    const original = repository.update.bind(repository);
    repository.update = () => {
      throw new Error('对象实例失效写入失败');
    };

    expect(messageOf(() => harness.api.voidKnowledgeBase(ACTOR, { kbCode: kb.kbCode }))).toBe('对象实例失效写入失败');

    repository.update = original;
    expect(harness.store.parseTasks.list().find((task) => task.parseTaskId === pending.parseTaskId)?.taskStatus).toBe(
      '待执行',
    );
    expect(harness.store.parseTasks.list().find((task) => task.parseTaskId === pending.parseTaskId)?.skipReason).toBeUndefined();
    expect(harness.store.voidTasks.list().find((task) => task.voidTaskId === pending.voidTaskId)?.taskStatus).toBe(
      '待执行',
    );
    expect(
      harness.store.extractionTasks.list().find((task) => task.extractionTaskId === pending.extractionTaskId)?.taskStatus,
    ).toBe('待执行');
    expect(harness.api.getKnowledgeBase(ACTOR, { kbCode: kb.kbCode }).kbStatus).toBe('已停用');
    expect(harness.store.objectInstances.list().every((obj) => obj.objectStatus === '有效')).toBe(true);

    const retried = harness.api.voidKnowledgeBase(ACTOR, { kbCode: kb.kbCode });
    expect(retried.convergedTaskCount).toBe(3);
    expect(harness.api.drainParseTasks(INDEXER)).toEqual([]);
    expect(harness.api.drainVoidTasks(INDEXER)).toEqual([]);
    expect(harness.api.drainExtractionTasks(INDEXER)).toEqual([]);
  });

  it('已作废文档不重复计入级联数量，但其历史遗留待执行任务仍被收敛', () => {
    const harness = createSlice4Harness();
    const kb = createOntologyKb(harness);
    const parsed = parseIndexedDoc(harness, kb.kbCode);
    patchDoc(harness, parsed.document.docCode, { docStatus: '解析失败', parseFailureReason: '人工重置' });
    const legacy = harness.api.triggerParse(ACTOR, { docCode: parsed.document.docCode }).task;
    patchDoc(harness, parsed.document.docCode, { docStatus: '已作废' });
    harness.api.toggleKnowledgeBase(ACTOR, { kbCode: kb.kbCode, action: '停用' });

    const result = harness.api.voidKnowledgeBase(ACTOR, { kbCode: kb.kbCode });

    expect(result.voidedDocumentCount).toBe(0);
    expect(result.convergedTaskCount).toBe(1);
    expect(harness.store.parseTasks.list().find((task) => task.parseTaskId === legacy.parseTaskId)?.skipReason).toBe(
      KB_VOID_CASCADE_SKIP_REASON,
    );
  });

  it('无遗留待执行任务时 convergedTaskCount 为 0', () => {
    const harness = createSlice4Harness();
    const kb = createOntologyKb(harness);
    parseIndexedDoc(harness, kb.kbCode);
    harness.api.toggleKnowledgeBase(ACTOR, { kbCode: kb.kbCode, action: '停用' });

    expect(harness.api.voidKnowledgeBase(ACTOR, { kbCode: kb.kbCode }).convergedTaskCount).toBe(0);
  });
});

describe('CR-01 B-07 drain 就地自愈（不毒化整批）', () => {
  it('混合批次：已作废文档的遗留任务就地收敛，正常任务照常执行且不抛错', () => {
    const harness = createSlice4Harness();
    const kb = createOntologyKb(harness);
    const stale = uploadDoc(harness, kb.kbCode, { docName: '遗留.pdf', content: '遗留正文' });
    harness.api.triggerParse(ACTOR, { docCode: stale.docCode });
    patchDoc(harness, stale.docCode, { docStatus: '已作废' });
    const good = uploadDoc(harness, kb.kbCode, { docName: '正常.pdf', content: '正常正文' });
    harness.api.triggerParse(ACTOR, { docCode: good.docCode });

    const results = harness.api.drainParseTasks(INDEXER);

    expect(results).toHaveLength(1);
    expect(results[0]?.document.docCode).toBe(good.docCode);
    expect(results[0]?.document.docStatus).toBe('已索引');
    const converged = harness.store.parseTasks.list().find((task) => task.docCode === stale.docCode);
    expect(converged?.taskStatus).toBe('成功');
    expect(converged?.skipReason).toBe(DOC_VOIDED_TASK_SKIP_REASON);
    expect(converged?.attemptCount).toBe(0);
    expect(harness.api.drainParseTasks(INDEXER)).toEqual([]);
  });

  it('文档已删除收敛为「文档不存在」，状态失配收敛为「状态或任务标识已变更」', () => {
    const harness = createSlice4Harness();
    const kb = createOntologyKb(harness);
    const missing = uploadDoc(harness, kb.kbCode, { docName: '已删除.pdf' });
    harness.api.triggerParse(ACTOR, { docCode: missing.docCode });
    patchDoc(harness, missing.docCode, { flag: 1 });
    const mismatched = uploadDoc(harness, kb.kbCode, { docName: '状态失配.pdf' });
    harness.api.triggerParse(ACTOR, { docCode: mismatched.docCode });
    patchDoc(harness, mismatched.docCode, { docStatus: '已索引' });

    expect(harness.api.drainParseTasks(INDEXER)).toEqual([]);

    expect(harness.store.parseTasks.list().find((task) => task.docCode === missing.docCode)?.skipReason).toBe(
      DOC_MISSING_TASK_SKIP_REASON,
    );
    expect(harness.store.parseTasks.list().find((task) => task.docCode === mismatched.docCode)?.skipReason).toBe(
      STALE_TASK_SKIP_REASON,
    );
  });

  it('单任务 execute 入口的 PRECONDITION_FAILED 语义原样保留', () => {
    const harness = createSlice4Harness();
    const kb = createOntologyKb(harness);
    const doc = uploadDoc(harness, kb.kbCode);
    const triggered = harness.api.triggerParse(ACTOR, { docCode: doc.docCode });
    patchDoc(harness, doc.docCode, { docStatus: '已作废' });

    expect(codeOf(() => harness.api.runParseTask(INDEXER, { parseTaskId: triggered.task.parseTaskId }))).toBe(
      ERROR_CODES.PRECONDITION_FAILED,
    );
    expect(messageOf(() => harness.api.runParseTask(INDEXER, { parseTaskId: triggered.task.parseTaskId }))).toBe(
      '文档不处于解析中或解析任务标识不匹配',
    );
  });
});

describe('CR-01 B-12 drain 就地自愈（不毒化整批）', () => {
  it('混合批次：文档已随知识库作废的清理任务就地收敛，作废中文档照常清理', () => {
    const harness = createSlice4Harness();
    const kb = createOntologyKb(harness);
    const stale = parseIndexedDoc(harness, kb.kbCode, '遗留正文', '遗留.pdf');
    enqueueVoidTask(harness, stale.document.docCode, kb.kbCode);
    patchDoc(harness, stale.document.docCode, { docStatus: '已作废' });
    const good = parseIndexedDoc(harness, kb.kbCode, '正常正文', '正常.pdf');
    const voided = harness.api.voidKnowledgeDocument(ACTOR, { docCode: good.document.docCode });

    const results = harness.api.drainVoidTasks(INDEXER);

    expect(results).toHaveLength(1);
    expect(results[0]?.document.docCode).toBe(good.document.docCode);
    expect(results[0]?.document.docStatus).toBe('已作废');
    const converged = harness.store.voidTasks.list().find((task) => task.docCode === stale.document.docCode);
    expect(converged?.taskStatus).toBe('成功');
    expect(converged?.skipReason).toBe(DOC_VOIDED_TASK_SKIP_REASON);
    expect(converged?.voidTaskId).not.toBe(voided.task.voidTaskId);
    expect(harness.api.drainVoidTasks(INDEXER)).toEqual([]);
  });

  it('文档不存在或状态失配同样就地收敛，单任务 execute 仍拒绝非待执行任务', () => {
    const harness = createSlice4Harness();
    const kb = createOntologyKb(harness);
    const missing = parseIndexedDoc(harness, kb.kbCode, '已删除正文', '已删除.pdf');
    const missingTask = enqueueVoidTask(harness, missing.document.docCode, kb.kbCode);
    patchDoc(harness, missing.document.docCode, { flag: 1 });
    const mismatched = parseIndexedDoc(harness, kb.kbCode, '状态失配正文', '状态失配.pdf');
    enqueueVoidTask(harness, mismatched.document.docCode, kb.kbCode);

    expect(harness.api.drainVoidTasks(INDEXER)).toEqual([]);

    expect(harness.store.voidTasks.list().find((task) => task.voidTaskId === missingTask.voidTaskId)?.skipReason).toBe(
      DOC_MISSING_TASK_SKIP_REASON,
    );
    expect(
      harness.store.voidTasks.list().find((task) => task.docCode === mismatched.document.docCode)?.skipReason,
    ).toBe(STALE_TASK_SKIP_REASON);
    expect(codeOf(() => harness.api.runVoidTask(INDEXER, { voidTaskId: missingTask.voidTaskId }))).toBe(
      ERROR_CODES.PRECONDITION_FAILED,
    );
    expect(messageOf(() => harness.api.runVoidTask(INDEXER, { voidTaskId: missingTask.voidTaskId }))).toBe(
      '作废清理任务不处于待执行状态',
    );
  });

  it('provider 真实失败仍标失败可重试，不被误判为终态收敛', () => {
    const unavailableIndex: IndexProvider = {
      name: 'unavailable-index',
      available: () => false,
      upsertDocument: () => ({ indexDocId: 'idx', indexRefs: [] }),
      removeDocument: () => undefined,
    };
    const harness = createSlice4Harness({ indexProvider: unavailableIndex });
    const kb = createOntologyKb(harness);
    const doc = uploadDoc(harness, kb.kbCode, { content: '正文' });
    const voided = harness.api.voidKnowledgeDocument(ACTOR, { docCode: doc.docCode });

    const results = harness.api.drainVoidTasks(INDEXER);

    expect(results).toHaveLength(1);
    expect(results[0]?.task.taskStatus).toBe('失败');
    expect(results[0]?.task.skipReason).toBeUndefined();
    expect(results[0]?.task.failureReason).toBe('向量索引服务不可用，无法清理文档索引');
    expect(harness.store.voidTasks.list().find((task) => task.voidTaskId === voided.task.voidTaskId)?.attemptCount).toBe(
      1,
    );
  });
});

describe('CR-01 B-09 抽取队列自愈口径一致', () => {
  it('文档已作废的遗留抽取任务由 R-05 重查收敛为成功 + skipReason，不进 provider', () => {
    const harness = createSlice4Harness();
    const kb = createOntologyKb(harness);
    const parsed = parseIndexedDoc(harness, kb.kbCode);
    const task = workerOf(harness).enqueueAfterParse(INDEXER, parsed.document.docCode);
    patchDoc(harness, parsed.document.docCode, { docStatus: '已作废' });
    // 解析成功时 LJ-09 已内联落库实例，收敛只保证不再新增/不再进 provider
    const instancesBefore = harness.store.objectInstances.list();

    const results = harness.api.drainExtractionTasks(INDEXER);

    expect(results).toHaveLength(1);
    expect(results[0]?.task.extractionTaskId).toBe(task.extractionTaskId);
    expect(results[0]?.task.taskStatus).toBe('成功');
    expect(results[0]?.task.skipReason).toContain('文档状态=已作废（要求已索引）');
    expect(results[0]?.objectCount).toBe(0);
    expect(harness.store.objectInstances.list()).toEqual(instancesBefore);
    expect(harness.api.drainExtractionTasks(INDEXER)).toEqual([]);
  });
});
