import { describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  EventOnlyKnowledgeBaseBindingPort,
  KNOWLEDGE_BASE_VOIDED,
  ONTOLOGY_INSTANCES_INVALIDATED,
  type AgentAppBindingQueryPort,
  type KnowledgeBaseBindingView,
  type KnowledgeDomainEvent,
} from '@ontology-harness/contracts';
import type { GraphStoreProvider } from '../src/contracts/graph-store-provider.js';
import { LocalGraphStoreProvider } from '../src/integrations/local-graph-store-provider.js';
import { LocalRuleExtractionProvider } from '../src/integrations/local-rule-extraction-provider.js';
import { GRAPH_STORE_NOT_CONFIGURED_REASON } from '../src/services/graph-projection.js';
import { KnowledgeBaseService } from '../src/services/knowledge-base-service.js';
import { ExtractionWorker } from '../src/workers/extraction-worker.js';
import { StubExtractionSchemaPort, createOntologyKb, parseIndexedDoc } from './abox-helpers.js';
import {
  ACTOR,
  INDEXER,
  codeOf,
  createHarness,
  createUploadDataSource,
  messageOf,
  patchDoc,
  type Harness,
} from './helpers.js';

/** 夹具直接返回全部绑定，命中判定由 R-01 负责（D4 未落地，端口以 Stub 注入） */
class StubBindingQueryPort implements AgentAppBindingQueryPort {
  constructor(private readonly bindings: readonly KnowledgeBaseBindingView[] = []) {}

