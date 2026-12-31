import { describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  REP03_BEHAVIOR_REF,
  REP03_FULL_RESULT_COLUMNS,
  REP03_ID,
} from '@ontology-harness/contracts';
import { createSkillQueryController } from '../src/controllers/skill-query.js';
import { createFakeSkillGateway, skillBinding, type FakeSkillGateway } from './fake-gateway.js';

/** 三技能 + 有效/失效绑定夹具：有效绑定应用数 2/1/0，用于核对 REP-03 排序与汇总 */
function seedCatalog(fake: FakeSkillGateway) {
  const source = fake.gateway.saveSkillSource({
    sourceName: '项目技能目录',
    sourceType: '项目目录',
    sourcePath: '.dsh/skills',
  });
  const importOf = (skillKey: string) =>
    fake.gateway.importSkill({
      sourceCode: source.sourceCode,
      skillKey,
      displayName: `${skillKey} 显示名`,
      skillDescription: `${skillKey} 描述`,
      versionNo: '1.0.0',
      instructionContent: `# ${skillKey}`,
    });
  const first = importOf('report-helper').skill;
  const second = importOf('weekly-digest').skill;
  const third = importOf('monthly-report').skill;
  fake.setBindings([
    skillBinding(first.skillCode),
    skillBinding(first.skillCode, { appCode: 'APP-2', appName: '月报应用' }),
    skillBinding(first.skillCode, { appCode: 'APP-3', appName: '归档应用', bindingStatus: '失效' }),
    skillBinding(second.skillCode),
  ]);
  fake.gateway.toggleSkill({ skillCode: first.skillCode, action: '启用' });
  fake.gateway.setSkillPolicy({ skillCode: first.skillCode, invocationPolicy: '仅模型调用' });
  return { source, first, second, third };
}

