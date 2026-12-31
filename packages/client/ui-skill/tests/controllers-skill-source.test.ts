import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from '@ontology-harness/contracts';
import { createSkillSourceListController } from '../src/controllers/skill-source-list.js';
import { createFakeSkillGateway, seedSkill } from './fake-gateway.js';

function fillDialog(
  controller: ReturnType<typeof createSkillSourceListController>,
  values: Readonly<Record<string, string>>,
): void {
  for (const [field, value] of Object.entries(values)) controller.setDialogValue(field, value);
}

const NEW_SOURCE = {
  sourceName: '项目技能目录',
  sourceType: '项目目录',
  sourcePath: '.dsh/skills',
  sourceStatus: '启用',
};

describe('S11 技能来源控制器（FUNC-12 四个行动点）', () => {
  it('构造即拉取列表，新增打开对话框且来源状态默认启用', () => {
    const fake = createFakeSkillGateway();
    const controller = createSkillSourceListController(fake.gateway);
    expect(fake.calls).toContain('listSkillSources');
    expect(controller.state().rows).toHaveLength(0);
    expect(controller.state().pageSize).toBe(20);
    const opened = controller.invoke('actSourceAdd');
    expect(opened.ok).toBe(true);
    expect(controller.state().dialog).toEqual({ mode: 'add', values: { sourceStatus: '启用' } });
  });

  it('保存新增来源：成功后关闭对话框、刷新列表并选中该行', () => {
    const fake = createFakeSkillGateway();
    const controller = createSkillSourceListController(fake.gateway);
    controller.invoke('actSourceAdd');
    fillDialog(controller, NEW_SOURCE);
    const saved = controller.invoke('actSourceSave');
    expect(saved.ok).toBe(true);
    expect(saved.message).toBe('技能来源已保存：项目技能目录（启用）');
    expect(controller.state().dialog).toBeUndefined();
    expect(controller.state().selectedSourceCode).toBe('SKILLSRC-1');
    expect(controller.state().rows.map((row) => row.sourceCode)).toEqual(['SKILLSRC-1']);
    // 状态未变化时不额外触发启停（状态机唯一入口）
    expect(fake.calls.filter((method) => method === 'toggleSkillSource')).toHaveLength(0);
  });

  it('必填项缺失与非法枚举分别给出中文前置提示，不落库', () => {
    const fake = createFakeSkillGateway();
    const controller = createSkillSourceListController(fake.gateway);
    expect(controller.invoke('actSourceSave')).toMatchObject({
      ok: false,
      code: ERROR_CODES.REQUIRED_FIELD_MISSING,
      message: '请先打开新增或编辑技能来源对话框',
    });
    controller.invoke('actSourceAdd');
    expect(controller.invoke('actSourceSave').message).toBe('来源名称不能为空');
    controller.setDialogValue('sourceName', '项目技能目录');
    expect(controller.invoke('actSourceSave').message).toBe('来源类型不能为空');
    controller.setDialogValue('sourceType', '网盘');
    expect(controller.invoke('actSourceSave').message).toBe('来源类型取值不在模型枚举范围内');
    controller.setDialogValue('sourceType', '项目目录');
    expect(controller.invoke('actSourceSave').message).toBe('来源路径不能为空');
    controller.setDialogValue('sourcePath', '.dsh/skills');
    controller.setDialogValue('sourceStatus', '');
    expect(controller.invoke('actSourceSave').message).toBe('来源状态不能为空');
    expect(fake.sources).toHaveLength(0);
  });

  it('编辑回填现有值；状态确有变化时补一次启停，不静默丢弃必填输入', () => {
    const fake = createFakeSkillGateway();
    const controller = createSkillSourceListController(fake.gateway);
    controller.invoke('actSourceAdd');
    fillDialog(controller, { ...NEW_SOURCE, remark: '仓库内置技能' });
    controller.invoke('actSourceSave');
    controller.select('SKILLSRC-1');
    const edited = controller.invoke('actSourceEdit');
    expect(edited.message).toBe('已打开编辑技能来源对话框：项目技能目录');
    expect(controller.state().dialog).toEqual({
      mode: 'edit',
      values: {
        sourceCode: 'SKILLSRC-1',
        sourceName: '项目技能目录',
        sourceType: '项目目录',
        sourcePath: '.dsh/skills',
        sourceStatus: '启用',
        remark: '仓库内置技能',
      },
    });
    controller.setDialogValue('sourcePath', '.dsh/agents/skills');
    controller.setDialogValue('sourceStatus', '停用');
    const saved = controller.invoke('actSourceSave');
    expect(saved.ok).toBe(true);
    expect(saved.message).toBe('技能来源已保存：项目技能目录（停用）');
    expect(fake.calls).toContain('toggleSkillSource');
    expect(fake.sources[0]).toMatchObject({ sourcePath: '.dsh/agents/skills', sourceStatus: '停用' });
  });

  it('同名来源重复登记透传 Host 的重复码与中文提示', () => {
    const fake = createFakeSkillGateway();
    const controller = createSkillSourceListController(fake.gateway);
    controller.invoke('actSourceAdd');
    fillDialog(controller, NEW_SOURCE);
    controller.invoke('actSourceSave');
    controller.invoke('actSourceAdd');
    fillDialog(controller, { ...NEW_SOURCE, sourcePath: 'skills' });
    expect(controller.invoke('actSourceSave')).toMatchObject({
      ok: false,
      code: ERROR_CODES.DUPLICATE_CODE,
      message: '技能来源名称已存在',
    });
    expect(fake.sources).toHaveLength(1);
  });

  it('行内启停按当前状态取反，提示已登记技能不随之变更（FUNC-12 不级联）', () => {
    const fake = createFakeSkillGateway();
    const seeded = seedSkill(fake);
    const controller = createSkillSourceListController(fake.gateway);
    controller.select(seeded.source.sourceCode);
    const disabled = controller.invoke('actSourceToggle');
    expect(disabled.ok).toBe(true);
    expect(disabled.message).toBe('技能来源已停用：项目技能目录（停用），已登记技能不随之变更');
    expect(controller.state().lastToggle?.sourceStatus).toBe('停用');
    expect(fake.skills[0]?.skillStatus).toBe('已登记');
    const enabled = controller.invoke('actSourceToggle');
    expect(enabled.message).toContain('技能来源已启用：项目技能目录（启用）');
  });

  it('未选行与跨页选行分别给出界面前置提示', () => {
    const fake = createFakeSkillGateway();
    const controller = createSkillSourceListController(fake.gateway);
    expect(controller.invoke('actSourceToggle').message).toBe('请先在列表中选择一行技能来源');
    expect(controller.invoke('actSourceEdit').code).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
    controller.select('SKILLSRC-404');
    expect(controller.invoke('actSourceToggle')).toMatchObject({
      ok: false,
      message: '所选技能来源不在当前列表页，请先翻页或刷新',
    });
  });

  it('列表按来源编码排序并带技能数，翻页与每页条数是本地操作', () => {
    const fake = createFakeSkillGateway();
    seedSkill(fake);
    fake.gateway.saveSkillSource({ sourceName: '用户技能目录', sourceType: '用户目录', sourcePath: '~/.dsh/skills' });
    const controller = createSkillSourceListController(fake.gateway);
    expect(controller.state().rows.map((row) => [row.sourceCode, row.skillCount])).toEqual([
      ['SKILLSRC-1', 1],
      ['SKILLSRC-2', 0],
    ]);
    controller.setPageSize(1);
    expect(controller.state()).toMatchObject({ page: 1, pageSize: 1, total: 2, totalPages: 2 });
    controller.gotoPage(2);
    expect(controller.state().rows.map((row) => row.sourceCode)).toEqual(['SKILLSRC-2']);
  });

  it('无权限时四个行动点全部拒绝，提示与 Host 守卫同文案', () => {
    const fake = createFakeSkillGateway({ roles: [] });
    const controller = createSkillSourceListController(fake.gateway);
    for (const actionId of ['actSourceAdd', 'actSourceEdit', 'actSourceSave', 'actSourceToggle']) {
      expect(controller.invoke(actionId), actionId).toMatchObject({
        ok: false,
        code: ERROR_CODES.PERMISSION_DENIED,
        message: '缺少执行「登记/维护技能来源」所需的权限',
      });
    }
  });

  it('未知行动点与网关异常都转为可展示失败', () => {
    const fake = createFakeSkillGateway();
    const controller = createSkillSourceListController(fake.gateway);
    expect(controller.invoke('actSourceDelete')).toMatchObject({
      ok: false,
      code: ERROR_CODES.NOT_FOUND,
      message: '操作点不存在于当前界面',
    });
    fake.failOn('listSkillSources', new Error('网关不可用'));
    controller.invoke('actSourceAdd');
    fillDialog(controller, NEW_SOURCE);
    expect(controller.invoke('actSourceSave')).toMatchObject({
      ok: false,
      code: ERROR_CODES.PRECONDITION_FAILED,
      message: '网关不可用',
    });
  });

  it('取消对话框只清本地态，不触发任何网关写操作', () => {
    const fake = createFakeSkillGateway();
    const controller = createSkillSourceListController(fake.gateway);
    controller.invoke('actSourceAdd');
    controller.setDialogValue('sourceName', '临时目录');
    controller.closeDialog();
    expect(controller.state().dialog).toBeUndefined();
    expect(fake.calls.some((method) => method === 'saveSkillSource')).toBe(false);
    expect(() => controller.setDialogValue('sourceName', '再填一次')).toThrowError('请先打开新增或编辑技能来源对话框');
  });
});