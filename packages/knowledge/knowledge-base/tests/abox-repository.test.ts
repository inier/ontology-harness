import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createBaseRecord, markDeleted, type RecordContext } from '@ontology-harness/contracts';
import {
  JsonFileKnowledgeStore,
  createJsonFileKnowledgeStore,
  createMemoryKnowledgeStore,
} from '../src/repository/index.js';
import type {
  ExtractionTaskRecord,
  KnowledgeBaseRecord,
  OntologyLinkInstanceRecord,
  OntologyObjectInstanceRecord,
  VoidTaskRecord,
} from '../src/models/index.js';

const CTX: RecordContext = { actorId: 'abox-repo-test', now: '2026-12-31T10:00:00.000Z' };

function object(id: string, overrides: Partial<OntologyObjectInstanceRecord> = {}): OntologyObjectInstanceRecord {
  return {
    ...createBaseRecord(CTX, 'OBJ'),
    id,
    objectInstanceCode: id,
    kbCode: 'KB-1',
    modelCode: 'MDL-1',
    objectTypeKey: 'Supplier',
    canonicalName: 'acme',
    objectStatus: '有效',
    ...overrides,
  };
}

function link(id: string, overrides: Partial<OntologyLinkInstanceRecord> = {}): OntologyLinkInstanceRecord {
  return {
    ...createBaseRecord(CTX, 'LNK'),
    id,
    linkInstanceCode: id,
    kbCode: 'KB-1',
    linkTypeKey: 'supplies',
    srcObjectInstanceCode: 'OBJ-1',
    tgtObjectInstanceCode: 'OBJ-2',
    linkStatus: '有效',
    ...overrides,
  };
}

function extractionTask(id: string, overrides: Partial<ExtractionTaskRecord> = {}): ExtractionTaskRecord {
  return {
    ...createBaseRecord(CTX, 'EXT'),
    id,
    extractionTaskId: id,
    docCode: 'DOC-1',
    kbCode: 'KB-1',
    modelCode: 'MDL-1',
    taskStatus: '待执行',
    attemptCount: 0,
    objectCount: 0,
    linkCount: 0,
    ...overrides,
  };
}

function voidTask(id: string, overrides: Partial<VoidTaskRecord> = {}): VoidTaskRecord {
  return {
    ...createBaseRecord(CTX, 'VOID'),
    id,
    voidTaskId: id,
    docCode: 'DOC-1',
    kbCode: 'KB-1',
    taskStatus: '待执行',
    attemptCount: 0,
    ...overrides,
  };
}

function kb(id: string): KnowledgeBaseRecord {
  return {
    ...createBaseRecord(CTX, 'KB'),
    id,
    kbCode: id,
    kbName: `库-${id}`,
    ontologyEnabled: '启用',
    documentCount: 0,
    indexedDocumentCount: 0,
    kbStatus: '已启用',
  };
}

const dirs: string[] = [];
function scratchDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'kb-abox-store-'));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true });
});

describe('ABox 仓储集合（Slice 4 新增四个集合）', () => {
  it('对象/链接实例与抽取/作废任务各自独立读写', () => {
    const store = createMemoryKnowledgeStore();
    store.objectInstances.insert(object('OBJ-1'));
    store.linkInstances.insert(link('LNK-1'));
    store.extractionTasks.insert(extractionTask('EXT-1'));
    store.voidTasks.insert(voidTask('VOID-1'));
    expect(store.objectInstances.list().map((item) => item.objectInstanceCode)).toEqual(['OBJ-1']);
    expect(store.linkInstances.list().map((item) => item.linkInstanceCode)).toEqual(['LNK-1']);
    expect(store.extractionTasks.list().map((item) => item.extractionTaskId)).toEqual(['EXT-1']);
    expect(store.voidTasks.list().map((item) => item.voidTaskId)).toEqual(['VOID-1']);
    expect(store.knowledgeBases.list()).toHaveLength(0);
  });

  it('list 只返回 flag=0，失效状态不等于逻辑删除', () => {
    const store = createMemoryKnowledgeStore();
    store.objectInstances.insert(object('OBJ-1', { objectStatus: '失效' }));
    store.objectInstances.insert(markDeleted(object('OBJ-2'), CTX));
    expect(store.objectInstances.list().map((item) => item.id)).toEqual(['OBJ-1']);
    expect(store.objectInstances.listAll().map((item) => item.id)).toEqual(['OBJ-1', 'OBJ-2']);
  });

  it('事务成功提交跨 ABox 集合写入', () => {
    const store = createMemoryKnowledgeStore();
    store.transaction((uow) => {
      uow.objectInstances.insert(object('OBJ-1'));
      uow.objectInstances.insert(object('OBJ-2', { objectTypeKey: 'Material', canonicalName: 'steel' }));
      uow.linkInstances.insert(link('LNK-1'));
      uow.extractionTasks.insert(extractionTask('EXT-1', { taskStatus: '成功', objectCount: 2, linkCount: 1 }));
      return 'ok';
    });
    expect(store.objectInstances.list()).toHaveLength(2);
    expect(store.linkInstances.list()).toHaveLength(1);
    expect(store.extractionTasks.list()[0]?.objectCount).toBe(2);
  });

  it('事务内抛错时 ABox 四集合与既有集合同步回滚', () => {
    const store = createMemoryKnowledgeStore();
    store.knowledgeBases.insert(kb('KB-BASE'));
    store.objectInstances.insert(object('OBJ-BASE'));
    store.linkInstances.insert(link('LNK-BASE'));
    store.extractionTasks.insert(extractionTask('EXT-BASE'));
    store.voidTasks.insert(voidTask('VOID-BASE'));
    expect(() =>
      store.transaction((uow) => {
        uow.objectInstances.insert(object('OBJ-NEW'));
        uow.objectInstances.update({ ...object('OBJ-BASE'), objectStatus: '失效' });
        uow.linkInstances.insert(link('LNK-NEW'));
        uow.extractionTasks.insert(extractionTask('EXT-NEW'));
        uow.voidTasks.insert(voidTask('VOID-NEW'));
        uow.knowledgeBases.insert(kb('KB-NEW'));
        throw new Error('B-10 建链失败');
      }),
    ).toThrowError('B-10 建链失败');
    expect(store.objectInstances.list().map((item) => item.id)).toEqual(['OBJ-BASE']);
    expect(store.objectInstances.list()[0]?.objectStatus).toBe('有效');
    expect(store.linkInstances.list().map((item) => item.id)).toEqual(['LNK-BASE']);
    expect(store.extractionTasks.list().map((item) => item.id)).toEqual(['EXT-BASE']);
    expect(store.voidTasks.list().map((item) => item.id)).toEqual(['VOID-BASE']);
    expect(store.knowledgeBases.list().map((item) => item.id)).toEqual(['KB-BASE']);
  });

  it('回滚保留 ABox 逻辑删除记录（快照走 listAll）', () => {
    const store = createMemoryKnowledgeStore();
    store.objectInstances.insert(markDeleted(object('OBJ-DEL'), CTX));
    store.linkInstances.insert(markDeleted(link('LNK-DEL'), CTX));
    expect(() =>
      store.transaction((uow) => {
        uow.objectInstances.insert(object('OBJ-NEW'));
        throw new Error('rollback');
      }),
    ).toThrow();
    expect(store.objectInstances.listAll().map((item) => item.id)).toEqual(['OBJ-DEL']);
    expect(store.linkInstances.listAll().map((item) => item.id)).toEqual(['LNK-DEL']);
  });
});

