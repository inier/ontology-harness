import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  PLUGIN_CAPABILITY_SETTLED,
  REP05_COLUMN_LABELS,
  REP05_RESULT_COLUMNS,
  isDomainError,
  type InstallPluginBundleView,
  type PluginCompatConfigView,
  type PluginListRowView,
  type PluginManagerPort,
  type PluginStatusQueryView,
  type PagedView,
  type TogglePluginView,
  type UninstallPluginBundleView,
} from '@ontology-harness/contracts';
import {
  LocalPluginManagerMock,
  createJsonFilePluginStore,
  createPluginClientGateway,
  type PluginApi,
} from '@ontology-harness/plugin-extension';
import { createPluginUiController } from '@ontology-harness/ui-plugin';
import {
  PLUGIN_DEMO_ACTOR,
  auditFunctionalBlocks,
  createFunctionalBlockSeed,
  mountPluginHost,
  type MountedPluginHost,
} from '../src/index.js';

function toolOf(host: MountedPluginHost, name: string) {
  const tool = host.tools.find((item) => item.name === name);
  if (!tool) throw new Error(`缺少工具 ${name}`);
  return tool;
}

function domainErrorCode(work: () => unknown): string {
  try {
    work();
  } catch (error) {
    if (isDomainError(error)) return error.code;
    throw error;
  }
  throw new Error('预期抛出 DomainError');
}

