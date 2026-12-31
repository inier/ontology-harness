import { describe, expect, it } from 'vitest';
import { ERROR_CODES, REP03_FULL_RESULT_COLUMNS } from '@ontology-harness/contracts';
import { createSkillClientGateway } from '../src/api/client-gateway.js';
import { ACTOR, APP_ADMIN, NO_ROLE, SKILL_BODY, StubSkillBindingQueryPort, binding, createHarness } from './helpers.js';

/** 捕获 DomainError 的 code 与中文提示；调用成功即失败，避免静默通过的断言 */
function failureOf(action: () => unknown): { code: string; message: string } {
  try {
    action();
  } catch (error) {
    return { code: String((error as { code?: unknown }).code ?? error), message: (error as Error).message };
  }
  throw new Error('预期抛出 DomainError，但调用成功');
}

function gatewayWithBindings() {
  const bindings = new StubSkillBindingQueryPort();
  const harness = createHarness({ bindingQueryPort: bindings });
  return { harness, bindings, gateway: createSkillClientGateway(harness.api, ACTOR) };
}

describe('Client → Host 网关适配器', () => {
  it('actor 视图透出角色与已授予权限', () => {
    const harness = createHarness();
    const gateway = createSkillClientGateway(harness.api, ACTOR);
    expect(gateway.actor.actorId).toBe('skill-admin');
    expect(gateway.actor.roles).toEqual(['ROLE-03']);
    expect(gateway.actor.permissions).toContain('PERM-FUNC-13');
    expect(gateway.actor.permissions).toContain('PERM-Q-03');
    expect(createSkillClientGateway(harness.api, APP_ADMIN).actor.permissions).toEqual(['PERM-Q-03']);
    expect(createSkillClientGateway(harness.api, NO_ROLE).actor.permissions).toEqual([]);
  });

  it('S11 来源命令端到端：登记→维护→停用→列表', () => {
    const { gateway } = gatewayWithBindings();
    const source = gateway.saveSkillSource({
      sourceName: '项目技能目录',
      sourceType: '项目目录',
      sourcePath: '.dsh/skills',
    });
    expect(source.sourceStatus).toBe('启用');
    expect(
      gateway.saveSkillSource({
        sourceCode: source.sourceCode,
        sourceName: '项目技能目录',
        sourceType: '项目目录',
        sourcePath: '.dsh/skills',
        remark: '随仓库分发',
      }).remark,
    ).toBe('随仓库分发');
    expect(gateway.toggleSkillSource({ sourceCode: source.sourceCode, action: '停用' }).sourceStatus).toBe('停用');
    expect(gateway.listSkillSources().total).toBe(1);
    expect(gateway.listSkillSources({ sourceStatus: '启用' }).total).toBe(0);
    expect(gateway.listSkillSources({ keyword: '.dsh' }).total).toBe(1);
  });

  it('S12 技能命令端到端：导入→追加版本→策略→启用→详情→停用→下架→删除', () => {
    const { gateway, bindings } = gatewayWithBindings();
    const source = gateway.saveSkillSource({
      sourceName: '项目技能目录',
      sourceType: '项目目录',
      sourcePath: '.dsh/skills',
    });
    const imported = gateway.importSkill({
      sourceCode: source.sourceCode,
      skillKey: 'report-helper',
      displayName: '报表助手',
      skillDescription: '按口径生成周报的技能',
      versionNo: '1.0.0',
      instructionContent: SKILL_BODY,
    });
    expect(imported.mode).toBe('新建技能');
    const skillCode = imported.skill.skillCode;
    const appended = gateway.importSkill({
      sourceCode: source.sourceCode,
      skillKey: 'report-helper',
      displayName: '报表助手',
      skillDescription: '按口径生成周报的技能',
      versionNo: '1.1.0',
      changeNote: '补充口径',
      instructionContent: SKILL_BODY,
    });
    expect(appended.mode).toBe('追加版本');
    expect(appended.skill.currentVersionNo).toBe('1.1.0');
    expect(gateway.setSkillPolicy({ skillCode, invocationPolicy: '仅模型调用' }).invocationPolicy).toBe('仅模型调用');
    expect(gateway.toggleSkill({ skillCode, action: '启用' }).skillStatus).toBe('已启用');
    const detail = gateway.getSkillDetail({ skillCode });
    expect(detail.versions).toHaveLength(2);
    expect(detail.versions.filter((version) => version.isCurrentVersion)).toHaveLength(1);
    expect(gateway.listSkills({ keyword: '报表' }).total).toBe(1);
    expect(gateway.listSkills({ skillStatus: ['已登记'] }).total).toBe(0);

    bindings.setBindings([binding(skillCode)]);
    expect(failureOf(() => gateway.removeSkill({ skillCode })).message).toBe(
      '请先解除应用能力绑定或重新发布应用后再下架技能',
    );
    expect(gateway.toggleSkill({ skillCode, action: '停用' }).skillStatus).toBe('已停用');
    bindings.setBindings([]);
    expect(gateway.removeSkill({ skillCode }).skillStatus).toBe('已下架');
    expect(gateway.deleteSkill({ skillCode }).deletedVersionCount).toBe(2);
    expect(gateway.listSkills().total).toBe(0);
  });

  it('S13 查询与导出命令透传全部条件，导出仍为字节流', () => {
    const { gateway, bindings } = gatewayWithBindings();
    const source = gateway.saveSkillSource({
      sourceName: '项目技能目录',
      sourceType: '项目目录',
      sourcePath: '.dsh/skills',
    });
    const skill = gateway.importSkill({
      sourceCode: source.sourceCode,
      skillKey: 'report-helper',
      displayName: '报表助手',
      skillDescription: '描述',
      versionNo: '1.0.0',
      instructionContent: SKILL_BODY,
    }).skill;
    gateway.toggleSkill({ skillCode: skill.skillCode, action: '启用' });
    bindings.setBindings([binding(skill.skillCode)]);
    const view = gateway.querySkillCatalog();
    expect(view.columns).toEqual(REP03_FULL_RESULT_COLUMNS);
    expect(view.summary).toEqual({ totalSkills: 1, enabledSkills: 1, boundSkills: 1 });
    expect(gateway.querySkillCatalog({ hasValidBinding: true, boundAppCode: 'APP-1' }).total).toBe(1);
    expect(gateway.querySkillCatalog({ invocationPolicy: ['仅模型调用'] }).total).toBe(0);
    expect(gateway.querySkillCatalog({ sourceCode: source.sourceCode, keyword: 'report' }).total).toBe(1);
    expect(gateway.querySkillCatalog({ page: 1, pageSize: 1 }).pageSize).toBe(1);
    const exported = gateway.exportSkillCatalog({ format: 'XLSX', hasValidBinding: true });
    // 网关是同进程签名，字节流不转数组；只有工具 execute 出口才做 lossless 规范化
    expect(exported.content).toBeInstanceOf(Uint8Array);
    expect(exported.rowCount).toBe(1);
    expect(gateway.exportSkillCatalog({ format: 'CSV' }).fileName).toBe('REP-03-技能目录与绑定情况.csv');
  });

  it('无角色时读写均被拒绝，中文提示原样透传界面', () => {
    const harness = createHarness();
    const gateway = createSkillClientGateway(harness.api, NO_ROLE);
    expect(failureOf(() => gateway.listSkillSources())).toEqual({
      code: ERROR_CODES.PERMISSION_DENIED,
      message: '缺少执行「登记/维护技能来源」所需的权限',
    });
    expect(failureOf(() => gateway.querySkillCatalog()).message).toBe('缺少执行「查询技能目录与绑定情况」所需的权限');
    expect(failureOf(() => gateway.deleteSkill({ skillCode: 'SKILL-1' })).message).toBe(
      '缺少执行「删除已下架技能」所需的权限',
    );
    const appAdmin = createSkillClientGateway(harness.api, APP_ADMIN);
    expect(appAdmin.querySkillCatalog().total).toBe(0);
    expect(failureOf(() => appAdmin.toggleSkill({ skillCode: 'SKILL-1', action: '启用' })).code).toBe(
      ERROR_CODES.PERMISSION_DENIED,
    );
  });

  it('前置与规则失败经网关透传，不吞异常', () => {
    const { gateway } = gatewayWithBindings();
    expect(failureOf(() => gateway.getSkillDetail({ skillCode: 'SKILL-missing' })).code).toBe(ERROR_CODES.NOT_FOUND);
    const source = gateway.saveSkillSource({
      sourceName: '项目技能目录',
      sourceType: '项目目录',
      sourcePath: '.dsh/skills',
    });
    expect(
      failureOf(() =>
        gateway.importSkill({
          sourceCode: source.sourceCode,
          skillKey: 'Bad_Name',
          displayName: '非法标识',
          skillDescription: '描述',
          versionNo: '1.0.0',
          instructionContent: SKILL_BODY,
        }),
      ).code,
    ).toBe(ERROR_CODES.SKILL_NAME_INVALID);
  });
});