import { describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  KNOWLEDGE_BASE_VOIDED,
  KNOWLEDGE_DOCUMENT_VOIDED,
  ONTOLOGY_EXTRACTION_DEGRADED,
  ONTOLOGY_INSTANCES_INVALIDATED,
  REP06_COLUMN_LABELS,
  REP06_EXPORT_SHEETS,
  REP06_LINK_COLUMN_LABELS,
  REP06_LINK_RESULT_COLUMNS,
  REP06_PROVENANCE_COLUMN_LABELS,
  REP06_RESULT_COLUMNS,
  REP06_SUPPLEMENT_PROVENANCE_COLUMNS,
  type AgentAppBindingQueryPort,
  type KnowledgeBaseBindingView,
  type KnowledgeDomainEvent,
  type OntologyModelQueryPort,
} from '@ontology-harness/contracts';
import type { KnowledgeApiDependencies } from '../src/api/knowledge-api.js';
import type { ExtractionProvider, ExtractionRequest } from '../src/contracts/extraction-provider.js';
import type { IndexProvider, IndexUpsertRequest, IndexUpsertResult } from '../src/contracts/index-provider.js';
import { GRAPH_STORE_UNAVAILABLE_REASON } from '../src/integrations/local-graph-store-provider.js';
import { LocalVectorIndexProvider } from '../src/integrations/local-index-provider.js';
import { LocalIndexStore } from '../src/integrations/local-index-store.js';
import { LocalRuleExtractionProvider } from '../src/integrations/local-rule-extraction-provider.js';
import { GRAPH_STORE_NOT_CONFIGURED_REASON } from '../src/services/graph-projection.js';
import { ExtractionWorker } from '../src/workers/extraction-worker.js';
import {
  ANNOTATED_CONTENT,
  MODEL_CODE,
  REPARSE_CONTENT,
  SCHEMA,
  createOntologyKb,
  createSlice4Harness,
  parseIndexedDoc,
  type Slice4Harness,
} from './abox-helpers.js';
import {
  ACTOR,
  INDEXER,
  NO_ROLE,
  codeOf,
  createUploadDataSource,
  messageOf,
  patchDoc,
  patchKb,
  readZipParts,
  sheetRows,
  uploadDoc,
} from './helpers.js';

/** D4 未落地，应用能力绑定以 Stub 端口注入；命中判定由 R-01 负责 */
class StubBindingQueryPort implements AgentAppBindingQueryPort {
  constructor(private bindings: readonly KnowledgeBaseBindingView[] = []) {}

  listKnowledgeBaseBindings(): readonly KnowledgeBaseBindingView[] {
    return this.bindings;
  }

  /** 知识库编码由夹具生成，故绑定在知识库建好后再注入 */
  setBindings(bindings: readonly KnowledgeBaseBindingView[]): void {
    this.bindings = bindings;
  }
}

function binding(overrides: Partial<KnowledgeBaseBindingView> = {}): KnowledgeBaseBindingView {
  return {
    bindingType: '知识库',
    bindingTargetKey: 'KB-1',
    bindingStatus: '有效',
    appCode: 'APP-1',
    appStatus: '已发布',
    refHealthStatus: '正常',
    ...overrides,
  };
}

/** REP-06 J02 模型名称端口：覆盖夹具模型编码，验证 API 把端口透传到结果列 */
class StubModelQueryPort implements OntologyModelQueryPort {
  findModelName(modelCode: string): string | undefined {
    return modelCode === MODEL_CODE ? SCHEMA.modelName : undefined;
  }
}

/** 可用但内部抛错的抽取 provider（模拟真实 LLM 抽取服务故障） */
class FailingExtractionProvider implements ExtractionProvider {
  readonly name = 'failing-extraction';
  available(): boolean {
    return true;
  }
  unavailableReason(): string {
    return '本体抽取服务不可用';
  }
  extract(_request: ExtractionRequest): never {
    throw new Error('抽取服务内部错误');
  }
}

/** 索引写入正常但清理失败（B-12 步骤 1 故障，验证不回滚 FUNC-29） */
class CleanupFailingIndexProvider implements IndexProvider {
  readonly name = 'cleanup-failing-index';
  private readonly delegate: LocalVectorIndexProvider;

  constructor(indexStore: LocalIndexStore = new LocalIndexStore()) {
    this.delegate = new LocalVectorIndexProvider(indexStore);
  }

  available(): boolean {
    return true;
  }

  upsertDocument(request: IndexUpsertRequest): IndexUpsertResult {
    return this.delegate.upsertDocument(request);
  }

