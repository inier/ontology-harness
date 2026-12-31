import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from '@ontology-harness/contracts';
import { createSkillListController } from '../src/controllers/skill-list.js';
import { createFakeSkillGateway, seedSkill, skillBinding, type FakeSkillGateway } from './fake-gateway.js';

const IMPORT_VALUES = {
  sourceCode: 'SKILLSRC-1',
  skillKey: 'report-helper',
  displayName: '报表助手',
  skillDescription: '按口径生成周报的技能',
  versionNo: '1.0.0',
  instructionContent: '# 报表助手\n\n按用户口径生成周报。',
};

function openImport(controller: ReturnType<typeof createSkillListController>, values: Readonly<Record<string, string>>): void {
  controller.invoke('actSkillImport');
  for (const [field, value] of Object.entries(values)) controller.setImportValue(field, value);
}

function seededController(fake: FakeSkillGateway) {
  const seeded = seedSkill(fake);
  const controller = createSkillListController(fake.gateway);
  controller.select(seeded.skill.skillCode);
  return { seeded, controller };
}

describe('S12 导入技能（FUNC-13）', () => {
  it('导入弹窗打开为空态，确认导入后新建技能并选中该行', () => {
    const fake = createFakeSkillGateway();
    fake.gateway.saveSkillSource({ sourceName: '项目技能目录', sourceType: '项目目录', sourcePath: '.dsh/skills' });
    const controller = createSkillListController(fake.gateway);
    expect(controller.invoke('actSkillImport').message).toBe('已打开导入技能对话框');
    expect(controller.state().importDialog).toEqual({ values: {} });
    openImport(controller, IMPORT_VALUES);
    const imported = controller.invoke('actSkillImportConfirm');
    expect(imported.ok).toBe(true);
    expect(imported.message).toBe('技能已导入：报表助手（新建技能，当前版本 1.0.0，状态 已登记）');
    expect(controller.state().importDialog).toBeUndefined();
    expect(controller.state().selectedSkillCode).toBe('SKILL-1');
    expect(controller.state().lastImport?.mode).toBe('新建技能');
    expect(controller.state().rows[0]).toMatchObject({ skillKey: 'report-helper', versionCount: 1 });
  });

  it('六个必填项逐项校验，缺项不落库', () => {
    const fake = createFakeSkillGateway();
    fake.gateway.saveSkillSource({ sourceName: '项目技能目录', sourceType: '项目目录', sourcePath: '.dsh/skills' });
    const controller = createSkillListController(fake.gateway);
    expect(controller.invoke('actSkillImportConfirm').message).toBe('请先打开导入技能对话框');
    const required: readonly (readonly [string, string])[] = [
      ['sourceCode', '请选择技能来源'],
      ['skillKey', '技能标识不能为空'],
      ['displayName', '显示名称不能为空'],
      ['versionNo', '版本号不能为空'],
      ['skillDescription', '技能描述不能为空'],
      ['instructionContent', '指令内容不能为空'],
    ];
    controller.invoke('actSkillImport');
    for (const [field, message] of required) {
      expect(controller.invoke('actSkillImportConfirm').message, field).toBe(message);
      controller.setImportValue(field, IMPORT_VALUES[field as keyof typeof IMPORT_VALUES]);
    }
    expect(controller.invoke('actSkillImportConfirm').ok).toBe(true);
    expect(fake.skills).toHaveLength(1);
  });

  it('技能标识违反 REF-10 长度与 DSH kebab-case 命名时透传 Host 提示', () => {
    const fake = createFakeSkillGateway();
    fake.gateway.saveSkillSource({ sourceName: '项目技能目录', sourceType: '项目目录', sourcePath: '.dsh/skills' });
    const controller = createSkillListController(fake.gateway);
    openImport(controller, { ...IMPORT_VALUES, skillKey: 'x' });
    expect(controller.invoke('actSkillImportConfirm')).toMatchObject({
      ok: false,
      code: ERROR_CODES.REF_10,
      message: '技能标识长度必须为 2～64 个字符',
    });
    openImport(controller, { ...IMPORT_VALUES, skillKey: 'Report_Helper' });
    expect(controller.invoke('actSkillImportConfirm')).toMatchObject({
      ok: false,
      code: ERROR_CODES.SKILL_NAME_INVALID,
    });
    expect(fake.skills).toHaveLength(0);
  });

  it('追加版本成功；版本号重复命中 INV-11', () => {
    const fake = createFakeSkillGateway();
    const { seeded, controller } = seededController(fake);
    openImport(controller, { ...IMPORT_VALUES, versionNo: '1.1.0' });
    const appended = controller.invoke('actSkillImportConfirm');
    expect(appended.message).toBe('技能已导入：报表助手（追加版本，当前版本 1.1.0，状态 已登记）');
    expect(controller.state().rows[0]).toMatchObject({ currentVersionNo: '1.1.0', versionCount: 2 });
    expect(fake.versions.filter((item) => item.isCurrentVersion)).toHaveLength(1);
    openImport(controller, { ...IMPORT_VALUES, versionNo: '1.1.0' });
    expect(controller.invoke('actSkillImportConfirm')).toMatchObject({
      ok: false,
      code: ERROR_CODES.INV_11,
      message: '同一技能下版本号不可重复',
    });
    expect(seeded.skill.skillCode).toBe('SKILL-1');
  });

  it('来源停用、跨来源追加与已下架技能追加版本都被前置拒绝', () => {
    const fake = createFakeSkillGateway();
    const { seeded, controller } = seededController(fake);
    fake.gateway.toggleSkillSource({ sourceCode: seeded.source.sourceCode, action: '停用' });
    openImport(controller, { ...IMPORT_VALUES, versionNo: '2.0.0' });
    expect(controller.invoke('actSkillImportConfirm').message).toBe('技能来源未启用，不允许导入技能');
    fake.gateway.toggleSkillSource({ sourceCode: seeded.source.sourceCode, action: '启用' });

    fake.gateway.saveSkillSource({ sourceName: '用户技能目录', sourceType: '用户目录', sourcePath: '~/.dsh/skills' });
    openImport(controller, { ...IMPORT_VALUES, sourceCode: 'SKILLSRC-2', versionNo: '2.0.0' });
    expect(controller.invoke('actSkillImportConfirm').message).toBe(
      '技能标识已登记在其他来源下，不允许在该来源追加版本',
    );

    fake.gateway.toggleSkill({ skillCode: seeded.skill.skillCode, action: '启用' });
    fake.gateway.removeSkill({ skillCode: seeded.skill.skillCode });
    openImport(controller, { ...IMPORT_VALUES, versionNo: '2.0.0' });
    expect(controller.invoke('actSkillImportConfirm').message).toBe('已下架的技能不允许追加版本');
  });
});

