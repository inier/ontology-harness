import { describe, expect, it } from 'vitest';
import type {
  PluginActivationDescriptor,
  PluginBundleDescriptor,
  PluginPackageDescriptor,
} from '@ontology-harness/contracts';
import {
  LocalPluginManagerMock,
  type PluginManagerMockSeed,
} from '../src/integrations/plugin-manager-mock.js';

const SEED: PluginManagerMockSeed = {
  bundles: [
    {
      bundleName: 'alpha',
      bundleVersion: '1.0.0',
      bundleDescription: 'A 组合包',
      installStatus: '已安装',
      enableStatus: '已启用',
    },
    {
      bundleName: 'beta',
      bundleVersion: '2.0.0',
      installStatus: '未安装',
      enableStatus: '未启用',
    },
  ],
  profileEnablement: [{ bundleName: 'alpha', enableStatus: '未启用' }],
  plugins: [
    {
      pluginName: 'alpha-one',
      pluginVersion: '1.0.0',
      pluginDescription: '一项',
      bundleName: 'alpha',
      compatStatus: '兼容',
    },
    {
      pluginName: 'beta-one',
      pluginVersion: '2.0.0',
      bundleName: 'beta',
      compatStatus: '不兼容',
    },
  ],
  activations: [
    {
      pluginName: 'alpha-one',
      enabledStatus: '启用',
      configSource: '用户覆盖',
      lastModifiedTime: '2026-12-30T00:00:00.000Z',
    },
  ],
};