  removeDocument(_docCode: string): never {
    throw new Error('向量索引服务连接超时');
  }
}

interface Setup {
  harness: Slice4Harness;
  kbCode: string;
  docCode: string;
}

/** 已启用本体知识库 + 已索引文档 + LJ-09 自动抽取出的 ABox（2 对象 1 链接） */
function setup(overrides: Partial<KnowledgeApiDependencies> = {}): Setup {
  const harness = createSlice4Harness(overrides);
  const kb = createOntologyKb(harness);
  const parsed = parseIndexedDoc(harness, kb.kbCode);
  return { harness, kbCode: kb.kbCode, docCode: parsed.document.docCode };
}

/** FUNC-10 前置：已停用知识库 + 启用数据源 */
function voidKbSetup(overrides: Partial<KnowledgeApiDependencies> = {}): Setup {
  const context = setup(overrides);
  createUploadDataSource(context.harness, context.kbCode);
  context.harness.api.toggleKnowledgeBase(ACTOR, { kbCode: context.kbCode, action: '停用' });
  return context;
}

/** 捕获 DomainError 的 code 与 details；调用成功即失败，避免静默通过的断言 */
function failureOf(action: () => unknown): { code: string; details: Record<string, unknown> } {
  try {
    action();
  } catch (error) {
    const domain = error as { code?: unknown; details?: unknown };
    return {
      code: String(domain.code ?? error),
      details: (domain.details ?? {}) as Record<string, unknown>,
    };
  }
  throw new Error('预期抛出 DomainError，但调用成功');
}

function eventsOf(harness: Slice4Harness, eventName: string): KnowledgeDomainEvent[] {
  return harness.events.events.filter((event) => event.eventName === eventName);
}

describe('Slice 4 新增入口的行为级权限守卫', () => {
  it('无角色主体调用作废与图谱查询入口均被拒绝，且不改动任何状态', () => {
    const { harness, kbCode, docCode } = setup();
    const calls: ReadonlyArray<readonly [string, () => unknown]> = [
      ['FUNC-10', () => harness.api.voidKnowledgeBase(NO_ROLE, { kbCode })],
      ['FUNC-29', () => harness.api.voidKnowledgeDocument(NO_ROLE, { docCode })],
      ['Q-06', () => harness.api.queryOntologyGraph(NO_ROLE, { kbCode })],
      ['Q-06', () => harness.api.exportOntologyGraph(NO_ROLE, { kbCode, format: 'CSV' })],
    ];
    for (const [behaviorRef, call] of calls) {
      const failure = failureOf(call);
      expect(failure.code).toBe(ERROR_CODES.PERMISSION_DENIED);
      expect(failure.details.behaviorRef).toBe(behaviorRef);
    }
    expect(harness.api.getKnowledgeBase(ACTOR, { kbCode }).kbStatus).toBe('已启用');
    expect(harness.store.documents.list()[0]?.docStatus).toBe('已索引');
    expect(harness.store.voidTasks.listAll()).toEqual([]);
  });

  it('文档索引器可执行 B-09/B-12，但无权作废与图谱查询', () => {
    const { harness, kbCode, docCode } = setup();
    expect(harness.api.drainExtractionTasks(INDEXER)).toEqual([]);
    expect(harness.api.drainVoidTasks(INDEXER)).toEqual([]);
    expect(failureOf(() => harness.api.voidKnowledgeBase(INDEXER, { kbCode })).code).toBe(
      ERROR_CODES.PERMISSION_DENIED,
    );
    expect(failureOf(() => harness.api.voidKnowledgeDocument(INDEXER, { docCode })).code).toBe(
      ERROR_CODES.PERMISSION_DENIED,
    );
    expect(failureOf(() => harness.api.queryOntologyGraph(INDEXER)).code).toBe(ERROR_CODES.PERMISSION_DENIED);
  });

  it('B-09/B-12 是系统行为（requiredPermissions 为空），与 B-07 一致不校验角色', () => {
    const { harness, kbCode } = setup();
    expect(harness.api.queryOntologyGraph(ACTOR, { kbCode }).total).toBe(2);
    expect(harness.api.drainExtractionTasks(ACTOR)).toEqual([]);
    expect(harness.api.drainVoidTasks(ACTOR)).toEqual([]);
    expect(harness.api.drainExtractionTasks(NO_ROLE)).toEqual([]);
    expect(harness.api.drainVoidTasks(NO_ROLE)).toEqual([]);
    expect(harness.api.drainParseTasks(NO_ROLE)).toEqual([]);
  });
});

