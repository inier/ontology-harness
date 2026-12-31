import { describe, expect, it } from 'vitest';
import { createBaseRecord } from '@ontology-harness/contracts';
import type { GraphStoreProvider } from '../src/contracts/graph-store-provider.js';
import { LocalGraphStoreProvider } from '../src/integrations/local-graph-store-provider.js';
import type { OntologyLinkInstanceRecord } from '../src/models/ontology-link-instance.js';
import type { OntologyObjectInstanceRecord } from '../src/models/ontology-object-instance.js';
import {
  createMemoryKnowledgeStore,
  type MemoryKnowledgeStore,
} from '../src/repository/repository.js';
import { GRAPH_STORE_NOT_CONFIGURED_REASON } from '../src/services/graph-projection.js';
import { OntologyInvalidationService } from '../src/services/ontology-invalidation-service.js';
import { MODEL_CODE } from './abox-helpers.js';
import { ACTOR, INDEXER } from './helpers.js';

const CTX = { actorId: ACTOR.actorId, now: ACTOR.now };

function seedObject(
  store: MemoryKnowledgeStore,
  objectInstanceCode: string,
  canonicalName: string,
  sourceDocCode: string | undefined,
  overrides: Partial<OntologyObjectInstanceRecord> = {},
): OntologyObjectInstanceRecord {
  return store.objectInstances.insert({
    ...createBaseRecord(CTX, 'obj'),
    objectInstanceCode,
    kbCode: 'KB-1',
    modelCode: MODEL_CODE,
    objectTypeKey: 'Supplier',
    canonicalName,
    objectStatus: '有效',
    ...(sourceDocCode === undefined ? {} : { sourceDocCode }),
    ...overrides,
  });
}

function seedLink(
  store: MemoryKnowledgeStore,
  linkInstanceCode: string,
  srcObjectInstanceCode: string,
  tgtObjectInstanceCode: string,
  sourceDocCode: string | undefined,
  overrides: Partial<OntologyLinkInstanceRecord> = {},
): OntologyLinkInstanceRecord {
  return store.linkInstances.insert({
    ...createBaseRecord(CTX, 'lnk'),
    linkInstanceCode,
    kbCode: 'KB-1',
    linkTypeKey: 'supplies',
    srcObjectInstanceCode,
    tgtObjectInstanceCode,
    linkStatus: '有效',
    ...(sourceDocCode === undefined ? {} : { sourceDocCode }),
    ...overrides,
  });
}

/**
 * DOC-1 提供 acme + 螺栓（LNK-1），DOC-2 提供 垫片 + other（LNK-2 跨文档引用 acme）。
 * KB-2 使用同名 docCode，用于验证知识库隔离。
 */
function fixture(): MemoryKnowledgeStore {
  const store = createMemoryKnowledgeStore();
  seedObject(store, 'OBJ-A', 'acme', 'DOC-1');
  seedObject(store, 'OBJ-B', '螺栓', 'DOC-1', { objectTypeKey: 'Material' });
  seedObject(store, 'OBJ-C', '垫片', 'DOC-2', { objectTypeKey: 'Material' });
  seedObject(store, 'OBJ-D', 'other', 'DOC-2');
  seedLink(store, 'LNK-1', 'OBJ-A', 'OBJ-B', 'DOC-1');
  seedLink(store, 'LNK-2', 'OBJ-A', 'OBJ-C', 'DOC-2');
  seedObject(store, 'OBJ-X', 'foreign', 'DOC-1', { kbCode: 'KB-2' });
  seedLink(store, 'LNK-X', 'OBJ-X', 'OBJ-X', 'DOC-1', { kbCode: 'KB-2' });
  return store;
}

function objectStatus(store: MemoryKnowledgeStore, code: string): string | undefined {
  return store.objectInstances.listAll().find((item) => item.objectInstanceCode === code)?.objectStatus;
}

function linkStatus(store: MemoryKnowledgeStore, code: string): string | undefined {
  return store.linkInstances.listAll().find((item) => item.linkInstanceCode === code)?.linkStatus;
}

