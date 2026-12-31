import { describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  KNOWLEDGE_DOCUMENT_VOIDED,
  ONTOLOGY_INSTANCES_INVALIDATED,
} from '@ontology-harness/contracts';
import type { IndexProvider, IndexUpsertRequest } from '../src/contracts/index-provider.js';
import { LocalGraphStoreProvider } from '../src/integrations/local-graph-store-provider.js';
import { LocalRuleExtractionProvider } from '../src/integrations/local-rule-extraction-provider.js';
import { GRAPH_STORE_NOT_CONFIGURED_REASON } from '../src/services/graph-projection.js';
import { ExtractionWorker } from '../src/workers/extraction-worker.js';
import { VoidWorker } from '../src/workers/void-worker.js';
import {
  ANNOTATED_CONTENT,
  StubExtractionSchemaPort,
  createOntologyKb,
  enqueueVoidTask,
  indexOf,
  parseIndexedDoc,
} from './abox-helpers.js';
import {
  ACTOR,
  INDEXER,
  codeOf,
  createHarness,
  messageOf,
  patchDoc,
  uploadDoc,
  type Harness,
} from './helpers.js';

interface Setup {
  harness: Harness;
  kbCode: string;
  docCode: string;
  graph: LocalGraphStoreProvider;
  worker: VoidWorker;
}

/** 已索引 + 已抽取 ABox + 已置「作废中」（FUNC-29 的产物）的文档夹具 */
function setup(indexProvider?: IndexProvider): Setup {
  const harness = createHarness();
  const kb = createOntologyKb(harness);
  const parsed = parseIndexedDoc(harness, kb.kbCode);
  const graph = new LocalGraphStoreProvider(harness.indexStore, (docCode) =>
    harness.store.documents.list().find((doc) => doc.docCode === docCode)?.docType,
  );
  const extraction = new ExtractionWorker(
    harness.store,
    new StubExtractionSchemaPort(),
    new LocalRuleExtractionProvider(),
    graph,
    harness.events,
  );
  extraction.execute(INDEXER, extraction.enqueueAfterParse(INDEXER, parsed.document.docCode).extractionTaskId);
  patchDoc(harness, parsed.document.docCode, { docStatus: '作废中' });
  const worker = new VoidWorker(harness.store, indexProvider ?? indexOf(harness), graph, harness.events);
  return { harness, kbCode: kb.kbCode, docCode: parsed.document.docCode, graph, worker };
}

/** 索引服务不可用（B-12 步骤 1 失败分支） */
class UnavailableIndexProvider implements IndexProvider {
  readonly name = 'unavailable-index';
  available(): boolean {
    return false;
  }
  upsertDocument(_request: IndexUpsertRequest): never {
    throw new Error('不可用 provider 不应被调用');
  }
  removeDocument(_docCode: string): never {
    throw new Error('不可用 provider 不应被调用');
  }
}

/** 可用但清理时抛错（外部索引服务故障） */
class FailingIndexProvider implements IndexProvider {
  readonly name = 'failing-index';
  available(): boolean {
    return true;
  }
  upsertDocument(_request: IndexUpsertRequest): never {
    throw new Error('不应被调用');
  }
  removeDocument(_docCode: string): void {
    throw new Error('向量索引清理超时');
  }
}

