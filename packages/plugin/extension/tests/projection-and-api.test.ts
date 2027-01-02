import { describe, expect, it } from 'vitest';
import {
  DomainError,
  ERROR_CODES,
  PLUGIN_CAPABILITY_SETTLED,
  markDeleted,
  type PluginActivationDescriptor,
  type PluginBundleDescriptor,
  type PluginManagerPort,
  type PluginPackageDescriptor,
  type PluginProfileEnablement,
} from '@ontology-harness/contracts';
import { PluginApi } from '../src/api/plugin-api.js';
import type { PluginActivationRecord } from '../src/models/plugin-activation.js';
import { createMemoryPluginStore } from '../src/repository/repository.js';
import {
  ACTOR,
  AUTO_ACTOR,
  NO_ROLE,
  createHarness,
  createPluginClientGateway as gatewayFactory,
  installSkillSuite,
  rowOf,
} from './helpers.js';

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

class MutableConfigPort implements PluginManagerPort {
  bundles: PluginBundleDescriptor[] = [];
  plugins: PluginPackageDescriptor[] = [];
  activations: PluginActivationDescriptor[] = [];
  profile: PluginProfileEnablement[] = [];

  listBundles(): readonly PluginBundleDescriptor[] {
    return this.bundles;
  }
  listPlugins(): readonly PluginPackageDescriptor[] {
    return this.plugins;
  }
  listActivations(): readonly PluginActivationDescriptor[] {
    return this.activations;
  }
  readProfileEnablement(): readonly PluginProfileEnablement[] {
    return this.profile;
  }
  installBundle(): never {
    throw new Error('未使用');
  }
  uninstallBundle(): never {
    throw new Error('未使用');
  }
  writeActivationOverride(): never {
    throw new Error('未使用');
  }
  awaitCapabilitySettled(): never {
    throw new Error('未使用');
  }
}