describe('插件扩展域集成：Host 服务 + Client 控制器 + plugin_* 工具同源一致', () => {
  it('Client 两屏主路径驱动同一 Host 投影，8 个工具输出与 UI 视图一致', async () => {
    const host = mountPluginHost();
    const gateway = createPluginClientGateway(host.api, PLUGIN_DEMO_ACTOR);
    const ui = createPluginUiController(gateway);

    const expectedBehaviorRefs: Record<string, string> = {
      plugin_bundle_list: 'FUNC-23',
      plugin_bundle_refresh: 'FUNC-23',
      plugin_bundle_install: 'FUNC-24',
      plugin_bundle_uninstall: 'FUNC-24',
      plugin_toggle: 'FUNC-25',
      plugin_compat_config: 'FUNC-26',
      plugin_status_query: 'Q-05',
      plugin_status_export: 'Q-05',
    };
    expect(new Map(host.tools.map((tool) => [tool.name, tool.behaviorRef]))).toEqual(
      new Map(Object.entries(expectedBehaviorRefs)),
    );

    const refreshed = ui.invoke('frmPluginManager', 'actPluginRefresh');
    expect(refreshed.ok).toBe(true);
    expect(refreshed.message).toBe('清单已刷新：共 7 条');

    const listOut = (await toolOf(host, 'plugin_bundle_list').execute({})) as PagedView<PluginListRowView>;
    expect(listOut.total).toBe(7);
    expect(listOut.rows).toHaveLength(7);
    expect(listOut.rows.map((row) => row.pluginName).sort()).toEqual(
      ui.pluginManager.state().rows.map((row) => row.pluginName).sort(),
    );

    const queryTool = toolOf(host, 'plugin_status_query');
    const queryOut = (await queryTool.execute({ page: 1, pageSize: 20 })) as PluginStatusQueryView;
    const queryResult = ui.invoke('frmPluginQuery', 'actPluginQuery');
    expect(queryResult.ok).toBe(true);
    expect(queryOut.total).toBe(7);
    expect(queryOut.columns).toEqual(ui.pluginQuery.state().columns);
    expect(queryOut.columns).toEqual(REP05_RESULT_COLUMNS);
    expect(queryOut.columns).toHaveLength(14);
    expect(REP05_COLUMN_LABELS[queryOut.columns[11] as keyof typeof REP05_COLUMN_LABELS]).toBe('插件项启用状态');
    expect(queryOut.summary).toEqual(ui.pluginQuery.state().summary);
    expect(queryOut.summary).toEqual({ totalBundles: 4, installedBundles: 3, incompatiblePlugins: 2 });

    const rendered = queryTool.output.render({}, queryOut);
    expect(rendered).toHaveLength(1);
    expect(JSON.parse(rendered[0]?.text ?? 'null')).toEqual(queryOut);
    expect(Object.getPrototypeOf(queryOut)).toBe(Object.prototype);
    for (const row of queryOut.rows) {
      for (const value of Object.values(row)) expect(value).not.toBeUndefined();
    }

    const exportTool = toolOf(host, 'plugin_status_export');
    const toolExport = (await exportTool.execute({ format: 'CSV' })) as {
      format: string;
      fileName: string;
      mimeType: string;
      content: number[];
      rowCount: number;
    };
    const gatewayExport = gateway.exportPluginStatus({ format: 'CSV' });
    expect(Array.isArray(toolExport.content)).toBe(true);
    expect(Buffer.from(toolExport.content)).toEqual(Buffer.from(gatewayExport.content));
    expect(toolExport.rowCount).toBe(7);
    expect(toolExport.fileName).toBe('REP-05-插件与组合包启用状态.csv');
    expect(JSON.parse(exportTool.output.render({}, toolExport)[0]?.text ?? 'null')).toEqual(toolExport);

    const filtered = (await queryTool.execute({ compatStatus: ['不兼容'] })) as PluginStatusQueryView;
    expect(filtered.total).toBe(2);
    expect(filtered.rows.map((row) => row.pluginName).sort()).toEqual([
      'legacy-bridge-plugin',
      'skill-lint',
    ]);

    const installed = (await toolOf(host, 'plugin_bundle_install').execute({
      bundleName: 'skill-suite',
      bundleVersion: '1.6.0',
    })) as InstallPluginBundleView;
    expect(installed.bundle.bundleName).toBe('skill-suite');
    expect(installed.bundle.installStatus).toBe('已安装');
    expect(installed.projectionRefreshCount).toBe(2);

    const toggled = (await toolOf(host, 'plugin_toggle').execute({
      pluginName: 'skill-runner',
      action: '启用',
    })) as TogglePluginView;
    expect(toggled.enabledStatus).toBe('启用');
    expect(toggled.configSource).toBe('用户覆盖');
    expect(toggled.capabilityStatus).toBe('插件能力生效');
    expect(toggled.settled).toBe(true);

    const compat = (await toolOf(host, 'plugin_compat_config').execute({
      pluginName: 'skill-runner',
    })) as PluginCompatConfigView;
    expect(compat.compatStatus).toBe('兼容');
    expect(compat.pluginEnabledStatus).toBe('启用');
    expect(compat.configSource).toBe('用户覆盖');
    expect(compat.configSummary).toContain('启用（用户覆盖）');

    const uiQuery = ui.invoke('frmPluginQuery', 'actPluginQuery');
    expect(uiQuery.ok).toBe(true);
    const uiRunner = ui.pluginQuery.state().rows.find((row) => row.pluginName === 'skill-runner');
    expect(uiRunner).toMatchObject({
      bundleName: 'skill-suite',
      installStatus: '已安装',
      pluginEnabledStatus: '启用',
      configSource: '用户覆盖',
    });

    const uninstalled = (await toolOf(host, 'plugin_bundle_uninstall').execute({
      bundleName: 'knowledge-suite',
    })) as UninstallPluginBundleView;
    expect(uninstalled.removedPluginCount).toBe(2);
    expect(uninstalled.removedPluginNames).toEqual(['kb-indexer', 'kb-legacy']);

    await expect(queryTool.execute({ page: '1' })).rejects.toThrow('工具参数「page」必须是数字');
    await expect(queryTool.execute({ installStatus: '已安装' })).rejects.toThrow(
      '工具参数「installStatus」必须是数组',
    );
    await expect(
      toolOf(host, 'plugin_bundle_install').execute({ bundleName: '   ' }),
    ).rejects.toThrow('工具参数「bundleName」必须是非空字符串');
    await expect(exportTool.execute({ format: 'PDF' })).rejects.toThrow(
      '工具参数「format」取值不在模型枚举范围内',
    );
    await expect(toolOf(host, 'plugin_toggle').execute({ pluginName: 'skill-runner' })).rejects.toThrow(
      '工具参数「action」必须是非空字符串',
    );
    host.dispose();
  });
});