describe('LJ-09：runParseTask 解析成功后自动续跑 B-09/B-10', () => {
  it('主路径：同事务抽取建链、投影图存储，视图带抽取任务台账', () => {
    const harness = createSlice4Harness();
    const kb = createOntologyKb(harness);
    const parsed = parseIndexedDoc(harness, kb.kbCode);
    expect(parsed.document.docStatus).toBe('已索引');
    expect(parsed.extractionTask).toMatchObject({
      docCode: parsed.document.docCode,
      kbCode: kb.kbCode,
      modelCode: MODEL_CODE,
      releaseCode: SCHEMA.releaseCode,
      taskStatus: '成功',
      attemptCount: 1,
      objectCount: 2,
      linkCount: 1,
    });
    expect(parsed.extractionTask?.extractionTaskId).toMatch(/^EXT_/);
    expect(parsed.extractionTask?.skipReason).toBeUndefined();
    expect(harness.store.objectInstances.list()).toHaveLength(2);
    expect(harness.store.linkInstances.list()).toHaveLength(1);
    expect(harness.graph.listObjects()).toHaveLength(2);
    expect(harness.graph.listLinks()).toHaveLength(1);
    expect(eventsOf(harness, ONTOLOGY_EXTRACTION_DEGRADED)).toEqual([]);
  });

  it('未装配抽取链时保持 Slice 3 纯解析索引行为', () => {
    for (const overrides of [{ extractionSchemaPort: undefined }, { extractionProvider: undefined }]) {
      const harness = createSlice4Harness(overrides);
      const kb = createOntologyKb(harness);
      const parsed = parseIndexedDoc(harness, kb.kbCode);
      expect(parsed.document.docStatus).toBe('已索引');
      expect(parsed.extractionTask).toBeUndefined();
      expect(harness.store.extractionTasks.listAll()).toEqual([]);
      expect(harness.store.objectInstances.list()).toEqual([]);
      expect(harness.indexStore.list()).toHaveLength(1);
    }
  });

  it('R-05 不通过（发布版本下线）时视图不带抽取任务，台账留跳过原因', () => {
    const harness = createSlice4Harness();
    const kb = createOntologyKb(harness);
    harness.schemaPort.setSchema(null);
    const parsed = parseIndexedDoc(harness, kb.kbCode);
    expect(parsed.document.docStatus).toBe('已索引');
    expect(parsed.extractionTask).toBeUndefined();
    const tasks = harness.store.extractionTasks.list();
    expect(tasks).toHaveLength(1);
    expect(tasks[0]?.taskStatus).toBe('成功');
    expect(tasks[0]?.skipReason).toContain('知识库本体抽取条件校验不通过');
    expect(tasks[0]?.objectCount).toBe(0);
    expect(harness.store.objectInstances.list()).toEqual([]);
  });

  it('本体未启用的知识库解析成功后跳过抽取，不阻塞索引', () => {
    const harness = createSlice4Harness();
    const kb = createOntologyKb(harness);
    patchKb(harness, kb.kbCode, { ontologyEnabled: '停用' });
    const parsed = parseIndexedDoc(harness, kb.kbCode);
    expect(parsed.document.docStatus).toBe('已索引');
    expect(parsed.extractionTask).toBeUndefined();
    expect(harness.store.extractionTasks.list()[0]?.skipReason).toContain('本体启用状态=停用（要求启用）');
    expect(harness.indexStore.list()).toHaveLength(1);
  });

  it('抽取 provider 抛错时任务失败留原因，解析/索引与分块不回滚', () => {
    const harness = createSlice4Harness({ extractionProvider: new FailingExtractionProvider() });
    const kb = createOntologyKb(harness);
    const parsed = parseIndexedDoc(harness, kb.kbCode);
    expect(parsed.document.docStatus).toBe('已索引');
    expect(parsed.document.indexDocId).toBeDefined();
    expect(parsed.extractionTask).toMatchObject({ taskStatus: '失败', objectCount: 0, linkCount: 0 });
    expect(parsed.extractionTask?.failureReason).toBe('抽取服务内部错误');
    expect(harness.store.objectInstances.list()).toEqual([]);
    expect(harness.store.linkInstances.list()).toEqual([]);
    expect(harness.store.chunks.list()).toHaveLength(1);
    expect(harness.indexStore.list()).toHaveLength(1);
  });

  it('图存储不可用时降级：ABox 权威记录仍落库并发降级事件', () => {
    const harness = createSlice4Harness();
    harness.graph.setAvailable(false);
    const kb = createOntologyKb(harness);
    const parsed = parseIndexedDoc(harness, kb.kbCode);
    expect(parsed.document.docStatus).toBe('已索引');
    expect(parsed.extractionTask).toMatchObject({ taskStatus: '成功', objectCount: 2, linkCount: 1 });
    expect(parsed.extractionTask?.skipReason).toBe(GRAPH_STORE_UNAVAILABLE_REASON);
    expect(harness.store.objectInstances.list()).toHaveLength(2);
    expect(harness.graph.listObjects()).toEqual([]);
    const degraded = eventsOf(harness, ONTOLOGY_EXTRACTION_DEGRADED);
    expect(degraded).toHaveLength(1);
    expect(degraded[0]).toMatchObject({
      behaviorRef: 'B-09',
      triggeredBy: 'B-07',
      linkageRef: 'LJ-09',
      kbCode: kb.kbCode,
      docCode: parsed.document.docCode,
      degradeReason: GRAPH_STORE_UNAVAILABLE_REASON,
    });
  });

  it('未装配图存储时跳过投影并记录未装配原因', () => {
    const harness = createSlice4Harness({ graphStore: undefined });
    const kb = createOntologyKb(harness);
    const parsed = parseIndexedDoc(harness, kb.kbCode);
    expect(parsed.extractionTask?.skipReason).toBe(GRAPH_STORE_NOT_CONFIGURED_REASON);
    expect(harness.store.objectInstances.list()).toHaveLength(2);
    expect(eventsOf(harness, ONTOLOGY_EXTRACTION_DEGRADED)).toHaveLength(1);
  });

  it('drainParseTasks 对每篇解析成功的文档都续跑抽取链', () => {
    const harness = createSlice4Harness();
    const kb = createOntologyKb(harness);
    const first = uploadDoc(harness, kb.kbCode, { docName: '供应链说明.pdf', content: ANNOTATED_CONTENT });
    const second = uploadDoc(harness, kb.kbCode, { docName: '备件清单.pdf', content: REPARSE_CONTENT });
    harness.api.triggerParse(ACTOR, { docCode: first.docCode });
    harness.api.triggerParse(ACTOR, { docCode: second.docCode });
    const parsed = harness.api.drainParseTasks(INDEXER);
    expect(parsed).toHaveLength(2);
    expect(parsed.map((item) => item.extractionTask?.taskStatus)).toEqual(['成功', '成功']);
    expect(harness.store.extractionTasks.list()).toHaveLength(2);
    expect(harness.store.objectInstances.list()).toHaveLength(3);
    expect(harness.store.linkInstances.list()).toHaveLength(2);
  });

  it('重解析按 INV-18 幂等合并，不产生重复实例', () => {
    const { harness, kbCode, docCode } = setup();
    patchDoc(harness, docCode, { docStatus: '解析失败' });
    const triggered = harness.api.triggerParse(ACTOR, { docCode });
    const reparsed = harness.api.runParseTask(INDEXER, { parseTaskId: triggered.task.parseTaskId });
    expect(reparsed.document.docStatus).toBe('已索引');
    expect(reparsed.extractionTask).toMatchObject({ taskStatus: '成功', attemptCount: 2, objectCount: 2 });
    expect(harness.store.extractionTasks.list()).toHaveLength(2);
    expect(harness.store.objectInstances.list()).toHaveLength(2);
    expect(harness.store.linkInstances.list()).toHaveLength(1);
    expect(harness.graph.listObjects()).toHaveLength(2);
    expect(harness.api.getKnowledgeBase(ACTOR, { kbCode }).kbStatus).toBe('已启用');
  });
});