describe('FUNC-23 投影浏览与刷新', () => {
  it('刷新前无投影，刷新后按 PluginManagerPort 落库 4 组合包 / 7 插件 / 7 激活记录', () => {
    const harness = createHarness({ refresh: false });
    expect(harness.api.listPlugins(ACTOR).total).toBe(0);
    const paged = harness.api.refreshPluginList(ACTOR);
    expect(paged.total).toBe(7);
    expect(paged.page).toBe(1);
    expect(paged.pageSize).toBe(20);
    expect(paged.totalPages).toBe(1);
    expect(paged.rows.map((row) => row.pluginName)).toEqual([
      'core-audit',
      'core-graph',
      'kb-indexer',
      'kb-legacy',
      'legacy-bridge-plugin',
      'skill-lint',
      'skill-runner',
    ]);
    expect(harness.store.bundles.list()).toHaveLength(4);
    expect(harness.store.packages.list()).toHaveLength(7);
    expect(harness.store.activations.list()).toHaveLength(7);
    const row = rowOf(paged.rows, 'core-graph');
    expect(row).toMatchObject({
      bundleName: 'harness-core',
      bundleVersion: '1.0.0',
      installStatus: '已安装',
      enableStatus: '已启用',
      pluginName: 'core-graph',
      pluginVersion: '1.0.0',
      pluginDescription: '图谱投影',
      compatStatus: '兼容',
      pluginEnabledStatus: '未配置',
      configSource: '默认组合包',
    });
    expect(row.lastModifiedTime).toBeUndefined();
    const uninstalled = rowOf(paged.rows, 'skill-runner');
    expect(uninstalled.installStatus).toBe('未安装');
    expect(uninstalled.enableStatus).toBe('未启用');
    // 未配置描述字段不落库可选键
    expect(Object.hasOwn(rowOf(paged.rows, 'core-audit'), 'pluginDescription')).toBe(false);
    // 端口调用顺序：清单刷新读取 4 个查询方法
    expect(harness.port.calls.map((call) => call.method)).toEqual([
      'listBundles',
      'readProfileEnablement',
      'listPlugins',
      'listActivations',
    ]);
  });

  it('profile 启用状态覆盖 bundle.enableStatus，且重复刷新走更新分支', () => {
    const port = new MutableConfigPort();
    port.bundles = [
      { bundleName: 'b1', bundleVersion: '1.0.0', installStatus: '已安装', enableStatus: '已启用' },
    ];
    port.plugins = [
      { pluginName: 'p1', pluginVersion: '1.0.0', bundleName: 'b1', compatStatus: '兼容' },
    ];
    port.activations = [
      { pluginName: 'p1', enabledStatus: '启用', configSource: '用户覆盖', lastModifiedTime: '2026-12-30T00:00:00.000Z' },
    ];
    const store = createMemoryPluginStore();
    const api = new PluginApi(store, { port });
    api.refreshPluginList(ACTOR);
    const bundle = rowOf(api.listPlugins(ACTOR).rows, 'p1');
    expect(bundle.enableStatus).toBe('已启用');
    expect(bundle.pluginVersion).toBe('1.0.0');
    expect(rowOf(api.listPlugins(ACTOR).rows, 'p1').pluginEnabledStatus).toBe('启用');
    expect(rowOf(api.listPlugins(ACTOR).rows, 'p1').configSource).toBe('用户覆盖');

    port.profile = [{ bundleName: 'b1', enableStatus: '未启用' }];
    port.bundles = [
      {
        bundleName: 'b1',
        bundleVersion: '1.1.0',
        installStatus: '已安装',
        enableStatus: '已启用',
      },
    ];
    port.plugins = [
      {
        pluginName: 'p1',
        pluginVersion: '1.1.0',
        bundleName: 'b1',
        compatStatus: '兼容',
      },
    ];
    port.activations = [
      {
        pluginName: 'p1',
        enabledStatus: '禁用',
        configSource: '用户覆盖',
        lastModifiedTime: '2027-01-01T00:00:00.000Z',
      },
    ];
    const refreshed = api.refreshPluginList(ACTOR);
    expect(refreshed.rows).toHaveLength(1);
    expect(rowOf(refreshed.rows, 'p1')).toMatchObject({
      enableStatus: '未启用',
      pluginVersion: '1.1.0',
      pluginEnabledStatus: '禁用',
      configSource: '用户覆盖',
      lastModifiedTime: '2027-01-01T00:00:00.000Z',
    });
    expect(store.bundles.list()).toHaveLength(1);
    expect(store.packages.list()).toHaveLength(1);
    expect(store.activations.list()).toHaveLength(1);
  });

  it('运行时对象消失后刷新逻辑删除组合包/插件/激活记录且激活码唯一', () => {
    const port = new MutableConfigPort();
    port.bundles = [
      { bundleName: 'b1', bundleVersion: '1.0.0', installStatus: '已安装', enableStatus: '已启用' },
      { bundleName: 'b2', bundleVersion: '1.0.0', installStatus: '未安装', enableStatus: '未启用' },
    ];
    port.plugins = [
      { pluginName: 'p1', pluginVersion: '1.0.0', bundleName: 'b1', compatStatus: '兼容' },
      { pluginName: 'p2', pluginVersion: '1.0.0', bundleName: 'b2', compatStatus: '不兼容' },
    ];
    const store = createMemoryPluginStore();
    const api = new PluginApi(store, { port });
    api.refreshPluginList(ACTOR);
    expect(store.bundles.list()).toHaveLength(2);
    expect(store.activations.list()).toHaveLength(2);
    const codes = store.activations.list().map((item) => item.activationCode);
    expect(new Set(codes).size).toBe(2);

    port.bundles = [
      { bundleName: 'b2', bundleVersion: '1.0.0', installStatus: '未安装', enableStatus: '未启用' },
    ];
    port.plugins = [
      { pluginName: 'p2', pluginVersion: '1.0.0', bundleName: 'b2', compatStatus: '不兼容' },
    ];
    port.activations = [];
    const refreshed = api.refreshPluginList(ACTOR);
    expect(refreshed.total).toBe(1);
    expect(refreshed.rows[0]?.pluginName).toBe('p2');
    expect(refreshed.rows[0]?.pluginEnabledStatus).toBe('未配置');
    expect(store.bundles.list().map((item) => item.bundleName)).toEqual(['b2']);
    expect(store.packages.list().map((item) => item.pluginName)).toEqual(['p2']);
    expect(store.activations.list()).toHaveLength(1);
    expect(store.bundles.listAll().find((item) => item.bundleName === 'b1')?.flag).toBe(1);
    expect(store.packages.listAll().find((item) => item.pluginName === 'p1')?.flag).toBe(1);
    expect(store.activations.listAll().filter((item) => item.flag === 1)).toHaveLength(1);

    port.bundles = [];
    port.plugins = [];
    port.activations = [];
    expect(api.refreshPluginList(ACTOR).total).toBe(0);
    expect(store.bundles.list()).toEqual([]);
    expect(store.packages.list()).toEqual([]);
    expect(store.activations.list()).toEqual([]);
  });

  it('FUNC-23 清单支持过滤、空多选不限、关键词与分页校验', () => {
    const harness = createHarness();
    const api = harness.api;
    expect(api.listPlugins(ACTOR, { installStatus: ['已安装'] }).total).toBe(5);
    expect(api.listPlugins(ACTOR, { bundleEnableStatus: ['未启用'] }).rows.map((row) => row.pluginName)).toEqual([
      'skill-lint',
      'skill-runner',
    ]);
    expect(api.listPlugins(ACTOR, { compatStatus: ['不兼容'] }).total).toBe(2);
    expect(api.listPlugins(ACTOR, { pluginEnabledStatus: ['未配置'] }).total).toBe(7);
    expect(api.listPlugins(ACTOR, { pluginEnabledStatus: ['启用'] }).total).toBe(0);
    expect(api.listPlugins(ACTOR, { installStatus: [] }).total).toBe(7);
    expect(api.listPlugins(ACTOR, { bundleKeyword: '' }).total).toBe(7);
    expect(api.listPlugins(ACTOR, { bundleKeyword: 'SKILL' }).total).toBe(2);
    expect(api.listPlugins(ACTOR, { pluginKeyword: 'core' }).total).toBe(2);
    expect(api.listPlugins(ACTOR, { bundleKeyword: 'skill', compatStatus: ['兼容'] }).rows).toHaveLength(1);
    const paged = api.listPlugins(ACTOR, { page: 2, pageSize: 2 });
    expect(paged.total).toBe(7);
    expect(paged.totalPages).toBe(4);
    expect(paged.rows.map((row) => row.pluginName)).toEqual(['kb-indexer', 'kb-legacy']);
    expectDomainError(() => api.listPlugins(ACTOR, { page: 0 }), ERROR_CODES.INVALID_QUERY_PARAM, '页码必须是大于等于 1 的整数');
    expectDomainError(() => api.listPlugins(ACTOR, { pageSize: 101 }), ERROR_CODES.INVALID_QUERY_PARAM, '每页条数不得超过 100');
    expectDomainError(
      () => api.listPlugins(ACTOR, { installStatus: ['坏状态' as '已安装'] }),
      ERROR_CODES.INVALID_QUERY_PARAM,
      '安装状态不在允许范围内',
    );
    expectDomainError(
      () => api.listPlugins(ACTOR, { bundleEnableStatus: ['坏状态' as '已启用'] }),
      ERROR_CODES.INVALID_QUERY_PARAM,
      '组合包启用状态不在允许范围内',
    );
    expectDomainError(
      () => api.listPlugins(ACTOR, { compatStatus: ['坏状态' as '兼容'] }),
      ERROR_CODES.INVALID_QUERY_PARAM,
      '插件兼容状态不在允许范围内',
    );
    expectDomainError(
      () => api.listPlugins(ACTOR, { pluginEnabledStatus: ['坏状态' as '启用'] }),
      ERROR_CODES.INVALID_QUERY_PARAM,
      '插件项启用状态不在允许范围内',
    );
  });
});