  listKnowledgeBaseBindings(): readonly KnowledgeBaseBindingView[] {
    return this.bindings;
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

interface Setup {
  harness: Harness;
  kbCode: string;
  docCode: string;
  graph: LocalGraphStoreProvider;
}

/** 已停用知识库 + 已索引文档 + 已抽取 ABox（2 对象 1 链接）+ 启用数据源 */
function setup(): Setup {
  const harness = createHarness();
  const kb = createOntologyKb(harness);
  const parsed = parseIndexedDoc(harness, kb.kbCode);
  createUploadDataSource(harness, kb.kbCode);
  const graph = new LocalGraphStoreProvider(harness.indexStore, (docCode) =>
    harness.store.documents.list().find((doc) => doc.docCode === docCode)?.docType,
  );
  const worker = new ExtractionWorker(
    harness.store,
    new StubExtractionSchemaPort(),
    new LocalRuleExtractionProvider(),
    graph,
    harness.events,
  );
  const task = worker.enqueueAfterParse(INDEXER, parsed.document.docCode);
  worker.execute(INDEXER, task.extractionTaskId);
  harness.api.toggleKnowledgeBase(ACTOR, { kbCode: kb.kbCode, action: '停用' });
  return { harness, kbCode: kb.kbCode, docCode: parsed.document.docCode, graph };
}

function service(
  harness: Harness,
  options: { bindings?: readonly KnowledgeBaseBindingView[]; graph?: GraphStoreProvider } = {},
): KnowledgeBaseService {
  return new KnowledgeBaseService(harness.store, new EventOnlyKnowledgeBaseBindingPort(harness.events), {
    bindingQueryPort: new StubBindingQueryPort(options.bindings),
    graphStore: options.graph,
    events: harness.events,
  });
}

/** FUNC-10 由 API 层包事务（§4.1.6 强一致），服务级测试同样在事务内调用 */
function voidKb(harness: Harness, kbService: KnowledgeBaseService, kbCode: string) {
  return harness.store.transaction(() => kbService.voidKnowledgeBase(ACTOR, { kbCode }));
}

function detailsOf(action: () => unknown): Record<string, unknown> {
  try {
    action();
  } catch (error) {
    return (error as { details: Record<string, unknown> }).details;
  }
  return {};
}

function eventsOf(harness: Harness, eventName: string): KnowledgeDomainEvent[] {
  return harness.events.events.filter((event) => event.eventName === eventName);
}

describe('FUNC-10 作废知识库：前置状态与 R-01', () => {
  it('已停用知识库作废成功，返回级联与失效计数', () => {
    const { harness, kbCode, graph } = setup();
    const result = voidKb(harness, service(harness, { graph }), kbCode);
    expect(result.kb.kbStatus).toBe('已作废');
    expect(result.kb.updatedAt).toBe(ACTOR.now);
    expect(result.voidedDocumentCount).toBe(1);
    expect(result.invalidatedObjectCount).toBe(2);
    expect(result.invalidatedLinkCount).toBe(1);
    expect(result.graph.projected).toBe(true);
    expect(result.graph.objectCount).toBe(2);
    expect(result.graph.linkCount).toBe(1);
  });

  it('草稿知识库可直接作废，无文档时联动 B-11 仍无条件执行', () => {
    const harness = createHarness();
    const kb = harness.api.saveKnowledgeBase(ACTOR, { kbName: '草稿库' });
    const result = voidKb(harness, service(harness), kb.kbCode);
    expect(result.kb.kbStatus).toBe('已作废');
    expect(result.voidedDocumentCount).toBe(0);
    expect(result.invalidatedObjectCount).toBe(0);
    expect(result.invalidatedLinkCount).toBe(0);
    expect(eventsOf(harness, ONTOLOGY_INSTANCES_INVALIDATED)).toHaveLength(1);
    expect(eventsOf(harness, KNOWLEDGE_BASE_VOIDED)).toHaveLength(1);
  });

  it('已启用的知识库拒绝作废', () => {
    const harness = createHarness();
    const kb = createOntologyKb(harness);
    const kbService = service(harness);
    expect(codeOf(() => voidKb(harness, kbService, kb.kbCode))).toBe(ERROR_CODES.PRECONDITION_FAILED);
    expect(messageOf(() => voidKb(harness, kbService, kb.kbCode))).toBe('仅草稿或已停用的知识库可作废');
    expect(harness.api.getKnowledgeBase(ACTOR, { kbCode: kb.kbCode }).kbStatus).toBe('已启用');
  });

  it('已作废的知识库重复作废拒绝', () => {
    const { harness, kbCode } = setup();
    const kbService = service(harness);
    voidKb(harness, kbService, kbCode);
    expect(codeOf(() => voidKb(harness, kbService, kbCode))).toBe(ERROR_CODES.PRECONDITION_FAILED);
    expect(eventsOf(harness, KNOWLEDGE_BASE_VOIDED)).toHaveLength(1);
  });

  it('不存在的知识库抛 NOT_FOUND', () => {
    const harness = createHarness();
    expect(codeOf(() => voidKb(harness, service(harness), 'KB_missing'))).toBe(ERROR_CODES.NOT_FOUND);
  });

  it('R-01 有效绑定阻止作废，提示与 details 按技术方案出口', () => {
    const { harness, kbCode, docCode } = setup();
    const kbService = service(harness, { bindings: [binding({ bindingTargetKey: kbCode })] });
    expect(codeOf(() => voidKb(harness, kbService, kbCode))).toBe(ERROR_CODES.PRECONDITION_FAILED);
    expect(messageOf(() => voidKb(harness, kbService, kbCode))).toBe(
      '请先解除应用能力绑定或重新发布应用后再作废知识库',
    );
    expect(detailsOf(() => voidKb(harness, kbService, kbCode))).toMatchObject({
      behaviorRef: 'FUNC-10',
      ruleRef: 'R-01',
      kbCode,
      blockingBindingCount: 1,
      blockingAppCodes: ['APP-1'],
    });
    expect(harness.api.getKnowledgeBase(ACTOR, { kbCode }).kbStatus).toBe('已停用');
    expect(harness.store.documents.list().find((doc) => doc.docCode === docCode)?.docStatus).toBe('已索引');
    expect(eventsOf(harness, KNOWLEDGE_BASE_VOIDED)).toEqual([]);
  });

  it('R-01 绑定失效但应用已发布且需重新发布时仍阻止', () => {
    const { harness, kbCode } = setup();
    const kbService = service(harness, {
      bindings: [
        binding({
          bindingTargetKey: kbCode,
          bindingStatus: '失效',
          appStatus: '已发布',
          refHealthStatus: '需重新发布',
        }),
      ],
    });
    expect(codeOf(() => voidKb(harness, kbService, kbCode))).toBe(ERROR_CODES.PRECONDITION_FAILED);
  });

  it('R-01 绑定失效且引用健康正常时放行', () => {
    const { harness, kbCode } = setup();
    const kbService = service(harness, {
      bindings: [binding({ bindingTargetKey: kbCode, bindingStatus: '失效', refHealthStatus: '正常' })],
    });
    expect(voidKb(harness, kbService, kbCode).kb.kbStatus).toBe('已作废');
  });

  it('未装配绑定查询端口时按空绑定放行（D4 未落地的默认口径）', () => {
    const { harness, kbCode } = setup();
    const kbService = new KnowledgeBaseService(harness.store);
    expect(voidKb(harness, kbService, kbCode).kb.kbStatus).toBe('已作废');
  });
});

describe('FUNC-10 步骤 4 同聚合级联', () => {
  it('文档置已作废、分块失效、数据源停用，历史保留 flag 语义', () => {
    const { harness, kbCode, docCode } = setup();
    voidKb(harness, service(harness), kbCode);
    const document = harness.store.documents.listAll().find((doc) => doc.docCode === docCode);
    expect(document?.docStatus).toBe('已作废');
    expect(document?.indexDocId).toBeUndefined();
    expect(document?.flag).toBe(0);
    expect(harness.store.chunks.list()).toEqual([]);
    expect(harness.store.chunks.listAll()).toHaveLength(1);
    expect(harness.store.chunks.listAll()[0]?.flag).toBe(1);
    expect(harness.store.dataSources.list()[0]?.enabledStatus).toBe('停用');
  });

  it('已作废文档不重复计入级联数量', () => {
    const { harness, kbCode, docCode } = setup();
    patchDoc(harness, docCode, { docStatus: '已作废' });
    const result = voidKb(harness, service(harness), kbCode);
    expect(result.voidedDocumentCount).toBe(0);
  });

  it('解析中文档按聚合级联直接置已作废（状态机无该迁移边）', () => {
    const harness = createHarness();
    const kb = createOntologyKb(harness);
    const doc = harness.api.uploadDocument(ACTOR, {
      kbCode: kb.kbCode,
      docName: '解析中.pdf',
      docType: 'PDF',
      fileSource: 'local/parsing.pdf',
      fileSizeKb: 1,
      content: '正文',
    }).document;
    harness.api.triggerParse(ACTOR, { docCode: doc.docCode });
    harness.api.toggleKnowledgeBase(ACTOR, { kbCode: kb.kbCode, action: '停用' });
    const result = voidKb(harness, service(harness), kb.kbCode);
    expect(result.voidedDocumentCount).toBe(1);
    expect(harness.store.documents.list()[0]?.docStatus).toBe('已作废');
  });

  it('级联只影响本知识库，其他知识库文档/分块/数据源/ABox 不变', () => {
    const { harness, kbCode, graph } = setup();
    const other = createOntologyKb(harness, '其他知识库');
    const otherDoc = parseIndexedDoc(harness, other.kbCode, undefined, '其他说明.pdf');
    createUploadDataSource(harness, other.kbCode);
    const worker = new ExtractionWorker(
      harness.store,
      new StubExtractionSchemaPort(),
      new LocalRuleExtractionProvider(),
      graph,
      harness.events,
    );
    const task = worker.enqueueAfterParse(INDEXER, otherDoc.document.docCode);
    worker.execute(INDEXER, task.extractionTaskId);
    harness.api.toggleKnowledgeBase(ACTOR, { kbCode: other.kbCode, action: '停用' });
    const beforeObjects = harness.store.objectInstances.list().length;

    voidKb(harness, service(harness, { graph }), kbCode);

    expect(harness.api.getKnowledgeBase(ACTOR, { kbCode: other.kbCode }).kbStatus).toBe('已停用');
    expect(harness.store.documents.list().find((doc) => doc.docCode === otherDoc.document.docCode)?.docStatus).toBe(
      '已索引',
    );
    expect(harness.store.dataSources.list().find((ds) => ds.kbCode === other.kbCode)?.enabledStatus).toBe('启用');
    expect(harness.store.objectInstances.list()).toHaveLength(beforeObjects);
    expect(
      harness.store.objectInstances.list().filter((obj) => obj.kbCode === other.kbCode && obj.objectStatus === '有效'),
    ).toHaveLength(2);
    expect(graph.listObjects(other.kbCode).every((node) => node.objectStatus === '有效')).toBe(true);
  });
});

describe('FUNC-10 联动 B-11（LJ-11）与事件', () => {
  it('ABox 对象与链接全部失效，图投影镜像同一判定', () => {
    const { harness, kbCode, graph } = setup();
    voidKb(harness, service(harness, { graph }), kbCode);
    expect(harness.store.objectInstances.list().every((obj) => obj.objectStatus === '失效')).toBe(true);
    expect(harness.store.linkInstances.list().every((link) => link.linkStatus === '失效')).toBe(true);
    expect(harness.store.objectInstances.list()).toHaveLength(2);
    expect(graph.listObjects(kbCode).every((node) => node.objectStatus === '失效')).toBe(true);
    expect(graph.listLinks(kbCode).every((edge) => edge.linkStatus === '失效')).toBe(true);
  });

  it('先发实例失效事件再发知识库作废事件，字段带 LJ-11 溯源', () => {
    const { harness, kbCode } = setup();
    voidKb(harness, service(harness), kbCode);
    const invalidated = eventsOf(harness, ONTOLOGY_INSTANCES_INVALIDATED);
    const voided = eventsOf(harness, KNOWLEDGE_BASE_VOIDED);
    expect(invalidated).toHaveLength(1);
    expect(voided).toHaveLength(1);
    expect(harness.events.events.indexOf(invalidated[0] as KnowledgeDomainEvent)).toBeLessThan(
      harness.events.events.indexOf(voided[0] as KnowledgeDomainEvent),
    );
    expect(invalidated[0]).toMatchObject({
      behaviorRef: 'B-11',
      triggeredBy: 'FUNC-10',
      linkageRef: 'LJ-11',
      kbCode,
      occurredAt: ACTOR.now,
    });
    expect((invalidated[0] as { objectInstanceCodes: string[] }).objectInstanceCodes).toHaveLength(2);
    expect((invalidated[0] as { linkInstanceCodes: string[] }).linkInstanceCodes).toHaveLength(1);
    expect(voided[0]).toMatchObject({
      behaviorRef: 'B-11',
      triggeredBy: 'FUNC-10',
      linkageRef: 'LJ-11',
      kbCode,
      kbStatus: '已作废',
      voidedDocumentCount: 1,
      invalidatedObjectCount: 2,
      invalidatedLinkCount: 1,
      occurredAt: ACTOR.now,
    });
  });

  it('未装配事件出口时不抛错，级联照常完成', () => {
    const { harness, kbCode } = setup();
    const kbService = new KnowledgeBaseService(harness.store);
    expect(voidKb(harness, kbService, kbCode).kb.kbStatus).toBe('已作废');
    expect(eventsOf(harness, KNOWLEDGE_BASE_VOIDED)).toEqual([]);
  });
});

describe('FUNC-10 图存储降级与强一致回滚', () => {
  it('图存储不可用 → 作废与 B-11 照常完成，仅投影跳过', () => {
    const { harness, kbCode, graph } = setup();
    graph.setAvailable(false);
    const result = voidKb(harness, service(harness, { graph }), kbCode);
    expect(result.kb.kbStatus).toBe('已作废');
    expect(result.invalidatedObjectCount).toBe(2);
    expect(result.graph.projected).toBe(false);
    expect(result.graph.skipReason).toBe(graph.unavailableReason());
    expect(harness.store.objectInstances.list().every((obj) => obj.objectStatus === '失效')).toBe(true);
    expect(eventsOf(harness, KNOWLEDGE_BASE_VOIDED)).toHaveLength(1);
  });

  it('未装配图存储 → 记录未装配原因，不阻塞作废', () => {
    const { harness, kbCode } = setup();
    const result = voidKb(harness, service(harness), kbCode);
    expect(result.graph.projected).toBe(false);
    expect(result.graph.skipReason).toBe(GRAPH_STORE_NOT_CONFIGURED_REASON);
    expect(result.kb.kbStatus).toBe('已作废');
  });

  it('B-11 写入失败 → 知识库/文档/分块/数据源整体回滚，不发事件', () => {
    const { harness, kbCode, docCode } = setup();
    const repository = harness.store.objectInstances;
    const original = repository.update.bind(repository);
    repository.update = () => {
      throw new Error('对象实例失效写入失败');
    };
    expect(messageOf(() => voidKb(harness, service(harness), kbCode))).toBe('对象实例失效写入失败');
    repository.update = original;
    expect(harness.api.getKnowledgeBase(ACTOR, { kbCode }).kbStatus).toBe('已停用');
    expect(harness.store.documents.list().find((doc) => doc.docCode === docCode)?.docStatus).toBe('已索引');
    expect(harness.store.chunks.list()).toHaveLength(1);
    expect(harness.store.dataSources.list()[0]?.enabledStatus).toBe('启用');
    expect(harness.store.objectInstances.list().every((obj) => obj.objectStatus === '有效')).toBe(true);
    expect(eventsOf(harness, KNOWLEDGE_BASE_VOIDED)).toEqual([]);
    expect(eventsOf(harness, ONTOLOGY_INSTANCES_INVALIDATED)).toEqual([]);
  });

  it('数据源停用失败 → 知识库状态回滚（级联任一步失败整体回滚）', () => {
    const { harness, kbCode } = setup();
    const repository = harness.store.dataSources;
    const original = repository.update.bind(repository);
    repository.update = () => {
      throw new Error('数据源停用失败');
    };
    expect(messageOf(() => voidKb(harness, service(harness), kbCode))).toBe('数据源停用失败');
    repository.update = original;
    expect(harness.api.getKnowledgeBase(ACTOR, { kbCode }).kbStatus).toBe('已停用');
    expect(harness.store.documents.list()[0]?.docStatus).toBe('已索引');
  });
});
