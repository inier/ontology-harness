import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BEHAVIOR_IDS,
  ERROR_CODES,
  findBehavior,
  findRole,
  InMemoryPluginEventSink,
  PERMISSION_IDS,
  permissionsOfRoles,
  PLUGIN_BUNDLE_ENABLE_STATUSES,
  PLUGIN_BUNDLE_ENABLE_STATUS_DEFAULT,
  PLUGIN_CAPABILITY_SETTLED,
  PLUGIN_COMPAT_STATUSES,
  PLUGIN_COMPAT_STATUS_DEFAULT,
  PLUGIN_CONFIG_SOURCES,
  PLUGIN_CONFIG_SOURCE_DEFAULT,
  PLUGIN_ENABLED_STATUSES,
  PLUGIN_ENABLED_STATUS_DEFAULT,
  PLUGIN_INSTALL_STATUSES,
  PLUGIN_INSTALL_STATUS_DEFAULT,
  PLUGIN_PACKAGE_LIFECYCLE,
  REP05_ALIAS,
  REP05_BEHAVIOR_REF,
  REP05_COLUMN_LABELS,
  REP05_EXPORT_FORMATS,
  REP05_ID,
  REP05_JOINS,
  REP05_ORDER_BY,
  REP05_PAGINATION,
  REP05_PAGE_SIZE_OPTIONS,
  REP05_PARAMETERS,
  REP05_PRE_AGGREGATION,
  REP05_RESULT_COLUMNS,
  REP05_SOURCES,
  REP05_SUPPLEMENT_SOURCE_REF,
  REP05_SUMMARY_METRICS,
  type PluginCapabilitySettledEvent,
  type PluginManagerPort,
} from '../src/index.js';

const M1_PATH = new URL('../../../../yaml/m1-object-model.yaml', import.meta.url);
const M2_PATH = new URL('../../../../yaml/m2-behavior-model.yaml', import.meta.url);
const M5_PATH = new URL('../../../../yaml/m5-actor-model.yaml', import.meta.url);
const M7_PATH = new URL('../../../../yaml/m7-report-model.yaml', import.meta.url);

/** 取 yaml 中某个顶层 id 块的行区间（受限解析：只按 "- id:" 边界切块，不引入 YAML 依赖） */
function yamlBlock(path: URL, id: string): string {
  const lines = readFileSync(path, 'utf8').split(/\r?\n/);
  const start = lines.findIndex((line) => line === `- id: ${id}`);
  expect(start, `${id} 应存在于 ${path.pathname}`).toBeGreaterThanOrEqual(0);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('- id: '));
  return [lines[start], ...(end < 0 ? rest : rest.slice(0, end))].join('\n');
}

