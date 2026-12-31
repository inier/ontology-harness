import { describe, expect, it } from 'vitest';
import {
  REP03_FULL_COLUMN_LABELS,
  REP03_FULL_RESULT_COLUMNS,
  REP03_PAGE_SIZE_OPTIONS,
  type Rep03FullRow,
} from '@ontology-harness/contracts';
import { SkillQueryService } from '../src/services/skill-query-service.js';
import {
  ACTOR,
  APP_ADMIN,
  NO_ROLE,
  StubSkillBindingQueryPort,
  binding,
  createHarness,
  createSkill,
  createSource,
  type Harness,
} from './helpers.js';

interface Fixture {
  harness: Harness;
  bindings: StubSkillBindingQueryPort;
  projectSourceCode: string;
  userSourceCode: string;
  reportCode: string;
  cleanerCode: string;
  draftCode: string;
}

function fixture(): Fixture {
  const bindings = new StubSkillBindingQueryPort();
  const harness = createHarness({ bindingQueryPort: bindings });
  const project = createSource(harness, '项目技能目录');
  const user = createSource(harness, '用户技能目录');
  const report = createSkill(harness, project.sourceCode, 'report-helper');
  const cleaner = createSkill(harness, user.sourceCode, 'data-cleaner', { displayName: '数据清洗' });
  const draft = createSkill(harness, project.sourceCode, 'draft-helper', { displayName: '草稿助手' });
  harness.api.toggleSkill(ACTOR, { skillCode: report.skillCode, action: '启用' });
  harness.api.toggleSkill(ACTOR, { skillCode: cleaner.skillCode, action: '启用' });
  harness.api.setSkillPolicy(ACTOR, { skillCode: cleaner.skillCode, invocationPolicy: '仅模型调用' });
  bindings.setBindings([
    binding(report.skillCode, { appCode: 'APP-1', appName: '周报应用' }),
    binding(report.skillCode, { appCode: 'APP-2', appName: '日报应用' }),
    binding(report.skillCode, { appCode: 'APP-2', appName: '日报应用' }),
    binding(cleaner.skillCode, { appCode: 'APP-1', appName: '周报应用', bindingStatus: '失效' }),
  ]);
  return {
    harness,
    bindings,
    projectSourceCode: project.sourceCode,
    userSourceCode: user.sourceCode,
    reportCode: report.skillCode,
    cleanerCode: cleaner.skillCode,
    draftCode: draft.skillCode,
  };
}

function query(h: Harness, input = {}) {
  return h.api.querySkillCatalog(ACTOR, input);
}

