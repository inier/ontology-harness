import { describe, expect, it } from 'vitest';
import { ERROR_CODES, KNOWLEDGE_DOCUMENT_VOIDED, ONTOLOGY_INSTANCES_INVALIDATED } from '@ontology-harness/contracts';
import type { IndexProvider, IndexUpsertRequest } from '../src/contracts/index-provider.js';
import { LocalCredentialCipher } from '../src/integrations/credential-cipher.js';
import { LocalGraphStoreProvider } from '../src/integrations/local-graph-store-provider.js';
import { LocalRuleExtractionProvider } from '../src/integrations/local-rule-extraction-provider.js';
import { DocumentService } from '../src/services/document-service.js';
import { ExtractionWorker } from '../src/workers/extraction-worker.js';
import { VoidWorker } from '../src/workers/void-worker.js';
import { StubExtractionSchemaPort, createOntologyKb, parseIndexedDoc } from './abox-helpers.js';
import {
  ACTOR,
  INDEXER,
  TEST_SECRET,
  codeOf,
  createHarness,
  messageOf,
  patchDoc,
  patchKb,
  uploadDoc,
  type Harness,
} from './helpers.js';

/** 索引服务不可用：B-12 失败后文档回「解析失败」，用于 FUNC-29 重试台账夹具 */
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

interface Setup {
  harness: Harness;
  kbCode: string;
  docCode: string;
  graph: LocalGraphStoreProvider;
  documents: DocumentService;
}

/** 已索引文档 + 已抽取 ABox（2 对象 1 链接），FUNC-29 只置作废中，B-11 留给 B-12 */
function setup(): Setup {
  const harness = createHarness();
  const kb = createOntologyKb(harness);
  const parsed = parseIndexedDoc(harness, kb.kbCode);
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
  worker.execute(INDEXER, worker.enqueueAfterParse(INDEXER, parsed.document.docCode).extractionTaskId);
  return {
    harness,
    kbCode: kb.kbCode,
    docCode: parsed.document.docCode,
    graph,
    documents: new DocumentService(harness.store, new LocalCredentialCipher(TEST_SECRET)),
  };
}

/** FUNC-29 由 API 层包事务，服务级测试同样在事务内调用 */
function voidDoc(harness: Harness, documents: DocumentService, docCode: string) {
  return harness.store.transaction(() => documents.voidDocument(ACTOR, { docCode }));
}

describe('FUNC-29 作废知识文档：主路径', () => {
  it('已索引文档置作废中、分块失效、登记待执行 B-12 任务', () => {
    const { harness, kbCode, docCode, documents } = setup();
    const result = voidDoc(harness, documents, docCode);
    expect(result.document.docStatus).toBe('作废中');
    expect(result.document.updatedAt).toBe(ACTOR.now);
    expect(result.document.flag).toBe(0);
    expect(result.task).toMatchObject({
      docCode,
      kbCode,
      taskStatus: '待执行',
      attemptCount: 0,
    });
    expect(result.task.voidTaskId).toMatch(/^VOID_/);
    expect(harness.store.voidTasks.listAll()).toHaveLength(1);
    expect(harness.store.chunks.list()).toEqual([]);
    expect(harness.store.chunks.listAll()).toHaveLength(1);
    expect(harness.store.chunks.listAll()[0]?.flag).toBe(1);
  });

  it('向量索引与 indexDocId 留给 B-12 清理，本步不动', () => {
    const { harness, docCode, documents } = setup();
    const result = voidDoc(harness, documents, docCode);
    expect(result.document.indexDocId).toBeDefined();
    expect(harness.indexStore.indexDocIdOf(docCode)).toBeDefined();
    expect(harness.indexStore.list()).toHaveLength(1);
  });

  it('知识库统计在 B-12 完成后才重算，本步保持原值', () => {
    const { harness, kbCode, docCode, documents } = setup();
    const before = harness.api.getKnowledgeBase(ACTOR, { kbCode });
    voidDoc(harness, documents, docCode);
    const after = harness.api.getKnowledgeBase(ACTOR, { kbCode });
    expect(after.documentCount).toBe(before.documentCount);
    expect(after.indexedDocumentCount).toBe(before.indexedDocumentCount);
  });

  it('不触发 B-11：ABox 与图投影仍有效，也不发作废完成事件', () => {
    const { harness, docCode, graph, documents } = setup();
    voidDoc(harness, documents, docCode);
    expect(harness.store.objectInstances.list().every((item) => item.objectStatus === '有效')).toBe(true);
    expect(harness.store.linkInstances.list().every((item) => item.linkStatus === '有效')).toBe(true);
    expect(graph.listObjects().every((node) => node.objectStatus === '有效')).toBe(true);
    expect(harness.events.events.filter((event) => event.eventName === ONTOLOGY_INSTANCES_INVALIDATED)).toEqual([]);
    expect(harness.events.events.filter((event) => event.eventName === KNOWLEDGE_DOCUMENT_VOIDED)).toEqual([]);
  });

  it('待解析文档可作废（无分块、无索引）', () => {
    const { harness, kbCode, documents } = setup();
    const doc = uploadDoc(harness, kbCode, { docName: '待解析.pdf' });
    const result = voidDoc(harness, documents, doc.docCode);
    expect(result.document.docStatus).toBe('作废中');
    expect(result.task.taskStatus).toBe('待执行');
  });

  it('解析失败文档可作废', () => {
    const { harness, kbCode, documents } = setup();
    const doc = uploadDoc(harness, kbCode, { docName: '无正文.pdf', content: '' });
    const triggered = harness.api.triggerParse(ACTOR, { docCode: doc.docCode });
    const parsed = harness.api.runParseTask(INDEXER, { parseTaskId: triggered.task.parseTaskId });
    expect(parsed.document.docStatus).toBe('解析失败');
    expect(voidDoc(harness, documents, doc.docCode).document.docStatus).toBe('作废中');
  });

  it('只失效本文档分块，其他文档分块不受影响', () => {
    const { harness, kbCode, docCode, documents } = setup();
    const other = parseIndexedDoc(harness, kbCode, undefined, '第二份.pdf');
    voidDoc(harness, documents, docCode);
    const remaining = harness.store.chunks.list();
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.docCode).toBe(other.document.docCode);
  });
});