describe('S13 技能绑定查询（Q-03 / REP-03）', () => {
  it('初始态不自动查询，列集合与导出格式取 REP-03 默认口径', () => {
    const fake = createFakeSkillGateway();
    const controller = createSkillQueryController(fake.gateway);
    expect(fake.calls).not.toContain('querySkillCatalog');
    expect(controller.state()).toMatchObject({
      conditions: {},
      columns: REP03_FULL_RESULT_COLUMNS,
      rows: [],
      total: 0,
      page: 1,
      pageSize: 20,
      summary: { totalSkills: 0, enabledSkills: 0, boundSkills: 0 },
      exportFormat: 'XLSX',
    });
  });

  it('查询回传 REP-03 报表编号、11 列、排序与三项汇总', () => {
    const fake = createFakeSkillGateway();
    const seeded = seedCatalog(fake);
    const controller = createSkillQueryController(fake.gateway);
    const result = controller.invoke('actSkillQuery');
    expect(result.ok).toBe(true);
    expect(result.message).toBe('查询完成：共 3 条，第 1/1 页；技能总数 3、已启用 1、被有效绑定 2');
    const state = controller.state();
    expect(state.rows.map((row) => [row.skillKey, row.validAppCount, row.invalidAppCount])).toEqual([
      ['report-helper', 2, 1],
      ['weekly-digest', 1, 0],
      ['monthly-report', 0, 0],
    ]);
    expect(state.rows[0]?.boundAppNames).toEqual(['周报应用', '月报应用']);
    expect(state.rows[0]?.sourceName).toBe('项目技能目录');
    expect(state.columns).toEqual(REP03_FULL_RESULT_COLUMNS);
    expect(state.summary).toEqual({ totalSkills: 3, enabledSkills: 1, boundSkills: 2 });
    expect(result.data).toMatchObject({ reportRef: REP03_ID, behaviorRef: REP03_BEHAVIOR_REF });
    expect(seeded.third.skillStatus).toBe('已登记');
  });

  it('六个查询条件逐项生效：来源/状态/策略/是否有效绑定/绑定应用/关键词', () => {
    const fake = createFakeSkillGateway();
    const seeded = seedCatalog(fake);
    const controller = createSkillQueryController(fake.gateway);

    controller.setCondition('sourceCode', seeded.source.sourceCode);
    expect(controller.invoke('actSkillQuery').message).toContain('共 3 条');
    controller.setCondition('sourceCode', 'SKILLSRC-404');
    expect(controller.invoke('actSkillQuery').message).toContain('共 0 条');
    controller.setCondition('sourceCode', undefined);

    controller.setCondition('skillStatus', ['已启用']);
    expect(controller.state().conditions.skillStatus).toEqual(['已启用']);
    expect(controller.invoke('actSkillQuery').message).toContain('共 1 条');
    controller.setCondition('skillStatus', ['已登记', '已启用']);
    expect(controller.invoke('actSkillQuery').message).toContain('共 3 条');
    controller.setCondition('skillStatus', undefined);

    controller.setCondition('invocationPolicy', '仅模型调用');
    expect(controller.state().conditions.invocationPolicy).toEqual(['仅模型调用']);
    expect(controller.invoke('actSkillQuery').message).toContain('共 1 条');
    controller.setCondition('invocationPolicy', undefined);

    controller.setCondition('hasValidBinding', '是');
    expect(controller.state().conditions.hasValidBinding).toBe(true);
    expect(controller.invoke('actSkillQuery').message).toContain('共 2 条');
    controller.setCondition('hasValidBinding', '否');
    expect(controller.state().conditions.hasValidBinding).toBe(false);
    expect(controller.invoke('actSkillQuery').message).toContain('共 1 条');
    controller.setCondition('hasValidBinding', '');
    expect(controller.state().conditions.hasValidBinding).toBeUndefined();

    controller.setCondition('boundAppCode', 'APP-2');
    expect(controller.invoke('actSkillQuery').message).toContain('共 1 条');
    controller.setCondition('boundAppCode', undefined);

    controller.setCondition('keyword', '  WEEKLY  ');
    expect(controller.state().conditions.keyword).toBe('WEEKLY');
    const hit = controller.invoke('actSkillQuery');
    expect(hit.message).toContain('共 1 条');
    expect(controller.state().rows[0]?.skillKey).toBe('weekly-digest');
  });

  it('非法枚举与非法是/否取值在界面层拒绝，不透给 Host', () => {
    const fake = createFakeSkillGateway();
    const controller = createSkillQueryController(fake.gateway);
    expect(() => controller.setCondition('skillStatus', ['作废'])).toThrowError('技能状态取值不在模型枚举范围内');
    expect(() => controller.setCondition('invocationPolicy', '随便调用')).toThrowError('调用策略取值不在模型枚举范围内');
    expect(() => controller.setCondition('hasValidBinding', '有')).toThrowError('是否被有效绑定取值不在模型枚举范围内');
    expect(controller.state().conditions).toEqual({});
    controller.setCondition('hasValidBinding', true);
    expect(controller.state().conditions.hasValidBinding).toBe(true);
  });

  it('翻页与每页条数按当前条件重新取数，汇总仍为筛选后全量', () => {
    const fake = createFakeSkillGateway();
    seedCatalog(fake);
    const controller = createSkillQueryController(fake.gateway);
    controller.invoke('actSkillQuery');
    controller.setPageSize(2);
    expect(controller.state()).toMatchObject({ page: 1, pageSize: 2, total: 3, totalPages: 2 });
    expect(controller.state().summary.totalSkills).toBe(3);
    controller.gotoPage(2);
    expect(controller.state().rows.map((row) => row.skillKey)).toEqual(['monthly-report']);
    expect(controller.state().page).toBe(2);
  });

  it('导出默认 XLSX，可切换 CSV，文件名与 MIME 取自 REP-03', () => {
    const fake = createFakeSkillGateway();
    seedCatalog(fake);
    const controller = createSkillQueryController(fake.gateway);
    const xlsx = controller.invoke('actSkillQueryExport');
    expect(xlsx.message).toBe('已导出 3 行（XLSX）：REP-03-技能目录与绑定情况.xlsx');
    expect(controller.state().lastExport).toMatchObject({
      format: 'XLSX',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      rowCount: 3,
    });
    controller.setExportFormat('CSV');
    const csv = controller.invoke('actSkillQueryExport');
    expect(csv.message).toBe('已导出 3 行（CSV）：REP-03-技能目录与绑定情况.csv');
    const exported = controller.state().lastExport;
    expect(exported?.mimeType).toBe('text/csv;charset=utf-8');
    expect(new TextDecoder().decode(exported?.content)).toContain('report-helper');
  });

  it('导出沿用当前筛选条件，行动点入参可临时覆盖格式', () => {
    const fake = createFakeSkillGateway();
    seedCatalog(fake);
    const controller = createSkillQueryController(fake.gateway);
    controller.setCondition('hasValidBinding', '是');
    const exported = controller.invoke('actSkillQueryExport', { format: 'CSV' });
    expect(exported.message).toBe('已导出 2 行（CSV）：REP-03-技能目录与绑定情况.csv');
    expect(controller.state().exportFormat).toBe('XLSX');
    expect(controller.invoke('actSkillQueryExport', { format: 'PDF' })).toMatchObject({
      ok: false,
      code: ERROR_CODES.REQUIRED_FIELD_MISSING,
      message: '导出格式仅支持 XLSX 与 CSV',
    });
    expect(() => controller.setExportFormat('PDF')).toThrowError('导出格式仅支持 XLSX 与 CSV');
  });

  it('无权限时查询与导出都拒绝，提示与 Host 守卫同文案', () => {
    const fake = createFakeSkillGateway({ roles: ['ROLE-04'] });
    const controller = createSkillQueryController(fake.gateway);
    expect(controller.invoke('actSkillQuery').ok).toBe(true);
    const denied = createSkillQueryController(createFakeSkillGateway({ roles: [] }).gateway);
    for (const actionId of ['actSkillQuery', 'actSkillQueryExport']) {
      expect(denied.invoke(actionId), actionId).toMatchObject({
        ok: false,
        code: ERROR_CODES.PERMISSION_DENIED,
        message: '缺少执行「查询技能目录与绑定情况」所需的权限',
      });
    }
  });

  it('未知行动点与网关异常都转为可展示失败', () => {
    const fake = createFakeSkillGateway();
    const controller = createSkillQueryController(fake.gateway);
    expect(controller.invoke('actSkillQueryVoid')).toMatchObject({
      ok: false,
      code: ERROR_CODES.NOT_FOUND,
      message: '操作点不存在于当前界面',
    });
    fake.failOn('querySkillCatalog', new Error('取数服务不可用'));
    expect(controller.invoke('actSkillQuery')).toMatchObject({
      ok: false,
      code: ERROR_CODES.PRECONDITION_FAILED,
      message: '取数服务不可用',
    });
  });
});