describe('Q-03 / REP-03 查询口径', () => {
  it('结果列、报表与行为编号、排序与 yaml 一致', () => {
    const { harness, reportCode, cleanerCode, draftCode } = fixture();
    const view = query(harness);
    expect(view.reportRef).toBe('REP-03');
    expect(view.behaviorRef).toBe('Q-03');
    expect(view.columns).toEqual(REP03_FULL_RESULT_COLUMNS);
    expect(view.columns).toHaveLength(11);
    expect(view.rows[0]?.skillCode).toBe(reportCode);
    expect(view.rows.slice(1).map((row) => row.skillCode)).toEqual([cleanerCode, draftCode].sort());
    expect(view.rows[0]?.validAppCount).toBe(2);
    // 中文应用名按 zh-Hans-CN 拼音升序（与 REP-02 的中文列排序一致）
    expect(view.rows[0]?.boundAppNames).toEqual(['日报应用', '周报应用']);
    expect(view.rows[1]?.invalidAppCount).toBe(1);
    expect(view.rows[1]?.validAppCount).toBe(0);
    expect(view.rows[2]?.sourceName).toBe('项目技能目录');
    expect(view.rows[2]?.enabledAt).toBeNull();
    expect(REP03_FULL_COLUMN_LABELS.boundAppNames).toBe('绑定应用');
  });

  it('同名应用去重计数（COUNT_DISTINCT appCode）', () => {
    const { harness, bindings, reportCode } = fixture();
    bindings.setBindings([
      binding(reportCode, { appCode: 'APP-1', appName: '周报应用' }),
      binding(reportCode, { appCode: 'APP-1', appName: '周报应用' }),
    ]);
    expect(query(harness).rows[0]).toMatchObject({ validAppCount: 1, boundAppNames: ['周报应用'] });
  });

  it('顶部汇总基于过滤后全量结果集，与分页无关', () => {
    const { harness } = fixture();
    expect(query(harness).summary).toEqual({ totalSkills: 3, enabledSkills: 2, boundSkills: 1 });
    expect(query(harness, { page: 1, pageSize: 1 })).toMatchObject({
      total: 3,
      totalPages: 3,
      summary: { totalSkills: 3, enabledSkills: 2, boundSkills: 1 },
    });
    expect(query(harness, { skillStatus: ['已启用'] }).summary).toEqual({
      totalSkills: 2,
      enabledSkills: 2,
      boundSkills: 1,
    });
    expect(REP03_PAGE_SIZE_OPTIONS).toEqual([20, 50, 100]);
  });

  it('C01 来源、C02 状态、C03 策略过滤', () => {
    const { harness, projectSourceCode, cleanerCode } = fixture();
    expect(query(harness, { sourceCode: projectSourceCode }).total).toBe(2);
    expect(query(harness, { skillStatus: ['已登记'] }).rows.map((row) => row.skillKey)).toEqual(['draft-helper']);
    expect(query(harness, { skillStatus: ['已启用', '已登记'] }).total).toBe(3);
    expect(query(harness, { invocationPolicy: ['仅模型调用'] }).rows.map((row) => row.skillCode)).toEqual([cleanerCode]);
    expect(query(harness, { invocationPolicy: [] }).total).toBe(3);
  });

  it('C04 关键词覆盖技能标识与显示名称（§5.2.3 增补）', () => {
    const { harness } = fixture();
    expect(query(harness, { keyword: 'REPORT' }).total).toBe(1);
    expect(query(harness, { keyword: '数据' }).total).toBe(1);
    expect(query(harness, { keyword: '  ' }).total).toBe(3);
    expect(query(harness, { keyword: '不存在' }).total).toBe(0);
  });

  it('C05 是否被有效绑定、C06 绑定应用过滤（§5.2.3 增补）', () => {
    const { harness, reportCode } = fixture();
    expect(query(harness, { hasValidBinding: true }).rows.map((row) => row.skillCode)).toEqual([reportCode]);
    expect(query(harness, { hasValidBinding: false }).total).toBe(2);
    expect(query(harness, { boundAppCode: 'APP-2' }).rows.map((row) => row.skillCode)).toEqual([reportCode]);
    expect(query(harness, { boundAppCode: 'APP-1' }).rows.map((row) => row.skillCode)).toEqual([reportCode]);
    expect(query(harness, { boundAppCode: 'APP-9' }).total).toBe(0);
    expect(query(harness, { hasValidBinding: false, boundAppCode: 'APP-1' }).total).toBe(0);
    expect(query(harness, { skillStatus: ['已启用'], hasValidBinding: true }).rows.map((row) => row.skillCode)).toEqual([
      reportCode,
    ]);
  });

  it('非法枚举参数给出中文提示并带报表编号', () => {
    const { harness } = fixture();
    expect(() => query(harness, { skillStatus: ['不存在' as never] })).toThrowError('技能状态不在允许范围内');
    expect(() => query(harness, { invocationPolicy: ['不存在' as never] })).toThrowError('调用策略不在允许范围内');
    try {
      query(harness, { pageSize: 101 });
      throw new Error('应当抛出');
    } catch (error) {
      expect((error as { details: Record<string, unknown> }).details).toMatchObject({ reportRef: 'REP-03' });
    }
  });

  it('缺省绑定端口时统计恒为 0、来源名称左连接落 null', () => {
    const plain = createHarness();
    const source = createSource(plain);
    createSkill(plain, source.sourceCode);
    const view = query(plain);
    expect(view.rows[0]).toMatchObject({ validAppCount: 0, invalidAppCount: 0, boundAppNames: [] });
    plain.store.sources.update({ ...plain.store.sources.list()[0]!, flag: 1 });
    expect(query(plain).rows[0]?.sourceName).toBeNull();
  });

  it('ROLE-04 Agent 应用管理员可查询，无角色被拒绝', () => {
    const { harness } = fixture();
    expect(harness.api.querySkillCatalog(APP_ADMIN).total).toBe(3);
    expect(() => harness.api.querySkillCatalog(NO_ROLE)).toThrowError('缺少执行「查询技能目录与绑定情况」所需的权限');
    expect(() => harness.api.exportSkillCatalog(NO_ROLE, { format: 'CSV' })).toThrowError(
      '缺少执行「查询技能目录与绑定情况」所需的权限',
    );
  });
});