describe('Slice 7 插件扩展域枚举与默认值逐字对齐 yaml/m1', () => {
  it('插件包兼容状态与生命周期逐字取自 AGG-PLUGIN-PACKAGE', () => {
    const block = yamlBlock(M1_PATH, 'AGG-PLUGIN-PACKAGE');
    for (const status of PLUGIN_COMPAT_STATUSES) expect(block).toContain(`- ${status}`);
    expect(PLUGIN_COMPAT_STATUSES).toEqual(['兼容', '不兼容', '未知']);
    expect(PLUGIN_PACKAGE_LIFECYCLE).toEqual(['投影']);
    expect(PLUGIN_COMPAT_STATUS_DEFAULT).toBe('未知');
  });

  it('组合包安装/启用状态逐字取自 AGG-PLUGIN-BUNDLE', () => {
    const block = yamlBlock(M1_PATH, 'AGG-PLUGIN-BUNDLE');
    for (const status of PLUGIN_INSTALL_STATUSES) expect(block).toContain(`- ${status}`);
    for (const status of PLUGIN_BUNDLE_ENABLE_STATUSES) expect(block).toContain(`- ${status}`);
    expect(PLUGIN_INSTALL_STATUSES).toEqual(['已安装', '未安装', '安装失败']);
    expect(PLUGIN_BUNDLE_ENABLE_STATUSES).toEqual(['已启用', '未启用']);
    expect(PLUGIN_INSTALL_STATUS_DEFAULT).toBe('未安装');
    expect(PLUGIN_BUNDLE_ENABLE_STATUS_DEFAULT).toBe('未启用');
  });

  it('插件项启用状态与配置来源逐字取自 AGG-PLUGIN-ACTIVATION', () => {
    const block = yamlBlock(M1_PATH, 'AGG-PLUGIN-ACTIVATION');
    for (const status of PLUGIN_ENABLED_STATUSES) expect(block).toContain(`- ${status}`);
    for (const source of PLUGIN_CONFIG_SOURCES) expect(block).toContain(`- ${source}`);
    expect(PLUGIN_ENABLED_STATUSES).toEqual(['启用', '禁用', '未配置']);
    expect(PLUGIN_CONFIG_SOURCES).toEqual(['默认组合包', '用户覆盖']);
    expect(block).toContain('defaultValue: 未配置');
    expect(PLUGIN_ENABLED_STATUS_DEFAULT).toBe('未配置');
    expect(PLUGIN_CONFIG_SOURCE_DEFAULT).toBe('默认组合包');
  });

  it('插件域错误码齐备且独立于既有校验码', () => {
    expect(ERROR_CODES.PLUGIN_MANAGER_UNAVAILABLE).toBe('PLUGIN_MANAGER_UNAVAILABLE');
    expect(ERROR_CODES.PLUGIN_INCOMPATIBLE).toBe('PLUGIN_INCOMPATIBLE');
    expect(ERROR_CODES.PLUGIN_BUNDLE_INSTALL_FAILED).toBe('PLUGIN_BUNDLE_INSTALL_FAILED');
    expect(ERROR_CODES.PLUGIN_BUNDLE_NOT_INSTALLED).toBe('PLUGIN_BUNDLE_NOT_INSTALLED');
  });
});