describe('FUNC-24 安装/卸载组合包', () => {
  it('安装未安装组合包：状态转已安装、返回组合包与插件视图、投影刷新计数', () => {
    const harness = createHarness();
    const api = harness.api;
    const view = api.installBundle(ACTOR, { bundleName: 'skill-suite' });
    expect(view.bundle).toMatchObject({
      bundleName: 'skill-suite',
      bundleVersion: '1.2.0',
      installStatus: '已安装',
      enableStatus: '已启用',
      pluginCount: 2,
      compatibleCount: 1,
      incompatibleCount: 1,
    });
    expect(Object.hasOwn(view.bundle, 'bundleDescription')).toBe(false);
    expect(view.plugins.map((item) => item.pluginName)).toEqual(['skill-lint', 'skill-runner']);
    expect(view.plugins[0]).toEqual({
      pluginName: 'skill-lint',
      pluginVersion: '1.2.0',
      bundleName: 'skill-suite',
      compatStatus: '不兼容',
    });
    expect(view.plugins[1]?.pluginDescription).toBe('技能执行器');
    expect(view.projectionRefreshCount).toBe(2);
    const installIndex = harness.port.calls.findIndex((call) => call.method === 'installBundle');
    expect(harness.port.calls[installIndex]?.args).toEqual([{ bundleName: 'skill-suite' }]);
    expect(harness.port.calls[installIndex]?.ok).toBe(true);
    const refreshed = harness.port.calls.slice(installIndex + 1).map((call) => call.method);
    expect(refreshed).toEqual(['listBundles', 'readProfileEnablement', 'listPlugins', 'listActivations']);
    const rows = api.listPlugins(ACTOR, { bundleKeyword: 'skill-suite' }).rows;
    expect(rows.every((row) => row.installStatus === '已安装' && row.enableStatus === '已启用')).toBe(true);
  });

  it('安装可指定版本；重复安装已安装组合包被前置条件拒绝且不调用端口', () => {
    const harness = createHarness();
    const api = harness.api;
    const view = api.installBundle(ACTOR, { bundleName: 'skill-suite', bundleVersion: ' 1.3.0 ' });
    expect(view.bundle.bundleVersion).toBe('1.3.0');
    const callsBefore = harness.port.calls.length;
    expectDomainError(
      () => api.installBundle(ACTOR, { bundleName: 'harness-core' }),
      ERROR_CODES.PRECONDITION_FAILED,
      '组合包已安装，不允许重复安装',
    );
    expectDomainError(
      () => api.installBundle(ACTOR, { bundleName: 'skill-suite' }),
      ERROR_CODES.PRECONDITION_FAILED,
      '组合包已安装，不允许重复安装',
    );
    expect(harness.port.calls).toHaveLength(callsBefore);
    expectDomainError(
      () => api.installBundle(ACTOR, { bundleName: '   ' }),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '组合包名称不能为空',
    );
  });

  it('安装失败：已投影组合包落库安装失败态并抛出中文错误，重试可成功', () => {
    const harness = createHarness();
    const api = harness.api;
    harness.port.failNext('installBundle', '网络超时');
    expectDomainError(
      () => api.installBundle(ACTOR, { bundleName: 'skill-suite' }),
      ERROR_CODES.PLUGIN_BUNDLE_INSTALL_FAILED,
      '组合包安装失败：网络超时',
    );
    const failed = rowOf(api.listPlugins(ACTOR).rows, 'skill-runner');
    expect(failed.installStatus).toBe('安装失败');
    expect(failed.enableStatus).toBe('未启用');
    expect(harness.port.calls.at(-1)).toMatchObject({ method: 'installBundle', ok: false, error: '网络超时' });
    expect(harness.events.events).toEqual([]);
    // 安装失败前置允许重试
    const retried = api.installBundle(ACTOR, { bundleName: 'skill-suite' });
    expect(retried.bundle.installStatus).toBe('已安装');
    expect(rowOf(api.listPlugins(ACTOR).rows, 'skill-runner').installStatus).toBe('已安装');
  });

  it('安装不被目录收录的组合包失败：创建安装失败记录，保持未启用', () => {
    const harness = createHarness();
    harness.port.failNext('installBundle', '目录未收录');
    expectDomainError(
      () => harness.api.installBundle(ACTOR, { bundleName: 'ghost-bundle', bundleVersion: '0.1.0' }),
      ERROR_CODES.PLUGIN_BUNDLE_INSTALL_FAILED,
      '组合包安装失败：目录未收录',
    );
    const ghost = harness.store.bundles.list().find((item) => item.bundleName === 'ghost-bundle');
    expect(ghost).toMatchObject({
      bundleName: 'ghost-bundle',
      bundleVersion: '0.1.0',
      installStatus: '安装失败',
      enableStatus: '未启用',
    });
  });

  it('安装成功后投影刷新失败整体回滚并报端口不可用', () => {
    const harness = createHarness();
    harness.port.failNext('listBundles', '清单不可读');
    expectDomainError(
      () => harness.api.installBundle(ACTOR, { bundleName: 'skill-suite' }),
      ERROR_CODES.PLUGIN_MANAGER_UNAVAILABLE,
      '组合包安装后投影刷新失败：清单不可读',
    );
    expect(harness.store.bundles.list().find((item) => item.bundleName === 'skill-suite')?.installStatus).toBe('未安装');
  });

  it('卸载已安装组合包：状态转未安装、插件项保留投影并复位启用配置', () => {
    const harness = createHarness();
    const api = harness.api;
    installSkillSuite(harness);
    api.togglePlugin(ACTOR, { pluginName: 'skill-runner', action: '启用' });
    expect(rowOf(api.listPlugins(ACTOR).rows, 'skill-runner').configSource).toBe('用户覆盖');
    const result = api.uninstallBundle(ACTOR, { bundleName: 'skill-suite' });
    expect(result).toEqual({
      bundleName: 'skill-suite',
      installStatus: '未安装',
      removedPluginCount: 2,
      removedPluginNames: ['skill-lint', 'skill-runner'],
    });
    const runner = rowOf(api.listPlugins(ACTOR).rows, 'skill-runner');
    expect(runner.installStatus).toBe('未安装');
    expect(runner.enableStatus).toBe('未启用');
    expect(runner.pluginEnabledStatus).toBe('未配置');
    expect(runner.configSource).toBe('默认组合包');
    expect(runner.lastModifiedTime).toBeUndefined();
    const bundle = harness.store.bundles.list().find((item) => item.bundleName === 'skill-suite');
    expect(bundle).toMatchObject({ installStatus: '未安装', enableStatus: '未启用' });
    expect(harness.store.packages.list().filter((item) => item.bundleName === 'skill-suite')).toHaveLength(2);
    expect(harness.port.calls.filter((call) => call.method === 'uninstallBundle')).toHaveLength(1);
    expectDomainError(
      () => api.togglePlugin(ACTOR, { pluginName: 'skill-runner', action: '启用' }),
      ERROR_CODES.PRECONDITION_FAILED,
      '所属组合包未安装',
    );
    // 重新安装后启用配置保持默认，直至用户再次覆盖
    const reinstalled = api.installBundle(ACTOR, { bundleName: 'skill-suite' });
    expect(reinstalled.bundle.installStatus).toBe('已安装');
    expect(rowOf(api.listPlugins(ACTOR).rows, 'skill-runner').pluginEnabledStatus).toBe('未配置');
  });

  it('卸载前置条件与端口失败/投影刷新失败', () => {
    const harness = createHarness();
    const api = harness.api;
    expectDomainError(
      () => api.uninstallBundle(ACTOR, { bundleName: 'skill-suite' }),
      ERROR_CODES.PRECONDITION_FAILED,
      '组合包未安装，不允许卸载',
    );
    expectDomainError(
      () => api.uninstallBundle(ACTOR, { bundleName: '不存在' }),
      ERROR_CODES.PRECONDITION_FAILED,
      '组合包未安装，不允许卸载',
    );
    expectDomainError(
      () => api.uninstallBundle(ACTOR, { bundleName: '' }),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '组合包名称不能为空',
    );
    installSkillSuite(harness);
    harness.port.failNext('uninstallBundle', '卸载被拒');
    expectDomainError(
      () => api.uninstallBundle(ACTOR, { bundleName: 'skill-suite' }),
      ERROR_CODES.PLUGIN_MANAGER_UNAVAILABLE,
      '卸载组合包失败：卸载被拒',
    );
    expect(harness.store.bundles.list().find((item) => item.bundleName === 'skill-suite')?.installStatus).toBe('已安装');

    harness.port.failNext('listBundles', '清单不可读');
    expectDomainError(
      () => api.uninstallBundle(ACTOR, { bundleName: 'skill-suite' }),
      ERROR_CODES.PLUGIN_MANAGER_UNAVAILABLE,
      '组合包卸载后投影刷新失败：清单不可读',
    );
    // 事务回滚：领域投影仍为已安装
    expect(harness.store.bundles.list().find((item) => item.bundleName === 'skill-suite')?.installStatus).toBe('已安装');
  });
});