describe('Q-03 / REP-03 导出', () => {
  it('CSV 导出全量结果集，表头为中文列标签，绑定应用以逗号连接', () => {
    const { harness } = fixture();
    const exported = harness.api.exportSkillCatalog(ACTOR, { format: 'CSV', page: 1, pageSize: 1 });
    expect(exported.format).toBe('CSV');
    expect(exported.fileName).toBe('REP-03-技能目录与绑定情况.csv');
    expect(exported.mimeType).toBe('text/csv;charset=utf-8');
    expect(exported.rowCount).toBe(3);
    const text = Buffer.from(exported.content).toString('utf8');
    for (const column of REP03_FULL_RESULT_COLUMNS) {
      expect(text).toContain(REP03_FULL_COLUMN_LABELS[column]);
    }
    expect(text).toContain('日报应用,周报应用');
    expect(text.trimEnd().split('\n')).toHaveLength(4);
  });

  it('XLSX 导出为真实 zip 字节，工作表名为报表中文名', () => {
    const { harness } = fixture();
    const exported = harness.api.exportSkillCatalog(ACTOR, { format: 'XLSX' });
    expect(exported.fileName).toBe('REP-03-技能目录与绑定情况.xlsx');
    expect(exported.mimeType).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(exported.content).toBeInstanceOf(Uint8Array);
    expect(Buffer.from(exported.content.slice(0, 2)).toString('utf8')).toBe('PK');
    expect(Buffer.from(exported.content).toString('latin1')).toContain('xl/workbook.xml');
    expect(exported.rowCount).toBe(3);
  });

  it('导出遵循过滤条件；非法格式被拒绝', () => {
    const { harness } = fixture();
    expect(harness.api.exportSkillCatalog(ACTOR, { format: 'CSV', hasValidBinding: true }).rowCount).toBe(1);
    expect(() => harness.api.exportSkillCatalog(ACTOR, { format: 'PDF' as never })).toThrowError(
      '导出格式仅支持 XLSX 与 CSV',
    );
  });

  it('空结果集导出仅表头', () => {
    const { harness } = fixture();
    const exported = harness.api.exportSkillCatalog(ACTOR, { format: 'CSV', keyword: '不存在' });
    expect(exported.rowCount).toBe(0);
    expect(Buffer.from(exported.content).toString('utf8').trimEnd().split('\n')).toHaveLength(1);
  });

  it('服务层可直接构造（缺省空绑定端口）', () => {
    const plain = createHarness();
    const source = createSource(plain);
    createSkill(plain, source.sourceCode);
    const service = new SkillQueryService(plain.store);
    const rows: Rep03FullRow[] = service.query().rows;
    expect(rows[0]?.validAppCount).toBe(0);
    expect(service.export({ format: 'CSV' }).rowCount).toBe(1);
  });
});