describe('Slice 7 行为与权限台账对齐 yaml/m2、m5', () => {
  it('FUNC-23/24/25/26、Q-05、B-08 已登记且归属聚合正确', () => {
    for (const id of ['FUNC-23', 'FUNC-24', 'FUNC-25', 'FUNC-26', 'Q-05', 'B-08']) {
      expect(BEHAVIOR_IDS).toContain(id);
    }
    expect(findBehavior('FUNC-23')?.name).toBe('浏览插件/组合包清单');
    expect(findBehavior('FUNC-23')?.ownerAggregate).toBe('AGG-PLUGIN-BUNDLE');
    expect(findBehavior('FUNC-24')?.ownerAggregate).toBe('AGG-PLUGIN-BUNDLE');
    expect(findBehavior('FUNC-25')?.ownerAggregate).toBe('AGG-PLUGIN-ACTIVATION');
    expect(findBehavior('FUNC-25')?.syncTriggers).toEqual(['B-08']);
    expect(findBehavior('FUNC-26')?.ownerAggregate).toBe('AGG-PLUGIN-PACKAGE');
    expect(findBehavior('Q-05')?.behaviorType).toBe('QUERY');
    expect(findBehavior('Q-05')?.queryReportRef).toBe('REP-05');
    expect(findBehavior('B-08')?.requiredPermissions).toEqual([]);
    expect(findBehavior('B-08')?.implementedInSlice).toBe(true);
  });

  it('D5 行为按加法追加在台账尾部，不改写既有顺序', () => {
    const pluginIds = ['FUNC-23', 'FUNC-24', 'FUNC-25', 'FUNC-26', 'Q-05', 'B-08'];
    expect(BEHAVIOR_IDS.slice(-pluginIds.length)).toEqual(pluginIds);
    expect(BEHAVIOR_IDS).toHaveLength(44);
  });

  it('行为台账与 yaml/m2 的 D5 行为名称一致', () => {
    const m2 = readFileSync(M2_PATH, 'utf8');
    expect(m2).toContain('name: 浏览插件/组合包清单');
    expect(m2).toContain('name: 安装/卸载组合包');
    expect(m2).toContain('name: 启用/停用插件项');
    expect(m2).toContain('name: 查看插件兼容性与配置');
    expect(m2).toContain('name: 查询插件与组合包启用状态');
    expect(m2).toContain('name: 装载/撤销插件能力');
  });

  it('ROLE-05 与 ROLE-AUTO-04 权限与 yaml/m5 逐字一致', () => {
    const yaml = readFileSync(M5_PATH, 'utf8');
    const roleBlock = (roleId: string): string => {
      const start = yaml.indexOf(`- roleId: ${roleId}`);
      expect(start).toBeGreaterThanOrEqual(0);
      const next = yaml.indexOf('- roleId:', start + 1);
      return next < 0 ? yaml.slice(start) : yaml.slice(start, next);
    };
    const declared = (roleId: string): string[] =>
      [...roleBlock(roleId).matchAll(/- (PERM-[A-Z0-9-]+)/g)].map((match) => match[1] ?? '').sort();
    expect(findRole('ROLE-05')?.name).toBe('平台管理员');
    expect([...(findRole('ROLE-05')?.permissions ?? [])].sort()).toEqual(declared('ROLE-05'));
    expect(findRole('ROLE-AUTO-04')?.name).toBe('插件装载器（DSH Cordis 运行时）');
    expect([...(findRole('ROLE-AUTO-04')?.permissions ?? [])].sort()).toEqual(declared('ROLE-AUTO-04'));
    for (const id of ['PERM-FUNC-23', 'PERM-FUNC-24', 'PERM-FUNC-25', 'PERM-FUNC-26', 'PERM-Q-05', 'PERM-B-08']) {
      expect(PERMISSION_IDS).toContain(id);
    }
    expect(permissionsOfRoles(['ROLE-05'])).toEqual([
      'PERM-FUNC-23',
      'PERM-FUNC-24',
      'PERM-FUNC-25',
      'PERM-FUNC-26',
      'PERM-Q-05',
    ]);
    expect(permissionsOfRoles(['ROLE-AUTO-04'])).toEqual(['PERM-B-08']);
    expect(permissionsOfRoles(['ROLE-01'])).not.toContain('PERM-FUNC-25');
  });
});

