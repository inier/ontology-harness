import {
  DomainError,
  ERROR_CODES,
  PLUGIN_CAPABILITY_SETTLED,
  createBaseRecord,
  touchRecord,
  type PluginCompatConfigView,
  type PluginConfigSource,
  type PluginDomainEventSink,
  type PluginEnabledStatus,
  type PluginManagerPort,
  type UninstallBundleResult,
} from '@ontology-harness/contracts';
import type { ActorContext, InstallBundleInput, TogglePluginInput } from '../dtos/index.js';
import type { PluginActivationRecord } from '../models/plugin-activation.js';
import { PLUGIN_TOGGLE_TARGET } from '../models/plugin-activation.js';
import {
  assertPluginInstallTransition,
  type PluginBundleRecord,
} from '../models/plugin-bundle.js';
import type { PluginPackageRecord } from '../models/plugin-package.js';
import type { PluginStore } from '../repository/repository.js';
import { checkInstallPrecondition, checkTogglePrecondition, checkUninstallPrecondition, throwIfViolations } from '../rules/index.js';
import { syncProjection } from './plugin-projection.js';
import { contextOf, nowOf, requireNonEmpty, uniqueCode } from './support.js';

export type InstallBundleOutcome =
  | {
      readonly ok: true;
      readonly bundle: PluginBundleRecord;
      readonly plugins: readonly PluginPackageRecord[];
      readonly projectionRefreshCount: number;
    }
  | { readonly ok: false; readonly error: DomainError };

export interface UninstallBundleOutcome {
  readonly bundle: PluginBundleRecord;
  readonly removedPluginNames: readonly string[];
}

export interface TogglePluginOutcome {
  readonly activation: PluginActivationRecord;
  readonly pluginName: string;
  readonly enabledStatus: PluginEnabledStatus;
  readonly configSource: PluginConfigSource;
  readonly capabilityStatus: '插件能力生效' | '插件能力撤销';
  readonly settled: boolean;
  readonly settledAt: string;
}

function causeOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function managerUnavailable(message: string, error: unknown, behaviorRef: string, details: Record<string, unknown>): DomainError {
  const cause = causeOf(error);
  return new DomainError(ERROR_CODES.PLUGIN_MANAGER_UNAVAILABLE, `${message}：${cause}`, {
    behaviorRef,
    cause,
    ...details,
  });
}

/**
 * 插件扩展域核心应用服务：
 * - FUNC-23 投影刷新由 syncProjection 承担；
 * - FUNC-24 安装/卸载组合包，经 PluginManagerPort 下沉 DSH plugin-manager，
 *   安装失败落库「安装失败」后返回失败结果（由 API 层在事务提交后抛出）；
 * - FUNC-25 启用/停用插件项，按 M2 前置校验后写回用户覆盖并同步触发 B-08 能力收敛；
 * - FUNC-26 查看插件兼容性与配置（只读）。
 */
export class PluginService {
  constructor(
    private readonly store: PluginStore,
    private readonly port: PluginManagerPort,
    private readonly events: PluginDomainEventSink,
  ) {}