describe('B-09/B-10 对账重试入口', () => {
  it('runExtractionTask 执行入队任务并返回文档与台账视图', () => {
    const harness = createSlice4Harness();
    const kb = createOntologyKb(harness);
    harness.schemaPort.setSchema(null);
    const parsed = parseIndexedDoc(harness, kb.kbCode);
    harness.schemaPort.setSchema(SCHEMA);
    const worker = new ExtractionWorker(
      harness.store,
      harness.schemaPort,
      new LocalRuleExtractionProvider(),
      harness.graph,
      harness.events,
    );
    const task = worker.enqueueAfterParse(INDEXER, parsed.document.docCode);
    expect(task.attemptCount).toBe(1);
    const result = harness.api.runExtractionTask(INDEXER, { extractionTaskId: task.extractionTaskId });
    expect(result.document.docCode).toBe(parsed.document.docCode);
    expect(result.objectCount).toBe(2);
    expect(result.linkCount).toBe(1);
    expect(result.degraded).toBe(false);
    expect(result.degradeReason).toBeUndefined();
    expect(result.task).toMatchObject({ taskStatus: '成功', attemptCount: 2, objectCount: 2, linkCount: 1 });
    expect(harness.graph.listLinks()).toHaveLength(1);
  });

  it('drainExtractionTasks 排空待执行任务，再次调用返回空数组', () => {
    const harness = createSlice4Harness();
    const kb = createOntologyKb(harness);
    harness.schemaPort.setSchema(null);
    const first = parseIndexedDoc(harness, kb.kbCode);
    const second = parseIndexedDoc(harness, kb.kbCode, REPARSE_CONTENT, '备件清单.pdf');
    harness.schemaPort.setSchema(SCHEMA);
    const worker = new ExtractionWorker(
      harness.store,
      harness.schemaPort,
      new LocalRuleExtractionProvider(),
      harness.graph,
    );
    worker.enqueueAfterParse(INDEXER, first.document.docCode);
    worker.enqueueAfterParse(INDEXER, second.document.docCode);
    const drained = harness.api.drainExtractionTasks(INDEXER);
    expect(drained).toHaveLength(2);
    expect(drained.map((item) => item.objectCount)).toEqual([2, 2]);
    expect(harness.api.drainExtractionTasks(INDEXER)).toEqual([]);
    expect(harness.store.objectInstances.list()).toHaveLength(3);
  });

  it('终态任务重复执行抛 PRECONDITION_FAILED', () => {
    const harness = createSlice4Harness();
    const kb = createOntologyKb(harness);
    const parsed = parseIndexedDoc(harness, kb.kbCode);
    const extractionTaskId = parsed.extractionTask?.extractionTaskId;
    expect(extractionTaskId).toBeDefined();
    const rerun = () => harness.api.runExtractionTask(INDEXER, { extractionTaskId: extractionTaskId ?? '' });
    expect(codeOf(rerun)).toBe(ERROR_CODES.PRECONDITION_FAILED);
    expect(messageOf(rerun)).toBe('本体抽取任务不处于待执行状态');
  });

  it('未装配抽取链时对账入口抛 PRECONDITION_FAILED', () => {
    const harness = createSlice4Harness({ extractionProvider: undefined });
    const kb = createOntologyKb(harness);
    parseIndexedDoc(harness, kb.kbCode);
    expect(messageOf(() => harness.api.drainExtractionTasks(INDEXER))).toBe(
      '本体抽取链未装配，无法执行抽取任务',
    );
    expect(failureOf(() => harness.api.runExtractionTask(INDEXER, { extractionTaskId: 'EXT_missing' })).details)
      .toMatchObject({ behaviorRef: 'B-09' });
  });
});