describe('REP-05 口径常量逐字对齐 yaml/m7', () => {
  it('标识、别名、行为引用与来源/连接/预聚合', () => {
    const block = yamlBlock(M7_PATH, 'REP-05');
    expect(REP05_ID).toBe('REP-05');
    expect(REP05_ALIAS).toBe('pluginBundleEnableStatus');
    expect(REP05_BEHAVIOR_REF).toBe('Q-05');
    expect(block).toContain(`alias: ${REP05_ALIAS}`);
    expect(block).toContain(`behaviorRef: ${REP05_BEHAVIOR_REF}`);
    expect(REP05_SOURCES.map((source) => source.alias)).toEqual(['plugin', 'bundle', 'bundleAgg', 'activation']);
    expect(REP05_PRE_AGGREGATION.groupBy).toEqual(['bundleName']);
    expect(REP05_PRE_AGGREGATION.columns.map((column) => column.name)).toEqual([
      'pluginCount',
      'compatibleCount',
      'incompatibleCount',
    ]);
    expect(REP05_JOINS.map((join) => join.joinId)).toEqual(['J01', 'J02', 'J03']);
  });

  it('C01~C06 参数与条件、14 结果列、排序、分页逐字一致', () => {
    const block = yamlBlock(M7_PATH, 'REP-05');
    expect(REP05_PARAMETERS.map((parameter) => parameter.name)).toEqual([
      'installStatus',
      'bundleEnableStatus',
      'compatStatus',
      'pluginEnabledStatus',
      'bundleKeyword',
      'pluginKeyword',
    ]);
    expect(REP05_PARAMETERS.map((parameter) => parameter.conditionId)).toEqual([
      'C01',
      'C02',
      'C03',
      'C04',
      'C05',
      'C06',
    ]);
    for (const parameter of REP05_PARAMETERS) expect(block).toContain(`name: ${parameter.name}`);
    expect(REP05_RESULT_COLUMNS).toHaveLength(14);
    expect(REP05_RESULT_COLUMNS).toEqual([
      'bundleName',
      'bundleVersion',
      'installStatus',
      'enableStatus',
      'pluginCount',
      'compatibleCount',
      'incompatibleCount',
      'pluginName',
      'pluginVersion',
      'pluginDescription',
      'compatStatus',
      'pluginEnabledStatus',
      'configSource',
      'lastModifiedTime',
    ]);
    for (const column of REP05_RESULT_COLUMNS) {
      expect(block).toContain(`name: ${column}`);
      expect(block).toContain(`label: ${REP05_COLUMN_LABELS[column]}`);
    }
    expect(REP05_COLUMN_LABELS.pluginEnabledStatus).toBe('插件项启用状态');
    expect(REP05_ORDER_BY).toEqual([
      { expression: 'bundle.bundleName', direction: 'ASC' },
      { expression: 'plugin.pluginName', direction: 'ASC' },
    ]);
    expect(REP05_PAGINATION).toEqual({ enabled: true, defaultPageSize: 20, maxPageSize: 100 });
    // REP-05 分页引用 yaml 共享锚点（pagination: *id001），逐项核对锚点定义与常量一致
    expect(block).toContain('pagination: *id001');
    const paginationAnchor = readFileSync(M7_PATH, 'utf8').replace(/\r\n/g, '\n');
    expect(paginationAnchor).toContain(
      'pagination: &id001\n    enabled: true\n    defaultPageSize: 20\n    maxPageSize: 100',
    );
  });

  it('顶部汇总、导出格式与可选每页条数显式标注需求增补来源，不冒充 yaml 建模', () => {
    expect(REP05_SUPPLEMENT_SOURCE_REF).toContain('§5.2.5');
    expect(REP05_SUMMARY_METRICS.map((metric) => metric.label)).toEqual([
      '组合包总数',
      '已安装数',
      '不兼容插件数',
    ]);
    for (const metric of REP05_SUMMARY_METRICS) expect(metric.sourceRef).toBe(REP05_SUPPLEMENT_SOURCE_REF);
    expect(REP05_EXPORT_FORMATS.map((item) => item.format)).toEqual(['XLSX', 'CSV']);
    expect(REP05_PAGE_SIZE_OPTIONS).toEqual([20, 50, 100]);
    expect(yamlBlock(M7_PATH, 'REP-05')).not.toContain('summary');
  });
});