describe('B-11 步骤 1：按来源文档失效链接实例', () => {
  it('只失效来源文档匹配的链接，其他文档来源保持有效', () => {
    const store = fixture();
    const outcome = new OntologyInvalidationService(store).invalidateByDocument(INDEXER, 'KB-1', 'DOC-1');
    expect(outcome.linkInstanceCodes).toEqual(['LNK-1']);
    expect(linkStatus(store, 'LNK-1')).toBe('失效');
    expect(linkStatus(store, 'LNK-2')).toBe('有效');
    expect(linkStatus(store, 'LNK-X')).toBe('有效');
  });

  it('同名来源文档在其他知识库不受影响（隔离口径含 kbCode）', () => {
    const store = fixture();
    new OntologyInvalidationService(store).invalidateByDocument(INDEXER, 'KB-1', 'DOC-1');
    expect(objectStatus(store, 'OBJ-X')).toBe('有效');
    expect(linkStatus(store, 'LNK-X')).toBe('有效');
    expect(store.objectInstances.listAll().find((item) => item.kbCode === 'KB-2')?.flag).toBe(0);
  });

  it('已失效链接不重复计入结果', () => {
    const store = fixture();
    const service = new OntologyInvalidationService(store);
    service.invalidateByDocument(INDEXER, 'KB-1', 'DOC-1');
    const again = service.invalidateByDocument(INDEXER, 'KB-1', 'DOC-1');
    expect(again.linkInstanceCodes).toEqual([]);
  });
});

describe('B-11 步骤 2：无其他有效来源的对象实例才失效', () => {
  it('仍被其他文档的有效链接引用的对象保留有效', () => {
    const store = fixture();
    const outcome = new OntologyInvalidationService(store).invalidateByDocument(INDEXER, 'KB-1', 'DOC-1');
    expect(outcome.objectInstanceCodes).toEqual(['OBJ-B']);
    expect(objectStatus(store, 'OBJ-A')).toBe('有效');
    expect(objectStatus(store, 'OBJ-B')).toBe('失效');
    expect(objectStatus(store, 'OBJ-C')).toBe('有效');
    expect(objectStatus(store, 'OBJ-D')).toBe('有效');
  });

  it('无来源文档归属的对象在文档级失效中不被触碰', () => {
    const store = fixture();
    seedObject(store, 'OBJ-N', '无来源', undefined);
    new OntologyInvalidationService(store).invalidateByDocument(INDEXER, 'KB-1', 'DOC-1');
    expect(objectStatus(store, 'OBJ-N')).toBe('有效');
  });

  it('已失效对象不重复计入结果', () => {
    const store = fixture();
    const service = new OntologyInvalidationService(store);
    service.invalidateByDocument(INDEXER, 'KB-1', 'DOC-1');
    expect(service.invalidateByDocument(INDEXER, 'KB-1', 'DOC-1').objectInstanceCodes).toEqual([]);
  });

  it('保留历史不物理删除：flag 恒为 0，updatedAt/updatedBy 刷新', () => {
    const store = fixture();
    const before = store.objectInstances.listAll().length;
    new OntologyInvalidationService(store).invalidateByDocument(INDEXER, 'KB-1', 'DOC-1');
    expect(store.objectInstances.listAll()).toHaveLength(before);
    expect(store.objectInstances.listAll().every((item) => item.flag === 0)).toBe(true);
    const invalidated = store.objectInstances.listAll().find((item) => item.objectInstanceCode === 'OBJ-B');
    expect(invalidated?.updatedAt).toBe(INDEXER.now);
    expect(invalidated?.updatedBy).toBe(INDEXER.actorId);
    expect(invalidated?.createdAt).toBe(ACTOR.now);
    expect(invalidated?.createdBy).toBe(ACTOR.actorId);
  });

  it('事务内失败时失效状态整体回滚', () => {
    const store = fixture();
    expect(() =>
      store.transaction((uow) => {
        new OntologyInvalidationService(uow).invalidateByDocument(INDEXER, 'KB-1', 'DOC-1');
        throw new Error('级联后续步骤失败');
      }),
    ).toThrow('级联后续步骤失败');
    expect(objectStatus(store, 'OBJ-B')).toBe('有效');
    expect(linkStatus(store, 'LNK-1')).toBe('有效');
  });
});

