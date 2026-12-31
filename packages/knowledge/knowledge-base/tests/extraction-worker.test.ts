import { describe, expect, it } from 'vitest';
import {
  ABOX_CONFIDENCE_DETERMINISTIC,
  ABOX_SOURCE_CALIBER_RULE,
  ERROR_CODES,
  ONTOLOGY_EXTRACTION_DEGRADED,
  type KnowledgeDomainEvent,
  type KnowledgeDomainEventSink,
} from '@ontology-harness/contracts';
import type { ExtractionProvider, ExtractionRequest } from '../src/contracts/extraction-provider.js';
import { LocalGraphStoreProvider } from '../src/integrations/local-graph-store-provider.js';
import { LocalRuleExtractionProvider } from '../src/integrations/local-rule-extraction-provider.js';
import { GRAPH_STORE_NOT_CONFIGURED_REASON } from '../src/services/graph-projection.js';
import { ExtractionWorker } from '../src/workers/extraction-worker.js';
import {
  ANNOTATED_CONTENT,
  MODEL_CODE,
  SCHEMA,
  StubExtractionSchemaPort,
  createOntologyKb,
  parseIndexedDoc,
} from './abox-helpers.js';
import { ACTOR, INDEXER, codeOf, createHarness, messageOf, patchKb, uploadDoc, type Harness } from './helpers.js';

interface Setup {
  harness: Harness;
  kbCode: string;
  docCode: string;
  port: StubExtractionSchemaPort;
  graph: LocalGraphStoreProvider;
  worker: ExtractionWorker;
}

function setup(): Setup {
  const harness = createHarness();
  const kb = createOntologyKb(harness);
  const parsed = parseIndexedDoc(harness, kb.kbCode);
  const port = new StubExtractionSchemaPort();
  const graph = new LocalGraphStoreProvider(harness.indexStore, (docCode) =>
    harness.store.documents.list().find((doc) => doc.docCode === docCode)?.docType,
  );
  const worker = new ExtractionWorker(
    harness.store,
    port,
    new LocalRuleExtractionProvider(),
    graph,
    harness.events,
  );
  return { harness, kbCode: kb.kbCode, docCode: parsed.document.docCode, port, graph, worker };
}

/** 始终不可用的抽取 provider（模拟真实 LLM 抽取服务故障） */
class UnavailableExtractionProvider implements ExtractionProvider {
  readonly name = 'unavailable-extraction';
  available(): boolean {
    return false;
  }
  unavailableReason(): string {
    return '本体抽取服务连接超时';
  }
  extract(_request: ExtractionRequest): never {
    throw new Error('不可用 provider 不应被调用');
  }
}