describe('S12 调用策略（FUNC-14）', () => {
  it('打开策略弹窗回填当前策略与版本数，保存后写入新策略', () => {
    const fake = createFakeSkillGateway();
    const { controller } = seededController(fake);
    const opened = controller.invoke('actSkillPolicy');
    expect(opened.message).toBe('已打开调用策略对话框：报表助手（当前 模型与用户均可调用，共 1 个版本）');
    expect(controller.state().policyDialog).toEqual({
      skillCode: 'SKILL-1',
      values: { invocationPolicy: '模型与用户均可调用' },
    });
    controller.setPolicyValue('invocationPolicy', '仅模型调用');
    const saved = controller.invoke('actSkillPolicySave');
    expect(saved.message).toBe('调用策略已保存：报表助手（仅模型调用）');
    expect(controller.state().policyDialog).toBeUndefined();
    expect(controller.state().rows[0]?.invocationPolicy).toBe('仅模型调用');
  });

  it('未打开弹窗、策略取值非法与已下架技能分别被拒绝', () => {
    const fake = createFakeSkillGateway();
    const { seeded, controller } = seededController(fake);
    expect(controller.invoke('actSkillPolicySave').message).toBe('请先打开调用策略对话框');
    controller.invoke('actSkillPolicy');
    controller.setPolicyValue('invocationPolicy', '随便调用');
    expect(controller.invoke('actSkillPolicySave').message).toBe('调用策略取值不在模型枚举范围内');
    controller.setPolicyValue('invocationPolicy', '');
    expect(controller.invoke('actSkillPolicySave').message).toBe('调用策略不能为空');
    controller.closeDialog();
    fake.gateway.toggleSkill({ skillCode: seeded.skill.skillCode, action: '启用' });
    fake.gateway.removeSkill({ skillCode: seeded.skill.skillCode });
    controller.refresh();
    controller.invoke('actSkillPolicy');
    controller.setPolicyValue('invocationPolicy', '仅用户调用');
    expect(controller.invoke('actSkillPolicySave').message).toBe('已下架的技能不允许配置调用策略');
  });
});

