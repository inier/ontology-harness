import type { ClientActorView, PageCommand, PagedView } from './client-gateway.js';
import type {
  PluginBundleEnableStatus,
  PluginCompatStatus,
  PluginConfigSource,
  PluginEnabledStatus,
  PluginInstallStatus,
} from './enums.js';
import type {
  Rep05ExportFormat,
  Rep05ResultColumn,
  Rep05Row,
  Rep05Summary,
} from './report-rep05.js';

/**
 * D5 Client → Host 网关契约与中立视图 DTO。
 *
 * Client 界面插件（ui-plugin）只依赖本契约，不依赖 Host 实现包（C-03 包独立性）。
 * 错误一律以 DomainError{code,message,details} 抛出，message 为中文原文，Client 直接展示。
 */

/** 插件包（AGG-PLUGIN-PACKAGE，DSH 运行时能力登记投影） */
export interface PluginPackageView {
  readonly pluginName: string;
  readonly pluginVersion: string;
  readonly pluginDescription?: string;
  readonly bundleName: string;
  readonly compatStatus: PluginCompatStatus;
}

/** 组合包（AGG-PLUGIN-BUNDLE） */
export interface PluginBundleView {
  readonly bundleName: string;
  readonly bundleVersion: string;
  readonly bundleDescription?: string;
  readonly installStatus: PluginInstallStatus;
  readonly enableStatus: PluginBundleEnableStatus;
  readonly pluginCount: number;
  readonly compatibleCount: number;
  readonly incompatibleCount: number;
}

/** 插件启用配置（AGG-PLUGIN-ACTIVATION） */
export interface PluginActivationView {
  readonly activationCode: string;
  readonly pluginName: string;
  readonly enabledStatus: PluginEnabledStatus;
  readonly configSource: PluginConfigSource;
  readonly lastModifiedTime?: string;
}

/** S18 组合包与插件列表行：组合包投影 + 插件投影 + 启用配置 LEFT JOIN */
export interface PluginListRowView {
  readonly bundleName: string;
  readonly bundleVersion: string;
  readonly installStatus: PluginInstallStatus;
  readonly enableStatus: PluginBundleEnableStatus;
  readonly pluginName: string;
  readonly pluginVersion: string;
  readonly pluginDescription?: string;
  readonly compatStatus: PluginCompatStatus;
  /** 未配置激活记录时为「未配置」 */
  readonly pluginEnabledStatus: PluginEnabledStatus;
  readonly configSource: PluginConfigSource;
  readonly lastModifiedTime?: string;
}

/** FUNC-26 只读详情：插件兼容性与配置摘要 */
export interface PluginCompatConfigView {
  readonly pluginName: string;
  readonly pluginVersion: string;
  readonly bundleName: string;
  readonly pluginDescription?: string;
  readonly compatStatus: PluginCompatStatus;
  readonly pluginEnabledStatus: PluginEnabledStatus;
  readonly configSource: PluginConfigSource;
  readonly lastModifiedTime?: string;
  readonly activationCode?: string;
  /** 启用配置摘要（含兼容性与生效状态，只读展示） */
  readonly configSummary: string;
}

/** FUNC-24 安装组合包出口 */
export interface InstallPluginBundleView {
  readonly bundle: PluginBundleView;
  readonly plugins: readonly PluginPackageView[];
  /** 投影刷新条数（投影覆盖的插件包登记数） */
  readonly projectionRefreshCount: number;
}

/** FUNC-24 卸载组合包出口 */
export interface UninstallPluginBundleView {
  readonly bundleName: string;
  readonly installStatus: PluginInstallStatus;
  readonly removedPluginCount: number;
  readonly removedPluginNames: readonly string[];
}

/** FUNC-25 启用/停用插件项出口：含 B-08 联动结果 */
export interface TogglePluginView {
  readonly activation: PluginActivationView;
  readonly pluginName: string;
  readonly enabledStatus: PluginEnabledStatus;
  readonly configSource: PluginConfigSource;
  readonly capabilityStatus: '插件能力生效' | '插件能力撤销';
  readonly settled: boolean;
  readonly settledAt: string;
}

export interface PluginStatusQueryView extends PagedView<Rep05Row> {
  readonly reportRef: string;
  readonly behaviorRef: string;
  readonly columns: readonly Rep05ResultColumn[];
  readonly summary: Rep05Summary;
}

export interface PluginStatusExportView {
  readonly format: Rep05ExportFormat;
  readonly fileName: string;
  readonly mimeType: string;
  readonly content: Uint8Array;
  /** 导出行数＝过滤后全量结果集行数（不受分页限制） */
  readonly rowCount: number;
}

/** ── 命令（与 Host DTO 同构，字段名不变） ── */

export interface PluginListCommand extends PageCommand {
  readonly installStatus?: readonly PluginInstallStatus[];
  readonly bundleEnableStatus?: readonly PluginBundleEnableStatus[];
  readonly compatStatus?: readonly PluginCompatStatus[];
  readonly pluginEnabledStatus?: readonly PluginEnabledStatus[];
  readonly bundleKeyword?: string;
  readonly pluginKeyword?: string;
}

export interface InstallBundleCommand {
  readonly bundleName: string;
  readonly bundleVersion?: string;
}

export interface BundleRefCommand {
  readonly bundleName: string;
}

export interface PluginRefCommand {
  readonly pluginName: string;
}

export interface TogglePluginCommand {
  readonly pluginName: string;
  readonly action: '启用' | '停用';
}

/** Q-05 查询条件：yaml C01~C06 逐条对应 */
export interface PluginStatusQueryCommand extends PageCommand {
  readonly installStatus?: readonly PluginInstallStatus[];
  readonly bundleEnableStatus?: readonly PluginBundleEnableStatus[];
  readonly compatStatus?: readonly PluginCompatStatus[];
  readonly pluginEnabledStatus?: readonly PluginEnabledStatus[];
  readonly bundleKeyword?: string;
  readonly pluginKeyword?: string;
}

export interface PluginStatusExportCommand extends PluginStatusQueryCommand {
  readonly format: Rep05ExportFormat;
}

export interface PluginClientGateway {
  readonly actor: ClientActorView;
  /** FUNC-23 浏览插件/组合包清单（读已落库投影） */
  listPlugins(input?: PluginListCommand): PagedView<PluginListRowView>;
  /** FUNC-23 浏览/刷新清单：先向 PluginManagerPort 刷新投影再返回清单 */
  refreshPluginList(input?: PluginListCommand): PagedView<PluginListRowView>;
  /** FUNC-24 安装组合包 */
  installBundle(input: InstallBundleCommand): InstallPluginBundleView;
  /** FUNC-24 卸载组合包 */
  uninstallBundle(input: BundleRefCommand): UninstallPluginBundleView;
  /** FUNC-25 启用/停用插件项（同步触发 B-08） */
  togglePlugin(input: TogglePluginCommand): TogglePluginView;
  /** FUNC-26 查看插件兼容性与配置（只读） */
  getPluginCompatConfig(input: PluginRefCommand): PluginCompatConfigView;
  /** Q-05 / REP-05 查询 */
  queryPluginStatus(input?: PluginStatusQueryCommand): PluginStatusQueryView;
  /** Q-05 / REP-05 导出 */
  exportPluginStatus(input: PluginStatusExportCommand): PluginStatusExportView;
}
