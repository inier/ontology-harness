import { describe, expect, it } from 'vitest';
import {
  DomainError,
  ERROR_CODES,
  REP05_BEHAVIOR_REF,
  REP05_COLUMN_LABELS,
  REP05_ID,
  REP05_RESULT_COLUMNS,
  createBaseRecord,
  markDeleted,
} from '@ontology-harness/contracts';
import type { PluginActivationRecord } from '../src/models/plugin-activation.js';
import { escapeXml } from '../src/services/export/xlsx-writer.js';
import { ACTOR, createHarness, installSkillSuite, seedActivation } from './helpers.js';
import { readZipParts, sheetRows, sheetXml } from './zip-reader.js';

function expectDomainError(work: () => unknown, code: string, messageContains: string): void {
  try {
    work();
    throw new Error(`应抛出 DomainError(${code})`);
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).code).toBe(code);
    expect((error as DomainError).message).toContain(messageContains);
  }
}

function decodeCsv(content: Uint8Array): string {
  return Buffer.from(content).toString('utf8');
}

describe('Q-05 / REP-05 查询口径', () => {
  it('默认查询：14 列、预聚合计数、排序、顶部三指标与分页元数据', () => {
    const harness = createHarness();
    const result = harness.api.queryPluginStatus(ACTOR);
    expect(result.reportRef).toBe(REP05_ID);
    expect(result.behaviorRef).toBe(REP05_BEHAVIOR_REF);
    expect(result.columns).toEqual(REP05_RESULT_COLUMNS);
    expect(result.columns).toHaveLength(14);
    expect(result.columns.map((column) => REP05_COLUMN_LABELS[column])).toEqual([
      '组合包名称',
      '组合包版本',
      '安装状态',
      '启用状态',
      '插件总数',
      '兼容插件数',
      '不兼容插件数',
      '插件名称',
      '插件版本',
      '插件说明',
      '兼容状态',
      '插件项启用状态',
      '配置来源',
      '最后修改时间',
    ]);
    expect(result.total).toBe(7);
    expect(result.page).toBe(1);
    expect(result.pageSize).toBe(20);
    expect(result.totalPages).toBe(1);
    expect(result.rows.map((row) => `${row.bundleName}/${row.pluginName}`)).toEqual([
      'harness-core/core-audit',
      'harness-core/core-graph',
      'knowledge-suite/kb-indexer',
      'knowledge-suite/kb-legacy',
      'legacy-bridge/legacy-bridge-plugin',
      'skill-suite/skill-lint',
      'skill-suite/skill-runner',
    ]);
    expect(result.summary).toEqual({ totalBundles: 4, installedBundles: 3, incompatiblePlugins: 2 });
    expect(result.rows[1]).toEqual({
      bundleName: 'harness-core',
      bundleVersion: '1.0.0',
      installStatus: '已安装',
      enableStatus: '已启用',
      pluginCount: 2,
      compatibleCount: 2,
      incompatibleCount: 0,
      pluginName: 'core-graph',
      pluginVersion: '1.0.0',
      pluginDescription: '图谱投影',
      compatStatus: '兼容',
      pluginEnabledStatus: '未配置',
      configSource: '默认组合包',
      lastModifiedTime: null,
    });
    // 预聚合按组合包去重：同组合包明细行共享同一组计数，不随 JOIN 放大
    expect(result.rows[0]).toMatchObject({
      pluginName: 'core-audit',
      pluginDescription: null,
      pluginCount: 2,
      compatibleCount: 2,
      incompatibleCount: 0,
    });
    expect(result.rows[4]).toMatchObject({
      bundleName: 'legacy-bridge',
      bundleVersion: '0.5.0',
      installStatus: '已安装',
      enableStatus: '已启用',
      pluginCount: 1,
      compatibleCount: 0,
      incompatibleCount: 1,
      pluginName: 'legacy-bridge-plugin',
      compatStatus: '不兼容',
    });
    expect(result.rows[5]).toMatchObject({
      bundleName: 'skill-suite',
      installStatus: '未安装',
      enableStatus: '未启用',
      pluginCount: 2,
      compatibleCount: 1,
      incompatibleCount: 1,
      pluginName: 'skill-lint',
      compatStatus: '不兼容',
    });
    expect(result.rows[3]).toMatchObject({ pluginName: 'kb-legacy', compatStatus: '未知', incompatibleCount: 0 });
  });

  it('分页：默认每页 20，允许 1~100，page 越界返回空行但 total 保持', () => {
    const harness = createHarness();
    const api = harness.api;
    const page2 = api.queryPluginStatus(ACTOR, { page: 2, pageSize: 3 });
    expect(page2.total).toBe(7);
    expect(page2.totalPages).toBe(3);
    expect(page2.rows.map((row) => row.pluginName)).toEqual(['kb-legacy', 'legacy-bridge-plugin', 'skill-lint']);
    const overflow = api.queryPluginStatus(ACTOR, { page: 9, pageSize: 3 });
    expect(overflow.rows).toEqual([]);
    expect(overflow.total).toBe(7);
    expect(api.queryPluginStatus(ACTOR, { pageSize: 100 }).pageSize).toBe(100);
    expectDomainError(
      () => api.queryPluginStatus(ACTOR, { page: 0 }),
      ERROR_CODES.INVALID_QUERY_PARAM,
      '页码必须是大于等于 1 的整数',
    );
    expectDomainError(
      () => api.queryPluginStatus(ACTOR, { pageSize: 0 }),
      ERROR_CODES.INVALID_QUERY_PARAM,
      '每页条数必须是大于等于 1 的整数',
    );
    expectDomainError(
      () => api.queryPluginStatus(ACTOR, { pageSize: 101 }),
      ERROR_CODES.INVALID_QUERY_PARAM,
      '每页条数不得超过 100',
    );
    let pageError: unknown;
    try {
      api.queryPluginStatus(ACTOR, { page: -1 });
    } catch (error) {
      pageError = error;
    }
    expect(pageError).toBeInstanceOf(DomainError);
    expect((pageError as DomainError).details).toMatchObject({ reportRef: 'REP-05', attribute: 'page', value: -1 });
  });

  it('C01~C06 过滤：AND 组合、空多选/空关键词 skipWhenParameterEmpty、关键词 LIKE 去空白不区分大小写', () => {
    const harness = createHarness();
    const api = harness.api;
    expect(api.queryPluginStatus(ACTOR, { installStatus: ['已安装'] }).rows.map((row) => row.pluginName)).toEqual([
      'core-audit',
      'core-graph',
      'kb-indexer',
      'kb-legacy',
      'legacy-bridge-plugin',
    ]);
    expect(api.queryPluginStatus(ACTOR, { bundleEnableStatus: ['未启用'] }).rows.map((row) => row.pluginName)).toEqual([
      'skill-lint',
      'skill-runner',
    ]);
    expect(api.queryPluginStatus(ACTOR, { compatStatus: ['不兼容'] }).rows.map((row) => row.pluginName)).toEqual([
      'legacy-bridge-plugin',
      'skill-lint',
    ]);
    expect(api.queryPluginStatus(ACTOR, { compatStatus: ['兼容', '未知'] }).total).toBe(5);
    expect(api.queryPluginStatus(ACTOR, { pluginEnabledStatus: ['未配置'] }).total).toBe(7);
    expect(api.queryPluginStatus(ACTOR, { pluginEnabledStatus: ['启用'] }).total).toBe(0);
    expect(api.queryPluginStatus(ACTOR, { installStatus: [] }).total).toBe(7);
    expect(api.queryPluginStatus(ACTOR, { bundleKeyword: '  ' }).total).toBe(7);
    expect(api.queryPluginStatus(ACTOR, { pluginKeyword: '' }).total).toBe(7);
    expect(api.queryPluginStatus(ACTOR, { bundleKeyword: ' SKILL ' }).rows.map((row) => row.pluginName)).toEqual([
      'skill-lint',
      'skill-runner',
    ]);
    expect(api.queryPluginStatus(ACTOR, { pluginKeyword: 'KB' }).rows.map((row) => row.pluginName)).toEqual([
      'kb-indexer',
      'kb-legacy',
    ]);
    const combined = api.queryPluginStatus(ACTOR, {
      installStatus: ['已安装'],
      bundleEnableStatus: ['已启用'],
      compatStatus: ['不兼容'],
      bundleKeyword: 'legacy',
    });
    expect(combined.rows.map((row) => row.pluginName)).toEqual(['legacy-bridge-plugin']);
    expect(combined.summary).toEqual({ totalBundles: 1, installedBundles: 1, incompatiblePlugins: 1 });

    const miss = api.queryPluginStatus(ACTOR, { pluginKeyword: '不存在插件' });
    expect(miss.total).toBe(0);
    expect(miss.rows).toEqual([]);
    expect(miss.summary).toEqual({ totalBundles: 0, installedBundles: 0, incompatiblePlugins: 0 });

    const installedOnly = api.queryPluginStatus(ACTOR, { installStatus: ['已安装'] });
    expect(installedOnly.summary).toEqual({ totalBundles: 3, installedBundles: 3, incompatiblePlugins: 1 });
    const incompatibleOnly = api.queryPluginStatus(ACTOR, { compatStatus: ['不兼容'] });
    expect(incompatibleOnly.summary).toEqual({ totalBundles: 2, installedBundles: 1, incompatiblePlugins: 2 });
  });

  it('C04 插件项启用状态随 FUNC-25 覆盖变化，C01/C02 随卸载变化', () => {
    const harness = createHarness();
    const api = harness.api;
    installSkillSuite(harness);
    api.togglePlugin(ACTOR, { pluginName: 'skill-runner', action: '启用' });
    expect(
      api.queryPluginStatus(ACTOR, { pluginEnabledStatus: ['启用'] }).rows.map((row) => ({
        pluginName: row.pluginName,
        configSource: row.configSource,
        lastModifiedTime: row.lastModifiedTime,
      })),
    ).toEqual([{ pluginName: 'skill-runner', configSource: '用户覆盖', lastModifiedTime: ACTOR.now }]);
    expect(api.queryPluginStatus(ACTOR, { pluginEnabledStatus: ['未配置'] }).total).toBe(6);
    expect(api.queryPluginStatus(ACTOR, { pluginEnabledStatus: ['禁用'] }).total).toBe(0);

    api.uninstallBundle(ACTOR, { bundleName: 'harness-core' });
    const afterUninstall = api.queryPluginStatus(ACTOR, {});
    expect(afterUninstall.total).toBe(7);
    expect(afterUninstall.summary).toEqual({ totalBundles: 4, installedBundles: 3, incompatiblePlugins: 2 });
    expect(afterUninstall.rows.find((row) => row.pluginName === 'core-graph')).toMatchObject({
      installStatus: '未安装',
      enableStatus: '未启用',
      pluginEnabledStatus: '未配置',
      configSource: '默认组合包',
    });
    expect(api.queryPluginStatus(ACTOR, { installStatus: ['未安装'] }).total).toBe(2);
  });

  it('非法过滤枚举报 INVALID_QUERY_PARAM 并带 reportRef', () => {
    const harness = createHarness();
    const api = harness.api;
    const cases: [Record<string, unknown>, string][] = [
      [{ installStatus: ['坏'] }, '安装状态不在允许范围内'],
      [{ bundleEnableStatus: ['坏'] }, '组合包启用状态不在允许范围内'],
      [{ compatStatus: ['坏'] }, '插件兼容状态不在允许范围内'],
      [{ pluginEnabledStatus: ['坏'] }, '插件项启用状态不在允许范围内'],
    ];
    for (const [input, message] of cases) {
      try {
        api.queryPluginStatus(ACTOR, input);
        throw new Error('应拒绝非法枚举');
      } catch (error) {
        expect(error).toBeInstanceOf(DomainError);
        expect((error as DomainError).code).toBe(ERROR_CODES.INVALID_QUERY_PARAM);
        expect((error as DomainError).message).toContain(message);
        expect((error as DomainError).details).toMatchObject({ reportRef: 'REP-05' });
      }
    }
  });

  it('LEFT JOIN 边界：悬空 bundle 行、缺失激活记录行与重复激活记录去重', () => {
    const harness = createHarness();
    const api = harness.api;
    const now = ACTOR.now ?? '2026-12-31T10:00:00.000Z';
    const ctx = { actorId: ACTOR.actorId, now };
    const orphan = harness.store.packages.insert({
      ...createBaseRecord(ctx, 'pkg'),
      pluginName: 'orphan-plugin',
      pluginVersion: '0.1.0',
      bundleName: 'ghost-bundle',
      compatStatus: '兼容',
    });
    expect(orphan.pluginDescription).toBeUndefined();
    const coreActivation = harness.store.activations.list().find((item) => item.pluginName === 'core-graph');
    harness.store.activations.update(markDeleted(coreActivation as PluginActivationRecord, ctx));

    const result = api.queryPluginStatus(ACTOR);
    expect(result.total).toBe(8);
    expect(result.summary).toEqual({ totalBundles: 4, installedBundles: 3, incompatiblePlugins: 2 });
    expect(result.rows.at(-1)).toEqual({
      bundleName: null,
      bundleVersion: null,
      installStatus: null,
      enableStatus: null,
      pluginCount: 0,
      compatibleCount: 0,
      incompatibleCount: 0,
      pluginName: 'orphan-plugin',
      pluginVersion: '0.1.0',
      pluginDescription: null,
      compatStatus: '兼容',
      pluginEnabledStatus: null,
      configSource: null,
      lastModifiedTime: null,
    });
    const missingActivation = result.rows.find((row) => row.pluginName === 'core-graph');
    expect(missingActivation).toMatchObject({
      bundleName: 'harness-core',
      pluginEnabledStatus: null,
      configSource: null,
      lastModifiedTime: null,
      pluginCount: 2,
      compatibleCount: 2,
    });
    // 空值不命中枚举/关键词过滤
    expect(api.queryPluginStatus(ACTOR, { installStatus: ['已安装'] }).total).toBe(5);
    expect(api.queryPluginStatus(ACTOR, { pluginEnabledStatus: ['未配置'] }).total).toBe(6);
    expect(api.queryPluginStatus(ACTOR, { compatStatus: ['兼容'] }).rows.map((row) => row.pluginName)).toContain(
      'orphan-plugin',
    );
    expect(api.queryPluginStatus(ACTOR, { bundleKeyword: 'ghost' }).total).toBe(0);
    expect(api.queryPluginStatus(ACTOR, { pluginKeyword: 'orphan' }).total).toBe(1);
    // 清单视图把缺失激活记录映射为 未配置 / 默认组合包，并跳过悬空 bundle 行
    const list = api.listPlugins(ACTOR);
    expect(list.total).toBe(7);
    expect(list.rows.find((row) => row.pluginName === 'core-graph')).toMatchObject({
      pluginEnabledStatus: '未配置',
      configSource: '默认组合包',
    });
    expect(list.rows.find((row) => row.pluginName === 'orphan-plugin')).toBeUndefined();

    // 重复激活记录按 activationCode 升序取首条
    seedActivation(harness, 'kb-indexer', {
      activationCode: 'AC-000-DUP',
      enabledStatus: '禁用',
      configSource: '用户覆盖',
      lastModifiedTime: '2027-01-01T00:00:00.000Z',
    });
    const deduped = api.queryPluginStatus(ACTOR, { pluginKeyword: 'kb-indexer' });
    expect(deduped.total).toBe(1);
    expect(deduped.rows[0]).toMatchObject({
      pluginEnabledStatus: '禁用',
      configSource: '用户覆盖',
      lastModifiedTime: '2027-01-01T00:00:00.000Z',
    });
  });

  it('同名插件项跨两个组合包时按组合包预聚合且汇总不重复计数', () => {
    const harness = createHarness({ refresh: false });
    const now = ACTOR.now ?? '2026-12-31T10:00:00.000Z';
    const ctx = { actorId: ACTOR.actorId, now };
    for (const [bundleName, bundleVersion] of [
      ['bundle-a', '1.0.0'],
      ['bundle-b', '2.0.0'],
    ] as const) {
      harness.store.bundles.insert({
        ...createBaseRecord(ctx, 'bnd'),
        bundleName,
        bundleVersion,
        installStatus: '已安装',
        enableStatus: '已启用',
      });
    }
    for (const bundleName of ['bundle-a', 'bundle-b']) {
      harness.store.packages.insert({
        ...createBaseRecord(ctx, 'pkg'),
        pluginName: 'shared-plugin',
        pluginVersion: '1.0.0',
        pluginDescription: '共享插件',
        bundleName,
        compatStatus: '兼容',
      });
    }
    harness.store.activations.insert({
      ...createBaseRecord(ctx, 'act'),
      activationCode: 'AC-SHARED-1',
      pluginName: 'shared-plugin',
      enabledStatus: '启用',
      configSource: '用户覆盖',
      lastModifiedTime: now,
    });
    const result = harness.api.queryPluginStatus(ACTOR);
    expect(result.total).toBe(2);
    expect(result.rows.map((row) => `${row.bundleName}/${row.pluginName}`)).toEqual([
      'bundle-a/shared-plugin',
      'bundle-b/shared-plugin',
    ]);
    for (const row of result.rows) {
      expect(row).toMatchObject({
        pluginName: 'shared-plugin',
        pluginCount: 1,
        compatibleCount: 1,
        incompatibleCount: 0,
        pluginEnabledStatus: '启用',
        configSource: '用户覆盖',
      });
    }
    expect(result.summary).toEqual({
      totalBundles: 2,
      installedBundles: 2,
      incompatiblePlugins: 0,
    });
  });
});

