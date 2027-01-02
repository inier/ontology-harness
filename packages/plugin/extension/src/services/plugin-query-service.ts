import {
  DomainError,
  ERROR_CODES,
  PLUGIN_BUNDLE_ENABLE_STATUSES,
  PLUGIN_COMPAT_STATUSES,
  PLUGIN_ENABLED_STATUSES,
  PLUGIN_INSTALL_STATUSES,
  REP05_BEHAVIOR_REF,
  REP05_COLUMN_LABELS,
  REP05_EXPORT_FORMATS,
  REP05_ID,
  REP05_PAGINATION,
  REP05_RESULT_COLUMNS,
  type PagedView,
  type PluginBundleEnableStatus,
  type PluginCompatStatus,
  type PluginEnabledStatus,
  type PluginInstallStatus,
  type PluginListRowView,
  type Rep05ExportFormat,
  type Rep05ResultColumn,
  type Rep05Row,
  type Rep05Summary,
} from '@ontology-harness/contracts';
import type {
  PluginListInput,
  PluginStatusExportInput,
  PluginStatusQueryInput,
} from '../dtos/index.js';
import type { PluginActivationRecord } from '../models/plugin-activation.js';
import type { PluginStore } from '../repository/repository.js';
import { buildCsv, type ExportCell } from './export/csv-writer.js';
import { buildXlsx } from './export/xlsx-writer.js';
import { compareNullableText, normalizePage, paginate } from './support.js';

export interface PluginQueryFilter {
  readonly installStatus?: readonly PluginInstallStatus[];
  readonly bundleEnableStatus?: readonly PluginBundleEnableStatus[];
  readonly compatStatus?: readonly PluginCompatStatus[];
  readonly pluginEnabledStatus?: readonly PluginEnabledStatus[];
  readonly bundleKeyword?: string;
  readonly pluginKeyword?: string;
}

export interface PluginStatusQueryResult extends PagedView<Rep05Row> {
  reportRef: string;
  behaviorRef: string;
  columns: readonly Rep05ResultColumn[];
  summary: Rep05Summary;
}

export interface PluginStatusExportResult {
  format: Rep05ExportFormat;
  fileName: string;
  mimeType: string;
  content: Uint8Array;
  rowCount: number;
}

const REPORT_TITLE = '插件与组合包启用状态';

function invalidParam(message: string, attribute: string, value: unknown): DomainError {
  return new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, message, {
    reportRef: REP05_ID,
    attribute,
    value,
  });
}

function matchesEnum<T extends string>(
  filter: readonly T[] | undefined,
  value: T | null | undefined,
): boolean {
  if (filter === undefined || filter.length === 0) return true;
  if (value === null || value === undefined) return false;
  return filter.includes(value);
}

interface BundleAggregate {
  readonly pluginCount: number;
  readonly compatibleCount: number;
  readonly incompatibleCount: number;
}

const EMPTY_AGG: BundleAggregate = { pluginCount: 0, compatibleCount: 0, incompatibleCount: 0 };

/**
 * Q-05 / REP-05 与 FUNC-23 清单查询共用同一 JOIN + 过滤口径：
 * plugin 主表 LEFT JOIN bundle / bundleAgg（按 bundleName 预聚合）/ activation，
 * C01~C06 全部 AND 且 skipWhenParameterEmpty（空多选/空关键词等于不限）。
 */
export class PluginQueryService {
  constructor(private readonly store: PluginStore) {}

  private validateFilter(input: PluginQueryFilter): void {
    for (const value of input.installStatus ?? []) {
      if (!PLUGIN_INSTALL_STATUSES.includes(value)) {
        throw invalidParam('安装状态不在允许范围内', 'installStatus', value);
      }
    }
    for (const value of input.bundleEnableStatus ?? []) {
      if (!PLUGIN_BUNDLE_ENABLE_STATUSES.includes(value)) {
        throw invalidParam('组合包启用状态不在允许范围内', 'bundleEnableStatus', value);
      }
    }
    for (const value of input.compatStatus ?? []) {
      if (!PLUGIN_COMPAT_STATUSES.includes(value)) {
        throw invalidParam('插件兼容状态不在允许范围内', 'compatStatus', value);
      }
    }
    for (const value of input.pluginEnabledStatus ?? []) {
      if (!PLUGIN_ENABLED_STATUSES.includes(value)) {
        throw invalidParam('插件项启用状态不在允许范围内', 'pluginEnabledStatus', value);
      }
    }
  }

  private filteredRows(input: PluginQueryFilter): Rep05Row[] {
    this.validateFilter(input);
    const bundles = new Map(this.store.bundles.list().map((bundle) => [bundle.bundleName, bundle]));
    const plugins = this.store.packages.list();
    // REP05_PRE_AGGREGATION：按 bundleName 分组，一次预聚合避免与明细表 JOIN 后重复计数
    const preAgg = new Map<string, BundleAggregate>();
    for (const plugin of plugins) {
      const agg = preAgg.get(plugin.bundleName) ?? { pluginCount: 0, compatibleCount: 0, incompatibleCount: 0 };
      preAgg.set(plugin.bundleName, {
        pluginCount: agg.pluginCount + 1,
        compatibleCount: agg.compatibleCount + (plugin.compatStatus === '兼容' ? 1 : 0),
        incompatibleCount: agg.incompatibleCount + (plugin.compatStatus === '不兼容' ? 1 : 0),
      });
    }
    const activationByPlugin = new Map<string, PluginActivationRecord>();
    const compareCode = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);
    for (const activation of this.store.activations
      .list()
      .sort((left, right) => compareCode(left.activationCode, right.activationCode))) {
      if (!activationByPlugin.has(activation.pluginName)) {
        activationByPlugin.set(activation.pluginName, activation);
      }
    }
    const bundleKeyword = input.bundleKeyword?.trim().toLowerCase();
    const pluginKeyword = input.pluginKeyword?.trim().toLowerCase();

