import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from '@ontology-harness/contracts';
import { SkillSourceService } from '../src/services/skill-source-service.js';
import { ACTOR, NO_ROLE, createHarness, createSkill, createSource, type Harness } from './helpers.js';

function service(harness: Harness): SkillSourceService {
  return new SkillSourceService(harness.store);
}

describe('FUNC-12 登记/维护技能来源', () => {
  it('新建默认启用，编码唯一且记录创建主体', () => {
    const harness = createHarness();
    const source = createSource(harness);
    expect(source).toMatchObject({
      sourceName: '项目技能目录',
      sourceType: '项目目录',
      sourcePath: '.dsh/skills',
      sourceStatus: '启用',
      skillCount: 0,
    });
    expect(source.sourceCode.startsWith('SKILLSRC')).toBe(true);
    expect(harness.store.sources.list()[0]?.createdBy).toBe(ACTOR.actorId);
    expect(createSource(harness, '用户技能目录').sourceCode).not.toBe(source.sourceCode);
  });

  it('显式 sourceStatus 与备注生效', () => {
    const harness = createHarness();
    const view = harness.api.saveSkillSource(ACTOR, {
      sourceName: '内置技能',
      sourceType: '内置',
      sourcePath: 'bundled/skills',
      sourceStatus: '停用',
      remark: '随包分发',
    });
    expect(view).toMatchObject({ sourceStatus: '停用', remark: '随包分发' });
  });

  it('来源名称重复抛 DUPLICATE_CODE，维护自身同名放行', () => {
    const harness = createHarness();
    const source = createSource(harness);
    expect(() => createSource(harness)).toThrowError('技能来源名称已存在');
    expect(() =>
      harness.api.saveSkillSource(ACTOR, {
        sourceCode: source.sourceCode,
        sourceName: source.sourceName,
        sourceType: '项目目录',
        sourcePath: '.dsh/skills',
      }),
    ).not.toThrow();
  });

  it('必填与 REF-11 校验', () => {
    const harness = createHarness();
    expect(() =>
      harness.api.saveSkillSource(ACTOR, { sourceName: '  ', sourceType: '项目目录', sourcePath: '.dsh/skills' }),
    ).toThrowError('技能来源名称不能为空');
    expect(() =>
      harness.api.saveSkillSource(ACTOR, { sourceName: '项目技能目录', sourceType: '项目目录', sourcePath: '' }),
    ).toThrowError('来源路径不能为空');
    expect(() => service(harness).saveSkillSource(ACTOR, { sourceName: 'x', sourceType: '项目目录', sourcePath: ' ' })).toThrowError(
      '来源路径不能为空',
    );
  });

  it('维护改名称/类型/路径/备注但不改状态', () => {
    const harness = createHarness();
    const source = createSource(harness);
    harness.api.toggleSkillSource(ACTOR, { sourceCode: source.sourceCode, action: '停用' });
    const updated = harness.api.saveSkillSource(ACTOR, {
      sourceCode: source.sourceCode,
      sourceName: '自定义技能目录',
      sourceType: '自定义目录',
      sourcePath: 'custom/skills',
      remark: '迁到自定义目录',
    });
    expect(updated).toMatchObject({
      sourceName: '自定义技能目录',
      sourceType: '自定义目录',
      sourcePath: 'custom/skills',
      sourceStatus: '停用',
      remark: '迁到自定义目录',
    });
    expect(harness.store.sources.list()[0]?.updatedBy).toBe(ACTOR.actorId);
  });

  it('维护不存在的来源抛 NOT_FOUND', () => {
    const harness = createHarness();
    expect(() =>
      harness.api.saveSkillSource(ACTOR, {
        sourceCode: 'SKILLSRC-missing',
        sourceName: '缺失来源',
        sourceType: '项目目录',
        sourcePath: '.dsh/skills',
      }),
    ).toThrowError('技能来源不存在或已删除');
  });

  it('启用↔停用可往返，同态放行，来源停用后技能数为统计值不变', () => {
    const harness = createHarness();
    const source = createSource(harness);
    createSkill(harness, source.sourceCode);
    expect(harness.api.toggleSkillSource(ACTOR, { sourceCode: source.sourceCode, action: '停用' })).toMatchObject({
      sourceStatus: '停用',
      skillCount: 1,
    });
    expect(harness.api.toggleSkillSource(ACTOR, { sourceCode: source.sourceCode, action: '停用' }).sourceStatus).toBe('停用');
    expect(harness.api.toggleSkillSource(ACTOR, { sourceCode: source.sourceCode, action: '启用' }).sourceStatus).toBe('启用');
  });

  it('列表按状态与关键词过滤并分页，技能数据实时统计', () => {
    const harness = createHarness();
    const first = createSource(harness, '项目技能目录');
    createSource(harness, '用户技能目录');
    createSkill(harness, first.sourceCode);
    harness.api.toggleSkillSource(ACTOR, { sourceCode: first.sourceCode, action: '停用' });
    const all = harness.api.listSkillSources(ACTOR);
    expect(all.total).toBe(2);
    expect(all.rows.map((row) => row.sourceName).sort()).toEqual(['用户技能目录', '项目技能目录'].sort());
    expect(harness.api.listSkillSources(ACTOR, { sourceStatus: '停用' }).rows.map((row) => row.skillCount)).toEqual([1]);
    expect(harness.api.listSkillSources(ACTOR, { keyword: '用户' }).total).toBe(1);
    expect(harness.api.listSkillSources(ACTOR, { keyword: '.DSH' }).total).toBe(2);
    expect(harness.api.listSkillSources(ACTOR, { page: 2, pageSize: 1 })).toMatchObject({
      page: 2,
      pageSize: 1,
      totalPages: 2,
      total: 2,
    });
  });

  it('分页参数非法给出中文提示', () => {
    const harness = createHarness();
    expect(() => harness.api.listSkillSources(ACTOR, { page: 0 })).toThrowError('页码必须是大于等于 1 的整数');
    expect(() => harness.api.listSkillSources(ACTOR, { pageSize: 0 })).toThrowError('每页条数必须是大于等于 1 的整数');
    expect(() => harness.api.listSkillSources(ACTOR, { pageSize: 101 })).toThrowError('每页条数不得超过 100');
  });

  it('无 ROLE-03 权限时读写均被拒绝', () => {
    const harness = createHarness();
    expect(() =>
      harness.api.saveSkillSource(NO_ROLE, { sourceName: '越权来源', sourceType: '项目目录', sourcePath: '.dsh/skills' }),
    ).toThrowError('缺少执行「登记/维护技能来源」所需的权限');
    expect(() => harness.api.listSkillSources(NO_ROLE)).toThrowError('缺少执行「登记/维护技能来源」所需的权限');
    try {
      harness.api.listSkillSources(NO_ROLE);
      throw new Error('应当抛出');
    } catch (error) {
      expect((error as { code: string }).code).toBe(ERROR_CODES.PERMISSION_DENIED);
    }
  });

  it('每次成功写事务都通知目录信号，失败不通知', () => {
    const harness = createHarness();
    expect(harness.catalog.revision).toBe(0);
    const source = createSource(harness);
    expect(harness.catalog.revision).toBe(1);
    harness.api.toggleSkillSource(ACTOR, { sourceCode: source.sourceCode, action: '停用' });
    expect(harness.catalog.revision).toBe(2);
    expect(() => createSource(harness)).toThrowError('技能来源名称已存在');
    expect(harness.catalog.revision).toBe(2);
  });
});