import { describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  SKILL_DISABLED,
  fromDshInvocationPolicy,
  type SkillDisabledEvent,
} from '@ontology-harness/contracts';
import { parseSkillDocument } from '../src/integrations/skill-document.js';
import {
  ACTOR,
  NO_ROLE,
  SKILL_BODY,
  StubSkillBindingPort,
  StubSkillBindingQueryPort,
  binding,
  createHarness,
  createSkill,
  createSource,
} from './helpers.js';

const FRONTMATTER_DOC = [
  '---',
  'name: report-helper',
  'description: 按口径生成周报的技能',
  'whenToUse: 需要生成周报时',
  'disable-model-invocation: true',
  '---',
  '',
  SKILL_BODY,
  '',
].join('\n');

describe('FUNC-13 导入/安装技能与版本', () => {
  it('新建技能为已登记、当前版本唯一、指令内容规范化为 DSH 技能文件', () => {
    const harness = createHarness();
    const source = createSource(harness);
    const result = harness.api.importSkill(ACTOR, {
      sourceCode: source.sourceCode,
      skillKey: 'report-helper',
      displayName: '报表助手',
      skillDescription: '按口径生成周报的技能',
      versionNo: '1.0.0',
      changeNote: '首次导入',
      instructionContent: SKILL_BODY,
    });
    expect(result.mode).toBe('新建技能');
    expect(result.skill).toMatchObject({
      skillKey: 'report-helper',
      skillStatus: '已登记',
      currentVersionNo: '1.0.0',
      invocationPolicy: '模型与用户均可调用',
      instructionPath: 'report-helper/SKILL.md',
      sourceName: '项目技能目录',
      versionCount: 1,
    });
    expect(result.version).toMatchObject({ versionNo: '1.0.0', isCurrentVersion: true, changeNote: '首次导入' });
    const parsed = parseSkillDocument(result.version.instructionContent);
    expect(parsed.name).toBe('report-helper');
    expect(parsed.description).toBe('按口径生成周报的技能');
    expect(parsed.body).toBe(SKILL_BODY);
    expect(harness.store.versions.list()).toHaveLength(1);
  });

  it('导入带 frontmatter 的技能文件时策略取自调用开关，whenToUse 保留', () => {
    const harness = createHarness();
    const source = createSource(harness);
    const result = harness.api.importSkill(ACTOR, {
      sourceCode: source.sourceCode,
      skillKey: 'report-helper',
      displayName: '报表助手',
      skillDescription: '按口径生成周报的技能',
      versionNo: '1.0.0',
      instructionContent: FRONTMATTER_DOC,
    });
    expect(result.skill.invocationPolicy).toBe('仅用户调用');
    expect(parseSkillDocument(result.version.instructionContent).whenToUse).toBe('需要生成周报时');
  });

  it('追加版本切换当前版本并保留历史版本（INV-11 / INV-12）', () => {
    const harness = createHarness();
    const source = createSource(harness);
    const first = createSkill(harness, source.sourceCode);
    const second = harness.api.importSkill(ACTOR, {
      sourceCode: source.sourceCode,
      skillKey: 'report-helper',
      displayName: '报表助手',
      skillDescription: '按口径生成周报的技能',
      versionNo: '2.0.0',
      instructionContent: '# 第二版正文',
    });
    expect(second.mode).toBe('追加版本');
    expect(second.skill).toMatchObject({ skillCode: first.skillCode, currentVersionNo: '2.0.0', versionCount: 2 });
    const versions = harness.store.versions.list();
    expect(versions.filter((item) => item.isCurrentVersion)).toHaveLength(1);
    expect(versions.find((item) => item.versionNo === '1.0.0')?.isCurrentVersion).toBe(false);
    expect(harness.api.getSkillDetail(ACTOR, { skillCode: first.skillCode }).versions.map((v) => v.versionNo)).toEqual([
      '1.0.0',
      '2.0.0',
    ]);
  });

  it('重复版本号抛 INV-11 且整体回滚', () => {
    const harness = createHarness();
    const source = createSource(harness);
    createSkill(harness, source.sourceCode);
    expect(() => createSkill(harness, source.sourceCode)).toThrowError('同一技能下版本号不可重复');
    expect(harness.store.versions.list()).toHaveLength(1);
    expect(harness.catalog.revision).toBe(2);
  });

  it('来源停用、已下架技能、跨来源追加均被前置条件拒绝', () => {
    const harness = createHarness();
    const source = createSource(harness);
    const skill = createSkill(harness, source.sourceCode);
    harness.api.toggleSkillSource(ACTOR, { sourceCode: source.sourceCode, action: '停用' });
    expect(() => createSkill(harness, source.sourceCode, 'another-skill')).toThrowError('技能来源未启用，不允许导入技能');
    harness.api.toggleSkillSource(ACTOR, { sourceCode: source.sourceCode, action: '启用' });

    const other = createSource(harness, '用户技能目录');
    expect(() => createSkill(harness, other.sourceCode, 'report-helper')).toThrowError(
      '技能标识已登记在其他来源下，不允许在该来源追加版本',
    );

    harness.api.removeSkill(ACTOR, { skillCode: skill.skillCode });
    expect(() => createSkill(harness, source.sourceCode, 'report-helper')).toThrowError('已下架的技能不允许追加版本');
  });

  it('技能标识/描述/指令路径与 frontmatter 一致性校验', () => {
    const harness = createHarness();
    const source = createSource(harness);
    const base = {
      sourceCode: source.sourceCode,
      displayName: '报表助手',
      skillDescription: '按口径生成周报的技能',
      versionNo: '1.0.0',
      instructionContent: SKILL_BODY,
    };
    expect(() => harness.api.importSkill(ACTOR, { ...base, skillKey: 'Report_Helper' })).toThrowError(
      '技能标识必须是小写字母、数字与连字符组成的 kebab-case 名称',
    );
    expect(() => harness.api.importSkill(ACTOR, { ...base, skillKey: 'a' })).toThrowError(
      '技能标识长度必须为 2～64 个字符',
    );
    expect(() =>
      harness.api.importSkill(ACTOR, { ...base, skillKey: 'report-helper', skillDescription: 'a'.repeat(501) }),
    ).toThrowError('技能描述长度不得超过 500 个字符');
    expect(() =>
      harness.api.importSkill(ACTOR, { ...base, skillKey: 'report-helper', instructionPath: 'report-helper.txt' }),
    ).toThrowError('指令文件路径必须符合 DSH 技能格式（<技能标识>/SKILL.md 或 <技能标识>.md）');
    expect(() =>
      harness.api.importSkill(ACTOR, {
        ...base,
        skillKey: 'report-helper',
        instructionContent: FRONTMATTER_DOC.replace('name: report-helper', 'name: other-helper'),
      }),
    ).toThrowError('技能文件 frontmatter 的 name 与技能标识不一致');
    expect(() =>
      harness.api.importSkill(ACTOR, {
        ...base,
        skillKey: 'report-helper',
        instructionContent: FRONTMATTER_DOC.replace('description: 按口径生成周报的技能', 'description: 别的描述'),
      }),
    ).toThrowError('技能文件 frontmatter 的 description 与技能描述不一致');
    expect(() =>
      harness.api.importSkill(ACTOR, { ...base, skillKey: 'report-helper', instructionContent: '   ' }),
    ).toThrowError('技能指令内容不能为空');
    expect(harness.store.skills.list()).toEqual([]);
  });

  it('单文件形态指令路径被接受', () => {
    const harness = createHarness();
    const source = createSource(harness);
    const result = harness.api.importSkill(ACTOR, {
      sourceCode: source.sourceCode,
      skillKey: 'report-helper',
      displayName: '报表助手',
      skillDescription: '描述',
      versionNo: '1.0.0',
      instructionContent: SKILL_BODY,
      instructionPath: 'report-helper.md',
    });
    expect(result.skill.instructionPath).toBe('report-helper.md');
  });

  it('无权限导入被拒绝', () => {
    const harness = createHarness();
    const source = createSource(harness);
    expect(() =>
      harness.api.importSkill(NO_ROLE, {
        sourceCode: source.sourceCode,
        skillKey: 'report-helper',
        displayName: '报表助手',
        skillDescription: '描述',
        versionNo: '1.0.0',
        instructionContent: SKILL_BODY,
      }),
    ).toThrowError('缺少执行「导入/安装技能」所需的权限');
  });
});