  installBundle(actor: ActorContext, input: InstallBundleInput): InstallBundleOutcome {
    const bundleName = requireNonEmpty(input.bundleName, '组合包名称不能为空', 'bundleName').trim();
    const versionText = input.bundleVersion?.trim();
    const existing = this.store.bundles.list().find((item) => item.bundleName === bundleName);
    throwIfViolations(checkInstallPrecondition(existing?.installStatus), 'FUNC-24');
    const ctx = contextOf(actor);
    try {
      this.port.installBundle({
        bundleName,
        ...(versionText === undefined || versionText === '' ? {} : { bundleVersion: versionText }),
      });
    } catch (error) {
      const cause = causeOf(error);
      const failed: PluginBundleRecord = existing
        ? touchRecord({ ...existing, installStatus: '安装失败' }, ctx)
        : {
            ...createBaseRecord(ctx, 'bnd'),
            bundleName,
            bundleVersion: versionText ?? '',
            installStatus: '安装失败',
            enableStatus: '未启用',
          };
      if (existing) this.store.bundles.update(failed);
      else this.store.bundles.insert(failed);
      return {
        ok: false,
        error: new DomainError(ERROR_CODES.PLUGIN_BUNDLE_INSTALL_FAILED, `组合包安装失败：${cause}`, {
          behaviorRef: 'FUNC-24',
          bundleName,
          cause,
        }),
      };
    }

    const previousStatus = existing?.installStatus ?? '未安装';
    assertPluginInstallTransition(previousStatus, '已安装', 'FUNC-24');
    try {
      syncProjection(this.store, this.port, actor);
    } catch (error) {
      throw managerUnavailable('组合包安装后投影刷新失败', error, 'FUNC-24', { bundleName });
    }
    const bundle = this.store.bundles.list().find((item) => item.bundleName === bundleName);
    if (!bundle) {
      throw new DomainError(ERROR_CODES.PLUGIN_MANAGER_UNAVAILABLE, '组合包安装后投影缺失', {
        behaviorRef: 'FUNC-24',
        bundleName,
      });
    }
    const plugins = this.store.packages
      .list()
      .filter((item) => item.bundleName === bundleName)
      .sort((left, right) => left.pluginName.localeCompare(right.pluginName, 'zh-Hans-CN'));
    return { ok: true, bundle, plugins, projectionRefreshCount: plugins.length };
  }

  uninstallBundle(actor: ActorContext, input: { readonly bundleName: string }): UninstallBundleOutcome {
    const bundleName = requireNonEmpty(input.bundleName, '组合包名称不能为空', 'bundleName').trim();
    const existing = this.store.bundles.list().find((item) => item.bundleName === bundleName);
    throwIfViolations(checkUninstallPrecondition(existing?.installStatus), 'FUNC-24');
    const current = existing as PluginBundleRecord;
    let portResult: UninstallBundleResult;
    try {
      portResult = this.port.uninstallBundle(bundleName);
    } catch (error) {
      throw managerUnavailable('卸载组合包失败', error, 'FUNC-24', { bundleName });
    }
    assertPluginInstallTransition(current.installStatus, '未安装', 'FUNC-24');
    try {
      // FUNC-24 post：pluginBundle.installStatus=未安装 且 pluginPackage 投影刷新（未安装组合包下插件项保留投影并复位启用配置）
      syncProjection(this.store, this.port, actor);
    } catch (error) {
      throw managerUnavailable('组合包卸载后投影刷新失败', error, 'FUNC-24', { bundleName });
    }
    const bundle = this.store.bundles.list().find((item) => item.bundleName === bundleName);
    if (!bundle) {
      throw new DomainError(ERROR_CODES.PLUGIN_MANAGER_UNAVAILABLE, '组合包卸载后投影缺失', {
        behaviorRef: 'FUNC-24',
        bundleName,
      });
    }
    const removedPluginNames = [
      ...new Set([
        ...portResult.removedPluginNames,
        ...this.store.packages
          .list()
          .filter((item) => item.bundleName === bundleName)
          .map((item) => item.pluginName),
      ]),
    ].sort((left, right) => left.localeCompare(right, 'zh-Hans-CN'));
    return { bundle, removedPluginNames };
  }