describe('D5 跨域事件与 PluginManagerPort 契约', () => {
  it('B-08 事件携带触发来源与收敛状态，InMemory sink 可收集', () => {
    const sink = new InMemoryPluginEventSink();
    const event: PluginCapabilitySettledEvent = {
      eventName: PLUGIN_CAPABILITY_SETTLED,
      behaviorRef: 'B-08',
      triggeredBy: 'FUNC-25',
      pluginName: 'plugin-a',
      enabledStatus: '启用',
      capabilityStatus: '插件能力生效',
      configSource: '用户覆盖',
      occurredAt: '2027-01-02T00:00:00.000Z',
    };
    sink.publish(event);
    expect(sink.events).toEqual([event]);
    expect(PLUGIN_CAPABILITY_SETTLED).toBe('PLUGIN_CAPABILITY_SETTLED');
  });

  it('PluginManagerPort 声明清单/安装/卸载/覆盖写回/收敛八项能力', () => {
    const calls: string[] = [];
    const bundle = {
      bundleName: 'skill-suite',
      bundleVersion: '1.2.0',
      bundleDescription: '技能组合包',
      installStatus: '已安装' as const,
      enableStatus: '已启用' as const,
    };
    const plugin = {
      pluginName: 'skill-runner',
      pluginVersion: '1.2.0',
      pluginDescription: '技能执行器',
      bundleName: 'skill-suite',
      compatStatus: '兼容' as const,
    };
    const port: PluginManagerPort = {
      listBundles: () => {
        calls.push('listBundles');
        return [bundle];
      },
      listPlugins: () => {
        calls.push('listPlugins');
        return [plugin];
      },
      listActivations: () => {
        calls.push('listActivations');
        return [
          {
            pluginName: 'skill-runner',
            enabledStatus: '启用',
            configSource: '用户覆盖',
            lastModifiedTime: '2027-01-02T00:00:00.000Z',
          },
        ];
      },
      readProfileEnablement: () => {
        calls.push('readProfileEnablement');
        return [{ bundleName: 'skill-suite', enableStatus: '已启用' }];
      },
      installBundle: (request) => {
        calls.push(`installBundle:${request.bundleName}:${request.bundleVersion ?? 'default'}`);
        return { bundle, plugins: [plugin] };
      },
      uninstallBundle: (bundleName) => {
        calls.push(`uninstallBundle:${bundleName}`);
        return {
          bundleName,
          installStatus: '未安装',
          removedPluginNames: [plugin.pluginName],
        };
      },
      writeActivationOverride: (command) => {
        calls.push(`writeActivationOverride:${command.pluginName}:${command.enabledStatus}`);
        return {
          pluginName: command.pluginName,
          enabledStatus: command.enabledStatus,
          configSource: '用户覆盖',
          lastModifiedTime: command.now ?? '2027-01-02T00:00:00.000Z',
        };
      },
      awaitCapabilitySettled: (request) => {
        calls.push(`awaitCapabilitySettled:${request.pluginName}:${request.enabledStatus}`);
        return {
          pluginName: request.pluginName,
          enabledStatus: request.enabledStatus,
          capabilityStatus: request.enabledStatus === '启用' ? '插件能力生效' : '插件能力撤销',
          settled: true,
          settledAt: request.occurredAt,
        };
      },
    };

    expect(port.listBundles()).toEqual([bundle]);
    expect(port.listPlugins()).toEqual([plugin]);
    expect(port.listActivations()).toEqual([
      {
        pluginName: 'skill-runner',
        enabledStatus: '启用',
        configSource: '用户覆盖',
        lastModifiedTime: '2027-01-02T00:00:00.000Z',
      },
    ]);
    expect(port.readProfileEnablement()).toEqual([
      { bundleName: 'skill-suite', enableStatus: '已启用' },
    ]);
    expect(port.installBundle({ bundleName: 'skill-suite', bundleVersion: '1.2.0' })).toEqual({
      bundle,
      plugins: [plugin],
    });
    expect(port.uninstallBundle('skill-suite')).toEqual({
      bundleName: 'skill-suite',
      installStatus: '未安装',
      removedPluginNames: ['skill-runner'],
    });
    expect(
      port.writeActivationOverride({
        pluginName: 'skill-runner',
        enabledStatus: '启用',
        actorId: 'plugin-admin',
        now: '2027-01-02T00:00:00.000Z',
      }),
    ).toEqual({
      pluginName: 'skill-runner',
      enabledStatus: '启用',
      configSource: '用户覆盖',
      lastModifiedTime: '2027-01-02T00:00:00.000Z',
    });
    expect(
      port.awaitCapabilitySettled({
        pluginName: 'skill-runner',
        enabledStatus: '停用',
        behaviorRef: 'B-08',
        triggeredBy: 'FUNC-25',
        occurredAt: '2027-01-02T00:00:00.000Z',
      }),
    ).toEqual({
      pluginName: 'skill-runner',
      enabledStatus: '停用',
      capabilityStatus: '插件能力撤销',
      settled: true,
      settledAt: '2027-01-02T00:00:00.000Z',
    });
    expect(calls).toEqual([
      'listBundles',
      'listPlugins',
      'listActivations',
      'readProfileEnablement',
      'installBundle:skill-suite:1.2.0',
      'uninstallBundle:skill-suite',
      'writeActivationOverride:skill-runner:启用',
      'awaitCapabilitySettled:skill-runner:停用',
    ]);
  });
});
