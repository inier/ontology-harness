import {
  DomainError,
  ERROR_CODES,
  type BaseRecord,
  type PluginBundleEnableStatus,
  type PluginInstallStatus,
} from '@ontology-harness/contracts';

/** AGG-PLUGIN-BUNDLE 聚合根 组合包（DSH 组合包管理视图，生命周期：已安装/未安装/安装失败） */
export interface PluginBundleRecord extends BaseRecord {
  bundleName: string;
  bundleVersion: string;
  bundleDescription?: string;
  installStatus: PluginInstallStatus;
  enableStatus: PluginBundleEnableStatus;
}

/**
 * 组合包安装状态机（yaml/m1 lifecycle + m2 FUNC-24 前置）：
 * 未安装 / 安装失败 → 已安装（安装）；已安装 → 未安装（卸载）；
 * 安装失败为可重试态，未安装不可卸载。同态迁移放行。
 */
export const PLUGIN_BUNDLE_INSTALL_TRANSITIONS: Readonly<Record<PluginInstallStatus, readonly PluginInstallStatus[]>> = {
  未安装: ['已安装', '安装失败'],
  安装失败: ['已安装', '安装失败'],
  已安装: ['未安装'],
};

export function assertPluginInstallTransition(
  from: PluginInstallStatus,
  to: PluginInstallStatus,
  behaviorRef: string,
): void {
  if (from === to || PLUGIN_BUNDLE_INSTALL_TRANSITIONS[from].includes(to)) return;
  throw new DomainError(
    ERROR_CODES.INVALID_STATE_TRANSITION,
    `组合包安装状态不允许从「${from}」迁移到「${to}」`,
    { behaviorRef, from, to },
  );
}

/** 组合包启用状态由 DSH profile 投射（D5-OPEN-04：M2 FUNC-24 无启用/停用迁移，仅投影刷新） */
export const PLUGIN_BUNDLE_ENABLE_TRANSITIONS: Readonly<Record<PluginBundleEnableStatus, readonly PluginBundleEnableStatus[]>> = {
  已启用: ['未启用'],
  未启用: ['已启用'],
};
