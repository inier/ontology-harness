import { describe, expect, it } from 'vitest';
import { DomainError, ERROR_CODES } from '@ontology-harness/contracts';
import { createPluginManagerController } from '../src/controllers/plugin-manager.js';
import { createFakePluginGateway } from './fake-gateway.js';

describe('S18 组合包与插件（FUNC-23~FUNC-26）', () => {
  it('初始加载一次清单，默认第 1 页 20 条且按组合包/插件排序', () => {
    const fake = createFakePluginGateway();
    const controller = createPluginManagerController(fake.gateway);
    expect(fake.calls).toEqual(['listPlugins:{"page":1,"pageSize":20}']);
    expect(controller.state()).toMatchObject({ total: 4, page: 1, pageSize: 20, totalPages: 1 });
    expect(controller.state().rows.map((row) => [row.bundleName, row.pluginName, row.pluginEnabledStatus])).toEqual([
      ['harness-core', 'core-audit', '未配置'],
      ['harness-core', 'core-graph', '未配置'],
      ['skill-suite', 'skill-lint', '未配置'],
      ['skill-suite', 'skill-runner', '未配置'],
    ]);
    expect(controller.state().selectedPluginName).toBeUndefined();
    expect(controller.state().installDialog).toBeUndefined();
    expect(controller.state().compatDetail).toBeUndefined();
  });

  it('actPluginRefresh 走 refreshPluginList 并回显条数；直连 refresh/gotoPage/setPageSize 重新取数', () => {
    const fake = createFakePluginGateway();
    const controller = createPluginManagerController(fake.gateway);
    const result = controller.invoke('actPluginRefresh');
    expect(result).toMatchObject({ actionId: 'actPluginRefresh', ok: true, message: '清单已刷新：共 4 条' });
    expect(fake.calls).toContain('refreshPluginList:{"page":1,"pageSize":20}');
    expect(controller.state().lastRefresh).toBe(4);

    controller.setPageSize(2);
    expect(controller.state()).toMatchObject({ page: 1, pageSize: 2, total: 4, totalPages: 2 });
    expect(controller.state().rows.map((row) => row.pluginName)).toEqual(['core-audit', 'core-graph']);
    controller.gotoPage(2);
    expect(controller.state()).toMatchObject({ page: 2, pageSize: 2, totalPages: 2 });
    expect(controller.state().rows.map((row) => row.pluginName)).toEqual(['skill-lint', 'skill-runner']);
    controller.refresh(1, 2);
    expect(controller.state().rows.map((row) => row.pluginName)).toEqual(['core-audit', 'core-graph']);
    controller.load();
    expect(controller.state().page).toBe(1);
  });

  it('安装流程：打开弹窗→必填校验→提交→关闭弹窗并刷新清单', () => {
    const fake = createFakePluginGateway();
    const controller = createPluginManagerController(fake.gateway);
    expect(() => controller.setInstallValue('bundleName', 'skill-suite')).toThrowError('请先打开安装组合包对话框');
    expect(controller.invoke('actPluginInstallConfirm')).toMatchObject({
      ok: false,
      code: ERROR_CODES.REQUIRED_FIELD_MISSING,
      message: '请先打开安装组合包对话框',
    });

    expect(controller.invoke('actPluginInstall')).toMatchObject({
      ok: true,
      message: '已打开安装组合包对话框',
    });
    expect(controller.state().installDialog).toEqual({ values: {} });
    expect(controller.invoke('actPluginInstallConfirm')).toMatchObject({
      ok: false,
      code: ERROR_CODES.REQUIRED_FIELD_MISSING,
      message: '组合包名称不能为空',
    });
    expect(fake.calls.filter((call) => call.startsWith('installBundle'))).toHaveLength(0);

    controller.setInstallValue('bundleName', 'skill-suite');
    controller.setInstallValue('bundleVersion', '1.6.0');
    const result = controller.invoke('actPluginInstallConfirm');
    expect(result).toMatchObject({
      actionId: 'actPluginInstallConfirm',
      ok: true,
      message: '组合包已安装：skill-suite（1.6.0，插件 2 个，已安装/已启用）',
    });
    expect(result.data).toMatchObject({ projectionRefreshCount: 2 });
    expect(controller.state().installDialog).toBeUndefined();
    expect(controller.state().lastInstall?.bundle.bundleVersion).toBe('1.6.0');
    expect(
      fake.calls.some(
        (call) => call === 'installBundle:{"bundleName":"skill-suite","bundleVersion":"1.6.0"}',
      ),
    ).toBe(true);
    expect(controller.state().rows.find((row) => row.pluginName === 'skill-lint')).toMatchObject({
      installStatus: '已安装',
      enableStatus: '已启用',
      bundleVersion: '1.6.0',
    });
  });

  it('安装版本可选：留空时不向 Host 传 bundleVersion；未知组合包与重复安装原样透出错误', () => {
    const fake = createFakePluginGateway();
    const controller = createPluginManagerController(fake.gateway);
    controller.invoke('actPluginInstall');
    controller.setInstallValue('bundleName', 'skill-suite');
    controller.setInstallValue('bundleVersion', '   ');
    const ok = controller.invoke('actPluginInstallConfirm');
    expect(ok.ok).toBe(true);
    expect(fake.calls).toContain('installBundle:{"bundleName":"skill-suite"}');
    expect(controller.state().lastInstall?.bundle.bundleVersion).toBe('1.5.0');

    controller.invoke('actPluginInstall');
    controller.setInstallValue('bundleName', 'missing-suite');
    expect(controller.invoke('actPluginInstallConfirm')).toMatchObject({
      ok: false,
      code: ERROR_CODES.NOT_FOUND,
      message: '组合包不存在：missing-suite',
    });
    expect(controller.state().installDialog).toEqual({ values: { bundleName: 'missing-suite' } });

    controller.setInstallValue('bundleName', 'skill-suite');
    expect(controller.invoke('actPluginInstallConfirm')).toMatchObject({
      ok: false,
      code: ERROR_CODES.PRECONDITION_FAILED,
      message: '组合包已安装，不允许重复安装',
    });
  });

  it('安装失败保留弹窗并透传 Host 的 DomainError 与未知异常兜底', () => {
    const fake = createFakePluginGateway();
    const controller = createPluginManagerController(fake.gateway);
    controller.invoke('actPluginInstall');
    controller.setInstallValue('bundleName', 'skill-suite');

    fake.failOn(
      'installBundle',
      new DomainError(ERROR_CODES.PLUGIN_BUNDLE_INSTALL_FAILED, '组合包安装失败：projection refresh failed', {
        bundleName: 'skill-suite',
      }),
    );
    expect(controller.invoke('actPluginInstallConfirm')).toEqual({
      actionId: 'actPluginInstallConfirm',
      ok: false,
      code: ERROR_CODES.PLUGIN_BUNDLE_INSTALL_FAILED,
      message: '组合包安装失败：projection refresh failed',
    });
    expect(controller.state().installDialog).toEqual({ values: { bundleName: 'skill-suite' } });
    expect(controller.state().lastInstall).toBeUndefined();

    fake.failOn('installBundle', new Error('unexpected port crash'));
    expect(controller.invoke('actPluginInstallConfirm')).toEqual({
      actionId: 'actPluginInstallConfirm',
      ok: false,
      code: ERROR_CODES.PRECONDITION_FAILED,
      message: 'unexpected port crash',
    });
  });

  it('卸载流程：选中行校验、失效选中提示、成功后刷新清单并回显移除插件', () => {
    const fake = createFakePluginGateway();
    const controller = createPluginManagerController(fake.gateway);
    expect(controller.invoke('actPluginUninstall')).toMatchObject({
      ok: false,
      code: ERROR_CODES.REQUIRED_FIELD_MISSING,
      message: '请先在列表中选择一行插件',
    });
    controller.select('ghost-plugin');
    expect(controller.invoke('actPluginUninstall')).toMatchObject({
      ok: false,
      code: ERROR_CODES.REQUIRED_FIELD_MISSING,
      message: '所选插件不在当前列表页，请先翻页或刷新',
    });
    expect(fake.calls.filter((call) => call.startsWith('uninstallBundle'))).toHaveLength(0);

    controller.select('core-graph');
    const result = controller.invoke('actPluginUninstall');
    expect(result).toMatchObject({
      actionId: 'actPluginUninstall',
      ok: true,
      message: '组合包已卸载：harness-core（移除插件 2 个：core-graph、core-audit）',
    });
    expect(controller.state().lastUninstall).toMatchObject({
      bundleName: 'harness-core',
      installStatus: '未安装',
      removedPluginCount: 2,
    });
    expect(fake.calls).toContain('uninstallBundle:{"bundleName":"harness-core"}');
    expect(controller.state().rows.every((row) => row.bundleName !== 'harness-core' || row.installStatus === '未安装')).toBe(
      true,
    );

    controller.select('skill-lint');
    expect(controller.invoke('actPluginUninstall')).toMatchObject({
      ok: false,
      code: ERROR_CODES.PRECONDITION_FAILED,
      message: '组合包未安装，不允许卸载',
    });
  });

  it('启停插件项：未配置按启用提交并回显 B-08 收敛，再次触发为停用', () => {
    const fake = createFakePluginGateway();
    const controller = createPluginManagerController(fake.gateway);
    expect(controller.invoke('actPluginToggle')).toMatchObject({
      ok: false,
      message: '请先在列表中选择一行插件',
    });
    controller.select('core-graph');
    const first = controller.invoke('actPluginToggle');
    expect(first).toMatchObject({
      actionId: 'actPluginToggle',
      ok: true,
      message: '插件项已启用：core-graph（启用，插件能力生效）',
    });
    expect(first.data).toMatchObject({ settled: true, capabilityStatus: '插件能力生效', configSource: '用户覆盖' });
    expect(fake.events).toEqual(['B-08:core-graph:插件能力生效']);
    expect(controller.state().lastToggle?.enabledStatus).toBe('启用');
    expect(controller.state().rows.find((row) => row.pluginName === 'core-graph')).toMatchObject({
      pluginEnabledStatus: '启用',
      configSource: '用户覆盖',
    });
    expect(fake.calls).toContain('togglePlugin:{"pluginName":"core-graph","action":"启用"}');

    const second = controller.invoke('actPluginToggle');
    expect(second).toMatchObject({
      ok: true,
      message: '插件项已停用：core-graph（禁用，插件能力撤销）',
    });
    expect(fake.events).toEqual(['B-08:core-graph:插件能力生效', 'B-08:core-graph:插件能力撤销']);
    expect(controller.state().rows.find((row) => row.pluginName === 'core-graph')?.pluginEnabledStatus).toBe('禁用');
    expect(fake.calls).toContain('togglePlugin:{"pluginName":"core-graph","action":"停用"}');
  });

  it('启停前置：组合包未安装与插件不兼容分别返回 Host 中文错误', () => {
    const fake = createFakePluginGateway();
    const controller = createPluginManagerController(fake.gateway);
    controller.select('skill-lint');
    expect(controller.invoke('actPluginToggle')).toMatchObject({
      ok: false,
      code: ERROR_CODES.PRECONDITION_FAILED,
      message: '插件项所属组合包未安装，不允许启用/停用',
    });

    fake.gateway.installBundle({ bundleName: 'skill-suite' });
    controller.load();
    controller.select('skill-lint');
    expect(controller.invoke('actPluginToggle')).toMatchObject({
      ok: false,
      code: ERROR_CODES.PLUGIN_INCOMPATIBLE,
      message: '插件项与当前 DSH 版本不兼容，不允许启用/停用',
    });
    expect(fake.events).toHaveLength(0);
  });

  it('查看兼容性与配置：只读回显并关闭安装弹窗，配置摘要随启用状态变化', () => {
    const fake = createFakePluginGateway();
    const controller = createPluginManagerController(fake.gateway);
    controller.select('core-audit');
    const initial = controller.invoke('actPluginViewCompat');
    expect(initial).toMatchObject({
      actionId: 'actPluginViewCompat',
      ok: true,
      message: '插件 core-audit（1.0.0）：兼容，启用配置 未配置（默认组合包）',
    });
    expect(controller.state().compatDetail).toMatchObject({
      pluginName: 'core-audit',
      pluginVersion: '1.0.0',
      bundleName: 'harness-core',
      compatStatus: '兼容',
      pluginEnabledStatus: '未配置',
      configSource: '默认组合包',
    });

    controller.invoke('actPluginInstall');
    controller.invoke('actPluginViewCompat');
    expect(controller.state().installDialog).toBeUndefined();
    controller.select('core-audit');
    controller.invoke('actPluginToggle');
    const enabled = controller.invoke('actPluginViewCompat');
    expect(enabled.message).toBe('插件 core-audit（1.0.0）：兼容，启用配置 启用（用户覆盖）');
    expect(controller.state().compatDetail).toMatchObject({
      pluginEnabledStatus: '启用',
      configSource: '用户覆盖',
      activationCode: 'AC-0001',
    });
    controller.closeDialog();
    expect(controller.state().compatDetail).toBeUndefined();
    expect(controller.state().installDialog).toBeUndefined();
  });

  it('查看兼容性与配置失败与未选中校验原样透出', () => {
    const fake = createFakePluginGateway();
    const controller = createPluginManagerController(fake.gateway);
    expect(controller.invoke('actPluginViewCompat')).toMatchObject({
      ok: false,
      message: '请先在列表中选择一行插件',
    });
    controller.select('core-graph');
    fake.failOn('getPluginCompatConfig', new Error('兼容配置读取失败'));
    expect(controller.invoke('actPluginViewCompat')).toMatchObject({
      ok: false,
      code: ERROR_CODES.PRECONDITION_FAILED,
      message: '兼容配置读取失败',
    });
  });

  it('权限不足时所有行动点按行为名给出同文案拒绝提示且不调用 Host', () => {
    const fake = createFakePluginGateway({ permissions: [] });
    const controller = createPluginManagerController(fake.gateway);
    const callsBefore = fake.calls.length;
    expect(controller.invoke('actPluginRefresh')).toMatchObject({
      ok: false,
      code: ERROR_CODES.PERMISSION_DENIED,
      message: '缺少执行「浏览插件/组合包清单」所需的权限',
    });
    expect(controller.invoke('actPluginInstall')).toMatchObject({
      ok: false,
      code: ERROR_CODES.PERMISSION_DENIED,
      message: '缺少执行「安装/卸载组合包」所需的权限',
    });
    expect(controller.invoke('actPluginInstallConfirm')).toMatchObject({
      ok: false,
      code: ERROR_CODES.PERMISSION_DENIED,
    });
    expect(controller.invoke('actPluginUninstall')).toMatchObject({
      ok: false,
      code: ERROR_CODES.PERMISSION_DENIED,
    });
    expect(controller.invoke('actPluginToggle')).toMatchObject({
      ok: false,
      code: ERROR_CODES.PERMISSION_DENIED,
      message: '缺少执行「启用/停用插件项」所需的权限',
    });
    expect(controller.invoke('actPluginViewCompat')).toMatchObject({
      ok: false,
      code: ERROR_CODES.PERMISSION_DENIED,
      message: '缺少执行「查看插件兼容性与配置」所需的权限',
    });
    expect(fake.calls).toHaveLength(callsBefore);
    expect(controller.state().installDialog).toBeUndefined();
  });

  it('未知行动点转为 NOT_FOUND 失败', () => {
    const fake = createFakePluginGateway();
    const controller = createPluginManagerController(fake.gateway);
    expect(controller.invoke('actNotExist')).toMatchObject({
      actionId: 'actNotExist',
      ok: false,
      code: ERROR_CODES.NOT_FOUND,
      message: '操作点不存在于当前界面',
    });
  });
});