  togglePlugin(actor: ActorContext, input: TogglePluginInput): TogglePluginOutcome {
    const pluginName = requireNonEmpty(input.pluginName, '插件名称不能为空', 'pluginName').trim();
    const action = input.action;
    if (action !== '启用' && action !== '停用') {
      throw new DomainError(ERROR_CODES.REQUIRED_FIELD_MISSING, '操作动作仅支持启用或停用', {
        attribute: 'action',
        value: action,
      });
    }
    const target = PLUGIN_TOGGLE_TARGET[action];
    const plugin = this.store.packages.list().find((item) => item.pluginName === pluginName);
    if (!plugin) {
      throwIfViolations(checkTogglePrecondition({ pluginExists: false }), 'FUNC-25');
    }
    const currentPlugin = plugin as PluginPackageRecord;
    const bundle = this.store.bundles.list().find((item) => item.bundleName === currentPlugin.bundleName);
    throwIfViolations(
      checkTogglePrecondition({
        pluginExists: true,
        bundleInstallStatus: bundle?.installStatus,
        compatStatus: currentPlugin.compatStatus,
      }),
      'FUNC-25',
    );

    const now = nowOf(actor);
    const ctx = contextOf(actor);
    let override;
    try {
      override = this.port.writeActivationOverride({
        pluginName,
        enabledStatus: target,
        actorId: actor.actorId,
        now,
      });
    } catch (error) {
      throw managerUnavailable('写回插件启用配置失败', error, 'FUNC-25', { pluginName });
    }
    let settled;
    try {
      settled = this.port.awaitCapabilitySettled({
        pluginName,
        enabledStatus: target,
        behaviorRef: 'B-08',
        triggeredBy: 'FUNC-25',
        occurredAt: now,
      });
    } catch (error) {
      throw managerUnavailable('插件能力收敛失败', error, 'FUNC-25', { pluginName });
    }
    if (!settled.settled) {
      throw new DomainError(ERROR_CODES.PLUGIN_MANAGER_UNAVAILABLE, '插件能力生效未收敛', {
        behaviorRef: 'B-08',
        pluginName,
        enabledStatus: target,
        capabilityStatus: settled.capabilityStatus,
      });
    }

    const configSource = override.configSource;
    const settledAt = settled.settledAt || now;
    const modifiedAt = override.lastModifiedTime || settledAt;
    const existingActivation = this.store.activations.list().find((item) => item.pluginName === pluginName);
    let activation: PluginActivationRecord;
    if (existingActivation) {
      activation = this.store.activations.update(
        touchRecord(
          {
            ...existingActivation,
            enabledStatus: target,
            configSource,
            lastModifiedTime: modifiedAt,
          },
          ctx,
        ),
      );
    } else {
      const taken = this.store.activations.listAll().map((item) => item.activationCode);
      activation = this.store.activations.insert({
        ...createBaseRecord(ctx, 'act'),
        activationCode: uniqueCode('AC', taken),
        pluginName,
        enabledStatus: target,
        configSource,
        lastModifiedTime: modifiedAt,
      });
    }

    this.events.publish({
      eventName: PLUGIN_CAPABILITY_SETTLED,
      behaviorRef: 'B-08',
      triggeredBy: 'FUNC-25',
      pluginName,
      enabledStatus: target,
      capabilityStatus: settled.capabilityStatus,
      configSource,
      occurredAt: now,
    });

    return {
      activation,
      pluginName,
      enabledStatus: target,
      configSource,
      capabilityStatus: settled.capabilityStatus,
      settled: settled.settled,
      settledAt,
    };
  }

  getPluginCompatConfig(actor: ActorContext, input: { readonly pluginName: string }): PluginCompatConfigView {
    void actor;
    const pluginName = requireNonEmpty(input.pluginName, '插件名称不能为空', 'pluginName').trim();
    const plugin = this.store.packages.list().find((item) => item.pluginName === pluginName);
    if (!plugin) {
      throw new DomainError(ERROR_CODES.NOT_FOUND, '插件包不存在或已卸载', {
        behaviorRef: 'FUNC-26',
        pluginName,
      });
    }
    const activation = this.store.activations.list().find((item) => item.pluginName === pluginName);
    const pluginEnabledStatus = activation?.enabledStatus ?? '未配置';
    const configSource = activation?.configSource ?? '默认组合包';
    const configSummary = `插件 ${plugin.pluginName}（${plugin.pluginVersion}）｜所属组合包 ${plugin.bundleName}｜兼容状态 ${plugin.compatStatus}｜启用配置 ${pluginEnabledStatus}（${configSource}）`;
    return {
      pluginName: plugin.pluginName,
      pluginVersion: plugin.pluginVersion,
      bundleName: plugin.bundleName,
      ...(plugin.pluginDescription === undefined ? {} : { pluginDescription: plugin.pluginDescription }),
      compatStatus: plugin.compatStatus,
      pluginEnabledStatus,
      configSource,
      ...(activation?.lastModifiedTime === undefined ? {} : { lastModifiedTime: activation.lastModifiedTime }),
      ...(activation === undefined ? {} : { activationCode: activation.activationCode }),
      configSummary,
    };
  }
}