describe('FUNC-29 + B-12 文档作废链路', () => {
  it('作废文档置作废中、软删分块并登记待执行清理任务', () => {
    const { harness, kbCode, docCode } = setup();
    const result = harness.api.voidKnowledgeDocument(ACTOR, { docCode });
    expect(result.document.docStatus).toBe('作废中');
    expect(result.task).toMatchObject({ docCode, kbCode, taskStatus: '待执行', attemptCount: 0 });
    expect(result.task.voidTaskId).toMatch(/^VOID_/);
    expect(harness.store.chunks.list()).toEqual([]);
    expect(harness.store.objectInstances.list()).toHaveLength(2);
    expect(harness.api.getKnowledgeBase(ACTOR, { kbCode }).indexedDocumentCount).toBe(1);
  });

  it('runVoidTask 清理索引、失效实例与图镜像、重算计数并发 LJ-12 事件', () => {
    const { harness, kbCode, docCode } = setup();
    const voided = harness.api.voidKnowledgeDocument(ACTOR, { docCode });
    const result = harness.api.runVoidTask(INDEXER, { voidTaskId: voided.task.voidTaskId });
    expect(result.document.docStatus).toBe('已作废');
    expect(result.document.indexDocId).toBeUndefined();
    expect(result.task).toMatchObject({ taskStatus: '成功', attemptCount: 1 });
    expect(result.task.skipReason).toBeUndefined();
    expect(result.invalidatedObjectCount).toBe(2);
    expect(result.invalidatedLinkCount).toBe(1);
    expect(result.documentCount).toBe(0);
    expect(result.indexedDocumentCount).toBe(0);
    expect(harness.indexStore.list()).toEqual([]);
    expect(harness.store.objectInstances.list().every((item) => item.objectStatus === '失效')).toBe(true);
    expect(harness.store.linkInstances.list().every((item) => item.linkStatus === '失效')).toBe(true);
    expect(harness.graph.listObjects().every((item) => item.objectStatus === '失效')).toBe(true);
    expect(harness.graph.listLinks().every((item) => item.linkStatus === '失效')).toBe(true);
    expect(harness.api.getKnowledgeBase(ACTOR, { kbCode })).toMatchObject({
      documentCount: 0,
      indexedDocumentCount: 0,
    });
    const invalidated = eventsOf(harness, ONTOLOGY_INSTANCES_INVALIDATED);
    expect(invalidated).toHaveLength(1);
    expect(invalidated[0]).toMatchObject({ behaviorRef: 'B-11', triggeredBy: 'B-12', linkageRef: 'LJ-12' });
    const docVoided = eventsOf(harness, KNOWLEDGE_DOCUMENT_VOIDED);
    expect(docVoided).toHaveLength(1);
    expect(docVoided[0]).toMatchObject({
      behaviorRef: 'B-12',
      triggeredBy: 'FUNC-29',
      linkageRef: 'LJ-12',
      invalidatedObjectCount: 2,
      invalidatedLinkCount: 1,
    });
  });

  it('drainVoidTasks 只清理目标文档，其他文档与共享实例保持有效', () => {
    const harness = createSlice4Harness();
    const kb = createOntologyKb(harness);
    const first = parseIndexedDoc(harness, kb.kbCode);
    const second = parseIndexedDoc(harness, kb.kbCode, REPARSE_CONTENT, '备件清单.pdf');
    harness.api.voidKnowledgeDocument(ACTOR, { docCode: second.document.docCode });
    const drained = harness.api.drainVoidTasks(INDEXER);
    expect(drained).toHaveLength(1);
    expect(drained[0]?.document.docCode).toBe(second.document.docCode);
    expect(drained[0]?.invalidatedObjectCount).toBe(1);
    expect(drained[0]?.invalidatedLinkCount).toBe(1);
    expect(drained[0]?.documentCount).toBe(1);
    expect(drained[0]?.indexedDocumentCount).toBe(1);
    expect(harness.api.drainVoidTasks(INDEXER)).toEqual([]);
    expect(harness.store.documents.list().find((item) => item.docCode === first.document.docCode)?.docStatus).toBe(
      '已索引',
    );
    expect(harness.indexStore.list()).toHaveLength(1);
    const objects = harness.store.objectInstances.list();
    expect(objects.filter((item) => item.objectStatus === '有效')).toHaveLength(2);
    expect(objects.find((item) => item.canonicalName === '垫片')?.objectStatus).toBe('失效');
  });

  it('已作废文档重复作废抛 PRECONDITION_FAILED', () => {
    const { harness, docCode } = setup();
    const voided = harness.api.voidKnowledgeDocument(ACTOR, { docCode });
    harness.api.runVoidTask(INDEXER, { voidTaskId: voided.task.voidTaskId });
    expect(codeOf(() => harness.api.voidKnowledgeDocument(ACTOR, { docCode }))).toBe(
      ERROR_CODES.PRECONDITION_FAILED,
    );
    expect(messageOf(() => harness.api.voidKnowledgeDocument(ACTOR, { docCode }))).toBe(
      '仅待解析、已索引或解析失败的文档可作废',
    );
  });

  it('索引清理失败时文档置解析失败、任务留原因，ABox 与 FUNC-29 不回滚', () => {
    const harness = createSlice4Harness({ indexProvider: new CleanupFailingIndexProvider() });
    const kb = createOntologyKb(harness);
    const parsed = parseIndexedDoc(harness, kb.kbCode);
    const voided = harness.api.voidKnowledgeDocument(ACTOR, { docCode: parsed.document.docCode });
    const result = harness.api.runVoidTask(INDEXER, { voidTaskId: voided.task.voidTaskId });
    expect(result.document.docStatus).toBe('解析失败');
    expect(result.document.parseFailureReason).toBe('向量索引服务连接超时');
    expect(result.task.taskStatus).toBe('失败');
    expect(result.task.failureReason).toBe('向量索引服务连接超时');
    expect(result.invalidatedObjectCount).toBe(0);
    expect(result.invalidatedLinkCount).toBe(0);
    expect(harness.store.objectInstances.list().every((item) => item.objectStatus === '有效')).toBe(true);
    expect(eventsOf(harness, KNOWLEDGE_DOCUMENT_VOIDED)).toEqual([]);
  });

  it('图存储不可用不阻塞作废：权威实例仍失效，台账记录降级原因', () => {
    const { harness, docCode } = setup();
    harness.graph.setAvailable(false);
    const voided = harness.api.voidKnowledgeDocument(ACTOR, { docCode });
    const result = harness.api.runVoidTask(INDEXER, { voidTaskId: voided.task.voidTaskId });
    expect(result.document.docStatus).toBe('已作废');
    expect(result.invalidatedObjectCount).toBe(2);
    expect(result.task.taskStatus).toBe('成功');
    expect(result.task.skipReason).toBe(GRAPH_STORE_UNAVAILABLE_REASON);
    expect(harness.store.objectInstances.list().every((item) => item.objectStatus === '失效')).toBe(true);
  });
});