describe('FUNC-25 启用/停用插件项与 B-08 能力收敛', () => {
  it('启用/停用写回用户覆盖、同步收敛 B-08 并发布事件', () => {
    const harness = createHarness();
    const api = harness.api;
    installSkillSuite(harness);
    const enabled = api.togglePlugin(ACTOR, { pluginName: 'skill-runner', action: '启用' });
    expect(enabled).toMatchObject({
      pluginName: 'skill-runner',
      enabledStatus: '启用',
      configSource: '用户覆盖',
      capabilityStatus: '插件能力生效',
      settled: true,
      settledAt: ACTOR.now,
    });
    expect(enabled.activation).toMatchObject({
      pluginName: 'skill-runner',
      enabledStatus: '启用',
      configSource: '用户覆盖',
      lastModifiedTime: ACTOR.now,
    });
    const overrideCall = harness.port.calls.find((call) => call.method === 'writeActivationOverride');
    expect(overrideCall?.args).toEqual([
      { pluginName: 'skill-runner', enabledStatus: '启用', actorId: 'plugin-admin', now: ACTOR.now },
    ]);
    const settleCall = harness.port.calls.find((call) => call.method === 'awaitCapabilitySettled');
    expect(settleCall?.args).toEqual([
      {
        pluginName: 'skill-runner',
        enabledStatus: '启用',
        behaviorRef: 'B-08',
        triggeredBy: 'FUNC-25',
        occurredAt: ACTOR.now,
      },
    ]);
    expect(harness.events.events).toEqual([
      {
        eventName: PLUGIN_CAPABILITY_SETTLED,
        behaviorRef: 'B-08',
        triggeredBy: 'FUNC-25',
        pluginName: 'skill-runner',
        enabledStatus: '启用',
        capabilityStatus: '插件能力生效',
        configSource: '用户覆盖',
        occurredAt: ACTOR.now,
      },
    ]);
    expect(rowOf(api.listPlugins(ACTOR).rows, 'skill-runner')).toMatchObject({
      pluginEnabledStatus: '启用',
      configSource: '用户覆盖',
      lastModifiedTime: ACTOR.now,
    });

    const disabled = api.togglePlugin(ACTOR, { pluginName: 'skill-runner', action: '停用' });
    expect(disabled).toMatchObject({
      enabledStatus: '禁用',
      configSource: '用户覆盖',
      capabilityStatus: '插件能力撤销',
      settled: true,
    });
    expect(disabled.activation.activationCode).toBe(enabled.activation.activationCode);
    expect(harness.events.events).toHaveLength(2);
    expect(harness.events.events[1]).toMatchObject({
      eventName: PLUGIN_CAPABILITY_SETTLED,
      enabledStatus: '禁用',
      capabilityStatus: '插件能力撤销',
      configSource: '用户覆盖',
    });
    expect(api.getPluginCompatConfig(ACTOR, { pluginName: 'skill-runner' })).toMatchObject({
      pluginEnabledStatus: '禁用',
      configSource: '用户覆盖',
    });
  });

  it('同态启停幂等：重复启用/停用返回目标态、激活记录不重复且每次发布收敛事件', () => {
    const harness = createHarness();
    const api = harness.api;
    installSkillSuite(harness);
    const firstEnable = api.togglePlugin(ACTOR, { pluginName: 'skill-runner', action: '启用' });
    const secondEnable = api.togglePlugin(ACTOR, { pluginName: 'skill-runner', action: '启用' });
    for (const outcome of [firstEnable, secondEnable]) {
      expect(outcome).toMatchObject({
        pluginName: 'skill-runner',
        enabledStatus: '启用',
        configSource: '用户覆盖',
        capabilityStatus: '插件能力生效',
        settled: true,
        settledAt: ACTOR.now,
      });
      expect(outcome.activation).toMatchObject({
        pluginName: 'skill-runner',
        enabledStatus: '启用',
        configSource: '用户覆盖',
        lastModifiedTime: ACTOR.now,
      });
    }
    expect(secondEnable.activation.activationCode).toBe(firstEnable.activation.activationCode);
    expect(harness.store.activations.list().filter((item) => item.pluginName === 'skill-runner')).toHaveLength(1);
    expect(harness.events.events).toHaveLength(2);
    expect(harness.events.events.map((event) => event.enabledStatus)).toEqual(['启用', '启用']);

    const firstDisable = api.togglePlugin(ACTOR, { pluginName: 'skill-runner', action: '停用' });
    const secondDisable = api.togglePlugin(ACTOR, { pluginName: 'skill-runner', action: '停用' });
    for (const outcome of [firstDisable, secondDisable]) {
      expect(outcome).toMatchObject({
        pluginName: 'skill-runner',
        enabledStatus: '禁用',
        configSource: '用户覆盖',
        capabilityStatus: '插件能力撤销',
        settled: true,
        settledAt: ACTOR.now,
      });
    }
    expect(secondDisable.activation.activationCode).toBe(firstEnable.activation.activationCode);
    expect(harness.store.activations.list().filter((item) => item.pluginName === 'skill-runner')).toHaveLength(1);
    expect(harness.events.events).toHaveLength(4);
    expect(harness.events.events.map((event) => event.enabledStatus)).toEqual([
      '启用',
      '启用',
      '禁用',
      '禁用',
    ]);
    expect(harness.events.events.every((event) => event.configSource === '用户覆盖')).toBe(true);
    expect(rowOf(api.listPlugins(ACTOR).rows, 'skill-runner')).toMatchObject({
      pluginEnabledStatus: '禁用',
      configSource: '用户覆盖',
      lastModifiedTime: ACTOR.now,
    });
  });

  it('无激活记录时启用会新建激活记录且编码唯一', () => {
    const harness = createHarness();
    const api = harness.api;
    const existing = harness.store.activations.list().find((item) => item.pluginName === 'core-graph');
    expect(existing).toBeDefined();
    harness.store.activations.update(markDeleted(existing as PluginActivationRecord, { actorId: ACTOR.actorId, now: ACTOR.now ?? '' }));
    expect(() => api.getPluginCompatConfig(ACTOR, { pluginName: 'core-graph' })).not.toThrow();
    const toggled = api.togglePlugin(ACTOR, { pluginName: 'core-graph', action: '启用' });
    expect(toggled.activation.activationCode).not.toBe(existing?.activationCode);
    expect(harness.store.activations.list().filter((item) => item.pluginName === 'core-graph')).toHaveLength(1);
    expect(rowOf(api.listPlugins(ACTOR).rows, 'core-graph').pluginEnabledStatus).toBe('启用');
  });

  it('FUNC-25 前置：插件不存在/组合包未安装/兼容状态非兼容均拒绝', () => {
    const harness = createHarness();
    const api = harness.api;
    expectDomainError(
      () => api.togglePlugin(ACTOR, { pluginName: 'missing-plugin', action: '启用' }),
      ERROR_CODES.NOT_FOUND,
      '插件包不存在或已卸载',
    );
    expectDomainError(
      () => api.togglePlugin(ACTOR, { pluginName: 'skill-runner', action: '启用' }),
      ERROR_CODES.PRECONDITION_FAILED,
      '所属组合包未安装',
    );
    expectDomainError(
      () => api.togglePlugin(ACTOR, { pluginName: 'kb-legacy', action: '启用' }),
      ERROR_CODES.PLUGIN_INCOMPATIBLE,
      '插件兼容状态不为「兼容」',
    );
    expectDomainError(
      () => api.togglePlugin(ACTOR, { pluginName: 'legacy-bridge-plugin', action: '停用' }),
      ERROR_CODES.PLUGIN_INCOMPATIBLE,
      '插件兼容状态不为「兼容」',
    );
    installSkillSuite(harness);
    expectDomainError(
      () => api.togglePlugin(ACTOR, { pluginName: 'skill-lint', action: '启用' }),
      ERROR_CODES.PLUGIN_INCOMPATIBLE,
      '插件兼容状态不为「兼容」',
    );
    expectDomainError(
      () => api.togglePlugin(ACTOR, { pluginName: '   ', action: '启用' }),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '插件名称不能为空',
    );
    expectDomainError(
      () => api.togglePlugin(ACTOR, { pluginName: 'skill-runner', action: '切换' as '启用' }),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '操作动作仅支持启用或停用',
    );
    expect(harness.port.calls.filter((call) => call.method === 'writeActivationOverride')).toHaveLength(0);
    expect(harness.events.events).toEqual([]);
  });

  it('端口写回失败、能力收敛失败或未收敛均报 PLUGIN_MANAGER_UNAVAILABLE 且不改领域投影', () => {
    const harness = createHarness();
    const api = harness.api;
    installSkillSuite(harness);
    harness.port.failNext('writeActivationOverride', '写回失败');
    expectDomainError(
      () => api.togglePlugin(ACTOR, { pluginName: 'skill-runner', action: '启用' }),
      ERROR_CODES.PLUGIN_MANAGER_UNAVAILABLE,
      '写回插件启用配置失败：写回失败',
    );
    expect(rowOf(api.listPlugins(ACTOR).rows, 'skill-runner').pluginEnabledStatus).toBe('未配置');

    harness.port.failNext('awaitCapabilitySettled', '收敛超时');
    expectDomainError(
      () => api.togglePlugin(ACTOR, { pluginName: 'skill-runner', action: '启用' }),
      ERROR_CODES.PLUGIN_MANAGER_UNAVAILABLE,
      '插件能力收敛失败：收敛超时',
    );
    expect(rowOf(api.listPlugins(ACTOR).rows, 'skill-runner').pluginEnabledStatus).toBe('未配置');

    harness.port.overrideNextSettle({ settled: false });
    expectDomainError(
      () => api.togglePlugin(ACTOR, { pluginName: 'skill-runner', action: '启用' }),
      ERROR_CODES.PLUGIN_MANAGER_UNAVAILABLE,
      '插件能力生效未收敛',
    );
    expect(rowOf(api.listPlugins(ACTOR).rows, 'skill-runner').pluginEnabledStatus).toBe('未配置');
    expect(harness.events.events).toEqual([]);
  });

  it('端口可返回指定能力状态并透传到结果与事件', () => {
    const harness = createHarness();
    installSkillSuite(harness);
    harness.port.overrideNextSettle({ settled: true, capabilityStatus: '插件能力撤销' });
    const result = harness.api.togglePlugin(ACTOR, { pluginName: 'skill-runner', action: '启用' });
    expect(result.capabilityStatus).toBe('插件能力撤销');
    expect(harness.events.events[0]?.capabilityStatus).toBe('插件能力撤销');
  });
});