describe('B-12 主路径：清理索引 → 失效实例 → 重算统计 → 文档已作废', () => {
  it('四个步骤按序完成，任务成功并回填计数', () => {
    const { harness, kbCode, docCode, worker } = setup();
    const task = enqueueVoidTask(harness, docCode, kbCode);
    const result = worker.execute(INDEXER, task.voidTaskId);
    expect(result.document.docStatus).toBe('已作废');
    expect(result.document.indexDocId).toBeUndefined();
    expect(result.document.parseFailureReason).toBeUndefined();
    expect(result.invalidatedObjectCount).toBe(2);
    expect(result.invalidatedLinkCount).toBe(1);
    expect(result.degraded).toBe(false);
    expect(result.task).toMatchObject({
      taskStatus: '成功',
      attemptCount: 1,
      finishedAt: INDEXER.now,
    });
    expect(result.task.failureReason).toBeUndefined();
    expect(result.task.skipReason).toBeUndefined();
    expect(harness.indexStore.indexDocIdOf(docCode)).toBeUndefined();
    expect(harness.indexStore.list()).toEqual([]);
    expect(harness.store.objectInstances.list().every((item) => item.objectStatus === '失效')).toBe(true);
    expect(harness.store.linkInstances.list().every((item) => item.linkStatus === '失效')).toBe(true);
  });

  it('INV-07：按有效文档重算 documentCount / indexedDocumentCount，已作废文档不计入', () => {
    const { harness, kbCode, docCode, worker } = setup();
    const kept = parseIndexedDoc(harness, kbCode, ANNOTATED_CONTENT, '保留文档.pdf');
    expect(harness.store.knowledgeBases.list()[0]?.documentCount).toBe(2);
    const task = enqueueVoidTask(harness, docCode, kbCode);
    const result = worker.execute(INDEXER, task.voidTaskId);
    expect(result.documentCount).toBe(1);
    expect(result.indexedDocumentCount).toBe(1);
    const kb = harness.store.knowledgeBases.list()[0];
    expect(kb?.documentCount).toBe(1);
    expect(kb?.indexedDocumentCount).toBe(1);
    // 已作废文档保留历史（flag=0）仍在 list() 中，只是不计入统计
    expect(harness.store.documents.list().map((item) => item.docCode)).toEqual([docCode, kept.document.docCode]);
    expect(harness.store.documents.list().find((item) => item.docCode === docCode)?.docStatus).toBe('已作废');
    expect(harness.indexStore.list()).toHaveLength(1);
  });

  it('保留历史不物理删除：已作废文档 flag 仍为 0，可在 listAll 中查到', () => {
    const { harness, kbCode, docCode, worker } = setup();
    const task = enqueueVoidTask(harness, docCode, kbCode);
    worker.execute(INDEXER, task.voidTaskId);
    const all = harness.store.documents.listAll();
    expect(all).toHaveLength(1);
    expect(all[0]?.flag).toBe(0);
    expect(all[0]?.docStatus).toBe('已作废');
  });

  it('LJ-12：先发实例失效事件，再发文档作废事件', () => {
    const { harness, kbCode, docCode, worker } = setup();
    const task = enqueueVoidTask(harness, docCode, kbCode);
    worker.execute(INDEXER, task.voidTaskId);
    expect(harness.events.events.map((event) => event.eventName)).toEqual([
      ONTOLOGY_INSTANCES_INVALIDATED,
      KNOWLEDGE_DOCUMENT_VOIDED,
    ]);
    expect(harness.events.events[0]).toMatchObject({
      behaviorRef: 'B-11',
      triggeredBy: 'B-12',
      linkageRef: 'LJ-12',
      kbCode,
      docCode,
      occurredAt: INDEXER.now,
    });
    expect(harness.events.events[1]).toMatchObject({
      behaviorRef: 'B-12',
      triggeredBy: 'FUNC-29',
      linkageRef: 'LJ-12',
      docStatus: '已作废',
      invalidatedObjectCount: 2,
      invalidatedLinkCount: 1,
    });
  });

  it('图投影镜像失效状态（图存储不自行推导，权威判定在本地）', () => {
    const { harness, kbCode, docCode, graph, worker } = setup();
    const task = enqueueVoidTask(harness, docCode, kbCode);
    worker.execute(INDEXER, task.voidTaskId);
    expect(graph.listObjects(kbCode).every((item) => item.objectStatus === '失效')).toBe(true);
    expect(graph.listLinks(kbCode).every((item) => item.linkStatus === '失效')).toBe(true);
  });

  it('其他文档来源的实例不受影响', () => {
    const { harness, kbCode, docCode, worker } = setup();
    const other = parseIndexedDoc(harness, kbCode, '[对象] Material | 垫片 | materialCode=M-002', '其他来源.pdf');
    const extraction = new ExtractionWorker(
      harness.store,
      new StubExtractionSchemaPort(),
      new LocalRuleExtractionProvider(),
      undefined,
      harness.events,
    );
    extraction.execute(INDEXER, extraction.enqueueAfterParse(INDEXER, other.document.docCode).extractionTaskId);
    const task = enqueueVoidTask(harness, docCode, kbCode);
    const result = worker.execute(INDEXER, task.voidTaskId);
    expect(result.invalidatedObjectCount).toBe(2);
    const objects = harness.store.objectInstances.list();
    expect(objects.find((item) => item.canonicalName === '垫片')?.objectStatus).toBe('有效');
    expect(objects.find((item) => item.canonicalName === 'acme')?.objectStatus).toBe('失效');
  });
});

