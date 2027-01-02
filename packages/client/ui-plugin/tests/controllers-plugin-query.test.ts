import { describe, expect, it } from 'vitest';
import {
  DomainError,
  ERROR_CODES,
  REP05_BEHAVIOR_REF,
  REP05_ID,
  REP05_RESULT_COLUMNS,
} from '@ontology-harness/contracts';
import { createPluginQueryController } from '../src/controllers/plugin-query.js';
import { createFakePluginGateway, EMPTY_SUMMARY } from './fake-gateway.js';

describe('S19 插件状态查询（Q-05 / REP-05）', () => {
  it('初始态不自动查询，列集合与导出格式取 REP-05 默认口径', () => {
    const fake = createFakePluginGateway();
    const controller = createPluginQueryController(fake.gateway);
    expect(fake.calls).toHaveLength(0);
    expect(controller.state()).toMatchObject({
      conditions: {},
      columns: REP05_RESULT_COLUMNS,
      rows: [],
      total: 0,
      page: 1,
      pageSize: 20,
      totalPages: 0,
      summary: EMPTY_SUMMARY,
      exportFormat: 'XLSX',
    });
    expect(controller.state().lastExport).toBeUndefined();
  });

  it('查询回传 REP-05 报表编号、14 列、排序与三项汇总', () => {
    const fake = createFakePluginGateway();
    const controller = createPluginQueryController(fake.gateway);
    const result = controller.invoke('actPluginQuery');
    expect(result.ok).toBe(true);
    expect(result.message).toBe('查询完成：共 4 条，第 1/1 页；组合包总数 2、已安装 1、不兼容插件 1');
    const state = controller.state();
    expect(state.rows.map((row) => [row.bundleName, row.pluginName, row.compatStatus])).toEqual([
      ['harness-core', 'core-audit', '兼容'],
      ['harness-core', 'core-graph', '兼容'],
      ['skill-suite', 'skill-lint', '不兼容'],
      ['skill-suite', 'skill-runner', '兼容'],
    ]);
    expect(state.rows[0]).toMatchObject({
      bundleVersion: '1.0.0',
      installStatus: '已安装',
      enableStatus: '已启用',
      pluginCount: 2,
      compatibleCount: 2,
      incompatibleCount: 0,
      pluginDescription: null,
      pluginEnabledStatus: '未配置',
      configSource: '默认组合包',
      lastModifiedTime: null,
    });
    expect(state.columns).toEqual(REP05_RESULT_COLUMNS);
    expect(state.summary).toEqual({ totalBundles: 2, installedBundles: 1, incompatiblePlugins: 1 });
    expect(result.data).toMatchObject({ reportRef: REP05_ID, behaviorRef: REP05_BEHAVIOR_REF });
    expect(fake.calls).toContain('queryPluginStatus:{"page":1,"pageSize":20}');
  });

  it('六个查询条件逐项生效且为 AND 组合，空值/空数组按不限处理', () => {
    const fake = createFakePluginGateway();
    const controller = createPluginQueryController(fake.gateway);

    controller.setCondition('installStatus', ['已安装']);
    expect(controller.state().conditions.installStatus).toEqual(['已安装']);
    expect(controller.invoke('actPluginQuery').message).toContain('共 2 条，第 1/1 页；组合包总数 1、已安装 1、不兼容插件 0');
    controller.setCondition('installStatus', '已安装');
    expect(controller.state().conditions.installStatus).toEqual(['已安装']);
    expect(controller.invoke('actPluginQuery').message).toContain('共 2 条');
    controller.setCondition('installStatus', undefined);

    controller.setCondition('bundleEnableStatus', '已启用');
    expect(controller.state().conditions.bundleEnableStatus).toEqual(['已启用']);
    expect(controller.invoke('actPluginQuery').message).toContain('共 2 条');
    controller.setCondition('bundleEnableStatus', undefined);

    controller.setCondition('compatStatus', ['不兼容']);
    expect(controller.invoke('actPluginQuery').message).toBe(
      '查询完成：共 1 条，第 1/1 页；组合包总数 1、已安装 0、不兼容插件 1',
    );
    expect(controller.state().rows.map((row) => row.pluginName)).toEqual(['skill-lint']);
    controller.setCondition('compatStatus', undefined);

    fake.gateway.togglePlugin({ pluginName: 'core-graph', action: '启用' });
    controller.setCondition('pluginEnabledStatus', ['启用']);
    expect(controller.state().conditions.pluginEnabledStatus).toEqual(['启用']);
    expect(controller.invoke('actPluginQuery').message).toContain('共 1 条');
    expect(controller.state().rows[0]?.pluginName).toBe('core-graph');
    controller.setCondition('pluginEnabledStatus', ['未配置']);
    expect(controller.invoke('actPluginQuery').message).toContain('共 3 条');
    controller.setCondition('pluginEnabledStatus', undefined);

    controller.setCondition('bundleKeyword', '  SKILL ');
    expect(controller.state().conditions.bundleKeyword).toBe('SKILL');
    expect(controller.invoke('actPluginQuery').message).toContain('共 2 条');
    controller.setCondition('pluginKeyword', 'runner');
    expect(controller.invoke('actPluginQuery').message).toContain('共 1 条');
    expect(controller.state().rows[0]?.pluginName).toBe('skill-runner');

    controller.setCondition('pluginKeyword', '');
    expect(controller.state().conditions.pluginKeyword).toBeUndefined();
    controller.setCondition('bundleKeyword', '   ');
    expect(controller.state().conditions.bundleKeyword).toBeUndefined();
    controller.setCondition('installStatus', '');
    expect(controller.state().conditions.installStatus).toBeUndefined();
    controller.setCondition('installStatus', []);
    expect(controller.state().conditions.installStatus).toBeUndefined();
    expect(controller.invoke('actPluginQuery').message).toContain('共 4 条');
  });

  it('非法枚举、非文本关键词与未知条件在界面层拒绝，不调用 Host', () => {
    const fake = createFakePluginGateway();
    const controller = createPluginQueryController(fake.gateway);
    expect(() => controller.setCondition('installStatus', ['作废'])).toThrowError(
      '安装状态取值不在模型枚举范围内',
    );
    expect(() => controller.setCondition('bundleEnableStatus', ['启用'])).toThrowError(
      '组合包启用状态取值不在模型枚举范围内',
    );
    expect(() => controller.setCondition('compatStatus', ['未知状态'])).toThrowError(
      '插件兼容状态取值不在模型枚举范围内',
    );
    expect(() => controller.setCondition('pluginEnabledStatus', ['停用'])).toThrowError(
      '插件项启用状态取值不在模型枚举范围内',
    );
    expect(() => controller.setCondition('bundleKeyword', 123)).toThrowError('「bundleKeyword」必须是文本');
    expect(() => controller.setCondition('badField' as never, 'x')).toThrowError('不支持的查询条件');
    expect(controller.state().conditions).toEqual({});
    expect(fake.calls).toHaveLength(0);
  });

  it('翻页与每页条数按当前条件重新取数，汇总仍为过滤后全量', () => {
    const fake = createFakePluginGateway();
    const controller = createPluginQueryController(fake.gateway);
    controller.invoke('actPluginQuery');
    controller.setPageSize(2);
    expect(fake.calls.at(-1)).toBe('queryPluginStatus:{"page":1,"pageSize":2}');
    expect(controller.state()).toMatchObject({ page: 1, pageSize: 2, total: 4, totalPages: 2 });
    expect(controller.state().rows.map((row) => row.pluginName)).toEqual(['core-audit', 'core-graph']);
    expect(controller.state().summary).toEqual({ totalBundles: 2, installedBundles: 1, incompatiblePlugins: 1 });

    controller.setCondition('compatStatus', ['兼容']);
    controller.gotoPage(2);
    expect(fake.calls.at(-1)).toBe('queryPluginStatus:{"compatStatus":["兼容"],"page":2,"pageSize":2}');
    expect(controller.state()).toMatchObject({ page: 2, pageSize: 2, total: 3, totalPages: 2 });
    expect(controller.state().rows.map((row) => row.pluginName)).toEqual(['skill-runner']);
    expect(controller.state().summary).toEqual({ totalBundles: 2, installedBundles: 1, incompatiblePlugins: 0 });

    expect(() => controller.gotoPage(0)).toThrowError('页码必须是大于等于 1 的整数');
    expect(() => controller.setPageSize(101)).toThrowError('每页条数不得超过 100');
  });

  it('导出：默认跟随导出格式，可经表单覆盖，导出过滤后全量不受分页限制', () => {
    const fake = createFakePluginGateway();
    const controller = createPluginQueryController(fake.gateway);
    controller.setCondition('compatStatus', ['兼容']);
    controller.gotoPage(1);
    const csv = controller.invoke('actPluginQueryExport', { format: 'CSV' });
    expect(csv).toMatchObject({
      actionId: 'actPluginQueryExport',
      ok: true,
      message: '已导出 3 行（CSV）：REP-05-插件与组合包启用状态.csv',
    });
    const exported = controller.state().lastExport;
    expect(exported).toMatchObject({
      format: 'CSV',
      fileName: 'REP-05-插件与组合包启用状态.csv',
      rowCount: 3,
    });
    expect(exported?.content[0]).toBe(0xef);
    expect(exported?.content[1]).toBe(0xbb);
    expect(exported?.content[2]).toBe(0xbf);

    controller.setCondition('compatStatus', ['不兼容']);
    const xlsx = controller.invoke('actPluginQueryExport');
    expect(xlsx).toMatchObject({
      ok: true,
      message: '已导出 1 行（XLSX）：REP-05-插件与组合包启用状态.xlsx',
    });
    expect([...controller.state().lastExport?.content.slice(0, 4) ?? []]).toEqual([0x50, 0x4b, 0x03, 0x04]);

    controller.setExportFormat('CSV');
    expect(controller.state().exportFormat).toBe('CSV');
    const fromState = controller.invoke('actPluginQueryExport', {});
    expect(fromState.message).toContain('（CSV）');
    expect(fake.calls.some((call) => call.startsWith('exportPluginStatus:') && call.includes('"compatStatus":["不兼容"]'))).toBe(
      true,
    );
  });

  it('非法导出格式在界面层拒绝，Host 错误与权限不足原样透出', () => {
    const fake = createFakePluginGateway();
    const controller = createPluginQueryController(fake.gateway);
    expect(() => controller.setExportFormat('PDF')).toThrowError('导出格式仅支持 XLSX 与 CSV');
    expect(controller.invoke('actPluginQueryExport', { format: 'PDF' })).toMatchObject({
      ok: false,
      code: ERROR_CODES.REQUIRED_FIELD_MISSING,
      message: '导出格式仅支持 XLSX 与 CSV',
    });
    expect(controller.invoke('actPluginQueryExport', { format: 123 })).toMatchObject({
      ok: false,
      code: ERROR_CODES.REQUIRED_FIELD_MISSING,
      message: '「format」必须是文本',
    });
    expect(fake.calls).toHaveLength(0);

    fake.failOn('queryPluginStatus', new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, '每页条数不得超过 100'));
    expect(controller.invoke('actPluginQuery')).toEqual({
      actionId: 'actPluginQuery',
      ok: false,
      code: ERROR_CODES.INVALID_QUERY_PARAM,
      message: '每页条数不得超过 100',
    });
    fake.failOn('exportPluginStatus', new Error('导出写入失败'));
    expect(controller.invoke('actPluginQueryExport')).toMatchObject({
      ok: false,
      code: ERROR_CODES.PRECONDITION_FAILED,
      message: '导出写入失败',
    });

    const deniedFake = createFakePluginGateway({ permissions: [] });
    const denied = createPluginQueryController(deniedFake.gateway);
    expect(denied.invoke('actPluginQuery')).toMatchObject({
      ok: false,
      code: ERROR_CODES.PERMISSION_DENIED,
      message: '缺少执行「查询插件与组合包启用状态」所需的权限',
    });
    expect(denied.invoke('actPluginQueryExport')).toMatchObject({
      ok: false,
      code: ERROR_CODES.PERMISSION_DENIED,
    });
    expect(deniedFake.calls).toHaveLength(0);

    expect(controller.invoke('actNotExist')).toMatchObject({
      ok: false,
      code: ERROR_CODES.NOT_FOUND,
      message: '操作点不存在于当前界面',
    });
  });
});
