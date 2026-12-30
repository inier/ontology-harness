import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ERROR_CODES, createBaseRecord, markDeleted, type RecordContext } from '@ontology-harness/contracts';
import {
  DEFAULT_KNOWLEDGE_DATA_FILE,
  JsonFileKnowledgeStore,
  MemoryRepository,
  createJsonFileKnowledgeStore,
  createMemoryKnowledgeStore,
} from '../src/repository/index.js';
import type { KnowledgeBaseRecord } from '../src/models/index.js';

const ACTOR: RecordContext = { actorId: 'repo-test', roles: [], now: '2026-12-30T10:00:00.000Z' };

function kb(id: string, overrides: Partial<KnowledgeBaseRecord> = {}): KnowledgeBaseRecord {
  return {
    ...createBaseRecord(ACTOR, 'KB'),
    id,
    kbCode: id,
    kbName: `库-${id}`,
    ontologyEnabled: '停用',
    documentCount: 0,
    indexedDocumentCount: 0,
    kbStatus: '草稿',
    ...overrides,
  };
}

const dirs: string[] = [];
function scratchDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'kb-store-'));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true });
});

describe('MemoryRepository', () => {
  it('insert/get/update 走值拷贝，外部改动不污染仓储', () => {
    const repo = new MemoryRepository<KnowledgeBaseRecord>();
    const record = repo.insert(kb('KB-1'));
    record.kbName = '被外部改写';
    expect(repo.get('KB-1')?.kbName).toBe('库-KB-1');
    const fetched = repo.get('KB-1') as KnowledgeBaseRecord;
    fetched.kbName = '再次改写';
    expect(repo.get('KB-1')?.kbName).toBe('库-KB-1');
    repo.update({ ...(repo.get('KB-1') as KnowledgeBaseRecord), kbName: '维护后' });
    expect(repo.get('KB-1')?.kbName).toBe('维护后');
    expect(repo.get('缺失')).toBeUndefined();
  });

  it('update 不存在的记录抛 NOT_FOUND', () => {
    const repo = new MemoryRepository<KnowledgeBaseRecord>();
    expect(() => repo.update(kb('KB-X'))).toThrowError('待更新的业务记录不存在');
    try {
      repo.update(kb('KB-X'));
    } catch (error) {
      expect((error as { code: string }).code).toBe(ERROR_CODES.NOT_FOUND);
    }
  });

  it('list 只返回有效记录，listAll 含逻辑删除', () => {
    const repo = new MemoryRepository<KnowledgeBaseRecord>();
    repo.insert(kb('KB-1'));
    repo.insert(markDeleted(kb('KB-2'), ACTOR));
    expect(repo.list().map((item) => item.id)).toEqual(['KB-1']);
    expect(repo.listAll().map((item) => item.id)).toEqual(['KB-1', 'KB-2']);
    repo.replaceAll([kb('KB-3')]);
    expect(repo.list().map((item) => item.id)).toEqual(['KB-3']);
  });
});

describe('MemoryKnowledgeStore 事务', () => {
  it('事务成功提交跨仓储写入', () => {
    const store = createMemoryKnowledgeStore();
    store.transaction((uow) => {
      uow.knowledgeBases.insert(kb('KB-1'));
      return 'ok';
    });
    expect(store.knowledgeBases.list()).toHaveLength(1);
  });

  it('事务内抛错整体回滚（含已写入的其他仓储）', () => {
    const store = createMemoryKnowledgeStore();
    store.knowledgeBases.insert(kb('KB-BASE'));
    expect(() =>
      store.transaction((uow) => {
        uow.knowledgeBases.insert(kb('KB-NEW'));
        uow.documents.insert({
          ...createBaseRecord(ACTOR, 'DOC'),
          docCode: 'DOC-1',
          kbCode: 'KB-NEW',
          docName: '文档',
          docType: 'PDF',
          fileSource: 'a.pdf',
          fileSizeKb: 1,
          docStatus: '待解析',
        });
        throw new Error('联动失败');
      }),
    ).toThrowError('联动失败');
    expect(store.knowledgeBases.list().map((item) => item.id)).toEqual(['KB-BASE']);
    expect(store.documents.list()).toHaveLength(0);
  });

  it('回滚保留逻辑删除记录（快照走 listAll）', () => {
    const store = createMemoryKnowledgeStore();
    store.knowledgeBases.insert(markDeleted(kb('KB-DEL'), ACTOR));
    expect(() =>
      store.transaction((uow) => {
        uow.knowledgeBases.insert(kb('KB-NEW'));
        throw new Error('rollback');
      }),
    ).toThrow();
    expect(store.knowledgeBases.listAll().map((item) => item.id)).toEqual(['KB-DEL']);
  });
});

describe('JsonFileKnowledgeStore', () => {
  it('默认数据文件路径为 data/knowledge-base.json', () => {
    expect(DEFAULT_KNOWLEDGE_DATA_FILE).toBe('data/knowledge-base.json');
  });

  it('事务成功后原子落盘并可重新加载', () => {
    const file = join(scratchDir(), 'nested', 'kb.json');
    const store = createJsonFileKnowledgeStore(file);
    store.transaction((uow) => uow.knowledgeBases.insert(kb('KB-1')));
    expect(existsSync(file)).toBe(true);
    expect(existsSync(`${file}.tmp`)).toBe(false);
    const persisted = JSON.parse(readFileSync(file, 'utf8')) as { knowledgeBases: KnowledgeBaseRecord[] };
    expect(persisted.knowledgeBases[0]?.kbCode).toBe('KB-1');
    const reloaded = new JsonFileKnowledgeStore(file);
    expect(reloaded.knowledgeBases.list()[0]?.kbName).toBe('库-KB-1');
  });

  it('事务失败既不落盘也不改变已有文件', () => {
    const file = join(scratchDir(), 'kb.json');
    const store = createJsonFileKnowledgeStore(file);
    store.transaction((uow) => uow.knowledgeBases.insert(kb('KB-1')));
    const before = readFileSync(file, 'utf8');
    expect(() =>
      store.transaction((uow) => {
        uow.knowledgeBases.insert(kb('KB-2'));
        throw new Error('rollback');
      }),
    ).toThrow();
    expect(readFileSync(file, 'utf8')).toBe(before);
    expect(store.knowledgeBases.list()).toHaveLength(1);
  });

  it('空文件与缺字段文件按空库加载', () => {
    const dir = scratchDir();
    const empty = join(dir, 'empty.json');
    writeFileSync(empty, '   ', 'utf8');
    expect(new JsonFileKnowledgeStore(empty).knowledgeBases.list()).toHaveLength(0);
    const partial = join(dir, 'partial.json');
    writeFileSync(partial, JSON.stringify({ knowledgeBases: [kb('KB-9')] }), 'utf8');
    const store = new JsonFileKnowledgeStore(partial);
    expect(store.knowledgeBases.list()).toHaveLength(1);
    expect(store.documents.list()).toHaveLength(0);
  });

  it('文件不存在时不预建目录，flush 时递归建目录', () => {
    const file = join(scratchDir(), 'a', 'b', 'kb.json');
    const store = new JsonFileKnowledgeStore(file);
    expect(existsSync(file)).toBe(false);
    store.flush();
    expect(existsSync(file)).toBe(true);
  });
});