describe('插件扩展域集成：JSON 文件仓储跨实例持久化', () => {
  it('安装与启用配置落盘，重启后新 Host 实例直接从文件恢复投影与用户覆盖', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'plugin-extension-store-'));
    try {
      const dataFile = path.join(dir, 'data', 'plugin-extension.json');
      const host1 = mountPluginHost({ store: createJsonFilePluginStore(dataFile) });
      host1.api.refreshPluginList(PLUGIN_DEMO_ACTOR);
      host1.api.installBundle(PLUGIN_DEMO_ACTOR, { bundleName: 'skill-suite', bundleVersion: '1.6.0' });
      host1.api.togglePlugin(PLUGIN_DEMO_ACTOR, { pluginName: 'skill-runner', action: '启用' });
      host1.dispose();

      expect(existsSync(dataFile)).toBe(true);
      const persisted = JSON.parse(readFileSync(dataFile, 'utf8')) as {
        packages: { pluginName: string }[];
        bundles: { bundleName: string; installStatus: string; enableStatus: string }[];
        activations: { pluginName: string; enabledStatus: string; configSource: string }[];
      };
      expect(persisted.packages).toHaveLength(7);
      expect(persisted.bundles).toHaveLength(4);
      expect(persisted.activations).toHaveLength(7);
      expect(persisted.bundles.find((bundle) => bundle.bundleName === 'skill-suite')).toMatchObject({
        installStatus: '已安装',
        enableStatus: '已启用',
      });
      expect(persisted.activations.find((item) => item.pluginName === 'skill-runner')).toMatchObject({
        enabledStatus: '启用',
        configSource: '用户覆盖',
      });

      const host2 = mountPluginHost({ store: createJsonFilePluginStore(dataFile) });
      const gateway2 = createPluginClientGateway(host2.api, PLUGIN_DEMO_ACTOR);
      const list = gateway2.listPlugins({});
      expect(list.total).toBe(7);
      const runnerRow = list.rows.find((row) => row.pluginName === 'skill-runner');
      expect(runnerRow).toMatchObject({
        bundleName: 'skill-suite',
        bundleVersion: '1.6.0',
        installStatus: '已安装',
        enableStatus: '已启用',
        pluginEnabledStatus: '启用',
        configSource: '用户覆盖',
      });
      const legacyRows = list.rows.filter((row) => row.pluginName !== 'skill-runner');
      expect(legacyRows.every((row) => row.pluginEnabledStatus === '未配置')).toBe(true);

      const query = gateway2.queryPluginStatus({});
      expect(query.total).toBe(7);
      expect(query.summary).toEqual({ totalBundles: 4, installedBundles: 4, incompatiblePlugins: 2 });
      const queriedRunner = query.rows.find((row) => row.pluginName === 'skill-runner');
      expect(queriedRunner?.pluginEnabledStatus).toBe('启用');
      expect(queriedRunner?.configSource).toBe('用户覆盖');
      host2.dispose();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('插件扩展域集成：功能块组合包独立契约与 D5-OPEN-05 缺失登记', () => {
  it('声明核对通过，Agent 应用缺失只登记不虚构；三个功能块独立启停卸载互不影响', () => {
    const report = auditFunctionalBlocks();
    expect(report.passed).toBe(true);
    expect(report.blocks.map((block) => block.blockId)).toEqual([
      'ontology-modeling',
      'knowledge-base',
      'skill-management',
    ]);
    expect(report.pluginExtension.passed).toBe(true);
    expect(report.absentBlocks.map((block) => `${block.blockId}:${block.openItem}`)).toEqual([
      'agent:D5-OPEN-05',
    ]);
    expect(report.profile.issues).toEqual([]);
    expect(report.profile.hostToolsCount).toBe(40);

    const seed = createFunctionalBlockSeed(report);
    expect(seed.bundles?.map((bundle) => bundle.bundleName)).toEqual([
      '@ontology-harness/ontology-harness-bundle',
      '@ontology-harness/knowledge-base-bundle',
      '@ontology-harness/skill-management-bundle',
    ]);
    expect([...(seed.bundles ?? []), ...(seed.plugins ?? [])].every((item) => !JSON.stringify(item).includes('agent'))).toBe(
      true,
    );

    const host = mountPluginHost({ seed });
    const gateway = createPluginClientGateway(host.api, PLUGIN_DEMO_ACTOR);
    const ui = createPluginUiController(gateway);
    expect(ui.invoke('frmPluginManager', 'actPluginRefresh').message).toBe('清单已刷新：共 6 条');
    const rowOf = (pluginName: string) =>
      ui.pluginManager.state().rows.find((row) => row.pluginName === pluginName);

    ui.pluginManager.select('@ontology-harness/ui-skill');
    const enabled = ui.invoke('frmPluginManager', 'actPluginToggle');
    expect(enabled.ok).toBe(true);
    expect(enabled.message).toBe('插件项已启用：@ontology-harness/ui-skill（启用，插件能力生效）');
    expect(rowOf('@ontology-harness/ui-skill')).toMatchObject({
      pluginEnabledStatus: '启用',
      configSource: '用户覆盖',
    });
    expect(
      ui.pluginManager
        .state()
        .rows.filter((row) => row.pluginName !== '@ontology-harness/ui-skill')
        .every((row) => row.pluginEnabledStatus === '未配置' && row.configSource === '默认组合包'),
    ).toBe(true);

    ui.pluginManager.select('@ontology-harness/ui-skill');
    const disabled = ui.invoke('frmPluginManager', 'actPluginToggle');
    expect(disabled.ok).toBe(true);
    expect(disabled.message).toBe('插件项已停用：@ontology-harness/ui-skill（禁用，插件能力撤销）');
    expect(rowOf('@ontology-harness/ui-skill')).toMatchObject({
      pluginEnabledStatus: '禁用',
      configSource: '用户覆盖',
    });

    const uninstallable = ui.pluginManager
      .state()
      .rows.find((row) => row.bundleName === '@ontology-harness/knowledge-base-bundle');
    expect(uninstallable).toBeDefined();
    ui.pluginManager.select(uninstallable?.pluginName);
    const uninstalled = ui.invoke('frmPluginManager', 'actPluginUninstall');
    expect(uninstalled.ok).toBe(true);
    expect(uninstalled.message).toBe(
      '组合包已卸载：@ontology-harness/knowledge-base-bundle（移除插件 2 个：@ontology-harness/knowledge-base、@ontology-harness/ui-knowledge）',
    );
    expect(ui.pluginManager.state().total).toBe(6);
    expect(
      ui.pluginManager
        .state()
        .rows.filter((row) => row.bundleName === '@ontology-harness/knowledge-base-bundle')
        .every(
          (row) =>
            row.installStatus === '未安装' &&
            row.enableStatus === '未启用' &&
            row.pluginEnabledStatus === '未配置' &&
            row.configSource === '默认组合包' &&
            row.lastModifiedTime === undefined,
        ),
    ).toBe(true);
    expect(rowOf('@ontology-harness/ui-skill')).toMatchObject({
      pluginEnabledStatus: '禁用',
      configSource: '用户覆盖',
    });
    expect(rowOf('@ontology-harness/ontology-modeling')).toMatchObject({
      installStatus: '已安装',
      pluginEnabledStatus: '未配置',
    });
    expect(
      domainErrorCode(() =>
        gateway.togglePlugin({ pluginName: '@ontology-harness/knowledge-base', action: '启用' }),
      ),
    ).toBe(ERROR_CODES.PRECONDITION_FAILED);
    host.dispose();
  });
});

describe('插件扩展域集成：B-08 事件经宿主 ctx.emit 通道发布', () => {
  it('启停成功各发一条事件，前置拒绝不发布事件', () => {
    const host = mountPluginHost({ useContextEmit: true });
    const actor = PLUGIN_DEMO_ACTOR;
    host.api.refreshPluginList(actor);
    host.api.installBundle(actor, { bundleName: 'skill-suite' });

    const incompatibleError = (() => {
      try {
        host.api.togglePlugin(actor, { pluginName: 'skill-lint', action: '启用' });
        return null;
      } catch (error) {
        return error;
      }
    })();
    expect(isDomainError(incompatibleError)).toBe(true);
    expect(isDomainError(incompatibleError) ? incompatibleError.code : '').toBe(ERROR_CODES.PLUGIN_INCOMPATIBLE);
    expect(host.events).toEqual([]);

    host.api.togglePlugin(actor, { pluginName: 'skill-runner', action: '启用' });
    host.api.togglePlugin(actor, { pluginName: 'skill-runner', action: '停用' });
    const events = host.events.filter(
      (event) => event.eventName === PLUGIN_CAPABILITY_SETTLED,
    );
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      eventName: PLUGIN_CAPABILITY_SETTLED,
      behaviorRef: 'B-08',
      triggeredBy: 'FUNC-25',
      pluginName: 'skill-runner',
      enabledStatus: '启用',
      capabilityStatus: '插件能力生效',
      configSource: '用户覆盖',
      occurredAt: actor.now,
    });
    expect(events[1]).toMatchObject({
      eventName: PLUGIN_CAPABILITY_SETTLED,
      pluginName: 'skill-runner',
      enabledStatus: '禁用',
      capabilityStatus: '插件能力撤销',
    });
    host.dispose();
  });
});