describe('FUNC-10 知识库作废与 B-11 联动', () => {
  it('R-01 命中有效绑定时拒绝作废，知识库与实例状态不变', () => {
    const bindings = new StubBindingQueryPort();
    const { harness, kbCode } = voidKbSetup({ bindingQueryPort: bindings });
    bindings.setBindings([binding({ bindingTargetKey: kbCode })]);
    const failure = failureOf(() => harness.api.voidKnowledgeBase(ACTOR, { kbCode }));
    expect(failure.code).toBe(ERROR_CODES.PRECONDITION_FAILED);
    expect(failure.details).toMatchObject({ ruleRef: 'R-01', behaviorRef: 'FUNC-10', blockingBindingCount: 1 });
    expect(messageOf(() => harness.api.voidKnowledgeBase(ACTOR, { kbCode }))).toBe(
      '请先解除应用能力绑定或重新发布应用后再作废知识库',
    );
    expect(harness.api.getKnowledgeBase(ACTOR, { kbCode }).kbStatus).toBe('已停用');
    expect(harness.store.objectInstances.list().every((item) => item.objectStatus === '有效')).toBe(true);
  });

  it('R-01 通过时级联作废文档与数据源、失效实例并发 LJ-11 事件', () => {
    const { harness, kbCode } = voidKbSetup();
    const result = harness.api.voidKnowledgeBase(ACTOR, { kbCode });
    expect(result).toEqual({
      kbCode,
      kbStatus: '已作废',
      voidedDocumentCount: 1,
      convergedTaskCount: 0,
      invalidatedObjectCount: 2,
      invalidatedLinkCount: 1,
    });
    expect(harness.store.documents.list()[0]?.docStatus).toBe('已作废');
    expect(harness.store.chunks.list()).toEqual([]);
    expect(harness.store.dataSources.list()[0]?.enabledStatus).toBe('停用');
    expect(harness.store.objectInstances.list().every((item) => item.objectStatus === '失效')).toBe(true);
    expect(harness.graph.listObjects().every((item) => item.objectStatus === '失效')).toBe(true);
    const invalidated = eventsOf(harness, ONTOLOGY_INSTANCES_INVALIDATED);
    expect(invalidated[0]).toMatchObject({ behaviorRef: 'B-11', triggeredBy: 'FUNC-10', linkageRef: 'LJ-11' });
    expect(eventsOf(harness, KNOWLEDGE_BASE_VOIDED)[0]).toMatchObject({
      behaviorRef: 'B-11',
      triggeredBy: 'FUNC-10',
      linkageRef: 'LJ-11',
      voidedDocumentCount: 1,
    });
  });

  it('已启用知识库拒绝作废', () => {
    const { harness, kbCode } = setup();
    expect(codeOf(() => harness.api.voidKnowledgeBase(ACTOR, { kbCode }))).toBe(ERROR_CODES.PRECONDITION_FAILED);
    expect(messageOf(() => harness.api.voidKnowledgeBase(ACTOR, { kbCode }))).toBe('仅草稿或已停用的知识库可作废');
    expect(harness.api.getKnowledgeBase(ACTOR, { kbCode }).kbStatus).toBe('已启用');
  });
});