describe('S12 启用/停用（FUNC-15，停用触发 B-06）', () => {
  it('已登记→启用不带联动；已启用→停用回传 B-06 失效绑定与需重新发布应用', () => {
    const fake = createFakeSkillGateway({ invalidatedBindingCount: 3, markedAppCodes: ['APP-1', 'APP-2', 'APP-3'] });
    const { controller } = seededController(fake);
    const enabled = controller.invoke('actSkillToggle');
    expect(enabled.message).toBe('技能已启用：报表助手（已启用）');
    expect(controller.state().lastToggle).toMatchObject({ invalidatedBindingCount: 0, markedAppCodes: [] });
    const disabled = controller.invoke('actSkillToggle');
    expect(disabled.message).toBe(
      '技能已停用：报表助手（已停用），联动失效应用能力绑定 3 个、标记需重新发布应用 3 个',
    );
    expect(controller.state().lastToggle?.invalidatedBindingCount).toBe(3);
    expect(controller.state().rows[0]?.skillStatus).toBe('已停用');
  });

  it('列表状态过期时透传状态机前置提示，不擅自改写状态', () => {
    const fake = createFakeSkillGateway();
    const { seeded, controller } = seededController(fake);
    // 界面仍认为已登记，实际已被他处启用
    fake.gateway.toggleSkill({ skillCode: seeded.skill.skillCode, action: '启用' });
    expect(controller.invoke('actSkillToggle').message).toBe('仅已登记或已停用的技能可以启用');
    controller.refresh();
    // 界面仍认为已启用，实际已被他处停用
    fake.gateway.toggleSkill({ skillCode: seeded.skill.skillCode, action: '停用' });
    expect(controller.invoke('actSkillToggle').message).toBe('仅已启用的技能可以停用');
  });
});

describe('S12 下架与删除（FUNC-16 / FUNC-30，二次确认）', () => {
  it('下架首次只登记待确认态，二次同行同操作才提交', () => {
    const fake = createFakeSkillGateway();
    const { controller } = seededController(fake);
    const first = controller.invoke('actSkillRemove');
    expect(first.ok).toBe(true);
    expect(first.message).toContain('请再次点击「下架」确认（V9 FUNC-16 操作步骤3）');
    expect(controller.state().confirmActionId).toBe('actSkillRemove');
    expect(controller.state().confirmSkillCode).toBe('SKILL-1');
    expect(controller.state().skillConfirmMessage).toBe(first.message);
    expect(fake.calls).not.toContain('removeSkill');
    const second = controller.invoke('actSkillRemove');
    expect(second.message).toBe('技能已下架：报表助手（已下架）');
    expect(controller.state().confirmActionId).toBeUndefined();
    expect(controller.state().skillConfirmMessage).toBeUndefined();
    expect(controller.state().rows[0]?.skillStatus).toBe('已下架');
  });

  it('R-02 有效绑定阻断下架，确认态保留可重试；失效绑定不阻断', () => {
    const fake = createFakeSkillGateway();
    const { seeded, controller } = seededController(fake);
    fake.setBindings([skillBinding(seeded.skill.skillCode)]);
    controller.invoke('actSkillRemove');
    expect(controller.invoke('actSkillRemove')).toMatchObject({
      ok: false,
      code: ERROR_CODES.R02,
      message: '请先解除应用能力绑定或重新发布应用后再下架技能',
    });
    expect(fake.skills[0]?.skillStatus).toBe('已登记');
    fake.setBindings([skillBinding(seeded.skill.skillCode, { bindingStatus: '失效' })]);
    expect(controller.invoke('actSkillRemove').ok).toBe(true);
    expect(fake.skills[0]?.skillStatus).toBe('已下架');
  });

  it('已发布应用引用需重新发布同样阻断下架（R-02 第二条）', () => {
    const fake = createFakeSkillGateway();
    const { seeded, controller } = seededController(fake);
    fake.setBindings([
      skillBinding(seeded.skill.skillCode, { bindingStatus: '失效', refHealthStatus: '需重新发布' }),
    ]);
    controller.invoke('actSkillRemove');
    expect(controller.invoke('actSkillRemove').code).toBe(ERROR_CODES.R02);
  });

  it('切换选中行撤销待确认态，避免确认漂移到另一行', () => {
    const fake = createFakeSkillGateway();
    const { seeded, controller } = seededController(fake);
    fake.gateway.importSkill({
      sourceCode: seeded.source.sourceCode,
      skillKey: 'weekly-digest',
      displayName: '周报摘要',
      skillDescription: '汇总一周动态',
      versionNo: '1.0.0',
      instructionContent: '# 周报摘要',
    });
    controller.refresh();
    controller.invoke('actSkillRemove');
    expect(controller.state().confirmSkillCode).toBe('SKILL-1');
    controller.select('SKILL-2');
    expect(controller.state().confirmActionId).toBeUndefined();
    const other = controller.invoke('actSkillRemove');
    expect(other.message).toContain('「周报摘要」');
    expect(other.message).toContain('请再次点击「下架」确认');
    expect(fake.skills.every((item) => item.skillStatus === '已登记')).toBe(true);
  });

  it('删除仅允许已下架技能，二次确认后逻辑删除技能与全部版本', () => {
    const fake = createFakeSkillGateway();
    const { seeded, controller } = seededController(fake);
    controller.invoke('actSkillDelete');
    expect(controller.invoke('actSkillDelete').message).toBe('仅已下架的技能可以删除');
    controller.select(seeded.skill.skillCode);
    fake.gateway.importSkill({
      sourceCode: seeded.source.sourceCode,
      skillKey: seeded.skill.skillKey,
      displayName: '报表助手',
      skillDescription: '按口径生成周报的技能',
      versionNo: '1.1.0',
      instructionContent: '# 报表助手 v1.1',
    });
    fake.gateway.toggleSkill({ skillCode: seeded.skill.skillCode, action: '启用' });
    fake.gateway.removeSkill({ skillCode: seeded.skill.skillCode });
    controller.refresh();
    const first = controller.invoke('actSkillDelete');
    expect(first.message).toBe('删除将逻辑删除「报表助手」及其 2 个技能版本。请再次点击「删除」确认（V9 FUNC-30 操作步骤2）');
    const second = controller.invoke('actSkillDelete');
    expect(second.message).toBe('技能已删除：报表助手，同时删除技能版本 2 个');
    expect(controller.state().lastDelete?.deletedVersionCount).toBe(2);
    expect(controller.state().rows).toHaveLength(0);
    expect(fake.skills).toHaveLength(0);
    expect(fake.versions).toHaveLength(0);
  });

  it('下架与删除的待确认态互不串用', () => {
    const fake = createFakeSkillGateway();
    const { controller } = seededController(fake);
    controller.invoke('actSkillRemove');
    const deleteFirst = controller.invoke('actSkillDelete');
    expect(deleteFirst.message).toContain('请再次点击「删除」确认');
    expect(controller.state().confirmActionId).toBe('actSkillDelete');
    // 下架确认态已被删除覆盖，需重新确认
    expect(controller.invoke('actSkillRemove').message).toContain('请再次点击「下架」确认');
  });
});

