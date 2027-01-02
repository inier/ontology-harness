import type {
  ActivationWriteResult,
  CapabilitySettleRequest,
  CapabilitySettleResult,
  InstallBundleRequest,
  InstallBundleResult,
  PluginActivationDescriptor,
  PluginBundleDescriptor,
  PluginBundleEnableStatus,
  PluginManagerPort,
  PluginPackageDescriptor,
  PluginProfileEnablement,
  UninstallBundleResult,
  WriteActivationOverrideCommand,
} from '@ontology-harness/contracts';

export interface PluginManagerMockSeed {
  readonly bundles?: readonly PluginBundleDescriptor[];
  readonly plugins?: readonly PluginPackageDescriptor[];
  readonly activations?: readonly PluginActivationDescriptor[];
  readonly profileEnablement?: readonly PluginProfileEnablement[];
}

export type PluginManagerMethod = keyof PluginManagerPort;

export interface PluginManagerMockCall {
  readonly seq: number;
  readonly method: PluginManagerMethod;
  readonly args: readonly unknown[];
  readonly ok: boolean;
  readonly error?: string;
}

export interface SettleOverride {
  readonly settled: boolean;
  readonly capabilityStatus?: '插件能力生效' | '插件能力撤销';
}

interface QueuedFailure {
  readonly method: PluginManagerMethod;
  readonly message: string;
}

/**
 * 本地 DSH plugin-manager mock：进程内状态机模拟组合包安装/卸载、profile 启用状态、
 * 用户覆盖写回与 B-08 能力收敛，供 Host 服务与组合包 e2e 做契约级验证。
 * 真实 DSH Cordis 运行时装载/卸载由 Slice 8 的 dsh-plugin-manager 适配器实现。
 */
export class LocalPluginManagerMock implements PluginManagerPort {
  private readonly bundles = new Map<string, PluginBundleDescriptor>();
  private readonly catalogPlugins = new Map<string, PluginPackageDescriptor>();
  private readonly activations = new Map<string, PluginActivationDescriptor>();
  private readonly profile = new Map<string, PluginBundleEnableStatus>();
  private readonly failures: QueuedFailure[] = [];
  private readonly callLog: PluginManagerMockCall[] = [];
  private settleOverride: SettleOverride | undefined;

  constructor(seed: PluginManagerMockSeed = {}) {
    for (const bundle of seed.bundles ?? []) {
      this.bundles.set(bundle.bundleName, { ...bundle });
      this.profile.set(bundle.bundleName, bundle.enableStatus);
    }
    for (const item of seed.profileEnablement ?? []) {
      this.profile.set(item.bundleName, item.enableStatus);
    }
    for (const plugin of seed.plugins ?? []) {
      this.catalogPlugins.set(plugin.pluginName, { ...plugin });
    }
    for (const activation of seed.activations ?? []) {
      this.activations.set(activation.pluginName, { ...activation });
    }
  }

  get calls(): readonly PluginManagerMockCall[] {
    return this.callLog;
  }

  /** 让指定端口方法的下一次调用抛出指定中文错误（用于安装失败/能力收敛失败路径）。 */
  failNext(method: PluginManagerMethod, message: string): void {
    this.failures.push({ method, message });
  }

  /** 让下一次 awaitCapabilitySettled 返回未收敛或指定能力状态。 */
  overrideNextSettle(override: SettleOverride): void {
    this.settleOverride = override;
  }

  setProfileEnablement(bundleName: string, enableStatus: PluginBundleEnableStatus): void {
    if (!this.bundles.has(bundleName)) {
      throw new Error(`plugin-manager: 未知组合包 ${bundleName}`);
    }
    this.profile.set(bundleName, enableStatus);
  }

  private invoke<T>(method: PluginManagerMethod, args: readonly unknown[], work: () => T): T {
    const failureIndex = this.failures.findIndex((item) => item.method === method);
    if (failureIndex >= 0) {
      const [failure] = this.failures.splice(failureIndex, 1);
      const message = failure?.message ?? 'plugin-manager: 注入失败';
      this.callLog.push({ seq: this.callLog.length + 1, method, args, ok: false, error: message });
      throw new Error(message);
    }
    try {
      const result = work();
      this.callLog.push({ seq: this.callLog.length + 1, method, args, ok: true });
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.callLog.push({ seq: this.callLog.length + 1, method, args, ok: false, error: message });
      throw error;
    }
  }

  private bundleOf(bundleName: string): PluginBundleDescriptor | undefined {
    const bundle = this.bundles.get(bundleName);
    if (!bundle) return undefined;
    return { ...bundle, enableStatus: this.profile.get(bundleName) ?? bundle.enableStatus };
  }