describe('FUNC-14 配置技能调用策略', () => {
  it('四种策略均可设置，当前版本 frontmatter 同步规范化', () => {
    const harness = createHarness();
    const source = createSource(harness);
    const skill = createSkill(harness, source.sourceCode);
    for (const policy of ['仅模型调用', '仅用户调用', '均不可调用', '模型与用户均可调用'] as const) {
      const updated = harness.api.setSkillPolicy(ACTOR, { skillCode: skill.skillCode, invocationPolicy: policy });
      expect(updated.invocationPolicy).toBe(policy);
      const current = harness.store.versions.list().find((item) => item.isCurrentVersion);
      expect(fromDshInvocationPolicy(parseSkillDocument(current?.instructionContent ?? '').invocation)).toBe(policy);
      expect(parseSkillDocument(current?.instructionContent ?? '').body).toBe(SKILL_BODY);
    }
  });

  it('已下架技能不允许配置策略，不存在的技能抛 NOT_FOUND', () => {
    const harness = createHarness();
    const source = createSource(harness);
    const skill = createSkill(harness, source.sourceCode);
    harness.api.removeSkill(ACTOR, { skillCode: skill.skillCode });
    expect(() =>
      harness.api.setSkillPolicy(ACTOR, { skillCode: skill.skillCode, invocationPolicy: '仅模型调用' }),
    ).toThrowError('已下架的技能不允许配置调用策略');
    expect(() =>
      harness.api.setSkillPolicy(ACTOR, { skillCode: 'SKILL-missing', invocationPolicy: '仅模型调用' }),
    ).toThrowError('技能不存在或已删除');
  });
});

