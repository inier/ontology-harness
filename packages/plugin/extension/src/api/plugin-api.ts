import {
  InMemoryPluginEventSink,
  type InstallPluginBundleView,
  type PagedView,
  type PluginActivationView,
  type PluginBundleView,
  type PluginClientGateway,
  type PluginCompatConfigView,
  type PluginDomainEventSink,
  type PluginListRowView,
  type PluginManagerPort,
  type PluginPackageView,
  type PluginStatusExportView,
  type PluginStatusQueryView,
  type TogglePluginView,
  type UninstallPluginBundleView,
  type ClientActorView,
} from '@ontology-harness/contracts';
import type {
  ActorContext,
  BundleRefInput,
  InstallBundleInput,
  PluginListInput,
  PluginRefInput,
  PluginStatusExportInput,
  PluginStatusQueryInput,
  TogglePluginInput,
} from '../dtos/index.js';
import { LocalPluginManagerMock } from '../integrations/plugin-manager-mock.js';
import type { PluginActivationRecord } from '../models/plugin-activation.js';
import type { PluginBundleRecord } from '../models/plugin-bundle.js';
import type { PluginPackageRecord } from '../models/plugin-package.js';
import type { PluginStore } from '../repository/repository.js';
import { syncProjection } from '../services/plugin-projection.js';
import { PluginQueryService } from '../services/plugin-query-service.js';
import { PluginService } from '../services/plugin-service.js';
import { assertPermission, grantedPermissionsOf } from './permission-guard.js';

export interface PluginApiDependencies {
  /** DSH plugin-manager 桥接端口（B-08 / FUNC-24 / FUNC-25）；缺省本地 mock 适配器 */
  readonly port?: PluginManagerPort;
  readonly events?: PluginDomainEventSink;
}

/**
 * 应用服务编排层：权限守卫在事务外，同聚合联动（B-08）在同一事务内执行，
 * 任一强一致联动失败整体回滚；安装失败状态需先提交再向调用方抛出（FUNC-24 安装失败态）。
 * 视图在本层出口映射。
 */
export class PluginApi {
  private readonly port: PluginManagerPort;
  private readonly events: PluginDomainEventSink;

  constructor(
    private readonly store: PluginStore,
    deps: PluginApiDependencies = {},
  ) {
    this.port = deps.port ?? new LocalPluginManagerMock();
    this.events = deps.events ?? new InMemoryPluginEventSink();
  }

  private pluginService(uow: PluginStore): PluginService {
    return new PluginService(uow, this.port, this.events);
  }

  private committed<R>(work: (uow: PluginStore) => R): R {
    return this.store.transaction(work);
  }

  /** FUNC-23 浏览插件/组合包清单（读已落库投影） */
  listPlugins(actor: ActorContext, input: PluginListInput = {}): PagedView<PluginListRowView> {
    assertPermission(actor, 'FUNC-23');
    return new PluginQueryService(this.store).list(input);
  }

  /** FUNC-23 浏览/刷新清单：先向 PluginManagerPort 刷新投影再返回清单 */
  refreshPluginList(actor: ActorContext, input: PluginListInput = {}): PagedView<PluginListRowView> {
    assertPermission(actor, 'FUNC-23');
    return this.committed((uow) => {
      syncProjection(uow, this.port, actor);
      return new PluginQueryService(uow).list(input);
    });
  }

  /** FUNC-24 安装组合包：成功提交投影；失败先把「安装失败」落库提交，再抛出异常 */
  installBundle(actor: ActorContext, input: InstallBundleInput): InstallPluginBundleView {
    assertPermission(actor, 'FUNC-24');
    const outcome = this.committed((uow) => this.pluginService(uow).installBundle(actor, input));
    if (!outcome.ok) throw outcome.error;
    return {
      bundle: toPluginBundleView(outcome.bundle, this.store.packages.list()),
      plugins: outcome.plugins.map(toPluginPackageView),
      projectionRefreshCount: outcome.projectionRefreshCount,
    };
  }

  /** FUNC-24 卸载组合包：刷新投影置组合包为未安装，其插件项投影保留且启用配置复位未配置 */
  uninstallBundle(actor: ActorContext, input: BundleRefInput): UninstallPluginBundleView {
    assertPermission(actor, 'FUNC-24');
    return this.committed((uow) => {
      const result = this.pluginService(uow).uninstallBundle(actor, input);
      return {
        bundleName: result.bundle.bundleName,
        installStatus: result.bundle.installStatus,
        removedPluginCount: result.removedPluginNames.length,
        removedPluginNames: result.removedPluginNames,
      };
    });
  }