describe('ABox 持久化（JsonFileKnowledgeStore）', () => {
  it('事务成功后四集合原子落盘并可重新加载', () => {
    const file = join(scratchDir(), 'nested', 'kb.json');
    const store = createJsonFileKnowledgeStore(file);
    store.transaction((uow) => {
      uow.objectInstances.insert(object('OBJ-1', { attributeValues: 'code=S-1', sourceDocCode: 'DOC-1' }));
      uow.linkInstances.insert(link('LNK-1', { sourceDocCode: 'DOC-1', sourceChunkCode: 'CHK-1' }));
      uow.extractionTasks.insert(extractionTask('EXT-1', { releaseCode: 'REL-1', taskStatus: '成功' }));
      uow.voidTasks.insert(voidTask('VOID-1', { taskStatus: '成功' }));
    });
    const persisted = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown[]>;
    expect(Object.keys(persisted).sort()).toEqual([
      'chunks',
      'dataSources',
      'documents',
      'extractionTasks',
      'knowledgeBases',
      'linkInstances',
      'objectInstances',
      'parseTasks',
      'refreshTasks',
      'voidTasks',
    ]);
    const reloaded = new JsonFileKnowledgeStore(file);
    expect(reloaded.objectInstances.list()[0]?.attributeValues).toBe('code=S-1');
    expect(reloaded.linkInstances.list()[0]?.sourceChunkCode).toBe('CHK-1');
    expect(reloaded.extractionTasks.list()[0]?.releaseCode).toBe('REL-1');
    expect(reloaded.voidTasks.list()[0]?.voidTaskId).toBe('VOID-1');
  });

  it('事务失败时 ABox 变更不落盘', () => {
    const file = join(scratchDir(), 'kb.json');
    const store = createJsonFileKnowledgeStore(file);
    store.transaction((uow) => uow.objectInstances.insert(object('OBJ-1')));
    const before = readFileSync(file, 'utf8');
    expect(() =>
      store.transaction((uow) => {
        uow.objectInstances.insert(object('OBJ-2'));
        uow.linkInstances.insert(link('LNK-2'));
        throw new Error('rollback');
      }),
    ).toThrow();
    expect(readFileSync(file, 'utf8')).toBe(before);
    expect(store.objectInstances.list()).toHaveLength(1);
    expect(store.linkInstances.list()).toHaveLength(0);
  });

  it('Slice 3 旧数据文件缺 ABox 字段时按空集合加载，不影响既有记录', () => {
    const file = join(scratchDir(), 'legacy.json');
    writeFileSync(file, JSON.stringify({ knowledgeBases: [kb('KB-9')] }), 'utf8');
    const store = new JsonFileKnowledgeStore(file);
    expect(store.knowledgeBases.list()).toHaveLength(1);
    expect(store.objectInstances.list()).toHaveLength(0);
    expect(store.linkInstances.list()).toHaveLength(0);
    expect(store.extractionTasks.list()).toHaveLength(0);
    expect(store.voidTasks.list()).toHaveLength(0);
    store.flush();
    const persisted = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown[]>;
    expect(persisted.objectInstances).toEqual([]);
    expect(persisted.voidTasks).toEqual([]);
  });
});