describe('LJ-09 入队：B-07 解析成功后按 R-05 判定', () => {
  it('R-05 三项成立时登记待执行抽取任务', () => {
    const { harness, kbCode, docCode, worker } = setup();
    const task = worker.enqueueAfterParse(INDEXER, docCode);
    expect(task).toMatchObject({
      docCode,
      kbCode,
      modelCode: MODEL_CODE,
      releaseCode: SCHEMA.releaseCode,
      taskStatus: '待执行',
      attemptCount: 0,
      objectCount: 0,
      linkCount: 0,
    });
    expect(task.extractionTaskId).toMatch(/^EXT_/);
    expect(worker.pendingTasks().map((item) => item.extractionTaskId)).toEqual([task.extractionTaskId]);
    expect(harness.store.objectInstances.list()).toEqual([]);
  });

  it('本体未启用时落终态跳过任务并记录 R-05 失败项', () => {
    const { harness, kbCode, docCode, worker } = setup();
    patchKb(harness, kbCode, { ontologyEnabled: '停用' });
    const task = worker.enqueueAfterParse(INDEXER, docCode);
    expect(task.taskStatus).toBe('成功');
    expect(task.skipReason).toBe(
      '知识库本体抽取条件校验不通过：本体启用状态必须为启用、关联本体模型存在可用发布版本，且文档状态必须为已索引'
        + '；失败项：本体启用状态=停用（要求启用）',
    );
    expect(worker.pendingTasks()).toEqual([]);
  });

  it('无可用发布版本时跳过（端口返回 null）', () => {
    const { docCode, port, worker } = setup();
    port.setSchema(null);
    const task = worker.enqueueAfterParse(INDEXER, docCode);
    expect(task.taskStatus).toBe('成功');
    expect(task.skipReason).toContain(`关联本体模型无可用发布版本（modelCode=${MODEL_CODE}）`);
    expect(task.releaseCode).toBeUndefined();
  });

  it('文档未索引时跳过，不影响文档状态', () => {
    const { harness, kbCode, docCode, worker } = setup();
    const failed = uploadDoc(harness, kbCode, { docName: '无正文.pdf', content: '' });
    const triggered = harness.api.triggerParse(ACTOR, { docCode: failed.docCode });
    const parsed = harness.api.runParseTask(INDEXER, { parseTaskId: triggered.task.parseTaskId });
    expect(parsed.document.docStatus).toBe('解析失败');
    const task = worker.enqueueAfterParse(INDEXER, failed.docCode);
    expect(task.skipReason).toContain('文档状态=解析失败（要求已索引）');
    expect(harness.store.documents.list().find((item) => item.docCode === docCode)?.docStatus).toBe('已索引');
  });

  it('知识库未关联本体模型时跳过并标注「未关联」', () => {
    const { harness, kbCode, docCode, worker } = setup();
    patchKb(harness, kbCode, { ontologyModelCode: undefined });
    const task = worker.enqueueAfterParse(INDEXER, docCode);
    expect(task.modelCode).toBe('');
    expect(task.skipReason).toContain('关联本体模型无可用发布版本（modelCode=未关联）');
  });
});

