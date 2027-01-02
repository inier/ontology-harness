import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ERROR_CODES } from '@ontology-harness/contracts';
import { JsonFileGovernanceStore, createJsonFileGovernanceStore } from '../src/repository/json-file-store.js';
import { MemoryGovernanceStore, MemoryRepository, createMemoryGovernanceStore } from '../src/repository/repository.js';
import { codeOf, memoryRecord } from './helpers.js';

const tempDirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'gov-observability-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('MemoryRepository 基础仓储语义', () => {
  it('insert 写入副本，get/list/listAll 返回克隆对象', () => {
    const repo = new MemoryRepository<ReturnType<typeof memoryRecord>>();
    const record = memoryRecord({ memoryId: 'CM-0001' });
    repo.insert(record);
    const fetched = repo.get(record.id);
    expect(fetched).toEqual(record);
    expect(fetched).not.toBe(record);
    (fetched as { question: string }).question = '外部修改';
    expect(repo.get(record.id)?.question).toBe(record.question);
    expect(repo.list()).toHaveLength(1);
    expect(repo.listAll()).toHaveLength(1);
    expect(repo.get('NO-SUCH')).toBeUndefined();
  });

  it('update 命中则替换，未命中报 NOT_FOUND 中文提示', () => {
    const repo = new MemoryRepository<ReturnType<typeof memoryRecord>>();
    const record = memoryRecord({ memoryId: 'CM-0001' });
    repo.insert(record);
    const updated = repo.update({ ...record, correction: '杭州' });
    expect(updated.correction).toBe('杭州');
    expect(repo.get(record.id)?.correction).toBe('杭州');
    expect(codeOf(() => repo.update({ ...record, id: 'missing-id' }))).toBe(ERROR_CODES.NOT_FOUND);
    try {
      repo.update({ ...record, id: 'missing-id' });
    } catch (error) {
      expect((error as Error).message).toBe('待更新的业务记录不存在');
    }
  });

  it('list 只返回 flag=0，listAll 含逻辑删除；replaceAll 整体替换', () => {
    const repo = new MemoryRepository<ReturnType<typeof memoryRecord>>();
    const active = memoryRecord({ memoryId: 'CM-0001', flag: 0 });
    const deleted = memoryRecord({ memoryId: 'CM-0002', flag: 1 });
    repo.insert(active);
    repo.insert(deleted);
    expect(repo.list().map((item) => item.memoryId)).toEqual(['CM-0001']);
    expect(repo.listAll().map((item) => item.memoryId)).toEqual(['CM-0001', 'CM-0002']);
    expect(repo.get(deleted.id)?.flag).toBe(1);
    repo.replaceAll([deleted]);
    expect(repo.list()).toEqual([]);
    expect(repo.listAll()).toEqual([deleted]);
  });
});

describe('MemoryGovernanceStore 事务回滚', () => {
  it('事务内抛错回滚到快照并重抛原错误', () => {
    const store = createMemoryGovernanceStore();
    const record = memoryRecord({ memoryId: 'CM-0001' });
    store.correctionMemories.insert(record);
    expect(() =>
      store.transaction((uow) => {
        uow.correctionMemories.update({ ...record, correction: '北京' });
        uow.correctionMemories.insert(memoryRecord({ memoryId: 'CM-0002', id: 'cm-second' }));
        throw new Error('联动失败');
      }),
    ).toThrow('联动失败');
    expect(store.correctionMemories.listAll()).toHaveLength(1);
    expect(store.correctionMemories.list()[0]?.correction).toBe('上海');
  });

  it('事务成功返回结果且保留修改', () => {
    const store = new MemoryGovernanceStore();
    const result = store.transaction((uow) => {
      const inserted = uow.correctionMemories.insert(memoryRecord({ memoryId: 'CM-0001' }));
      return inserted.memoryId;
    });
    expect(result).toBe('CM-0001');
    expect(store.correctionMemories.list()).toHaveLength(1);
  });
});

describe('JsonFileGovernanceStore 原子落盘与重载', () => {
  it('事务成功后写入 JSON 文件，新实例可重载纠错记忆', () => {
    const dir = tempDir();
    const file = join(dir, 'nested', 'governance.json');
    const store = createJsonFileGovernanceStore(file);
    expect(store.filePath).toBe(file);
    store.transaction((uow) => {
      uow.correctionMemories.insert(memoryRecord({ memoryId: 'CM-0001' }));
    });
    expect(existsSync(file)).toBe(true);
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as { correctionMemories: unknown[] };
    expect(parsed.correctionMemories).toHaveLength(1);
    expect(existsSync(`${file}.tmp`)).toBe(false);

    const reloaded = new JsonFileGovernanceStore(file);
    expect(reloaded.correctionMemories.list().map((item) => item.memoryId)).toEqual(['CM-0001']);
    const appended = reloaded.transaction((uow) => {
      return uow.correctionMemories.insert(memoryRecord({ memoryId: 'CM-0002', id: 'cm-0002' }));
    });
    expect(appended.memoryId).toBe('CM-0002');
    const third = new JsonFileGovernanceStore(file);
    expect(third.correctionMemories.list().map((item) => item.memoryId).sort()).toEqual(['CM-0001', 'CM-0002']);
  });

  it('事务回滚不落盘，文件保持上次提交内容', () => {
    const dir = tempDir();
    const file = join(dir, 'governance.json');
    const store = new JsonFileGovernanceStore(file);
    store.transaction((uow) => {
      uow.correctionMemories.insert(memoryRecord({ memoryId: 'CM-0001' }));
    });
    expect(() =>
      store.transaction((uow) => {
        uow.correctionMemories.insert(memoryRecord({ memoryId: 'CM-0002', id: 'cm-0002' }));
        throw new Error('事务失败');
      }),
    ).toThrow('事务失败');
    expect(store.correctionMemories.list().map((item) => item.memoryId)).toEqual(['CM-0001']);
    const reloaded = createJsonFileGovernanceStore(file);
    expect(reloaded.correctionMemories.list().map((item) => item.memoryId)).toEqual(['CM-0001']);
  });

  it('缺文件、空文件、空白文件按空仓储处理；缺失键兜底为空数组', () => {
    const dir = tempDir();
    const missing = new JsonFileGovernanceStore(join(dir, 'absent.json'));
    expect(missing.correctionMemories.list()).toEqual([]);
    const emptyPath = join(dir, 'empty.json');
    writeFileSync(emptyPath, '', 'utf8');
    expect(new JsonFileGovernanceStore(emptyPath).correctionMemories.listAll()).toEqual([]);
    const blankPath = join(dir, 'blank.json');
    writeFileSync(blankPath, '   \n\t ', 'utf8');
    expect(new JsonFileGovernanceStore(blankPath).correctionMemories.listAll()).toEqual([]);
    const partialPath = join(dir, 'partial.json');
    writeFileSync(partialPath, '{}', 'utf8');
    expect(new JsonFileGovernanceStore(partialPath).correctionMemories.listAll()).toEqual([]);
  });

  it('构造目录已存在时也能落盘，flush 可再次原子写盘', () => {
    const dir = tempDir();
    const file = join(dir, 'already', 'governance.json');
    mkdirSync(join(dir, 'already'), { recursive: true });
    const store = new JsonFileGovernanceStore(file);
    store.correctionMemories.insert(memoryRecord({ memoryId: 'CM-0001' }));
    store.flush();
    expect(JSON.parse(readFileSync(file, 'utf8')).correctionMemories).toHaveLength(1);
    expect(new JsonFileGovernanceStore(file).correctionMemories.list()).toHaveLength(1);
  });
});
