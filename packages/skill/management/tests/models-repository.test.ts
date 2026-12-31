import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ERROR_CODES, SKILL_SOURCE_STATUS_DEFAULT, SKILL_STATUS_DEFAULT, createBaseRecord } from '@ontology-harness/contracts';
import {
  SKILL_DISCOVERABLE_STATUSES,
  SKILL_POLICY_EDITABLE_STATUSES,
  SKILL_TRANSITIONS,
  SKILL_VERSION_ACCEPTING_STATUSES,
  assertSkillTransition,
  type SkillRecord,
} from '../src/models/skill.js';
import { SKILL_SOURCE_TRANSITIONS, type SkillSourceRecord } from '../src/models/skill-source.js';
import type { SkillVersionRecord } from '../src/models/skill-version.js';
import { MemoryRepository, createMemorySkillStore } from '../src/repository/repository.js';
import { DEFAULT_SKILL_DATA_FILE, createJsonFileSkillStore } from '../src/repository/json-file-store.js';

const CTX = { actorId: 'tester', now: '2026-12-31T10:00:00.000Z' };

function skillRecord(overrides: Partial<SkillRecord> = {}): SkillRecord {
  return {
    ...createBaseRecord(CTX, 'skill'),
    skillCode: 'SKILL-1',
    skillKey: 'report-helper',
    displayName: '报表助手',
    skillDescription: '描述',
    sourceCode: 'SKILLSRC-1',
    currentVersionNo: '1.0.0',
    invocationPolicy: '模型与用户均可调用',
    skillStatus: SKILL_STATUS_DEFAULT,
    ...overrides,
  };
}

function sourceRecord(): SkillSourceRecord {
  return {
    ...createBaseRecord(CTX, 'skillsrc'),
    sourceCode: 'SKILLSRC-1',
    sourceName: '项目技能目录',
    sourceType: '项目目录',
    sourcePath: '.dsh/skills',
    sourceStatus: SKILL_SOURCE_STATUS_DEFAULT,
  };
}

function versionRecord(): SkillVersionRecord {
  return {
    ...createBaseRecord(CTX, 'skillver'),
    versionRecordCode: 'SKILLVER-1',
    skillCode: 'SKILL-1',
    versionNo: '1.0.0',
    instructionContent: '# 正文',
    importTime: CTX.now,
    isCurrentVersion: true,
  };
}

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true });
});

describe('技能状态机（yaml/m1 lifecycle + m2 前置条件）', () => {
  it('迁移表与 yaml 生命周期一致，已下架为终态', () => {
    expect(SKILL_TRANSITIONS).toEqual({
      已登记: ['已启用', '已下架'],
      已启用: ['已停用', '已下架'],
      已停用: ['已启用', '已下架'],
      已下架: [],
    });
    expect(SKILL_SOURCE_TRANSITIONS).toEqual({ 启用: ['停用'], 停用: ['启用'] });
    expect(SKILL_VERSION_ACCEPTING_STATUSES).toEqual(['已登记', '已启用', '已停用']);
    expect(SKILL_POLICY_EDITABLE_STATUSES).toEqual(SKILL_VERSION_ACCEPTING_STATUSES);
    expect(SKILL_DISCOVERABLE_STATUSES).toEqual(['已启用']);
    expect(SKILL_STATUS_DEFAULT).toBe('已登记');
    expect(SKILL_SOURCE_STATUS_DEFAULT).toBe('启用');
  });

  it('合法迁移与同态放行，非法迁移抛 INVALID_STATE_TRANSITION', () => {
    expect(() => assertSkillTransition('已登记', '已启用', 'FUNC-15')).not.toThrow();
    expect(() => assertSkillTransition('已启用', '已启用', 'FUNC-15')).not.toThrow();
    expect(() => assertSkillTransition('已登记', '已停用', 'FUNC-15')).toThrowError(
      '技能不允许从「已登记」迁移到「已停用」',
    );
    try {
      assertSkillTransition('已下架', '已启用', 'FUNC-15');
      throw new Error('应当抛出');
    } catch (error) {
      expect((error as { code: string }).code).toBe(ERROR_CODES.INVALID_STATE_TRANSITION);
      expect((error as { details: Record<string, unknown> }).details).toMatchObject({
        behaviorRef: 'FUNC-15',
        from: '已下架',
        to: '已启用',
      });
    }
  });
});