describe('Q-06 / REP-06 查询与导出的 API 装配', () => {
  it('注入模型端口后结果列含模型名称、链接摘要与来源追溯', () => {
    const { harness, kbCode } = setup({ modelQueryPort: new StubModelQueryPort() });
    const view = harness.api.queryOntologyGraph(ACTOR, { kbCode });
    expect(view.reportRef).toBe('REP-06');
    expect(view.behaviorRef).toBe('Q-06');
    expect(view.columns).toEqual(REP06_RESULT_COLUMNS);
    expect(view.supplementColumns).toEqual(REP06_SUPPLEMENT_PROVENANCE_COLUMNS);
    expect(view.total).toBe(2);
    expect(view.page).toBe(1);
    expect(view.pageSize).toBe(20);
    expect(view.summary).toEqual({ objectInstanceCount: 2, validLinkInstanceCount: 1 });
    expect(view.links).toHaveLength(1);
    expect(view.links[0]?.tgtCanonicalName).toBe('螺栓');
    const supplier = view.rows.find((row) => row.objectTypeKey === 'Supplier');
    expect(supplier).toMatchObject({
      kbName: '供应链知识库',
      modelName: SCHEMA.modelName,
      canonicalName: 'acme',
      objectStatus: '有效',
      validLinkCount: 1,
      linkSummary: 'supplies→螺栓',
      sourceDocName: '供应链说明.pdf',
      sourceChunkSeq: 1,
    });
    const material = view.rows.find((row) => row.objectTypeKey === 'Material');
    expect(material?.validLinkCount).toBe(0);
    expect(material?.linkSummary).toBeNull();
  });

  it('缺省模型端口时 modelName 落 null，查询不失败', () => {
    const { harness, kbCode } = setup();
    const view = harness.api.queryOntologyGraph(ACTOR, { kbCode });
    expect(view.total).toBe(2);
    expect(view.rows.every((row) => row.modelName === null)).toBe(true);
  });

  it('XLSX 导出含对象实例与链接实例两个工作表', () => {
    const { harness, kbCode } = setup();
    const result = harness.api.exportOntologyGraph(ACTOR, { kbCode, format: 'XLSX' });
    expect(result.format).toBe('XLSX');
    expect(result.fileName).toBe('REP-06-本体对象实例与链接实例.xlsx');
    expect(result.mimeType).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(result.rowCount).toBe(2);
    expect(result.linkRowCount).toBe(1);
    const parts = readZipParts(result.content);
    expect([...parts.keys()]).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/worksheets/sheet1.xml',
      'xl/worksheets/sheet2.xml',
    ]);
    const workbook = parts.get('xl/workbook.xml') as string;
    expect(workbook).toContain(`name="${REP06_EXPORT_SHEETS[0]}" sheetId="1" r:id="rId1"`);
    expect(workbook).toContain(`name="${REP06_EXPORT_SHEETS[1]}" sheetId="2" r:id="rId2"`);
    const objectRows = sheetRows(parts.get('xl/worksheets/sheet1.xml') as string);
    expect(objectRows[0]).toEqual([
      ...REP06_RESULT_COLUMNS.map((column) => REP06_COLUMN_LABELS[column]),
      ...REP06_SUPPLEMENT_PROVENANCE_COLUMNS.map((column) => REP06_PROVENANCE_COLUMN_LABELS[column]),
    ]);
    expect(objectRows).toHaveLength(3);
    const linkRows = sheetRows(parts.get('xl/worksheets/sheet2.xml') as string);
    expect(linkRows[0]).toEqual([
      ...REP06_LINK_RESULT_COLUMNS.map((column) => REP06_LINK_COLUMN_LABELS[column]),
      ...REP06_SUPPLEMENT_PROVENANCE_COLUMNS.map((column) => REP06_PROVENANCE_COLUMN_LABELS[column]),
    ]);
    expect(linkRows).toHaveLength(2);
    expect(linkRows[1]?.[6]).toBe('有效');
  });

  it('CSV 导出仅对象主表，带 BOM 且不含链接明细列', () => {
    const { harness, kbCode } = setup();
    const result = harness.api.exportOntologyGraph(ACTOR, { kbCode, format: 'CSV' });
    expect(result.fileName).toBe('REP-06-本体对象实例与链接实例.csv');
    expect(result.mimeType).toBe('text/csv;charset=utf-8');
    expect(result.rowCount).toBe(2);
    expect(result.linkRowCount).toBe(0);
    const text = Buffer.from(result.content).toString('utf8');
    expect(text.startsWith('\uFEFF')).toBe(true);
    const lines = text.replace(/^\uFEFF/, '').trim().split('\r\n');
    expect(lines[0]).toBe(
      [
        ...REP06_RESULT_COLUMNS.map((column) => REP06_COLUMN_LABELS[column]),
        ...REP06_SUPPLEMENT_PROVENANCE_COLUMNS.map((column) => REP06_PROVENANCE_COLUMN_LABELS[column]),
      ].join(','),
    );
    expect(lines).toHaveLength(3);
    expect(text).toContain('supplies→螺栓');
    expect(text).not.toContain('链接实例编码');
  });
});
