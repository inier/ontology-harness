import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ERROR_CODES, createBaseRecord } from '@ontology-harness/contracts';
import type { OntologyModelRecord } from '../src/models/ontology-model.js';
import {
  createMemoryStore,
  type OntologyStore,
} from '../src/repository/repository.js';
import { DEFAULT_DATA_FILE, createJsonFileStore } from '../src/repository/json-file-store.js';

let tempDir: string;

beforeEach(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'ontology-harness-repo-'));
});

afterEach(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

function modelRecord(modelCode: string, flag = 0): OntologyModelRecord {
  return {
    ...createBaseRecord({ actorId: 'tester', now: '2026-01-01T00:00:00.000Z' }, 'model'),
    modelCode,
    modelName: `模型${modelCode}`,
    businessDomain: '供应链',
    currentStatus: '草稿',
    latestValidationResult: '未校验',
    elementDefinitions: [],
    flag,
  };
}

const adapters: { name: string; create: () => OntologyStore }[] = [
  { name: '内存仓储', create: () => createMemoryStore() },
  { name: 'JSON 文件仓储', create: () => createJsonFileStore(join(tempDir, 'nested', 'ontology-harness.json')) },
];

describe.each(adapters)('$name 仓储契约', ({ create }) => {
  it('insert/get/list/listAll 与 flag 过滤', () => {
    const store = create();
    const active = modelRecord('MDL_A');
    const deleted = modelRecord('MDL_B', 1);
    store.models.insert(active);
    store.models.insert(deleted);

    expect(store.models.get(active.id)?.modelCode).toBe('MDL_A');
    expect(store.models.get('不存在')).toBeUndefined();
    expect(store.models.list().map((item) => item.modelCode)).toEqual(['MDL_A']);
    expect(store.models.listAll()).toHaveLength(2);
  });

  it('update 覆盖既有记录，未知 id 报 NOT_FOUND', () => {
    const store = create();
    const record = store.models.insert(modelRecord('MDL_A'));
    store.models.update({ ...record, modelName: '新名称' });
    expect(store.models.get(record.id)?.modelName).toBe('新名称');
    expect(() => store.models.update({ ...record, id: '未知' })).toThrowError('待更新的业务记录不存在');
    try {
      store.models.update({ ...record, id: '未知' });
    } catch (error) {
      expect((error as { code: string }).code).toBe(ERROR_CODES.NOT_FOUND);
    }
  });

  it('读写返回副本，外部修改不污染仓储', () => {
    const store = create();
    const record = store.models.insert(modelRecord('MDL_A'));
    record.modelName = '被外部改写';
    const listed = store.models.list();
    listed[0]!.modelName = '再次改写';
    expect(store.models.get(record.id)?.modelName).toBe('模型MDL_A');
  });

  it('replaceAll 整体替换集合', () => {
    const store = create();
    store.models.insert(modelRecord('MDL_A'));
    store.models.replaceAll([modelRecord('MDL_C')]);
    expect(store.models.listAll().map((item) => item.modelCode)).toEqual(['MDL_C']);
    store.models.replaceAll([]);
    expect(store.models.listAll()).toEqual([]);
  });

  it('事务成功提交，失败整体回滚四个集合', () => {
    const store = create();
    store.models.insert(modelRecord('MDL_BASE'));

    store.transaction((uow) => {
      uow.models.insert(modelRecord('MDL_OK'));
    });
    expect(store.models.list()).toHaveLength(2);

    expect(() =>
      store.transaction((uow) => {
        uow.models.update({ ...uow.models.list()[0]!, modelName: '事务内改写' });
        uow.models.insert(modelRecord('MDL_ROLLBACK'));
        uow.releases.insert({
          ...createBaseRecord({ actorId: 'tester' }, 'release'),
          releaseCode: 'REL_1',
          modelCode: 'MDL_BASE',
          releaseVersionNo: 'v1.0',
          versionSnapshot: '{}',
          releaseTime: '2026-01-01T00:00:00.000Z',
          releaseStatus: '可用',
        });
        throw new Error('联动失败');
      }),
    ).toThrowError('联动失败');

    // 回滚目标是上一次已提交的状态：MDL_OK 必须保留，事务内的新增与改写必须全部撤销
    expect(store.models.list().map((item) => item.modelCode)).toEqual(['MDL_BASE', 'MDL_OK']);
    expect(store.models.list()[0]?.modelName).toBe('模型MDL_BASE');
    expect(store.releases.listAll()).toEqual([]);
    expect(store.validations.listAll()).toEqual([]);
    expect(store.entries.listAll()).toEqual([]);
  });

  it('事务返回值透传', () => {
    const store = create();
    expect(store.transaction(() => 42)).toBe(42);
  });
});

describe('JSON 文件适配器持久化', () => {
  it('默认数据文件路径为 data/ontology-harness.json', () => {
    expect(DEFAULT_DATA_FILE).toBe('data/ontology-harness.json');
  });

  it('事务成功后原子写盘，不残留临时文件，且自动创建目录', () => {
    const filePath = join(tempDir, 'nested', 'deep', 'ontology-harness.json');
    const store = createJsonFileStore(filePath);
    store.transaction((uow) => {
      uow.models.insert(modelRecord('MDL_A'));
    });
    expect(existsSync(filePath)).toBe(true);
    expect(existsSync(`${filePath}.tmp`)).toBe(false);
    const payload = JSON.parse(readFileSync(filePath, 'utf8')) as { models: OntologyModelRecord[] };
    expect(payload.models).toHaveLength(1);
  });

  it('重新打开文件可还原全部集合', () => {
    const filePath = join(tempDir, 'ontology-harness.json');
    const store = createJsonFileStore(filePath);
    store.transaction((uow) => {
      const model = uow.models.insert(modelRecord('MDL_A'));
      uow.validations.insert({
        ...createBaseRecord({ actorId: 'tester' }, 'validation'),
        validationCode: 'VAL_1',
        modelCode: model.modelCode,
        validationTime: '2026-01-01T00:00:00.000Z',
        totalCheckItems: 6,
        passedCheckItems: 6,
        validationConclusion: '通过',
        validationReport: '[]',
      });
    });
    const reloaded = createJsonFileStore(filePath);
    expect(reloaded.models.list()[0]?.modelCode).toBe('MDL_A');
    expect(reloaded.validations.list()[0]?.validationCode).toBe('VAL_1');
    expect(reloaded.releases.listAll()).toEqual([]);
    expect(reloaded.entries.listAll()).toEqual([]);
  });

  it('文件缺失或为空时视为空仓储', () => {
    const missing = createJsonFileStore(join(tempDir, 'missing.json'));
    expect(missing.models.listAll()).toEqual([]);

    const emptyPath = join(tempDir, 'empty.json');
    writeFileSync(emptyPath, '   ', 'utf8');
    expect(createJsonFileStore(emptyPath).models.listAll()).toEqual([]);
  });

  it('事务失败不落盘，flush 可显式写盘', () => {
    const filePath = join(tempDir, 'rollback.json');
    const store = createJsonFileStore(filePath);
    store.models.insert(modelRecord('MDL_DIRTY'));
    expect(() =>
      store.transaction((uow) => {
        uow.models.insert(modelRecord('MDL_X'));
        throw new Error('失败');
      }),
    ).toThrowError('失败');
    expect(existsSync(filePath)).toBe(false);
    store.flush();
    const payload = JSON.parse(readFileSync(filePath, 'utf8')) as { models: OntologyModelRecord[] };
    expect(payload.models.map((item) => item.modelCode)).toEqual(['MDL_DIRTY']);
  });
});