describe('B-11 知识库级失效（LJ-11，FUNC-10 级联）', () => {
  it('失效该库全部链接与全部对象（含无来源文档归属的实例）', () => {
    const store = fixture();
    seedObject(store, 'OBJ-N', '无来源', undefined);
    const outcome = new OntologyInvalidationService(store).invalidateByKnowledgeBase(INDEXER, 'KB-1');
    expect(outcome.linkInstanceCodes).toEqual(['LNK-1', 'LNK-2']);
    expect(outcome.objectInstanceCodes).toEqual(['OBJ-A', 'OBJ-B', 'OBJ-C', 'OBJ-D', 'OBJ-N']);
    expect(store.objectInstances.listAll().filter((item) => item.kbCode === 'KB-1').every((item) => item.objectStatus === '失效')).toBe(true);
    expect(store.linkInstances.listAll().filter((item) => item.kbCode === 'KB-1').every((item) => item.linkStatus === '失效')).toBe(true);
    expect(objectStatus(store, 'OBJ-X')).toBe('有效');
    expect(linkStatus(store, 'LNK-X')).toBe('有效');
  });

  it('重复调用幂等，不再产生失效变更', () => {
    const store = fixture();
    const service = new OntologyInvalidationService(store);
    service.invalidateByKnowledgeBase(INDEXER, 'KB-1');
    const again = service.invalidateByKnowledgeBase(INDEXER, 'KB-1');
    expect(again.objectInstanceCodes).toEqual([]);
    expect(again.linkInstanceCodes).toEqual([]);
    expect(again.graph).toEqual({ projected: false, objectCount: 0, linkCount: 0, skipReason: GRAPH_STORE_NOT_CONFIGURED_REASON });
  });

  it('知识库无实例时返回空结果，不抛错', () => {
    const store = createMemoryKnowledgeStore();
    const outcome = new OntologyInvalidationService(store).invalidateByKnowledgeBase(INDEXER, 'KB-EMPTY');
    expect(outcome.objectInstanceCodes).toEqual([]);
    expect(outcome.linkInstanceCodes).toEqual([]);
  });
});

describe('B-11 图投影镜像与降级', () => {
  it('失效记录 upsert 到图存储，图侧状态与权威记录一致', () => {
    const store = fixture();
    const graph = new LocalGraphStoreProvider();
    graph.upsertObjects('KB-1', store.objectInstances.list().filter((item) => item.kbCode === 'KB-1'));
    graph.upsertLinks('KB-1', store.linkInstances.list().filter((item) => item.kbCode === 'KB-1'));
    const outcome = new OntologyInvalidationService(store, graph).invalidateByDocument(INDEXER, 'KB-1', 'DOC-1');
    expect(outcome.graph).toEqual({ projected: true, objectCount: 1, linkCount: 1 });
    expect(graph.listObjects('KB-1').find((item) => item.objectInstanceCode === 'OBJ-B')?.objectStatus).toBe('失效');
    expect(graph.listObjects('KB-1').find((item) => item.objectInstanceCode === 'OBJ-A')?.objectStatus).toBe('有效');
    expect(graph.listLinks('KB-1').find((item) => item.linkInstanceCode === 'LNK-1')?.linkStatus).toBe('失效');
  });

  it('图存储不可用时权威失效仍完成，只记录降级原因', () => {
    const store = fixture();
    const graph = new LocalGraphStoreProvider();
    graph.setAvailable(false, 'Neo4j 连接超时');
    const outcome = new OntologyInvalidationService(store, graph).invalidateByDocument(INDEXER, 'KB-1', 'DOC-1');
    expect(outcome.objectInstanceCodes).toEqual(['OBJ-B']);
    expect(objectStatus(store, 'OBJ-B')).toBe('失效');
    expect(outcome.graph.projected).toBe(false);
    expect(outcome.graph.skipReason).toBe('Neo4j 连接超时');
  });

  it('图存储写入抛错时降级为跳过，不阻塞失效', () => {
    const store = fixture();
    const broken: GraphStoreProvider = {
      name: 'broken-graph',
      available: () => true,
      unavailableReason: () => '',
      search: () => [],
      upsertObjects: () => {
        throw new Error('图存储写入超时');
      },
      upsertLinks: () => undefined,
    };
    const outcome = new OntologyInvalidationService(store, broken).invalidateByDocument(INDEXER, 'KB-1', 'DOC-1');
    expect(outcome.graph.skipReason).toBe('图存储写入超时');
    expect(objectStatus(store, 'OBJ-B')).toBe('失效');
  });

  it('未装配图存储时记录未装配原因', () => {
    const store = fixture();
    const outcome = new OntologyInvalidationService(store).invalidateByDocument(INDEXER, 'KB-1', 'DOC-1');
    expect(outcome.graph.skipReason).toBe(GRAPH_STORE_NOT_CONFIGURED_REASON);
  });
});
