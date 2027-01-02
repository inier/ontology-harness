import {
  DomainError,
  ERROR_CODES,
  PLUGIN_COMPAT_STATUS_DEFAULT,
  REP05_BEHAVIOR_REF,
  REP05_COLUMN_LABELS,
  REP05_EXPORT_FORMATS,
  REP05_ID,
  REP05_RESULT_COLUMNS,
  REP05_SUMMARY_METRICS,
  type BundleRefCommand,
  type ClientActorView,
  type InstallBundleCommand,
  type InstallPluginBundleView,
  type PageCommand,
  type PagedView,
  type PluginActivationView,
  type PluginBundleView,
  type PluginClientGateway,
  type PluginCompatConfigView,
  type PluginListCommand,
  type PluginListRowView,
  type PluginPackageView,
  type PluginRefCommand,
  type PluginStatusExportCommand,
  type PluginStatusExportView,
  type PluginStatusQueryCommand,
  type PluginStatusQueryView,
  type Rep05Row,
  type Rep05Summary,
  type TogglePluginCommand,
  type TogglePluginView,
  type UninstallPluginBundleView,
} from '@ontology-harness/contracts';

export interface FakePluginGatewayOptions {
  readonly permissions?: readonly string[];
  readonly roles?: readonly string[];
  readonly actorId?: string;
}

interface FakeBundle {
  bundleName: string;
  bundleVersion: string;
  bundleDescription?: string;
  installStatus: '已安装' | '未安装' | '安装失败';
  enableStatus: '已启用' | '未启用';
}

interface FakePlugin {
  pluginName: string;
  pluginVersion: string;
  pluginDescription?: string;
  bundleName: string;
  compatStatus: '兼容' | '不兼容' | '未知';
}

interface FakeActivation {
  activationCode: string;
  pluginName: string;
  enabledStatus: '启用' | '禁用' | '未配置';
  configSource: '默认组合包' | '用户覆盖';
  lastModifiedTime?: string;
}

export interface FakePluginGateway {
  readonly gateway: PluginClientGateway;
  readonly calls: string[];
  readonly events: string[];
  readonly bundles: FakeBundle[];
  readonly plugins: FakePlugin[];
  readonly activations: FakeActivation[];
  failOn(method: string, error: Error): void;
}

const NOW = '2027-01-01T00:00:00.000Z';
const DEFAULT_PERMISSIONS = [
  'PERM-FUNC-23',
  'PERM-FUNC-24',
  'PERM-FUNC-25',
  'PERM-FUNC-26',
  'PERM-Q-05',
];

function bundleView(bundle: FakeBundle, plugins: readonly FakePlugin[]): PluginBundleView {
  const related = plugins.filter((plugin) => plugin.bundleName === bundle.bundleName);
  const compatible = related.filter((plugin) => plugin.compatStatus === '兼容').length;
  return {
    bundleName: bundle.bundleName,
    bundleVersion: bundle.bundleVersion,
    ...(bundle.bundleDescription === undefined ? {} : { bundleDescription: bundle.bundleDescription }),
    installStatus: bundle.installStatus,
    enableStatus: bundle.enableStatus,
    pluginCount: related.length,
    compatibleCount: compatible,
    incompatibleCount: related.filter((plugin) => plugin.compatStatus === '不兼容').length,
  };
}

function packageView(plugin: FakePlugin): PluginPackageView {
  return {
    pluginName: plugin.pluginName,
    pluginVersion: plugin.pluginVersion,
    ...(plugin.pluginDescription === undefined ? {} : { pluginDescription: plugin.pluginDescription }),
    bundleName: plugin.bundleName,
    compatStatus: plugin.compatStatus,
  };
}