describe('插件扩展域集成：端口注入与默认端口隔离', () => {
  it('mountPluginHost 显式传入的 LocalPluginManagerMock 被 Host 服务实际使用', () => {
    const seed = createFunctionalBlockSeed();
    const port = new LocalPluginManagerMock(seed);
    const host = mountPluginHost({ port });
    expect(host.port).toBe(port);
    expect(host.api.refreshPluginList(PLUGIN_DEMO_ACTOR).total).toBe(6);
    expect(port.calls.some((call) => call.method === 'listPlugins')).toBe(true);
    const api: PluginApi = host.api;
    expect(api.queryPluginStatus(PLUGIN_DEMO_ACTOR).summary.totalBundles).toBe(3);
    host.dispose();
  });

  it('mountPluginHost 对非 LocalPluginManagerMock 的自定义端口显式抛错而不静默丢弃', () => {
    const customPort: PluginManagerPort = {
      listBundles: () => [],
      listPlugins: () => [],
      listActivations: () => [],
      readProfileEnablement: () => [],
      installBundle: () => {
        throw new Error('自定义端口不应被调用');
      },
      uninstallBundle: () => {
        throw new Error('自定义端口不应被调用');
      },
      writeActivationOverride: () => {
        throw new Error('自定义端口不应被调用');
      },
      awaitCapabilitySettled: () => {
        throw new Error('自定义端口不应被调用');
      },
    };
    expect(() => mountPluginHost({ port: customPort })).toThrow(TypeError);
    expect(() => mountPluginHost({ port: customPort })).toThrow(
      'demo-host 仅支持 LocalPluginManagerMock 端口替身，不支持注入其他 PluginManagerPort 实现',
    );
    expect(() => mountPluginHost({ config: { port: customPort } })).toThrow(
      'demo-host 仅支持 LocalPluginManagerMock 端口替身，不支持注入其他 PluginManagerPort 实现',
    );
  });
});