describe('FUNC-15 启用/停用与 LJ-08 联动 B-06', () => {
  it('启用置已启用并记录启用时间，不触发 B-06', () => {
    const harness = createHarness();
    const source = createSource(harness);
    const skill = createSkill(harness, source.sourceCode);
    const enabled = harness.api.toggleSkill(ACTOR, { skillCode: skill.skillCode, action: '启用' });
    expect(enabled).toMatchObject({
      skillStatus: '已启用',
      enabledAt: ACTOR.now,
      invalidatedBindingCount: 0,
      markedAppCodes: [],
    });
    expect(harness.events.events).toEqual([]);
  });

  it('停用无条件触发 B-06：事件字段与写侧端口计数逐条核对', () => {
    const port = new StubSkillBindingPort();
    const harness = createHarness({ bindingPort: port });
    const source = createSource(harness);
    const skill = createSkill(harness, source.sourceCode);
    harness.api.toggleSkill(ACTOR, { skillCode: skill.skillCode, action: '启用' });
    const disabled = harness.api.toggleSkill(ACTOR, { skillCode: skill.skillCode, action: '停用' });
    expect(disabled).toMatchObject({
      skillStatus: '已停用',
      invalidatedBindingCount: 2,
      markedAppCodes: ['APP-1', 'APP-2'],
    });
    expect(port.commands).toHaveLength(1);
    expect(port.commands[0]).toMatchObject({
      behaviorRef: 'B-06',
      triggeredBy: 'FUNC-15',
      linkageRef: 'LJ-08',
      skillCode: skill.skillCode,
      skillKey: 'report-helper',
      skillStatus: '已停用',
      occurredAt: ACTOR.now,
    });
  });

  it('默认端口只发 SKILL_DISABLED 事件并返回零计数', () => {
    const harness = createHarness();
    const source = createSource(harness);
    const skill = createSkill(harness, source.sourceCode);
    harness.api.toggleSkill(ACTOR, { skillCode: skill.skillCode, action: '启用' });
    const disabled = harness.api.toggleSkill(ACTOR, { skillCode: skill.skillCode, action: '停用' });
    expect(disabled.invalidatedBindingCount).toBe(0);
    expect(harness.events.events).toHaveLength(1);
    const event = harness.events.events[0] as SkillDisabledEvent;
    expect(event).toMatchObject({ eventName: SKILL_DISABLED, behaviorRef: 'B-06', linkageRef: 'LJ-08' });
  });

  it('B-06 抛错时停用整体回滚，目录信号不推进', () => {
    const port = new StubSkillBindingPort();
    port.failWith = new Error('D4 联动失败');
    const harness = createHarness({ bindingPort: port });
    const source = createSource(harness);
    const skill = createSkill(harness, source.sourceCode);
    harness.api.toggleSkill(ACTOR, { skillCode: skill.skillCode, action: '启用' });
    const revision = harness.catalog.revision;
    expect(() => harness.api.toggleSkill(ACTOR, { skillCode: skill.skillCode, action: '停用' })).toThrowError('D4 联动失败');
    expect(harness.store.skills.list()[0]?.skillStatus).toBe('已启用');
    expect(harness.catalog.revision).toBe(revision);
  });

  it('前置条件：已启用不可再启用，非已启用不可停用，已下架不可启用', () => {
    const harness = createHarness();
    const source = createSource(harness);
    const skill = createSkill(harness, source.sourceCode);
    expect(() => harness.api.toggleSkill(ACTOR, { skillCode: skill.skillCode, action: '停用' })).toThrowError(
      '仅已启用的技能可以停用',
    );
    harness.api.toggleSkill(ACTOR, { skillCode: skill.skillCode, action: '启用' });
    expect(() => harness.api.toggleSkill(ACTOR, { skillCode: skill.skillCode, action: '启用' })).toThrowError(
      '仅已登记或已停用的技能可以启用',
    );
    harness.api.removeSkill(ACTOR, { skillCode: skill.skillCode });
    expect(() => harness.api.toggleSkill(ACTOR, { skillCode: skill.skillCode, action: '启用' })).toThrowError(
      '仅已登记或已停用的技能可以启用',
    );
  });

  it('停用后再启用可往返，启用时间刷新', () => {
    const harness = createHarness();
    const source = createSource(harness);
    const skill = createSkill(harness, source.sourceCode);
    harness.api.toggleSkill(ACTOR, { skillCode: skill.skillCode, action: '启用' });
    harness.api.toggleSkill(ACTOR, { skillCode: skill.skillCode, action: '停用' });
    const again = harness.api.toggleSkill(
      { ...ACTOR, now: '2026-12-31T12:00:00.000Z' },
      { skillCode: skill.skillCode, action: '启用' },
    );
    expect(again).toMatchObject({ skillStatus: '已启用', enabledAt: '2026-12-31T12:00:00.000Z' });
  });
});