describe('S12 通用门禁与本地操作', () => {
  it('未选行、跨页选行与未知行动点都转为可展示失败', () => {
    const fake = createFakeSkillGateway();
    seedSkill(fake);
    const controller = createSkillListController(fake.gateway);
    expect(controller.invoke('actSkillToggle').message).toBe('请先在列表中选择一行技能');
    controller.select('SKILL-404');
    expect(controller.invoke('actSkillPolicy').message).toBe('所选技能不在当前列表页，请先翻页或刷新');
    expect(controller.invoke('actSkillVoid')).toMatchObject({
      ok: false,
      code: ERROR_CODES.NOT_FOUND,
      message: '操作点不存在于当前界面',
    });
  });

  it('七个行动点各自按行为权限门禁，缺权限时提示行为名', () => {
    const fake = createFakeSkillGateway({ permissions: ['PERM-FUNC-13'] });
    const { controller } = seededController(fake);
    expect(controller.invoke('actSkillImport').ok).toBe(true);
    const denied: readonly (readonly [string, string])[] = [
      ['actSkillPolicy', '配置技能调用策略'],
      ['actSkillToggle', '启用/停用技能'],
      ['actSkillRemove', '下架技能'],
      ['actSkillDelete', '删除已下架技能'],
    ];
    for (const [actionId, behaviorName] of denied) {
      expect(controller.invoke(actionId), actionId).toMatchObject({
        ok: false,
        code: ERROR_CODES.PERMISSION_DENIED,
        message: `缺少执行「${behaviorName}」所需的权限`,
      });
    }
  });

  it('翻页、每页条数与关闭弹窗均为本地操作', () => {
    const fake = createFakeSkillGateway();
    const { seeded } = seededController(fake);
    fake.gateway.importSkill({
      sourceCode: seeded.source.sourceCode,
      skillKey: 'weekly-digest',
      displayName: '周报摘要',
      skillDescription: '汇总一周动态',
      versionNo: '1.0.0',
      instructionContent: '# 周报摘要',
    });
    const controller = createSkillListController(fake.gateway);
    controller.setPageSize(1);
    expect(controller.state()).toMatchObject({ page: 1, pageSize: 1, total: 2, totalPages: 2 });
    controller.gotoPage(2);
    expect(controller.state().rows.map((row) => row.skillKey)).toEqual(['weekly-digest']);
    controller.invoke('actSkillImport');
    controller.closeDialog();
    expect(controller.state().importDialog).toBeUndefined();
    expect(controller.state().policyDialog).toBeUndefined();
    expect(() => controller.setImportValue('skillKey', 'x')).toThrowError('请先打开导入技能对话框');
    expect(() => controller.setPolicyValue('invocationPolicy', '仅模型调用')).toThrowError('请先打开调用策略对话框');
  });
});