describe('Q-05 / REP-05 导出', () => {
  it('CSV 导出：BOM + CRLF、14 列表头、过滤后全量（忽略分页）、空值与引号转义', () => {
    const harness = createHarness();
    const api = harness.api;
    const now = ACTOR.now ?? '2026-12-31T10:00:00.000Z';
    harness.store.packages.insert({
      ...createBaseRecord({ actorId: ACTOR.actorId, now }, 'pkg'),
      pluginName: 'comma-plugin',
      pluginVersion: '1.0.0',
      pluginDescription: '含,逗号与"引号"',
      bundleName: 'skill-suite',
      compatStatus: '兼容',
    });
    const exported = api.exportPluginStatus(ACTOR, { format: 'CSV', page: 2, pageSize: 1 });
    expect(exported.format).toBe('CSV');
    expect(exported.fileName).toBe('REP-05-插件与组合包启用状态.csv');
    expect(exported.mimeType).toBe('text/csv;charset=utf-8');
    expect(exported.rowCount).toBe(8);
    const text = decodeCsv(exported.content);
    expect(text.startsWith('\ufeff')).toBe(true);
    const lines = text.slice(1).split('\r\n');
    expect(lines.at(-1)).toBe('');
    expect(lines).toHaveLength(10);
    expect(lines[0]).toBe(
      '组合包名称,组合包版本,安装状态,启用状态,插件总数,兼容插件数,不兼容插件数,插件名称,插件版本,插件说明,兼容状态,插件项启用状态,配置来源,最后修改时间',
    );
    expect(lines[1]).toBe('harness-core,1.0.0,已安装,已启用,2,2,0,core-audit,1.0.0,,兼容,未配置,默认组合包,');
    expect(lines[2]).toBe('harness-core,1.0.0,已安装,已启用,2,2,0,core-graph,1.0.0,图谱投影,兼容,未配置,默认组合包,');
    expect(lines[3]).toBe('knowledge-suite,0.9.0,已安装,已启用,2,1,0,kb-indexer,0.9.0,知识索引,兼容,未配置,默认组合包,');
    expect(lines[4]).toBe('knowledge-suite,0.9.0,已安装,已启用,2,1,0,kb-legacy,0.9.0,旧版知识适配,未知,未配置,默认组合包,');
    expect(lines.some((line) => line.includes('"含,逗号与""引号"""'))).toBe(true);
    expect(text).not.toContain('"未配置"');

    const filtered = api.exportPluginStatus(ACTOR, { format: 'CSV', compatStatus: ['不兼容'] });
    expect(filtered.rowCount).toBe(2);
    const filteredText = decodeCsv(filtered.content);
    expect(filteredText).toContain('legacy-bridge-plugin');
    expect(filteredText).toContain('skill-lint');
    expect(filteredText).not.toContain('core-graph');
  });

  it('XLSX 导出：ZIP 部件齐全、14 列表头逐字对齐、逐行逐列填充且过滤后全量导出', () => {
    const harness = createHarness();
    const api = harness.api;
    const exported = api.exportPluginStatus(ACTOR, { format: 'XLSX' });
    expect(exported.format).toBe('XLSX');
    expect(exported.fileName).toBe('REP-05-插件与组合包启用状态.xlsx');
    expect(exported.mimeType).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(exported.rowCount).toBe(7);
    expect(Array.from(exported.content.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
    expect(exported.content.length).toBeGreaterThan(500);

    const zip = readZipParts(exported.content);
    expect(zip.names).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/worksheets/sheet1.xml',
    ]);
    expect(zip.parts.get('[Content_Types].xml')).toContain('/xl/worksheets/sheet1.xml');
    expect(zip.parts.get('_rels/.rels')).toContain('Target="xl/workbook.xml"');
    expect(zip.parts.get('xl/workbook.xml')).toContain(
      '<sheet name="插件与组合包启用状态" sheetId="1" r:id="rId1"/>',
    );
    expect(zip.parts.get('xl/_rels/workbook.xml.rels')).toContain('Target="worksheets/sheet1.xml"');

    const xml = sheetXml(zip);
    const rows = sheetRows(xml);
    const labels = REP05_RESULT_COLUMNS.map((column) => REP05_COLUMN_LABELS[column]);
    expect(labels).toHaveLength(14);
    expect(rows[0]).toEqual(labels);
    expect(xml).toContain('<c r="A1" t="inlineStr"><is><t>组合包名称</t></is></c>');
    expect(rows).toEqual([
      labels,
      ['harness-core', '1.0.0', '已安装', '已启用', '2', '2', '0', 'core-audit', '1.0.0', '', '兼容', '未配置', '默认组合包', ''],
      ['harness-core', '1.0.0', '已安装', '已启用', '2', '2', '0', 'core-graph', '1.0.0', '图谱投影', '兼容', '未配置', '默认组合包', ''],
      ['knowledge-suite', '0.9.0', '已安装', '已启用', '2', '1', '0', 'kb-indexer', '0.9.0', '知识索引', '兼容', '未配置', '默认组合包', ''],
      ['knowledge-suite', '0.9.0', '已安装', '已启用', '2', '1', '0', 'kb-legacy', '0.9.0', '旧版知识适配', '未知', '未配置', '默认组合包', ''],
      ['legacy-bridge', '0.5.0', '已安装', '已启用', '1', '0', '1', 'legacy-bridge-plugin', '0.5.0', '旧版桥接项', '不兼容', '未配置', '默认组合包', ''],
      ['skill-suite', '1.2.0', '未安装', '未启用', '2', '1', '1', 'skill-lint', '1.2.0', '', '不兼容', '未配置', '默认组合包', ''],
      ['skill-suite', '1.2.0', '未安装', '未启用', '2', '1', '1', 'skill-runner', '1.2.0', '技能执行器', '兼容', '未配置', '默认组合包', ''],
    ]);
    expect(rows).toHaveLength(exported.rowCount + 1);
    for (const row of rows) expect(row).toHaveLength(REP05_RESULT_COLUMNS.length);
    expect(xml).toContain('<c r="E2"><v>2</v></c>');
    expect(xml).toContain('<c r="F2"><v>2</v></c>');
    expect(xml).toContain('<c r="G2"><v>0</v></c>');
    expect(xml).toContain('<c r="H2" t="inlineStr"><is><t>core-audit</t></is></c>');
    // 空值省略单元格：core-audit 无插件说明与最后修改时间，全部行均无最后修改时间
    expect(xml).not.toContain('<c r="J2"');
    expect(xml).not.toContain('<c r="N2"');
    expect(xml).not.toContain('<c r="N8"');
    // 文本走 inlineStr、数值走 <v>，无 sharedStrings 依赖
    expect(zip.names.some((name) => name.includes('sharedStrings'))).toBe(false);
    for (const match of xml.matchAll(/<c r="([A-Z]+\d+)"([^>]*)>([\s\S]*?)<\/c>/g)) {
      if (match[2]!.includes('t="inlineStr"')) {
        expect(match[3], `${match[1]} 文本单元格应使用 inlineStr`).toMatch(/^<is><t>[\s\S]*<\/t><\/is>$/);
      } else {
        expect(match[2], `${match[1]} 数值单元格不应带类型属性`).toBe('');
        expect(match[3], `${match[1]} 数值单元格应使用 <v>`).toMatch(/^<v>\d+<\/v>$/);
      }
    }

    const filtered = api.exportPluginStatus(ACTOR, { format: 'XLSX', pageSize: 1, compatStatus: ['兼容'] });
    expect(filtered.rowCount).toBe(4);
    expect(filtered.content).toBeInstanceOf(Uint8Array);
    const filteredRows = sheetRows(sheetXml(readZipParts(filtered.content)));
    expect(filteredRows).toHaveLength(filtered.rowCount + 1);
    expect(filteredRows[0]).toEqual(labels);
    expect(filteredRows.slice(1).map((row) => row[7])).toEqual([
      'core-audit',
      'core-graph',
      'kb-indexer',
      'skill-runner',
    ]);
    expect(filteredRows.slice(1).map((row) => row[10])).toEqual(['兼容', '兼容', '兼容', '兼容']);
  });

  it('导出格式非法报 INVALID_QUERY_PARAM', () => {
    const harness = createHarness();
    expectDomainError(
      () => harness.api.exportPluginStatus(ACTOR, { format: 'PDF' as 'CSV' }),
      ERROR_CODES.INVALID_QUERY_PARAM,
      '导出格式仅支持 XLSX 与 CSV',
    );
  });

  it('XLSX 写入器：XML 特殊字符转义、空值单元格省略且不产生额外行列', () => {
    expect(escapeXml(`A&B <tag> "quote" 'single'`)).toBe(
      'A&amp;B &lt;tag&gt; &quot;quote&quot; &apos;single&apos;',
    );
    const harness = createHarness();
    const now = ACTOR.now ?? '2026-12-31T10:00:00.000Z';
    harness.store.packages.insert({
      ...createBaseRecord({ actorId: ACTOR.actorId, now }, 'pkg'),
      pluginName: 'xml-plugin',
      pluginVersion: '1.0.0',
      pluginDescription: 'A&B <tag> "quote"',
      bundleName: 'skill-suite',
      compatStatus: '未知',
    });
    const exported = harness.api.exportPluginStatus(ACTOR, { format: 'XLSX', pluginKeyword: 'xml' });
    expect(exported.rowCount).toBe(1);
    expect(Array.from(exported.content.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
    const xml = sheetXml(readZipParts(exported.content));
    const rows = sheetRows(xml);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toHaveLength(REP05_RESULT_COLUMNS.length);
    expect(rows[1]?.[7]).toBe('xml-plugin');
    expect(rows[1]?.[9]).toBe('A&amp;B &lt;tag&gt; &quot;quote&quot;');
    expect(xml).toContain(
      '<c r="J2" t="inlineStr"><is><t>A&amp;B &lt;tag&gt; &quot;quote&quot;</t></is></c>',
    );
    expect(xml).not.toContain('A&B <tag> "quote"');
    expect(xml).not.toContain('<tag>');
    expect((xml.match(/<row r="/g) ?? []).length).toBe(2);
  });
});