describe('LocalPluginManagerMock 契约', () => {
  it('种子初始化：profile 覆盖组合包启用状态，目录始终可列举全部插件，返回值均为克隆且调用有序记录', () => {
    const mock = new LocalPluginManagerMock(SEED);
    const bundles = mock.listBundles();
    expect(bundles).toEqual([
      {
        bundleName: 'alpha',
        bundleVersion: '1.0.0',
        bundleDescription: 'A 组合包',
        installStatus: '已安装',
        enableStatus: '未启用',
      },
      {
        bundleName: 'beta',
        bundleVersion: '2.0.0',
        installStatus: '未安装',
        enableStatus: '未启用',
      },
    ]);
    (bundles[0] as PluginBundleDescriptor & { enableStatus: string }).enableStatus = '篡改';
    expect(mock.listBundles()[0]?.enableStatus).toBe('未启用');

    const plugins = mock.listPlugins();
    expect(plugins.map((item) => item.pluginName)).toEqual(['alpha-one', 'beta-one']);
    (plugins[0] as PluginPackageDescriptor & { pluginVersion: string }).pluginVersion = '篡改';
    expect(mock.listPlugins()[0]?.pluginVersion).toBe('1.0.0');

    const activations = mock.listActivations();
    expect(activations).toHaveLength(1);
    (activations[0] as PluginActivationDescriptor & { enabledStatus: string }).enabledStatus = '禁用';
    expect(mock.listActivations()[0]?.enabledStatus).toBe('启用');

    expect(mock.readProfileEnablement()).toEqual([
      { bundleName: 'alpha', enableStatus: '未启用' },
      { bundleName: 'beta', enableStatus: '未启用' },
    ]);
    expect(mock.calls.map((call) => [call.seq, call.method, call.ok, call.args])).toEqual([
      [1, 'listBundles', true, []],
      [2, 'listBundles', true, []],
      [3, 'listPlugins', true, []],
      [4, 'listPlugins', true, []],
      [5, 'listActivations', true, []],
      [6, 'listActivations', true, []],
      [7, 'readProfileEnablement', true, []],
    ]);
  });

  it('setProfileEnablement 更新启用状态，未知组合包报错', () => {
    const mock = new LocalPluginManagerMock(SEED);
    mock.setProfileEnablement('alpha', '已启用');
    expect(mock.listBundles()[0]?.enableStatus).toBe('已启用');
    expect(mock.readProfileEnablement()[0]).toEqual({ bundleName: 'alpha', enableStatus: '已启用' });
    mock.setProfileEnablement('beta', '已启用');
    expect(mock.listBundles()[1]?.enableStatus).toBe('已启用');
    expect(() => mock.setProfileEnablement('ghost', '已启用')).toThrowError('plugin-manager: 未知组合包 ghost');
  });

  it('installBundle：未知/已安装拒绝并记录失败调用日志，成功安装更新版本、状态与 profile', () => {
    const mock = new LocalPluginManagerMock(SEED);
    expect(() => mock.installBundle({ bundleName: 'ghost' })).toThrowError('plugin-manager: 未知组合包 ghost');
    expect(() => mock.installBundle({ bundleName: 'alpha' })).toThrowError('plugin-manager: 组合包已安装：alpha');
    const failedCalls = mock.calls.filter((call) => !call.ok);
    expect(failedCalls.map((call) => call.error)).toEqual([
      'plugin-manager: 未知组合包 ghost',
      'plugin-manager: 组合包已安装：alpha',
    ]);
    expect(failedCalls.every((call) => call.method === 'installBundle')).toBe(true);

    const result = mock.installBundle({ bundleName: ' beta ', bundleVersion: ' 2.1.0 ' });
    expect(result.bundle).toMatchObject({
      bundleName: 'beta',
      bundleVersion: '2.1.0',
      installStatus: '已安装',
      enableStatus: '已启用',
    });
    expect(result.plugins).toEqual([
      {
        pluginName: 'beta-one',
        pluginVersion: '2.0.0',
        bundleName: 'beta',
        compatStatus: '不兼容',
      },
    ]);
    expect(mock.listBundles()[1]).toMatchObject({
      bundleVersion: '2.1.0',
      installStatus: '已安装',
      enableStatus: '已启用',
    });
    expect(mock.readProfileEnablement()[1]).toEqual({ bundleName: 'beta', enableStatus: '已启用' });
    expect(mock.listActivations()).toHaveLength(1);

    const fresh = new LocalPluginManagerMock(SEED);
    const keptVersion = fresh.installBundle({ bundleName: 'beta', bundleVersion: '   ' });
    expect(keptVersion.bundle.bundleVersion).toBe('2.0.0');
  });

  it('uninstallBundle：未安装/未知拒绝，成功置未安装未启用并删除其下插件激活记录', () => {
    const mock = new LocalPluginManagerMock(SEED);
    expect(() => mock.uninstallBundle('ghost')).toThrowError('plugin-manager: 未知组合包 ghost');
    expect(() => mock.uninstallBundle('beta')).toThrowError('plugin-manager: 组合包未安装：beta');

    const alpha = mock.uninstallBundle('alpha');
    expect(alpha).toEqual({
      bundleName: 'alpha',
      installStatus: '未安装',
      removedPluginNames: ['alpha-one'],
    });
    expect(mock.listBundles()[0]).toMatchObject({ installStatus: '未安装', enableStatus: '未启用' });
    expect(mock.readProfileEnablement()[0]).toEqual({ bundleName: 'alpha', enableStatus: '未启用' });
    expect(mock.listActivations()).toEqual([]);

    mock.installBundle({ bundleName: 'beta' });
    expect(mock.uninstallBundle('beta')).toEqual({
      bundleName: 'beta',
      installStatus: '未安装',
      removedPluginNames: ['beta-one'],
    });
    expect(mock.listBundles()[1]).toMatchObject({ installStatus: '未安装', enableStatus: '未启用' });
  });

  it('writeActivationOverride：校验插件存在且所属组合包已安装，写回用户覆盖与修改时间', () => {
    const mock = new LocalPluginManagerMock(SEED);
    expect(() =>
      mock.writeActivationOverride({ pluginName: 'ghost', enabledStatus: '启用' }),
    ).toThrowError('plugin-manager: 未知插件项 ghost');
    expect(() =>
      mock.writeActivationOverride({ pluginName: 'beta-one', enabledStatus: '启用' }),
    ).toThrowError('plugin-manager: 插件项所属组合包未安装：beta-one');

    const written = mock.writeActivationOverride({
      pluginName: 'alpha-one',
      enabledStatus: '禁用',
      actorId: 'admin',
      now: '2027-01-01T08:00:00.000Z',
    });
    expect(written).toEqual({
      pluginName: 'alpha-one',
      enabledStatus: '禁用',
      configSource: '用户覆盖',
      lastModifiedTime: '2027-01-01T08:00:00.000Z',
    });
    expect(mock.listActivations()).toEqual([
      {
        pluginName: 'alpha-one',
        enabledStatus: '禁用',
        configSource: '用户覆盖',
        lastModifiedTime: '2027-01-01T08:00:00.000Z',
      },
    ]);

    const defaultNow = mock.writeActivationOverride({ pluginName: 'alpha-one', enabledStatus: '启用' });
    expect(defaultNow.lastModifiedTime).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(defaultNow.enabledStatus).toBe('启用');
  });

  it('awaitCapabilitySettled：校验已安装插件，按启用状态推导能力生效/撤销并支持一次性覆盖', () => {
    const mock = new LocalPluginManagerMock(SEED);
    const request = {
      pluginName: 'alpha-one',
      enabledStatus: '启用' as const,
      behaviorRef: 'B-08' as const,
      triggeredBy: 'FUNC-25' as const,
      occurredAt: '2027-01-01T08:00:00.000Z',
    };
    expect(() =>
      mock.awaitCapabilitySettled({ ...request, pluginName: 'ghost' }),
    ).toThrowError('plugin-manager: 未知插件项 ghost');
    expect(() =>
      mock.awaitCapabilitySettled({ ...request, pluginName: 'beta-one' }),
    ).toThrowError('plugin-manager: 插件项所属组合包未安装：beta-one');

    expect(mock.awaitCapabilitySettled(request)).toEqual({
      pluginName: 'alpha-one',
      enabledStatus: '启用',
      capabilityStatus: '插件能力生效',
      settled: true,
      settledAt: '2027-01-01T08:00:00.000Z',
    });
    expect(mock.awaitCapabilitySettled({ ...request, enabledStatus: '禁用' })).toMatchObject({
      capabilityStatus: '插件能力撤销',
      settled: true,
    });
    expect(mock.awaitCapabilitySettled({ ...request, enabledStatus: '未配置' })).toMatchObject({
      capabilityStatus: '插件能力撤销',
    });

    mock.overrideNextSettle({ settled: true, capabilityStatus: '插件能力撤销' });
    expect(mock.awaitCapabilitySettled(request)).toMatchObject({
      capabilityStatus: '插件能力撤销',
      settled: true,
    });
    expect(mock.awaitCapabilitySettled(request)).toMatchObject({
      capabilityStatus: '插件能力生效',
      settled: true,
    });

    mock.overrideNextSettle({ settled: false });
    expect(mock.awaitCapabilitySettled(request)).toMatchObject({
      capabilityStatus: '插件能力生效',
      settled: false,
    });
    expect(mock.awaitCapabilitySettled(request).settled).toBe(true);
  });

  it('failNext 仅拦截指定方法的下一次调用，失败同样记录调用日志，后续调用恢复', () => {
    const mock = new LocalPluginManagerMock(SEED);
    mock.failNext('uninstallBundle', '卸载端口故障');
    expect(mock.listBundles()).toHaveLength(2);
    expect(() => mock.uninstallBundle('alpha')).toThrowError('卸载端口故障');
    const failed = mock.calls.at(-1);
    expect(failed).toMatchObject({
      seq: 2,
      method: 'uninstallBundle',
      args: ['alpha'],
      ok: false,
      error: '卸载端口故障',
    });
    expect(mock.listBundles()[0]?.installStatus).toBe('已安装');
    expect(mock.uninstallBundle('alpha').installStatus).toBe('未安装');

    mock.failNext('listBundles', '清单故障');
    expect(() => mock.listBundles()).toThrowError('清单故障');
    expect(mock.calls.at(-1)).toMatchObject({ method: 'listBundles', ok: false, error: '清单故障' });
    expect(mock.listBundles()).toHaveLength(2);
  });

  it('空种子可构造，读方法返回空集合', () => {
    const mock = new LocalPluginManagerMock();
    expect(mock.listBundles()).toEqual([]);
    expect(mock.listPlugins()).toEqual([]);
    expect(mock.listActivations()).toEqual([]);
    expect(mock.readProfileEnablement()).toEqual([]);
    expect(mock.calls).toHaveLength(4);
  });
});