describe('FUNC-16 下架（R-02）与 FUNC-30 删除', () => {
  it('R-02 不通过时拒绝下架并保持原状态', () => {
    const bindings = new StubSkillBindingQueryPort();
    const harness = createHarness({ bindingQueryPort: bindings });
    const source = createSource(harness);
    const skill = createSkill(harness, source.sourceCode);
    bindings.setBindings([binding(skill.skillCode)]);
    expect(() => harness.api.removeSkill(ACTOR, { skillCode: skill.skillCode })).toThrowError(
      '请先解除应用能力绑定或重新发布应用后再下架技能',
    );
    expect(harness.store.skills.list()[0]?.skillStatus).toBe('已登记');
    bindings.setBindings([binding(skill.skillCode, { bindingStatus: '失效', refHealthStatus: '正常' })]);
    expect(harness.api.removeSkill(ACTOR, { skillCode: skill.skillCode }).skillStatus).toBe('已下架');
  });

  it('已启用与已停用技能均可下架，重复下架被拒绝', () => {
    const harness = createHarness();
    const source = createSource(harness);
    const skill = createSkill(harness, source.sourceCode);
    harness.api.toggleSkill(ACTOR, { skillCode: skill.skillCode, action: '启用' });
    harness.api.toggleSkill(ACTOR, { skillCode: skill.skillCode, action: '停用' });
    expect(harness.api.removeSkill(ACTOR, { skillCode: skill.skillCode }).skillStatus).toBe('已下架');
    expect(() => harness.api.removeSkill(ACTOR, { skillCode: skill.skillCode })).toThrowError('已下架的技能不允许重复下架');
  });

  it('删除已下架技能级联逻辑删除全部版本', () => {
    const harness = createHarness();
    const source = createSource(harness);
    const skill = createSkill(harness, source.sourceCode);
    harness.api.importSkill(ACTOR, {
      sourceCode: source.sourceCode,
      skillKey: 'report-helper',
      displayName: '报表助手',
      skillDescription: '按口径生成周报的技能',
      versionNo: '2.0.0',
      instructionContent: SKILL_BODY,
    });
    expect(() => harness.api.deleteSkill(ACTOR, { skillCode: skill.skillCode })).toThrowError('仅已下架的技能可以删除');
    harness.api.removeSkill(ACTOR, { skillCode: skill.skillCode });
    expect(harness.api.deleteSkill(ACTOR, { skillCode: skill.skillCode })).toEqual({
      skillCode: skill.skillCode,
      deletedVersionCount: 2,
    });
    expect(harness.store.skills.list()).toEqual([]);
    expect(harness.store.versions.list()).toEqual([]);
    expect(harness.store.versions.listAll().every((item) => item.flag === 1)).toBe(true);
    expect(harness.api.listSkills(ACTOR).total).toBe(0);
    expect(() => harness.api.getSkillDetail(ACTOR, { skillCode: skill.skillCode })).toThrowError('技能不存在或已删除');
  });

  it('删除后技能标识可重新登记（唯一性只看未删除记录）', () => {
    const harness = createHarness();
    const source = createSource(harness);
    const skill = createSkill(harness, source.sourceCode);
    harness.api.removeSkill(ACTOR, { skillCode: skill.skillCode });
    harness.api.deleteSkill(ACTOR, { skillCode: skill.skillCode });
    const again = createSkill(harness, source.sourceCode);
    expect(again.skillCode).not.toBe(skill.skillCode);
    expect(again.skillStatus).toBe('已登记');
  });

  it('下架/删除权限缺失时被拒绝', () => {
    const harness = createHarness();
    const source = createSource(harness);
    const skill = createSkill(harness, source.sourceCode);
    expect(() => harness.api.removeSkill(NO_ROLE, { skillCode: skill.skillCode })).toThrowError(
      '缺少执行「下架技能」所需的权限',
    );
    expect(() => harness.api.deleteSkill(NO_ROLE, { skillCode: skill.skillCode })).toThrowError(
      '缺少执行「删除已下架技能」所需的权限',
    );
    try {
      harness.api.removeSkill(NO_ROLE, { skillCode: skill.skillCode });
      throw new Error('应当抛出');
    } catch (error) {
      expect((error as { code: string }).code).toBe(ERROR_CODES.PERMISSION_DENIED);
    }
  });
});