describe('B-12 图存储降级不阻塞作废', () => {
  it('图存储不可用 → 文档仍置已作废、任务成功并记录降级原因', () => {
    const { harness, kbCode, docCode, graph, worker } = setup();
    graph.setAvailable(false);
    const task = enqueueVoidTask(harness, docCode, kbCode);
    const result = worker.execute(INDEXER, task.voidTaskId);
    expect(result.degraded).toBe(true);
    expect(result.degradeReason).toBe(graph.unavailableReason());
    expect(result.document.docStatus).toBe('已作废');
    expect(result.task.taskStatus).toBe('成功');
    expect(result.task.skipReason).toBe(graph.unavailableReason());
    expect(result.invalidatedObjectCount).toBe(2);
    expect(harness.indexStore.list()).toEqual([]);
  });

  it('未装配图存储 → 同样降级并记录原因', () => {
    const harness = createHarness();
    const kb = createOntologyKb(harness);
    const parsed = parseIndexedDoc(harness, kb.kbCode);
    patchDoc(harness, parsed.document.docCode, { docStatus: '作废中' });
    const worker = new VoidWorker(harness.store, indexOf(harness), undefined, harness.events);
    const task = enqueueVoidTask(harness, parsed.document.docCode, kb.kbCode);
    const result = worker.execute(INDEXER, task.voidTaskId);
    expect(result.degraded).toBe(true);
    expect(result.degradeReason).toBe(GRAPH_STORE_NOT_CONFIGURED_REASON);
    expect(result.document.docStatus).toBe('已作废');
  });
});

describe('B-12 清理失败：INV-08 必填原因，不回滚 FUNC-29', () => {
  it('索引服务不可用 → 文档转解析失败并留原因，ABox 与索引保持原状', () => {
    const { harness, kbCode, docCode, worker } = setup(new UnavailableIndexProvider());
    const task = enqueueVoidTask(harness, docCode, kbCode);
    const result = worker.execute(INDEXER, task.voidTaskId);
    expect(result.document.docStatus).toBe('解析失败');
    expect(result.document.parseFailureReason).toBe('向量索引服务不可用，无法清理文档索引');
    expect(result.task.taskStatus).toBe('失败');
    expect(result.task.failureReason).toBe('向量索引服务不可用，无法清理文档索引');
    expect(result.invalidatedObjectCount).toBe(0);
    expect(result.invalidatedLinkCount).toBe(0);
    expect(result.degraded).toBe(false);
    expect(harness.store.objectInstances.list().every((item) => item.objectStatus === '有效')).toBe(true);
    expect(harness.indexStore.indexDocIdOf(docCode)).toBeDefined();
    expect(harness.events.events).toEqual([]);
    expect(result.documentCount).toBe(1);
    expect(result.indexedDocumentCount).toBe(0);
  });

  it('清理调用抛错 → 归一化异常文本为失败原因', () => {
    const { harness, kbCode, docCode, worker } = setup(new FailingIndexProvider());
    const task = enqueueVoidTask(harness, docCode, kbCode);
    const result = worker.execute(INDEXER, task.voidTaskId);
    expect(result.document.parseFailureReason).toBe('向量索引清理超时');
    expect(result.task.failureReason).toBe('向量索引清理超时');
    expect(result.document.docStatus).toBe('解析失败');
  });

  it('强一致事务内失败 → ABox 失效整体回滚，文档转解析失败可重新解析', () => {
    const { harness, kbCode, docCode, worker } = setup();
    const task = enqueueVoidTask(harness, docCode, kbCode);
    const repository = harness.store.objectInstances;
    const original = repository.update.bind(repository);
    repository.update = () => {
      throw new Error('对象实例失效写入失败');
    };
    const result = worker.execute(INDEXER, task.voidTaskId);
    repository.update = original;
    expect(result.task.taskStatus).toBe('失败');
    expect(result.task.failureReason).toBe('对象实例失效写入失败');
    expect(result.document.docStatus).toBe('解析失败');
    expect(harness.store.objectInstances.list().every((item) => item.objectStatus === '有效')).toBe(true);
    expect(harness.store.linkInstances.list().every((item) => item.linkStatus === '有效')).toBe(true);
    expect(harness.events.events).toEqual([]);
  });

  it('台账保留失败原因，重置为待执行后可重试并清空原因', () => {
    const { harness, kbCode, docCode, worker } = setup(new UnavailableIndexProvider());
    const task = enqueueVoidTask(harness, docCode, kbCode);
    const failed = worker.execute(INDEXER, task.voidTaskId).task;
    expect(failed.attemptCount).toBe(1);
    patchDoc(harness, docCode, { docStatus: '作废中' });
    harness.store.voidTasks.update({ ...failed, taskStatus: '待执行' });
    const retryWorker = new VoidWorker(harness.store, indexOf(harness), undefined, harness.events);
    const retried = retryWorker.execute(INDEXER, failed.voidTaskId);
    expect(retried.task.attemptCount).toBe(2);
    expect(retried.task.taskStatus).toBe('成功');
    expect(retried.task.failureReason).toBeUndefined();
    expect(retried.document.docStatus).toBe('已作废');
    expect(retried.document.parseFailureReason).toBeUndefined();
    expect(harness.store.voidTasks.listAll()).toHaveLength(1);
  });
});

