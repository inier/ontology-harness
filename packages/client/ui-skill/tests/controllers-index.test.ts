import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from '@ontology-harness/contracts';
import { createSkillUiController } from '../src/controllers/index.js';
import { SKILL_SCREENS } from '../src/client.js';
import { createFakeSkillGateway, seedSkill, skillBinding } from './fake-gateway.js';

describe('三屏统一入口 createSkillUiController', () => {
  it('暴露三个屏幕控制器与规格，screenOf 按编号定位', () => {
    const fake = createFakeSkillGateway();
    const ui = createSkillUiController(fake.gateway);
    expect(ui.screens.map((screen) => screen.screenId)).toEqual(SKILL_SCREENS.map((screen) => screen.screenId));
    expect(ui.screenOf('frmSkillSourceList')).toBe(ui.skillSourceList.screen);
    expect(ui.screenOf('frmSkillList')).toBe(ui.skillList.screen);
    expect(ui.screenOf('frmSkillQuery')).toBe(ui.skillQuery.screen);
    expect(() => ui.screenOf('frmKbList')).toThrowError('界面不存在于技能管理域');
  });

  it('invoke 按屏幕分派到对应控制器', () => {
    const fake = createFakeSkillGateway();
    const ui = createSkillUiController(fake.gateway);
    expect(ui.invoke('frmSkillSourceList', 'actSourceAdd').ok).toBe(true);
    expect(ui.skillSourceList.state().dialog?.mode).toBe('add');
    expect(ui.invoke('frmSkillList', 'actSkillImport').ok).toBe(true);
    expect(ui.skillList.state().importDialog).toBeDefined();
    expect(ui.invoke('frmSkillQuery', 'actSkillQuery').ok).toBe(true);
  });

  it('未知屏幕与未知行动点都转为可展示失败而不抛出', () => {
    const fake = createFakeSkillGateway();
    const ui = createSkillUiController(fake.gateway);
    expect(ui.invoke('frmKbList', 'actSourceAdd')).toMatchObject({
      ok: false,
      code: ERROR_CODES.NOT_FOUND,
      message: '界面不存在于技能管理域',
    });
    expect(ui.invoke('frmSkillList', 'actNotExist').code).toBe(ERROR_CODES.NOT_FOUND);
  });

  it('跨屏链路：建来源→导入→策略→启用→查询→导出', () => {
    const fake = createFakeSkillGateway();
    const ui = createSkillUiController(fake.gateway);

    ui.invoke('frmSkillSourceList', 'actSourceAdd');
    ui.skillSourceList.setDialogValue('sourceName', '项目技能目录');
    ui.skillSourceList.setDialogValue('sourceType', '项目目录');
    ui.skillSourceList.setDialogValue('sourcePath', '.dsh/skills');
    ui.skillSourceList.setDialogValue('sourceStatus', '启用');
    expect(ui.invoke('frmSkillSourceList', 'actSourceSave').message).toContain('技能来源已保存：项目技能目录（启用）');

    ui.invoke('frmSkillList', 'actSkillImport');
    for (const [field, value] of Object.entries({
      sourceCode: 'SKILLSRC-1',
      skillKey: 'report-helper',
      displayName: '报表助手',
      skillDescription: '按口径生成周报的技能',
      versionNo: '1.0.0',
      instructionContent: '# 报表助手',
    })) {
      ui.skillList.setImportValue(field, value);
    }
    expect(ui.invoke('frmSkillList', 'actSkillImportConfirm').message).toContain('技能已导入：报表助手（新建技能');

    expect(ui.invoke('frmSkillList', 'actSkillPolicy').message).toContain('已打开调用策略对话框');
    ui.skillList.setPolicyValue('invocationPolicy', '仅模型调用');
    expect(ui.invoke('frmSkillList', 'actSkillPolicySave').message).toBe('调用策略已保存：报表助手（仅模型调用）');
    expect(ui.invoke('frmSkillList', 'actSkillToggle').message).toBe('技能已启用：报表助手（已启用）');

    ui.skillQuery.setCondition('skillStatus', ['已启用']);
    expect(ui.invoke('frmSkillQuery', 'actSkillQuery').message).toBe(
      '查询完成：共 1 条，第 1/1 页；技能总数 1、已启用 1、被有效绑定 0',
    );
    expect(ui.invoke('frmSkillQuery', 'actSkillQueryExport').message).toContain('已导出 1 行（XLSX）');
    expect(fake.calls).toContain('exportSkillCatalog');
  });

  it('跨屏终止链路：停用触发 B-06 → R-02 阻断下架 → 解绑后下架 → 删除（FUNC-15/16/30）', () => {
    const fake = createFakeSkillGateway();
    const seeded = seedSkill(fake);
    fake.setBindings([skillBinding(seeded.skill.skillCode)]);
    const ui = createSkillUiController(fake.gateway);
    ui.skillList.select(seeded.skill.skillCode);

    expect(ui.invoke('frmSkillList', 'actSkillToggle').message).toBe('技能已启用：报表助手（已启用）');
    expect(ui.invoke('frmSkillList', 'actSkillToggle').message).toContain('联动失效应用能力绑定 2 个');

    ui.invoke('frmSkillList', 'actSkillRemove');
    expect(ui.invoke('frmSkillList', 'actSkillRemove')).toMatchObject({
      ok: false,
      code: ERROR_CODES.R02,
      message: '请先解除应用能力绑定或重新发布应用后再下架技能',
    });

    fake.setBindings([skillBinding(seeded.skill.skillCode, { bindingStatus: '失效' })]);
    expect(ui.invoke('frmSkillList', 'actSkillRemove').message).toBe('技能已下架：报表助手（已下架）');

    expect(ui.invoke('frmSkillList', 'actSkillDelete').message).toContain('请再次点击「删除」确认');
    expect(ui.invoke('frmSkillList', 'actSkillDelete').message).toBe('技能已删除：报表助手，同时删除技能版本 1 个');
    expect(ui.skillList.state().rows).toHaveLength(0);
    expect(ui.invoke('frmSkillQuery', 'actSkillQuery').message).toContain('共 0 条');
    expect(fake.calls).toContain('removeSkill');
    expect(fake.calls).toContain('deleteSkill');
  });

  it('来源停用后导入被拒，界面提示直接来自 Host 前置', () => {
    const fake = createFakeSkillGateway();
    const ui = createSkillUiController(fake.gateway);
    ui.invoke('frmSkillSourceList', 'actSourceAdd');
    ui.skillSourceList.setDialogValue('sourceName', '项目技能目录');
    ui.skillSourceList.setDialogValue('sourceType', '项目目录');
    ui.skillSourceList.setDialogValue('sourcePath', '.dsh/skills');
    ui.skillSourceList.setDialogValue('sourceStatus', '启用');
    ui.invoke('frmSkillSourceList', 'actSourceSave');
    ui.skillSourceList.select('SKILLSRC-1');
    expect(ui.invoke('frmSkillSourceList', 'actSourceToggle').message).toContain('技能来源已停用');

    ui.invoke('frmSkillList', 'actSkillImport');
    for (const [field, value] of Object.entries({
      sourceCode: 'SKILLSRC-1',
      skillKey: 'report-helper',
      displayName: '报表助手',
      skillDescription: '按口径生成周报的技能',
      versionNo: '1.0.0',
      instructionContent: '# 报表助手',
    })) {
      ui.skillList.setImportValue(field, value);
    }
    expect(ui.invoke('frmSkillList', 'actSkillImportConfirm')).toMatchObject({
      ok: false,
      code: ERROR_CODES.PRECONDITION_FAILED,
      message: '技能来源未启用，不允许导入技能',
    });
  });
});