describe('B-09/B-10 执行：同一事务写入 ABox', () => {
  it('主路径：对象与链接实例落库、任务成功、图投影写入', () => {
    const { harness, docCode, graph, worker } = setup();
    const task = worker.enqueueAfterParse(INDEXER, docCode);
    const result = worker.execute(INDEXER, task.extractionTaskId);
    expect(result.objectCount).toBe(2);
    expect(result.linkCount).toBe(1);
    expect(result.skippedObjectCount).toBe(0);
    expect(result.skippedLinkCount).toBe(0);
    expect(result.degraded).toBe(false);
    expect(result.task).toMatchObject({
      taskStatus: '成功',
      attemptCount: 1,
      objectCount: 2,
      linkCount: 1,
      modelCode: MODEL_CODE,
      releaseCode: SCHEMA.releaseCode,
    });
    expect(result.task.finishedAt).toBe(INDEXER.now);
    expect(result.task.failureReason).toBeUndefined();
    expect(harness.store.objectInstances.list()).toHaveLength(2);
    expect(harness.store.linkInstances.list()).toHaveLength(1);
    expect(graph.listObjects()).toHaveLength(2);
    expect(graph.listLinks()).toHaveLength(1);
    expect(harness.events.events).toEqual([]);
  });

  it('执行时发布版本已下线 → 跳过并记录原因，不写 ABox', () => {
    const { harness, docCode, port, worker } = setup();
    const task = worker.enqueueAfterParse(INDEXER, docCode);
    port.setSchema(null);
    const result = worker.execute(INDEXER, task.extractionTaskId);
    expect(result.objectCount).toBe(0);
    expect(result.linkCount).toBe(0);
    expect(result.degraded).toBe(false);
    expect(result.task.taskStatus).toBe('成功');
    expect(result.task.skipReason).toContain('关联本体模型无可用发布版本');
    expect(harness.store.objectInstances.list()).toEqual([]);
    expect(harness.store.documents.list()[0]?.docStatus).toBe('已索引');
  });

  it('抽取 provider 不可用 → 任务失败留原因，不回滚已成功的解析/索引', () => {
    const harness = createHarness();
    const kb = createOntologyKb(harness);
    const parsed = parseIndexedDoc(harness, kb.kbCode);
    const worker = new ExtractionWorker(
      harness.store,
      new StubExtractionSchemaPort(),
      new UnavailableExtractionProvider(),
      undefined,
      harness.events,
    );
    const task = worker.enqueueAfterParse(INDEXER, parsed.document.docCode);
    const result = worker.execute(INDEXER, task.extractionTaskId);
    expect(result.task.taskStatus).toBe('失败');
    expect(result.task.failureReason).toBe('本体抽取服务连接超时');
    expect(result.objectCount).toBe(0);
    expect(harness.store.objectInstances.list()).toEqual([]);
    const document = harness.store.documents.list()[0];
    expect(document?.docStatus).toBe('已索引');
    expect(document?.indexDocId).toBeDefined();
    expect(harness.store.chunks.list().length).toBeGreaterThan(0);
    expect(harness.indexStore.list()).toHaveLength(1);
  });

  it('链接写入失败 → 对象写入整体回滚，解析/索引与分块不受影响', () => {
    const { harness, docCode, worker } = setup();
    const task = worker.enqueueAfterParse(INDEXER, docCode);
    const repository = harness.store.linkInstances;
    const original = repository.insert.bind(repository);
    repository.insert = () => {
      throw new Error('链接实例写入失败');
    };
    const result = worker.execute(INDEXER, task.extractionTaskId);
    repository.insert = original;
    expect(result.task.taskStatus).toBe('失败');
    expect(result.task.failureReason).toBe('链接实例写入失败');
    expect(harness.store.objectInstances.list()).toEqual([]);
    expect(harness.store.linkInstances.list()).toEqual([]);
    expect(harness.store.documents.list()[0]?.docStatus).toBe('已索引');
    expect(harness.store.chunks.list()).toHaveLength(1);
    expect(harness.indexStore.list()).toHaveLength(1);
  });

  it('失败后重新入队可重试，attemptCount 按台账递增', () => {
    const harness = createHarness();
    const kb = createOntologyKb(harness);
    const parsed = parseIndexedDoc(harness, kb.kbCode);
    const worker = new ExtractionWorker(
      harness.store,
      new StubExtractionSchemaPort(),
      new UnavailableExtractionProvider(),
      undefined,
      harness.events,
    );
    const first = worker.enqueueAfterParse(INDEXER, parsed.document.docCode);
    expect(first.attemptCount).toBe(0);
    worker.execute(INDEXER, first.extractionTaskId);
    const retry = worker.enqueueAfterParse(INDEXER, parsed.document.docCode);
    expect(retry.attemptCount).toBe(1);
    expect(retry.extractionTaskId).not.toBe(first.extractionTaskId);
    const result = worker.execute(INDEXER, retry.extractionTaskId);
    expect(result.task.attemptCount).toBe(2);
    expect(harness.store.extractionTasks.listAll()).toHaveLength(2);
  });

  it('provider 跳过的候选数透传到执行结果', () => {
    const { harness, kbCode, worker } = setup();
    const doc = uploadDoc(harness, kbCode, {
      docName: '含未知类型.pdf',
      content: '[对象] Warehouse | 仓库 | city=上海\n[对象] Supplier | ACME | city=上海',
    });
    const triggered = harness.api.triggerParse(ACTOR, { docCode: doc.docCode });
    harness.api.runParseTask(INDEXER, { parseTaskId: triggered.task.parseTaskId });
    const task = worker.enqueueAfterParse(INDEXER, doc.docCode);
    const result = worker.execute(INDEXER, task.extractionTaskId);
    expect(result.skippedObjectCount).toBe(1);
    expect(result.objectCount).toBe(1);
  });

  it('非待执行任务重复执行抛 PRECONDITION_FAILED', () => {
    const { docCode, worker } = setup();
    const task = worker.enqueueAfterParse(INDEXER, docCode);
    worker.execute(INDEXER, task.extractionTaskId);
    expect(codeOf(() => worker.execute(INDEXER, task.extractionTaskId))).toBe(
      ERROR_CODES.PRECONDITION_FAILED,
    );
    expect(messageOf(() => worker.execute(INDEXER, task.extractionTaskId))).toBe(
      '本体抽取任务不处于待执行状态',
    );
  });

  it('不存在的任务标识抛 NOT_FOUND', () => {
    const { worker } = setup();
    expect(codeOf(() => worker.execute(INDEXER, 'EXT_missing'))).toBe(ERROR_CODES.NOT_FOUND);
  });

  it('drain 排空全部待执行任务', () => {
    const { harness, kbCode, docCode, worker } = setup();
    const second = uploadDoc(harness, kbCode, { docName: '第二份.pdf', content: ANNOTATED_CONTENT });
    const triggered = harness.api.triggerParse(ACTOR, { docCode: second.docCode });
    harness.api.runParseTask(INDEXER, { parseTaskId: triggered.task.parseTaskId });
    worker.enqueueAfterParse(INDEXER, docCode);
    worker.enqueueAfterParse(INDEXER, second.docCode);
    expect(worker.pendingTasks()).toHaveLength(2);
    const results = worker.drain(INDEXER);
    expect(results).toHaveLength(2);
    expect(worker.pendingTasks()).toEqual([]);
    // 同一知识库同一对象类型+规范名称跨文档合并，不产生重复实例
    expect(harness.store.objectInstances.list()).toHaveLength(2);
    expect(harness.store.linkInstances.list()).toHaveLength(1);
  });
});