describe('FUNC-29 前置条件', () => {
  it('解析中的文档拒绝作废（状态机无该迁移边）', () => {
    const { harness, kbCode, documents } = setup();
    const doc = uploadDoc(harness, kbCode, { docName: '解析中.pdf' });
    harness.api.triggerParse(ACTOR, { docCode: doc.docCode });
    expect(codeOf(() => voidDoc(harness, documents, doc.docCode))).toBe(ERROR_CODES.PRECONDITION_FAILED);
    expect(messageOf(() => voidDoc(harness, documents, doc.docCode))).toBe('仅待解析、已索引或解析失败的文档可作废');
    expect(harness.store.voidTasks.listAll()).toEqual([]);
  });

  it('作废中的文档重复作废拒绝，不重复登记任务', () => {
    const { harness, docCode, documents } = setup();
    voidDoc(harness, documents, docCode);
    expect(codeOf(() => voidDoc(harness, documents, docCode))).toBe(ERROR_CODES.PRECONDITION_FAILED);
    expect(harness.store.voidTasks.listAll()).toHaveLength(1);
  });

  it('已作废的文档拒绝作废', () => {
    const { harness, docCode, documents } = setup();
    patchDoc(harness, docCode, { docStatus: '已作废' });
    expect(codeOf(() => voidDoc(harness, documents, docCode))).toBe(ERROR_CODES.PRECONDITION_FAILED);
  });

  it('所属知识库已作废时拒绝作废文档', () => {
    const { harness, kbCode, docCode, documents } = setup();
    patchKb(harness, kbCode, { kbStatus: '已作废' });
    expect(codeOf(() => voidDoc(harness, documents, docCode))).toBe(ERROR_CODES.PRECONDITION_FAILED);
    expect(messageOf(() => voidDoc(harness, documents, docCode))).toBe('所属知识库已作废，不能作废文档');
    expect(harness.store.documents.list().find((doc) => doc.docCode === docCode)?.docStatus).toBe('已索引');
    expect(harness.store.voidTasks.listAll()).toEqual([]);
  });

  it('不存在的文档抛 NOT_FOUND', () => {
    const { harness, documents } = setup();
    expect(codeOf(() => voidDoc(harness, documents, 'DOC_missing'))).toBe(ERROR_CODES.NOT_FOUND);
  });
});

describe('FUNC-29 台账与回滚', () => {
  it('B-12 失败后重新作废，attemptCount 按台账递增', () => {
    const { harness, docCode, graph, documents } = setup();
    const first = voidDoc(harness, documents, docCode);
    expect(first.task.attemptCount).toBe(0);
    const worker = new VoidWorker(harness.store, new UnavailableIndexProvider(), graph, harness.events);
    const failed = worker.execute(INDEXER, first.task.voidTaskId);
    expect(failed.task.taskStatus).toBe('失败');
    expect(failed.document.docStatus).toBe('解析失败');
    const retry = voidDoc(harness, documents, docCode);
    expect(retry.task.attemptCount).toBe(1);
    expect(retry.task.voidTaskId).not.toBe(first.task.voidTaskId);
    expect(retry.document.docStatus).toBe('作废中');
    expect(harness.store.voidTasks.listAll()).toHaveLength(2);
  });

  it('任务登记失败 → 文档状态与分块整体回滚', () => {
    const { harness, docCode, documents } = setup();
    const repository = harness.store.voidTasks;
    const original = repository.insert.bind(repository);
    repository.insert = () => {
      throw new Error('作废任务登记失败');
    };
    expect(messageOf(() => voidDoc(harness, documents, docCode))).toBe('作废任务登记失败');
    repository.insert = original;
    expect(harness.store.documents.list().find((doc) => doc.docCode === docCode)?.docStatus).toBe('已索引');
    expect(harness.store.chunks.list()).toHaveLength(1);
    expect(harness.store.voidTasks.listAll()).toEqual([]);
  });
});