  /** FUNC-25 启用/停用插件项：写回用户覆盖并同步触发 B-08 装载/撤销插件能力 */
  togglePlugin(actor: ActorContext, input: TogglePluginInput): TogglePluginView {
    assertPermission(actor, 'FUNC-25');
    return this.committed((uow) => {
      const result = this.pluginService(uow).togglePlugin(actor, input);
      return {
        activation: toPluginActivationView(result.activation),
        pluginName: result.pluginName,
        enabledStatus: result.enabledStatus,
        configSource: result.configSource,
        capabilityStatus: result.capabilityStatus,
        settled: result.settled,
        settledAt: result.settledAt,
      };
    });
  }

  /** FUNC-26 查看插件兼容性与配置（只读，无事务） */
  getPluginCompatConfig(actor: ActorContext, input: PluginRefInput): PluginCompatConfigView {
    assertPermission(actor, 'FUNC-26');
    return this.pluginService(this.store).getPluginCompatConfig(actor, input);
  }

  /** Q-05 / REP-05 查询（只读，无事务） */
  queryPluginStatus(actor: ActorContext, input: PluginStatusQueryInput = {}): PluginStatusQueryView {
    assertPermission(actor, 'Q-05');
    return new PluginQueryService(this.store).query(input);
  }

  /** Q-05 导出：过滤后全量结果集，CSV/XLSX 真实字节 */
  exportPluginStatus(actor: ActorContext, input: PluginStatusExportInput): PluginStatusExportView {
    assertPermission(actor, 'Q-05');
    return new PluginQueryService(this.store).export(input);
  }
}

/**
 * Client → Host 网关的 in-process 适配器：把界面命令转成 PluginApi 调用。
 * 真实 DSH Client→Host 传输由宿主接线（本切片未真机验证）。
 * 权限守卫仍在 PluginApi 内，DomainError 中文提示原样透传给界面。
 */
export function createPluginClientGateway(api: PluginApi, actor: ActorContext): PluginClientGateway {
  const actorView: ClientActorView = {
    actorId: actor.actorId,
    roles: actor.roles,
    permissions: grantedPermissionsOf(actor),
  };
  return {
    actor: actorView,
    listPlugins: (input = {}) => api.listPlugins(actor, input),
    refreshPluginList: (input = {}) => api.refreshPluginList(actor, input),
    installBundle: (input) => api.installBundle(actor, input),
    uninstallBundle: (input) => api.uninstallBundle(actor, input),
    togglePlugin: (input) => api.togglePlugin(actor, input),
    getPluginCompatConfig: (input) => api.getPluginCompatConfig(actor, input),
    queryPluginStatus: (input = {}) => api.queryPluginStatus(actor, input),
    exportPluginStatus: (input) => api.exportPluginStatus(actor, input),
  };
}

export function toPluginPackageView(record: PluginPackageRecord): PluginPackageView {
  return {
    pluginName: record.pluginName,
    pluginVersion: record.pluginVersion,
    ...(record.pluginDescription === undefined ? {} : { pluginDescription: record.pluginDescription }),
    bundleName: record.bundleName,
    compatStatus: record.compatStatus,
  };
}

export function toPluginBundleView(
  record: PluginBundleRecord,
  packages: readonly PluginPackageRecord[],
): PluginBundleView {
  const own = packages.filter((item) => item.bundleName === record.bundleName);
  return {
    bundleName: record.bundleName,
    bundleVersion: record.bundleVersion,
    ...(record.bundleDescription === undefined ? {} : { bundleDescription: record.bundleDescription }),
    installStatus: record.installStatus,
    enableStatus: record.enableStatus,
    pluginCount: own.length,
    compatibleCount: own.filter((item) => item.compatStatus === '兼容').length,
    incompatibleCount: own.filter((item) => item.compatStatus === '不兼容').length,
  };
}

export function toPluginActivationView(record: PluginActivationRecord): PluginActivationView {
  return {
    activationCode: record.activationCode,
    pluginName: record.pluginName,
    enabledStatus: record.enabledStatus,
    configSource: record.configSource,
    ...(record.lastModifiedTime === undefined ? {} : { lastModifiedTime: record.lastModifiedTime }),
  };
}