describe('内存仓储与事务', () => {
  it('insert/update/get 返回克隆，list 只含未删除记录', () => {
    const repo = new MemoryRepository<SkillRecord>();
    const record = skillRecord();
    repo.insert(record);
    record.displayName = '被外部改写';
    expect(repo.list()[0]?.displayName).toBe('报表助手');
    const loaded = repo.get(record.id);
    expect(loaded?.skillCode).toBe('SKILL-1');
    expect(repo.get('missing')).toBeUndefined();
    repo.update({ ...(loaded as SkillRecord), displayName: '新名称', flag: 1 });
    expect(repo.list()).toEqual([]);
    expect(repo.listAll()).toHaveLength(1);
    expect(repo.listAll()[0]?.displayName).toBe('新名称');
  });

  it('更新不存在的记录抛 NOT_FOUND', () => {
    const repo = new MemoryRepository<SkillRecord>();
    expect(() => repo.update(skillRecord())).toThrowError('待更新的业务记录不存在');
  });

  it('事务内异常整体回滚三张表', () => {
    const store = createMemorySkillStore();
    store.skills.insert(skillRecord());
    store.sources.insert(sourceRecord());
    store.versions.insert(versionRecord());
    expect(() =>
      store.transaction((uow) => {
        uow.skills.update({ ...skillRecord({ id: store.skills.list()[0]?.id as string }), displayName: '事务内' });
        uow.sources.insert({ ...sourceRecord(), id: 'src-2', sourceCode: 'SKILLSRC-2', sourceName: '第二个' });
        uow.versions.replaceAll([]);
        throw new Error('联动失败');
      }),
    ).toThrowError('联动失败');
    expect(store.skills.list()[0]?.displayName).toBe('报表助手');
    expect(store.sources.list()).toHaveLength(1);
    expect(store.versions.list()).toHaveLength(1);
  });

  it('事务成功返回工作单元结果', () => {
    const store = createMemorySkillStore();
    const result = store.transaction((uow) => {
      uow.skills.insert(skillRecord());
      return uow.skills.list().length;
    });
    expect(result).toBe(1);
  });
});

describe('JSON 文件仓储', () => {
  it('事务提交后原子落盘，可跨实例复用', () => {
    const dir = mkdtempSync(join(tmpdir(), 'skill-store-'));
    dirs.push(dir);
    const filePath = join(dir, 'nested', 'skill.json');
    const first = createJsonFileSkillStore(filePath);
    first.transaction((uow) => {
      uow.skills.insert(skillRecord());
      uow.sources.insert(sourceRecord());
      uow.versions.insert(versionRecord());
    });
    const persisted = JSON.parse(readFileSync(filePath, 'utf8')) as { skills: unknown[] };
    expect(persisted.skills).toHaveLength(1);
    const second = createJsonFileSkillStore(filePath);
    expect(second.skills.list()[0]?.skillKey).toBe('report-helper');
    expect(second.sources.list()).toHaveLength(1);
    expect(second.versions.list()[0]?.isCurrentVersion).toBe(true);
  });

  it('文件不存在或为空时按空库启动；事务失败不落盘', () => {
    const dir = mkdtempSync(join(tmpdir(), 'skill-store-'));
    dirs.push(dir);
    const filePath = join(dir, 'skill.json');
    expect(createJsonFileSkillStore(filePath).skills.list()).toEqual([]);
    writeFileSync(filePath, '   ', 'utf8');
    const store = createJsonFileSkillStore(filePath);
    expect(() =>
      store.transaction((uow) => {
        uow.skills.insert(skillRecord());
        throw new Error('回滚');
      }),
    ).toThrowError('回滚');
    expect(readFileSync(filePath, 'utf8').trim()).toBe('');
  });

  it('缺省数据文件路径与组合包配置一致', () => {
    expect(DEFAULT_SKILL_DATA_FILE).toBe('data/skill-management.json');
  });
});