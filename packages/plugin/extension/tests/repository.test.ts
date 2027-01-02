import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DomainError } from '@ontology-harness/contracts';
import {
  DEFAULT_PLUGIN_DATA_FILE,
  JsonFilePluginStore,
  createJsonFilePluginStore,
} from '../src/repository/json-file-store.js';
import {
  MemoryPluginStore,
  MemoryRepository,
  createMemoryPluginStore,
} from '../src/repository/repository.js';
import type { PluginBundleRecord } from '../src/models/plugin-bundle.js';

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'plugin-ext-'));
  dirs.push(dir);
  return dir;
}

function bundleRecord(id: string, overrides: Partial<PluginBundleRecord> = {}): PluginBundleRecord {
  return {
    id,
    createdAt: '2026-12-31T10:00:00.000Z',
    updatedAt: '2026-12-31T10:00:00.000Z',
    createdBy: 'tester',
    updatedBy: 'tester',
    flag: 0,
    bundleName: id,
    bundleVersion: '1.0.0',
    installStatus: '未安装',
    enableStatus: '未启用',
    ...overrides,
  };
}

describe('Plugin 仓储与 JSON 文件存储', () => {
  it('默认文件名口径', () => {
    expect(DEFAULT_PLUGIN_DATA_FILE).toBe('data/plugin-extension.json');
  });

  it('MemoryRepository 增改查/逻辑删除过滤/替换全量/更新缺失报错', () => {
    const repo = new MemoryRepository<PluginBundleRecord>();
    const record = repo.insert(bundleRecord('b1'));
    expect(repo.get('b1')).toEqual(record);
    expect(repo.get('nope')).toBeUndefined();
    const deleted = { ...record, flag: 1, updatedAt: '2026-12-31T11:00:00.000Z' };
    repo.update(deleted);
    expect(repo.list()).toEqual([]);
    expect(repo.listAll()).toEqual([deleted]);
    expect(() => repo.update(bundleRecord('missing'))).toThrowError(DomainError);
    try {
      repo.update(bundleRecord('missing'));
    } catch (error) {
      expect((error as DomainError).code).toBe('NOT_FOUND');
      expect((error as DomainError).message).toBe('待更新的业务记录不存在');
    }
    repo.replaceAll([bundleRecord('b2'), bundleRecord('b3')]);
    expect(repo.list().map((item) => item.id)).toEqual(['b2', 'b3']);
    // 返回克隆，外部修改不影响仓储
    const listed = repo.list();
    (listed[0] as PluginBundleRecord).bundleVersion = 'hacked';
    expect(repo.get('b2')?.bundleVersion).toBe('1.0.0');
  });

  it('MemoryPluginStore.transaction 异常时恢复三张表快照', () => {
    const store = createMemoryPluginStore();
    store.bundles.insert(bundleRecord('b1'));
    expect(() =>
      store.transaction((uow) => {
        uow.bundles.insert(bundleRecord('b2'));
        throw new Error('rollback');
      }),
    ).toThrowError('rollback');
    expect(store.bundles.list().map((item) => item.id)).toEqual(['b1']);
    const committed = store.transaction((uow) => {
      uow.bundles.insert(bundleRecord('b3'));
      return 'ok';
    });
    expect(committed).toBe('ok');
    expect(store.bundles.list().map((item) => item.id)).toEqual(['b1', 'b3']);
    expect(store.packages.list()).toEqual([]);
    expect(store.activations.list()).toEqual([]);
  });

  it('JsonFilePluginStore 事务成功后原子写盘并可重新加载', () => {
    const file = join(tempDir(), 'nested', 'plugin-extension.json');
    const store = createJsonFilePluginStore(file);
    expect(store).toBeInstanceOf(JsonFilePluginStore);
    store.transaction((uow) => {
      uow.bundles.insert(bundleRecord('b1', { installStatus: '已安装', enableStatus: '已启用' }));
    });
    const persisted = JSON.parse(readFileSync(file, 'utf8')) as { bundles: PluginBundleRecord[]; packages: unknown[]; activations: unknown[] };
    expect(persisted.bundles).toHaveLength(1);
    expect(persisted.bundles[0]?.bundleName).toBe('b1');
    expect(persisted.packages).toEqual([]);
    expect(persisted.activations).toEqual([]);

    const reloaded = new JsonFilePluginStore(file);
    expect(reloaded.bundles.list()).toHaveLength(1);
    expect(reloaded.bundles.list()[0]?.installStatus).toBe('已安装');
  });

  it('JsonFilePluginStore 加载空文件与缺字段文件时容错', () => {
    const dir = tempDir();
    const emptyFile = join(dir, 'empty.json');
    writeFileSync(emptyFile, '   \n', 'utf8');
    expect(new JsonFilePluginStore(emptyFile).bundles.list()).toEqual([]);

    const partialFile = join(dir, 'partial.json');
    writeFileSync(partialFile, JSON.stringify({ bundles: [bundleRecord('b9')] }), 'utf8');
    const partial = createJsonFilePluginStore(partialFile);
    expect(partial.bundles.list()).toHaveLength(1);
    expect(partial.packages.list()).toEqual([]);
    expect(partial.activations.list()).toEqual([]);
  });

  it('MemoryPluginStore 可作为 PluginStore 直接传入', () => {
    const store = new MemoryPluginStore();
    expect(store.transaction(() => 1)).toBe(1);
  });
});