describe('B-09 步骤 4 图存储降级不阻塞主链路', () => {
  it('图存储不可用 → ABox 仍落库、任务成功、发 LJ-09 降级事件', () => {
    const { harness, docCode, graph, worker } = setup();
    graph.setAvailable(false);
    const task = worker.enqueueAfterParse(INDEXER, docCode);
    const result = worker.execute(INDEXER, task.extractionTaskId);
    expect(result.degraded).toBe(true);
    expect(result.degradeReason).toBe(graph.unavailableReason());
    expect(result.task.taskStatus).toBe('成功');
    expect(result.task.skipReason).toBe(graph.unavailableReason());
    expect(result.objectCount).toBe(2);
    expect(harness.store.objectInstances.list()).toHaveLength(2);
    expect(harness.store.documents.list()[0]?.docStatus).toBe('已索引');
    const degraded = harness.events.events.filter(
      (event: KnowledgeDomainEvent) => event.eventName === ONTOLOGY_EXTRACTION_DEGRADED,
    );
    expect(degraded).toHaveLength(1);
    expect(degraded[0]).toMatchObject({
      behaviorRef: 'B-09',
      triggeredBy: 'B-07',
      linkageRef: 'LJ-09',
      docCode,
      degradeReason: graph.unavailableReason(),
    });
  });

  it('未装配图存储 → 同样降级并记录原因', () => {
    const harness = createHarness();
    const kb = createOntologyKb(harness);
    const parsed = parseIndexedDoc(harness, kb.kbCode);
    const worker = new ExtractionWorker(
      harness.store,
      new StubExtractionSchemaPort(),
      new LocalRuleExtractionProvider(),
      undefined,
      harness.events,
    );
    const task = worker.enqueueAfterParse(INDEXER, parsed.document.docCode);
    const result = worker.execute(INDEXER, task.extractionTaskId);
    expect(result.degraded).toBe(true);
    expect(result.degradeReason).toBe(GRAPH_STORE_NOT_CONFIGURED_REASON);
    expect(result.task.taskStatus).toBe('成功');
    expect(harness.store.objectInstances.list()).toHaveLength(2);
  });

  it('图存储可用时不发降级事件', () => {
    const { harness, docCode, worker } = setup();
    const task = worker.enqueueAfterParse(INDEXER, docCode);
    worker.execute(INDEXER, task.extractionTaskId);
    expect(harness.events.events).toEqual([]);
  });

  it('S-02 事件发布失败只记告警：ABox 已提交、任务仍为成功且可读出失败原因', () => {
    const { harness, kbCode, docCode, graph } = setup();
    graph.setAvailable(false);
    const failingSink: KnowledgeDomainEventSink = {
      publish: () => {
        throw new Error('事件总线不可用');
      },
    };
    const worker = new ExtractionWorker(
      harness.store,
      new StubExtractionSchemaPort(),
      new LocalRuleExtractionProvider(),
      graph,
      failingSink,
    );
    const task = worker.enqueueAfterParse(INDEXER, docCode);

    const result = worker.execute(INDEXER, task.extractionTaskId);

    expect(result.task.taskStatus).toBe('成功');
    expect(result.task.eventPublishFailure).toBe('事件总线不可用');
    expect(result.task.failureReason).toBeUndefined();
    expect(result.objectCount).toBe(2);
    expect(harness.store.objectInstances.list()).toHaveLength(2);
    expect(harness.store.linkInstances.list()).toHaveLength(1);
    expect(harness.store.documents.list()[0]?.docStatus).toBe('已索引');
    expect(harness.store.extractionTasks.list().find((item) => item.extractionTaskId === task.extractionTaskId)?.kbCode).toBe(
      kbCode,
    );
  });

  it('S-02 图存储可用时不触发发布，任务不带 eventPublishFailure', () => {
    const { harness, docCode, graph } = setup();
    const worker = new ExtractionWorker(
      harness.store,
      new StubExtractionSchemaPort(),
      new LocalRuleExtractionProvider(),
      graph,
      {
        publish: () => {
          throw new Error('不应被调用');
        },
      },
    );
    const task = worker.enqueueAfterParse(INDEXER, docCode);
    const result = worker.execute(INDEXER, task.extractionTaskId);
    expect(result.task.taskStatus).toBe('成功');
    expect(result.task.eventPublishFailure).toBeUndefined();
  });
});

