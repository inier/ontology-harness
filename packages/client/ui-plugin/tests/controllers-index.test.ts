import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from '@ontology-harness/contracts';
import { PLUGIN_SCREENS } from '../src/client.js';
import { createPluginUiController } from '../src/controllers/index.js';
import { createFakePluginGateway } from './fake-gateway.js';

describe('两屏统一入口 createPluginUiController', () => {
  it('暴露两个屏幕控制器与规格，screenOf 按编号定位', () => {
    const fake = createFakePluginGateway();
    const ui = createPluginUiController(fake.gateway);
    expect(ui.screens.map((screen) => screen.screenId)).toEqual(PLUGIN_SCREENS.map((screen) => screen.screenId));
    expect(ui.screenOf('frmPluginManager')).toBe(ui.pluginManager.screen);
    expect(ui.screenOf('frmPluginQuery')).toBe(ui.pluginQuery.screen);
    expect(() => ui.screenOf('frmSkillList')).toThrowError('界面不存在于插件扩展域');
  });

  it('invoke 按屏幕分派到对应控制器', () => {
    const fake = createFakePluginGateway();
    const ui = createPluginUiController(fake.gateway);
    expect(ui.invoke('frmPluginManager', 'actPluginRefresh').ok).toBe(true);
    expect(ui.pluginManager.state().lastRefresh).toBe(4);
    expect(ui.invoke('frmPluginQuery', 'actPluginQuery').ok).toBe(true);
    expect(ui.pluginQuery.state().total).toBe(4);
  });

  it('未知屏幕与未知行动点都转为可展示失败而不抛出', () => {
    const fake = createFakePluginGateway();
    const ui = createPluginUiController(fake.gateway);
    expect(ui.invoke('frmSkillList', 'actPluginRefresh')).toEqual({
      actionId: 'actPluginRefresh',
      ok: false,
      code: ERROR_CODES.NOT_FOUND,
      message: '界面不存在于插件扩展域',
    });
    expect(ui.invoke('frmPluginManager', 'actNotExist')).toMatchObject({
      actionId: 'actNotExist',
      ok: false,
      code: ERROR_CODES.NOT_FOUND,
      message: '操作点不存在于当前界面',
    });
    expect(ui.invoke('frmPluginQuery', 'actPluginInstall')).toMatchObject({
      ok: false,
      code: ERROR_CODES.NOT_FOUND,
    });
  });

  it('非 DomainError 异常同样转为失败结果', () => {
    const fake = createFakePluginGateway();
    const ui = createPluginUiController(fake.gateway);
    fake.failOn('refreshPluginList', 'raw failure' as unknown as Error);
    expect(ui.invoke('frmPluginManager', 'actPluginRefresh')).toEqual({
      actionId: 'actPluginRefresh',
      ok: false,
      code: ERROR_CODES.PRECONDITION_FAILED,
      message: 'raw failure',
    });
  });

  it('跨屏链路：安装组合包→启用插件项→查看兼容配置→按启用状态查询→导出', () => {
    const fake = createFakePluginGateway();
    const ui = createPluginUiController(fake.gateway);

    expect(ui.invoke('frmPluginManager', 'actPluginInstall').message).toBe('已打开安装组合包对话框');
    ui.pluginManager.setInstallValue('bundleName', 'skill-suite');
    ui.pluginManager.setInstallValue('bundleVersion', '1.6.0');
    expect(ui.invoke('frmPluginManager', 'actPluginInstallConfirm').message).toBe(
      '组合包已安装：skill-suite（1.6.0，插件 2 个，已安装/已启用）',
    );

    ui.pluginManager.select('skill-runner');
    expect(ui.invoke('frmPluginManager', 'actPluginToggle').message).toBe(
      '插件项已启用：skill-runner（启用，插件能力生效）',
    );
    expect(ui.invoke('frmPluginManager', 'actPluginViewCompat').message).toBe(
      '插件 skill-runner（1.5.0）：兼容，启用配置 启用（用户覆盖）',
    );
    expect(fake.events).toEqual(['B-08:skill-runner:插件能力生效']);

    ui.pluginQuery.setCondition('pluginEnabledStatus', ['启用']);
    expect(ui.invoke('frmPluginQuery', 'actPluginQuery').message).toBe(
      '查询完成：共 1 条，第 1/1 页；组合包总数 1、已安装 1、不兼容插件 0',
    );
    expect(ui.pluginQuery.state().rows.map((row) => row.pluginName)).toEqual(['skill-runner']);
    expect(ui.invoke('frmPluginQuery', 'actPluginQueryExport', { format: 'CSV' }).message).toContain(
      '已导出 1 行（CSV）',
    );
    expect(fake.calls).toContain('exportPluginStatus:{"pluginEnabledStatus":["启用"],"page":1,"pageSize":20,"format":"CSV"}');
  });

  it('卸载链路：卸载后清单与查询同步反映组合包未安装', () => {
    const fake = createFakePluginGateway();
    const ui = createPluginUiController(fake.gateway);
    ui.pluginManager.select('core-graph');
    expect(ui.invoke('frmPluginManager', 'actPluginUninstall').message).toBe(
      '组合包已卸载：harness-core（移除插件 2 个：core-graph、core-audit）',
    );
    expect(ui.pluginManager.state().rows.find((row) => row.pluginName === 'core-graph')?.installStatus).toBe('未安装');
    ui.pluginQuery.setCondition('installStatus', ['未安装']);
    expect(ui.invoke('frmPluginQuery', 'actPluginQuery').message).toBe(
      '查询完成：共 4 条，第 1/1 页；组合包总数 2、已安装 0、不兼容插件 1',
    );
  });
});