function summaryOf(rows: readonly Rep05Row[]): Rep05Summary {
  const bundles = new Map<string, Rep05Row['installStatus']>();
  for (const row of rows) {
    if (row.bundleName !== null) bundles.set(row.bundleName, row.installStatus);
  }
  let installedBundles = 0;
  for (const status of bundles.values()) {
    if (status === '已安装') installedBundles += 1;
  }
  return {
    totalBundles: bundles.size,
    installedBundles,
    incompatiblePlugins: rows.filter((row) => row.compatStatus === '不兼容').length,
  };
}

export function createFakePluginGateway(options: FakePluginGatewayOptions = {}): FakePluginGateway {
  const actor: ClientActorView = {
    actorId: options.actorId ?? 'tester',
    roles: options.roles ?? ['ROLE-05'],
    permissions: options.permissions ?? DEFAULT_PERMISSIONS,
  };
  const bundles: FakeBundle[] = [
    {
      bundleName: 'harness-core',
      bundleVersion: '1.0.0',
      bundleDescription: '核心组合包',
      installStatus: '已安装',
      enableStatus: '已启用',
    },
    {
      bundleName: 'skill-suite',
      bundleVersion: '1.5.0',
      bundleDescription: '技能套件',
      installStatus: '未安装',
      enableStatus: '未启用',
    },
  ];
  const plugins: FakePlugin[] = [
    {
      pluginName: 'core-graph',
      pluginVersion: '1.0.0',
      pluginDescription: '图谱投影',
      bundleName: 'harness-core',
      compatStatus: '兼容',
    },
    { pluginName: 'core-audit', pluginVersion: '1.0.0', bundleName: 'harness-core', compatStatus: '兼容' },
    {
      pluginName: 'skill-runner',
      pluginVersion: '1.5.0',
      pluginDescription: '技能运行器',
      bundleName: 'skill-suite',
      compatStatus: '兼容',
    },
    { pluginName: 'skill-lint', pluginVersion: '1.5.0', bundleName: 'skill-suite', compatStatus: '不兼容' },
  ];
  const activations: FakeActivation[] = [];
  const calls: string[] = [];
  const events: string[] = [];
  const failures = new Map<string, Error>();

  function note(method: string, payload?: unknown): void {
    calls.push(payload === undefined ? method : `${method}:${JSON.stringify(payload)}`);
  }

  function guard(method: string): void {
    const failure = failures.get(method);
    if (failure) {
      failures.delete(method);
      throw failure;
    }
  }

  function normalizePage(input: PageCommand = {}): { page: number; pageSize: number } {
    const page = input.page ?? 1;
    const pageSize = input.pageSize ?? 20;
    if (!Number.isInteger(page) || page < 1) {
      throw new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, '页码必须是大于等于 1 的整数', {
        reportRef: REP05_ID,
        attribute: 'page',
        value: page,
      });
    }
    if (!Number.isInteger(pageSize) || pageSize < 1) {
      throw new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, '每页条数必须是大于等于 1 的整数', {
        reportRef: REP05_ID,
        attribute: 'pageSize',
        value: pageSize,
      });
    }
    if (pageSize > 100) {
      throw new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, '每页条数不得超过 100', {
        reportRef: REP05_ID,
        attribute: 'pageSize',
        value: pageSize,
      });
    }
    return { page, pageSize };
  }

  function rowsOf(): PluginListRowView[] {
    const rows: PluginListRowView[] = [];
    for (const plugin of plugins) {
      const bundle = bundles.find((item) => item.bundleName === plugin.bundleName);
      if (!bundle) continue;
      const activation = activations.find((item) => item.pluginName === plugin.pluginName);
      rows.push({
        bundleName: bundle.bundleName,
        bundleVersion: bundle.bundleVersion,
        installStatus: bundle.installStatus,
        enableStatus: bundle.enableStatus,
        pluginName: plugin.pluginName,
        pluginVersion: plugin.pluginVersion,
        ...(plugin.pluginDescription === undefined ? {} : { pluginDescription: plugin.pluginDescription }),
        compatStatus: plugin.compatStatus,
        pluginEnabledStatus: activation?.enabledStatus ?? '未配置',
        configSource: activation?.configSource ?? '默认组合包',
        ...(activation?.lastModifiedTime === undefined ? {} : { lastModifiedTime: activation.lastModifiedTime }),
      });
    }
    return rows.sort(
      (left, right) =>
        left.bundleName.localeCompare(right.bundleName, 'zh-Hans-CN') ||
        left.pluginName.localeCompare(right.pluginName, 'zh-Hans-CN'),
    );
  }

  function filterList(input: PluginListCommand = {}): PluginListRowView[] {
    return rowsOf().filter((row) => {
      if (input.installStatus?.length && !input.installStatus.includes(row.installStatus)) return false;
      if (input.bundleEnableStatus?.length && !input.bundleEnableStatus.includes(row.enableStatus)) return false;
      if (input.compatStatus?.length && !input.compatStatus.includes(row.compatStatus)) return false;
      if (input.pluginEnabledStatus?.length && !input.pluginEnabledStatus.includes(row.pluginEnabledStatus)) {
        return false;
      }
      const bundleKeyword = input.bundleKeyword?.trim().toLowerCase();
      if (bundleKeyword && !row.bundleName.toLowerCase().includes(bundleKeyword)) return false;
      const pluginKeyword = input.pluginKeyword?.trim().toLowerCase();
      if (pluginKeyword && !row.pluginName.toLowerCase().includes(pluginKeyword)) return false;
      return true;
    });
  }

  function pageOf<T>(items: readonly T[], input: PluginListCommand = {}): PagedView<T> {
    const { page, pageSize } = normalizePage(input);
    const total = items.length;
    const totalPages = Math.ceil(total / pageSize);
    const start = (page - 1) * pageSize;
    return { rows: items.slice(start, start + pageSize), total, page, pageSize, totalPages };
  }

  function rep05Rows(): Rep05Row[] {
    const counts = new Map<string, { total: number; compatible: number; incompatible: number }>();
    for (const plugin of plugins) {
      const count = counts.get(plugin.bundleName) ?? { total: 0, compatible: 0, incompatible: 0 };
      count.total += 1;
      if (plugin.compatStatus === '兼容') count.compatible += 1;
      if (plugin.compatStatus === '不兼容') count.incompatible += 1;
      counts.set(plugin.bundleName, count);
    }
    return rowsOf().map((row) => {
      const count = counts.get(row.bundleName) ?? { total: 0, compatible: 0, incompatible: 0 };
      return {
        bundleName: row.bundleName,
        bundleVersion: row.bundleVersion,
        installStatus: row.installStatus,
        enableStatus: row.enableStatus,
        pluginCount: count.total,
        compatibleCount: count.compatible,
        incompatibleCount: count.incompatible,
        pluginName: row.pluginName,
        pluginVersion: row.pluginVersion,
        pluginDescription: row.pluginDescription ?? null,
        compatStatus: row.compatStatus,
        pluginEnabledStatus: row.pluginEnabledStatus,
        configSource: row.configSource,
        lastModifiedTime: row.lastModifiedTime ?? null,
      };
    });
  }

  function query(command: PluginStatusQueryCommand = {}): PluginStatusQueryView {
    const filtered = filterList(command);
    const total = filtered.length;
    const pageInfo = pageOf(filtered, command);
    const rows = rep05Rows().filter((row) => filtered.some((item) => item.pluginName === row.pluginName));
    return {
      reportRef: REP05_ID,
      behaviorRef: REP05_BEHAVIOR_REF,
      columns: REP05_RESULT_COLUMNS,
      rows: rows.slice((pageInfo.page - 1) * pageInfo.pageSize, pageInfo.page * pageInfo.pageSize),
      total,
      page: pageInfo.page,
      pageSize: pageInfo.pageSize,
      totalPages: pageInfo.totalPages,
      summary: summaryOf(rows),
    };
  }

  const gateway: PluginClientGateway = {
    actor,
    listPlugins(input = {}) {
      note('listPlugins', input);
      guard('listPlugins');
      return pageOf(filterList(input), input);
    },
    refreshPluginList(input = {}) {
      note('refreshPluginList', input);
      guard('refreshPluginList');
      return pageOf(filterList(input), input);
    },
    installBundle(input: InstallBundleCommand) {
      note('installBundle', input);
      guard('installBundle');
      const bundle = bundles.find((item) => item.bundleName === input.bundleName.trim());
      if (!bundle) {
        throw new DomainError(ERROR_CODES.NOT_FOUND, `组合包不存在：${input.bundleName}`, {
          bundleName: input.bundleName,
        });
      }
      if (bundle.installStatus === '已安装') {
        throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '组合包已安装，不允许重复安装', {
          bundleName: bundle.bundleName,
        });
      }
      bundle.installStatus = '已安装';
      bundle.enableStatus = '已启用';
      if (input.bundleVersion !== undefined && input.bundleVersion.trim().length > 0) {
        bundle.bundleVersion = input.bundleVersion.trim();
      }
      const related = plugins.filter((plugin) => plugin.bundleName === bundle.bundleName);
      return {
        bundle: bundleView(bundle, plugins),
        plugins: related.map(packageView),
        projectionRefreshCount: related.length,
      } satisfies InstallPluginBundleView;
    },
    uninstallBundle(input: BundleRefCommand) {
      note('uninstallBundle', input);
      guard('uninstallBundle');
      const bundle = bundles.find((item) => item.bundleName === input.bundleName.trim());
      if (!bundle) {
        throw new DomainError(ERROR_CODES.NOT_FOUND, `组合包不存在：${input.bundleName}`, {
          bundleName: input.bundleName,
        });
      }
      if (bundle.installStatus !== '已安装') {
        throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '组合包未安装，不允许卸载', {
          bundleName: bundle.bundleName,
        });
      }
      bundle.installStatus = '未安装';
      bundle.enableStatus = '未启用';
      const related = plugins.filter((plugin) => plugin.bundleName === bundle.bundleName);
      const removed = related.map((plugin) => plugin.pluginName);
      for (const name of removed) {
        const index = activations.findIndex((item) => item.pluginName === name);
        if (index >= 0) activations.splice(index, 1);
      }
      return {
        bundleName: bundle.bundleName,
        installStatus: '未安装',
        removedPluginCount: removed.length,
        removedPluginNames: removed,
      } satisfies UninstallPluginBundleView;
    },
    togglePlugin(input: TogglePluginCommand) {
      note('togglePlugin', input);
      guard('togglePlugin');
      const plugin = plugins.find((item) => item.pluginName === input.pluginName);
      if (!plugin) {
        throw new DomainError(ERROR_CODES.NOT_FOUND, '插件包不存在或已卸载', {
          pluginName: input.pluginName,
        });
      }
      const bundle = bundles.find((item) => item.bundleName === plugin.bundleName);
      if (!bundle || bundle.installStatus !== '已安装') {
        throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '插件项所属组合包未安装，不允许启用/停用', {
          pluginName: plugin.pluginName,
        });
      }
      if (plugin.compatStatus !== '兼容') {
        throw new DomainError(ERROR_CODES.PLUGIN_INCOMPATIBLE, '插件项与当前 DSH 版本不兼容，不允许启用/停用', {
          pluginName: plugin.pluginName,
        });
      }
      const enabledStatus = input.action === '启用' ? '启用' : '禁用';
      const capabilityStatus = input.action === '启用' ? '插件能力生效' : '插件能力撤销';
      const existing = activations.find((item) => item.pluginName === plugin.pluginName);
      const activation: FakeActivation = existing ?? {
        activationCode: `AC-000${activations.length + 1}`,
        pluginName: plugin.pluginName,
        enabledStatus,
        configSource: '用户覆盖',
        lastModifiedTime: NOW,
      };
      activation.enabledStatus = enabledStatus;
      activation.configSource = '用户覆盖';
      activation.lastModifiedTime = NOW;
      if (!existing) activations.push(activation);
      events.push(`B-08:${plugin.pluginName}:${capabilityStatus}`);
      const view: PluginActivationView = {
        activationCode: activation.activationCode,
        pluginName: activation.pluginName,
        enabledStatus: activation.enabledStatus,
        configSource: activation.configSource,
        ...(activation.lastModifiedTime === undefined ? {} : { lastModifiedTime: activation.lastModifiedTime }),
      };
      return {
        activation: view,
        pluginName: plugin.pluginName,
        enabledStatus,
        configSource: '用户覆盖',
        capabilityStatus,
        settled: true,
        settledAt: NOW,
      } satisfies TogglePluginView;
    },
    getPluginCompatConfig(input: PluginRefCommand) {
      note('getPluginCompatConfig', input);
      guard('getPluginCompatConfig');
      const plugin = plugins.find((item) => item.pluginName === input.pluginName);
      if (!plugin) {
        throw new DomainError(ERROR_CODES.NOT_FOUND, '插件包不存在或已卸载', {
          pluginName: input.pluginName,
        });
      }
      const activation = activations.find((item) => item.pluginName === plugin.pluginName);
      const enabledStatus = activation?.enabledStatus ?? '未配置';
      const configSource = activation?.configSource ?? '默认组合包';
      return {
        pluginName: plugin.pluginName,
        pluginVersion: plugin.pluginVersion,
        bundleName: plugin.bundleName,
        ...(plugin.pluginDescription === undefined ? {} : { pluginDescription: plugin.pluginDescription }),
        compatStatus: plugin.compatStatus ?? PLUGIN_COMPAT_STATUS_DEFAULT,
        pluginEnabledStatus: enabledStatus,
        configSource,
        ...(activation?.lastModifiedTime === undefined ? {} : { lastModifiedTime: activation.lastModifiedTime }),
        ...(activation === undefined ? {} : { activationCode: activation.activationCode }),
        configSummary: `启用配置 ${enabledStatus}（${configSource}）`,
      } satisfies PluginCompatConfigView;
    },
    queryPluginStatus(input = {}) {
      note('queryPluginStatus', input);
      guard('queryPluginStatus');
      return query(input);
    },
    exportPluginStatus(input: PluginStatusExportCommand) {
      note('exportPluginStatus', input);
      guard('exportPluginStatus');
      if (!REP05_EXPORT_FORMATS.some((item) => item.format === input.format)) {
        throw new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, '导出格式仅支持 XLSX 与 CSV', {
          reportRef: REP05_ID,
          format: input.format,
        });
      }
      const filtered = filterList(input);
      const spec = REP05_EXPORT_FORMATS.find((item) => item.format === input.format);
      const content =
        input.format === 'CSV'
          ? new Uint8Array(
              Buffer.from(
                `\ufeff${REP05_RESULT_COLUMNS.map((column) => REP05_COLUMN_LABELS[column]).join(',')}\r\n`,
                'utf8',
              ),
            )
          : new Uint8Array([0x50, 0x4b, 0x03, 0x04]);
      return {
        format: input.format,
        fileName: `REP-05-插件与组合包启用状态.${spec?.extension ?? 'bin'}`,
        mimeType: spec?.mimeType ?? 'application/octet-stream',
        content,
        rowCount: filtered.length,
      } satisfies PluginStatusExportView;
    },
  };

  return {
    gateway,
    calls,
    events,
    bundles,
    plugins,
    activations,
    failOn(method: string, error: Error): void {
      failures.set(method, error);
    },
  };
}

export const EMPTY_SUMMARY: Rep05Summary = { totalBundles: 0, installedBundles: 0, incompatiblePlugins: 0 };
export const SUMMARY_METRIC_IDS = REP05_SUMMARY_METRICS.map((metric) => metric.id);