describe('CR-02 抽取落库写入上下文溯源（latest-wins）', () => {
  it('对象与链接实例落齐发布版本/摘要/口径/来源版本/时间/置信度/任务号与溯源路径', () => {
    const { harness, kbCode, docCode, worker } = setup();
    const task = worker.enqueueAfterParse(INDEXER, docCode);
    worker.execute(INDEXER, task.extractionTaskId);
    const document = harness.store.documents.list().find((doc) => doc.docCode === docCode);
    const chunks = harness.store.chunks.list();

    for (const object of harness.store.objectInstances.list()) {
      expect(object.ontologyReleaseId).toBe(SCHEMA.releaseCode);
      expect(object.ontologyReleaseVersionNo).toBe(SCHEMA.releaseVersionNo);
      expect(object.schemaDigest).toBe(SCHEMA.schemaDigest);
      expect(object.sourceCaliber).toBe(ABOX_SOURCE_CALIBER_RULE);
      expect(object.confidence).toBe(ABOX_CONFIDENCE_DETERMINISTIC);
      expect(object.sourceVersion).toBe(document?.lastIndexTime);
      expect(object.extractedAt).toBe(INDEXER.now);
      expect(object.extractionTaskId).toBe(task.extractionTaskId);
      expect(object.chunkOrdinal).toBe(chunks.find((chunk) => chunk.chunkCode === object.sourceChunkCode)?.chunkSeq);
      expect(object.tracePath).toBe(
        `KB:${kbCode} → DOC:${docCode} → CHUNK:${object.sourceChunkCode} → EXT:${task.extractionTaskId} → OBJ:${object.objectInstanceCode}`,
      );
    }
    for (const link of harness.store.linkInstances.list()) {
      expect(link.schemaDigest).toBe(SCHEMA.schemaDigest);
      expect(link.extractionTaskId).toBe(task.extractionTaskId);
      expect(link.tracePath?.endsWith(`LINK:${link.linkInstanceCode}`)).toBe(true);
    }
  });

  it('重抽取整体刷新溯源：任务号与抽取时间随最近一次成功抽取更新', () => {
    const { harness, docCode, worker } = setup();
    const first = worker.enqueueAfterParse(INDEXER, docCode);
    worker.execute(INDEXER, first.extractionTaskId);
    const before = harness.store.objectInstances.list()[0];
    const later = { ...INDEXER, now: '2026-12-30T11:00:00.000Z' };
    const second = worker.enqueueAfterParse(later, docCode);
    worker.execute(later, second.extractionTaskId);
    const after = harness.store.objectInstances.list().find(
      (object) => object.objectInstanceCode === before?.objectInstanceCode,
    );

    expect(second.extractionTaskId).not.toBe(first.extractionTaskId);
    expect(after?.extractionTaskId).toBe(second.extractionTaskId);
    expect(after?.extractedAt).toBe('2026-12-30T11:00:00.000Z');
    expect(after?.tracePath).toContain(`EXT:${second.extractionTaskId}`);
    expect(harness.store.objectInstances.list()).toHaveLength(2);
  });
});