describe('FUNC-26 查看插件兼容性与配置', () => {
  it('默认配置：未配置 / 默认组合包无修改时间；覆盖后带激活码与摘要', () => {
    const harness = createHarness();
    const api = harness.api;
    const initial = api.getPluginCompatConfig(ACTOR, { pluginName: 'core-graph' });
    expect(initial).toMatchObject({
      pluginName: 'core-graph',
      pluginVersion: '1.0.0',
      bundleName: 'harness-core',
      pluginDescription: '图谱投影',
      compatStatus: '兼容',
      pluginEnabledStatus: '未配置',
      configSource: '默认组合包',
      configSummary: '插件 core-graph（1.0.0）｜所属组合包 harness-core｜兼容状态 兼容｜启用配置 未配置（默认组合包）',
    });
    expect(initial.activationCode).toBeDefined();
    expect(Object.hasOwn(initial, 'lastModifiedTime')).toBe(false);

    api.togglePlugin(ACTOR, { pluginName: 'core-graph', action: '启用' });
    const updated = api.getPluginCompatConfig(ACTOR, { pluginName: 'core-graph' });
    expect(updated).toMatchObject({
      pluginEnabledStatus: '启用',
      configSource: '用户覆盖',
      lastModifiedTime: ACTOR.now,
    });
    expect(updated.configSummary).toContain('启用配置 启用（用户覆盖）');
    expect(updated.activationCode).toBeDefined();
  });

  it('缺失激活记录与缺失描述字段、插件不存在', () => {
    const harness = createHarness();
    const api = harness.api;
    const legacyActivation = harness.store.activations.list().find((item) => item.pluginName === 'kb-legacy');
    harness.store.activations.update(markDeleted(legacyActivation as PluginActivationRecord, { actorId: ACTOR.actorId, now: ACTOR.now ?? '' }));
    const compat = api.getPluginCompatConfig(ACTOR, { pluginName: 'kb-legacy' });
    expect(compat.pluginEnabledStatus).toBe('未配置');
    expect(compat.configSource).toBe('默认组合包');
    expect(Object.hasOwn(compat, 'activationCode')).toBe(false);
    expect(Object.hasOwn(compat, 'lastModifiedTime')).toBe(false);

    const noDesc = api.getPluginCompatConfig(ACTOR, { pluginName: 'skill-lint' });
    expect(Object.hasOwn(noDesc, 'pluginDescription')).toBe(false);
    expect(noDesc.compatStatus).toBe('不兼容');
    expectDomainError(
      () => api.getPluginCompatConfig(ACTOR, { pluginName: 'nope' }),
      ERROR_CODES.NOT_FOUND,
      '插件包不存在或已卸载',
    );
    expectDomainError(
      () => api.getPluginCompatConfig(ACTOR, { pluginName: '' }),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '插件名称不能为空',
    );
  });
});