  private requireBundle(bundleName: string): PluginBundleDescriptor {
    const bundle = this.bundleOf(bundleName);
    if (!bundle) throw new Error(`plugin-manager: 未知组合包 ${bundleName}`);
    return bundle;
  }

  private requireInstalledPlugin(pluginName: string): PluginPackageDescriptor {
    const plugin = this.catalogPlugins.get(pluginName);
    if (!plugin) throw new Error(`plugin-manager: 未知插件项 ${pluginName}`);
    const bundle = this.bundleOf(plugin.bundleName);
    if (!bundle || bundle.installStatus !== '已安装') {
      throw new Error(`plugin-manager: 插件项所属组合包未安装：${pluginName}`);
    }
    return plugin;
  }

  listBundles(): readonly PluginBundleDescriptor[] {
    return this.invoke('listBundles', [], () =>
      [...this.bundles.values()].map((bundle) => this.bundleOf(bundle.bundleName) as PluginBundleDescriptor),
    );
  }

  listPlugins(): readonly PluginPackageDescriptor[] {
    // 插件包目录始终可列举：未安装/安装失败组合包下的插件仍以投影行展示（REP-05 的 installStatus 过滤依赖此口径）
    return this.invoke('listPlugins', [], () =>
      [...this.catalogPlugins.values()].map((plugin) => ({ ...plugin })),
    );
  }

  listActivations(): readonly PluginActivationDescriptor[] {
    return this.invoke('listActivations', [], () =>
      [...this.activations.values()].map((activation) => ({ ...activation })),
    );
  }

  readProfileEnablement(): readonly PluginProfileEnablement[] {
    return this.invoke('readProfileEnablement', [], () =>
      [...this.profile.entries()].map(([bundleName, enableStatus]) => ({ bundleName, enableStatus })),
    );
  }

  installBundle(request: InstallBundleRequest): InstallBundleResult {
    return this.invoke('installBundle', [request], () => {
      const bundleName = request.bundleName.trim();
      const existing = this.requireBundle(bundleName);
      if (existing.installStatus === '已安装') {
        throw new Error(`plugin-manager: 组合包已安装：${bundleName}`);
      }
      const installed: PluginBundleDescriptor = {
        ...existing,
        bundleVersion: request.bundleVersion?.trim() || existing.bundleVersion,
        installStatus: '已安装',
        enableStatus: '已启用',
      };
      this.bundles.set(bundleName, { ...installed, enableStatus: '已启用' });
      this.profile.set(bundleName, '已启用');
      const plugins = [...this.catalogPlugins.values()]
        .filter((plugin) => plugin.bundleName === bundleName)
        .map((plugin) => ({ ...plugin }));
      return { bundle: { ...installed }, plugins };
    });
  }

  uninstallBundle(bundleName: string): UninstallBundleResult {
    return this.invoke('uninstallBundle', [bundleName], () => {
      const existing = this.requireBundle(bundleName);
      if (existing.installStatus !== '已安装') {
        throw new Error(`plugin-manager: 组合包未安装：${bundleName}`);
      }
      const removed = [...this.catalogPlugins.values()].filter((plugin) => plugin.bundleName === bundleName);
      this.bundles.set(bundleName, { ...existing, installStatus: '未安装' });
      this.profile.set(bundleName, '未启用');
      for (const plugin of removed) this.activations.delete(plugin.pluginName);
      return {
        bundleName,
        installStatus: '未安装',
        removedPluginNames: removed.map((plugin) => plugin.pluginName),
      };
    });
  }

  writeActivationOverride(command: WriteActivationOverrideCommand): ActivationWriteResult {
    return this.invoke('writeActivationOverride', [command], () => {
      this.requireInstalledPlugin(command.pluginName);
      const now = command.now ?? new Date().toISOString();
      this.activations.set(command.pluginName, {
        pluginName: command.pluginName,
        enabledStatus: command.enabledStatus,
        configSource: '用户覆盖',
        lastModifiedTime: now,
      });
      return {
        pluginName: command.pluginName,
        enabledStatus: command.enabledStatus,
        configSource: '用户覆盖',
        lastModifiedTime: now,
      };
    });
  }

  awaitCapabilitySettled(request: CapabilitySettleRequest): CapabilitySettleResult {
    return this.invoke('awaitCapabilitySettled', [request], () => {
      this.requireInstalledPlugin(request.pluginName);
      const override = this.settleOverride;
      this.settleOverride = undefined;
      const capabilityStatus =
        override?.capabilityStatus ??
        (request.enabledStatus === '启用' ? '插件能力生效' : '插件能力撤销');
      return {
        pluginName: request.pluginName,
        enabledStatus: request.enabledStatus,
        capabilityStatus,
        settled: override?.settled ?? true,
        settledAt: request.occurredAt,
      };
    });
  }
}