    return plugins
      .map((plugin) => {
        const bundle = bundles.get(plugin.bundleName);
        const agg = bundle === undefined ? EMPTY_AGG : (preAgg.get(bundle.bundleName) ?? EMPTY_AGG);
        const activation = activationByPlugin.get(plugin.pluginName);
        const row: Rep05Row = {
          bundleName: bundle?.bundleName ?? null,
          bundleVersion: bundle?.bundleVersion ?? null,
          installStatus: bundle?.installStatus ?? null,
          enableStatus: bundle?.enableStatus ?? null,
          pluginCount: agg.pluginCount,
          compatibleCount: agg.compatibleCount,
          incompatibleCount: agg.incompatibleCount,
          pluginName: plugin.pluginName,
          pluginVersion: plugin.pluginVersion,
          pluginDescription: plugin.pluginDescription ?? null,
          compatStatus: plugin.compatStatus,
          pluginEnabledStatus: activation?.enabledStatus ?? null,
          configSource: activation?.configSource ?? null,
          lastModifiedTime: activation?.lastModifiedTime ?? null,
        };
        return row;
      })
      .filter((row) => matchesEnum(input.installStatus, row.installStatus))
      .filter((row) => matchesEnum(input.bundleEnableStatus, row.enableStatus))
      .filter((row) => matchesEnum(input.compatStatus, row.compatStatus))
      .filter((row) => matchesEnum(input.pluginEnabledStatus, row.pluginEnabledStatus))
      .filter(
        (row) =>
          bundleKeyword === undefined ||
          bundleKeyword === '' ||
          (row.bundleName !== null && row.bundleName.toLowerCase().includes(bundleKeyword)),
      )
      .filter(
        (row) =>
          pluginKeyword === undefined ||
          pluginKeyword === '' ||
          row.pluginName.toLowerCase().includes(pluginKeyword),
      )
      .sort(
        (left, right) =>
          compareNullableText(left.bundleName, right.bundleName) ||
          compareNullableText(left.pluginName, right.pluginName),
      );
  }

  private summarize(rows: readonly Rep05Row[]): Rep05Summary {
    const bundleNames = new Set<string>();
    const installedBundles = new Set<string>();
    let incompatiblePlugins = 0;
    for (const row of rows) {
      if (row.bundleName !== null) {
        bundleNames.add(row.bundleName);
        if (row.installStatus === '已安装') installedBundles.add(row.bundleName);
      }
      if (row.compatStatus === '不兼容') incompatiblePlugins += 1;
    }
    return {
      totalBundles: bundleNames.size,
      installedBundles: installedBundles.size,
      incompatiblePlugins,
    };
  }

  /** FUNC-23 S18 清单：读已落库投影，返回与 REP-05 同口径的过滤排序分页行 */
  list(input: PluginListInput = {}): PagedView<PluginListRowView> {
    const { page, pageSize } = normalizePage(input, {}, REP05_PAGINATION);
    const rows = this.filteredRows(input)
      .filter((row) => row.bundleName !== null)
      .map((row): PluginListRowView => ({
        bundleName: row.bundleName as string,
        bundleVersion: row.bundleVersion ?? '',
        installStatus: row.installStatus ?? '未安装',
        enableStatus: row.enableStatus ?? '未启用',
        pluginName: row.pluginName,
        pluginVersion: row.pluginVersion,
        ...(row.pluginDescription === null ? {} : { pluginDescription: row.pluginDescription }),
        compatStatus: row.compatStatus,
        pluginEnabledStatus: row.pluginEnabledStatus ?? '未配置',
        configSource: row.configSource ?? '默认组合包',
        ...(row.lastModifiedTime === null ? {} : { lastModifiedTime: row.lastModifiedTime }),
      }));
    return paginate(rows, page, pageSize);
  }

  query(input: PluginStatusQueryInput = {}): PluginStatusQueryResult {
    const { page, pageSize } = normalizePage(input, { reportRef: REP05_ID }, REP05_PAGINATION);
    const rows = this.filteredRows(input);
    return {
      ...paginate(rows, page, pageSize),
      reportRef: REP05_ID,
      behaviorRef: REP05_BEHAVIOR_REF,
      columns: REP05_RESULT_COLUMNS,
      // 顶部汇总基于过滤后全量结果集，与分页无关（顶部三指标来自 REP05_SUMMARY_METRICS）
      summary: this.summarize(rows),
    };
  }

  export(input: PluginStatusExportInput): PluginStatusExportResult {
    const definition = REP05_EXPORT_FORMATS.find((item) => item.format === input.format);
    if (!definition) {
      throw invalidParam('导出格式仅支持 XLSX 与 CSV', 'format', input.format);
    }
    const rows = this.filteredRows(input);
    const headers = REP05_RESULT_COLUMNS.map((column) => REP05_COLUMN_LABELS[column]);
    const cells: ExportCell[][] = rows.map((row) =>
      REP05_RESULT_COLUMNS.map((column) => {
        const value = row[column];
        return value as ExportCell;
      }),
    );
    const content =
      definition.format === 'CSV'
        ? buildCsv(headers, cells)
        : buildXlsx({ name: REPORT_TITLE, headers, rows: cells });
    return {
      format: definition.format,
      fileName: `${REP05_ID}-${REPORT_TITLE}.${definition.extension}`,
      mimeType: definition.mimeType,
      content,
      rowCount: rows.length,
    };
  }
}

