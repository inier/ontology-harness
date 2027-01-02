import type {
  PluginBundleEnableStatus,
  PluginCompatStatus,
  PluginConfigSource,
  PluginEnabledStatus,
  PluginInstallStatus,
} from './enums.js';

/**
 * DSH plugin-manager 桥接端口（B-08 装载/撤销插件能力 + FUNC-24 组合包安装/卸载 +
 * FUNC-25 用户覆盖写回 + 组合包启用状态投影来源）。
 *
 * 本平台不修改 DSH 核心（C-01），真实 DSH Cordis 运行时装载/卸载组合包与插件项
 * 通过本端口下沉给宿主侧 `dsh-plugin-manager` seam；本切片只提供契约与本地 mock 适配器
 * 做契约级验证（真实 DSH 运行时要求 Node ≥ 24.22.3，本胶囊不满足，见 README「未真机验证」）。
 */

export interface PluginBundleDescriptor {
  readonly bundleName: string;
  readonly bundleVersion: string;
  readonly bundleDescription?: string;
  readonly installStatus: PluginInstallStatus;
  readonly enableStatus: PluginBundleEnableStatus;
}

export interface PluginPackageDescriptor {
  readonly pluginName: string;
  readonly pluginVersion: string;
  readonly pluginDescription?: string;
  readonly bundleName: string;
  readonly compatStatus: PluginCompatStatus;
}

export interface PluginActivationDescriptor {
  readonly pluginName: string;
  readonly enabledStatus: PluginEnabledStatus;
  readonly configSource: PluginConfigSource;
  readonly lastModifiedTime?: string;
}

export interface PluginProfileEnablement {
  readonly bundleName: string;
  readonly enableStatus: PluginBundleEnableStatus;
}

export interface InstallBundleRequest {
  readonly bundleName: string;
  readonly bundleVersion?: string;
}

export interface InstallBundleResult {
  readonly bundle: PluginBundleDescriptor;
  readonly plugins: readonly PluginPackageDescriptor[];
}

export interface UninstallBundleResult {
  readonly bundleName: string;
  readonly installStatus: PluginInstallStatus;
  readonly removedPluginNames: readonly string[];
}

export interface WriteActivationOverrideCommand {
  readonly pluginName: string;
  readonly enabledStatus: PluginEnabledStatus;
  readonly actorId?: string;
  readonly now?: string;
}

export interface ActivationWriteResult {
  readonly pluginName: string;
  readonly enabledStatus: PluginEnabledStatus;
  readonly configSource: PluginConfigSource;
  readonly lastModifiedTime: string;
}

export interface CapabilitySettleRequest {
  readonly pluginName: string;
  readonly enabledStatus: PluginEnabledStatus;
  readonly behaviorRef: 'B-08';
  readonly triggeredBy: 'FUNC-25';
  readonly occurredAt: string;
}

export interface CapabilitySettleResult {
  readonly pluginName: string;
  readonly enabledStatus: PluginEnabledStatus;
  readonly capabilityStatus: '插件能力生效' | '插件能力撤销';
  readonly settled: boolean;
  readonly settledAt: string;
}

/**
 * 端口为同步契约：本地 mock 与进程内 Host 适配器同步返回；真实 DSH plugin-manager
 * 桥接在 Slice 8 接入时需在宿主侧完成收敛后同步回传（awaitCapabilitySettled 语义）。
 */
export interface PluginManagerPort {
  listBundles(): readonly PluginBundleDescriptor[];
  listPlugins(): readonly PluginPackageDescriptor[];
  listActivations(): readonly PluginActivationDescriptor[];
  /** 当前 DSH profile 中组合包的启用状态（bundle.enableStatus 投影来源，见 D5-OPEN-04） */
  readProfileEnablement(): readonly PluginProfileEnablement[];
  installBundle(request: InstallBundleRequest): InstallBundleResult;
  uninstallBundle(bundleName: string): UninstallBundleResult;
  writeActivationOverride(command: WriteActivationOverrideCommand): ActivationWriteResult;
  /** B-08 装载/撤销插件能力收敛：返回实际生效状态与收敛时间 */
  awaitCapabilitySettled(request: CapabilitySettleRequest): CapabilitySettleResult;
}