describe('权限守卫与 Client 网关', () => {
  it('无权限角色访问全部 D5 行为均被拒绝', () => {
    const harness = createHarness();
    const api = harness.api;
    const cases: [string, () => unknown, string][] = [
      ['FUNC-23', () => api.listPlugins(NO_ROLE), '浏览插件/组合包清单'],
      ['FUNC-23', () => api.refreshPluginList(NO_ROLE), '浏览插件/组合包清单'],
      ['FUNC-24', () => api.installBundle(NO_ROLE, { bundleName: 'skill-suite' }), '安装/卸载组合包'],
      ['FUNC-24', () => api.uninstallBundle(NO_ROLE, { bundleName: 'skill-suite' }), '安装/卸载组合包'],
      ['FUNC-25', () => api.togglePlugin(NO_ROLE, { pluginName: 'core-graph', action: '启用' }), '启用/停用插件项'],
      ['FUNC-26', () => api.getPluginCompatConfig(NO_ROLE, { pluginName: 'core-graph' }), '查看插件兼容性与配置'],
      ['Q-05', () => api.queryPluginStatus(NO_ROLE), '查询插件与组合包启用状态'],
      ['Q-05', () => api.exportPluginStatus(NO_ROLE, { format: 'CSV' }), '查询插件与组合包启用状态'],
    ];
    for (const [, work, behaviorName] of cases) {
      expectDomainError(work, ERROR_CODES.PERMISSION_DENIED, `缺少执行「${behaviorName}」所需的权限`);
    }
    // ROLE-AUTO-04 只有 B-08 权限，不等于拥有用户行为权限
    expectDomainError(() => api.listPlugins(AUTO_ACTOR), ERROR_CODES.PERMISSION_DENIED, '缺少执行「浏览插件/组合包清单」所需的权限');
    // 显式权限透传可放行
    const granted = { ...NO_ROLE, permissions: ['PERM-FUNC-23'] };
    expect(api.listPlugins(granted).total).toBe(7);
  });

  it('in-process Client 网关映射全部命令并透传权限信息', () => {
    const harness = createHarness();
    installSkillSuite(harness);
    const gateway = gatewayFactory(harness.api, ACTOR);
    expect(gateway.actor).toEqual({
      actorId: 'plugin-admin',
      roles: ['ROLE-05'],
      permissions: ['PERM-FUNC-23', 'PERM-FUNC-24', 'PERM-FUNC-25', 'PERM-FUNC-26', 'PERM-Q-05'],
    });
    expect(gateway.listPlugins().total).toBe(7);
    expect(gateway.refreshPluginList({ bundleKeyword: 'skill' }).total).toBe(2);
    const toggled = gateway.togglePlugin({ pluginName: 'skill-runner', action: '启用' });
    expect(toggled.enabledStatus).toBe('启用');
    expect(gateway.getPluginCompatConfig({ pluginName: 'skill-runner' }).pluginEnabledStatus).toBe('启用');
    const removed = gateway.uninstallBundle({ bundleName: 'skill-suite' });
    expect(removed.removedPluginNames).toEqual(['skill-lint', 'skill-runner']);
    const installed = gateway.installBundle({ bundleName: 'skill-suite', bundleVersion: '1.4.0' });
    expect(installed.bundle.bundleVersion).toBe('1.4.0');
    const queried = gateway.queryPluginStatus();
    expect(queried.reportRef).toBe('REP-05');
    expect(queried.total).toBe(7);
    const exported = gateway.exportPluginStatus({ format: 'CSV' });
    expect(exported.rowCount).toBe(7);
    expect(exported.content).toBeInstanceOf(Uint8Array);
    expect(() => gateway.listPlugins.call(gateway, { page: 0 })).toThrowError('页码必须是大于等于 1 的整数');
  });
});