describe('技能列表与详情读口径', () => {
  it('按来源、状态与关键词过滤并分页', () => {
    const harness = createHarness();
    const first = createSource(harness, '项目技能目录');
    const second = createSource(harness, '用户技能目录');
    const a = createSkill(harness, first.sourceCode, 'report-helper');
    createSkill(harness, second.sourceCode, 'data-cleaner', { displayName: '数据清洗' });
    harness.api.toggleSkill(ACTOR, { skillCode: a.skillCode, action: '启用' });
    expect(harness.api.listSkills(ACTOR).total).toBe(2);
    expect(harness.api.listSkills(ACTOR, { sourceCode: first.sourceCode }).total).toBe(1);
    expect(harness.api.listSkills(ACTOR, { skillStatus: ['已启用'] }).rows.map((row) => row.skillKey)).toEqual([
      'report-helper',
    ]);
    expect(harness.api.listSkills(ACTOR, { skillStatus: [] }).total).toBe(2);
    expect(harness.api.listSkills(ACTOR, { keyword: 'REPORT' }).total).toBe(1);
    expect(harness.api.listSkills(ACTOR, { keyword: '数据' }).total).toBe(1);
    expect(harness.api.listSkills(ACTOR, { page: 1, pageSize: 1 })).toMatchObject({ totalPages: 2, total: 2 });
    const detail = harness.api.getSkillDetail(ACTOR, { skillCode: a.skillCode });
    expect(detail).toMatchObject({ versionCount: 1, sourceName: '项目技能目录', skillStatus: '已启用' });
    expect(detail.versions[0]?.instructionContent).toContain('name: "report-helper"');
  });

  it('无权限读取列表与详情被拒绝', () => {
    const harness = createHarness();
    expect(() => harness.api.listSkills(NO_ROLE)).toThrowError('缺少执行「导入/安装技能」所需的权限');
    expect(() => harness.api.getSkillDetail(NO_ROLE, { skillCode: 'SKILL-1' })).toThrowError(
      '缺少执行「导入/安装技能」所需的权限',
    );
  });
});