describe('B-12 前置校验与任务台账', () => {
  it('非待执行任务重复执行抛 PRECONDITION_FAILED', () => {
    const { harness, kbCode, docCode, worker } = setup();
    const task = enqueueVoidTask(harness, docCode, kbCode);
    worker.execute(INDEXER, task.voidTaskId);
    expect(codeOf(() => worker.execute(INDEXER, task.voidTaskId))).toBe(ERROR_CODES.PRECONDITION_FAILED);
    expect(messageOf(() => worker.execute(INDEXER, task.voidTaskId))).toBe('作废清理任务不处于待执行状态');
  });

  it('文档不处于作废中时拒绝执行（FUNC-29 未完成或已回退）', () => {
    const { harness, kbCode, docCode, worker } = setup();
    patchDoc(harness, docCode, { docStatus: '已索引' });
    const task = enqueueVoidTask(harness, docCode, kbCode);
    expect(codeOf(() => worker.execute(INDEXER, task.voidTaskId))).toBe(ERROR_CODES.PRECONDITION_FAILED);
    expect(messageOf(() => worker.execute(INDEXER, task.voidTaskId))).toBe('文档不处于作废中状态');
    expect(harness.indexStore.indexDocIdOf(docCode)).toBeDefined();
  });

  it('不存在的任务标识抛 NOT_FOUND', () => {
    const { worker } = setup();
    expect(codeOf(() => worker.execute(INDEXER, 'VOID_missing'))).toBe(ERROR_CODES.NOT_FOUND);
  });

  it('pendingTasks 只列待执行，drain 排空全部任务', () => {
    const { harness, kbCode, docCode, worker } = setup();
    const second = uploadDoc(harness, kbCode, { docName: '第二份.pdf', content: ANNOTATED_CONTENT });
    const triggered = harness.api.triggerParse(ACTOR, { docCode: second.docCode });
    harness.api.runParseTask(INDEXER, { parseTaskId: triggered.task.parseTaskId });
    patchDoc(harness, second.docCode, { docStatus: '作废中' });
    enqueueVoidTask(harness, docCode, kbCode);
    enqueueVoidTask(harness, second.docCode, kbCode);
    expect(worker.pendingTasks()).toHaveLength(2);
    const results = worker.drain(INDEXER);
    expect(results).toHaveLength(2);
    expect(results.every((item) => item.document.docStatus === '已作废')).toBe(true);
    expect(worker.pendingTasks()).toEqual([]);
    expect(harness.store.knowledgeBases.list()[0]?.documentCount).toBe(0);
    expect(harness.indexStore.list()).toEqual([]);
  });
});
