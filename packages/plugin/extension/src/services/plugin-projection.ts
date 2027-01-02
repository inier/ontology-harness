import {
  createBaseRecord,
  markDeleted,
  touchRecord,
  type PluginManagerPort,
} from '@ontology-harness/contracts';
import type { ActorContext } from '../dtos/index.js';
import type { PluginStore } from '../repository/repository.js';
import { contextOf, uniqueCode } from './support.js';

export interface ProjectionSyncResult {
  readonly bundleCount: number;
  readonly pluginCount: number;
  readonly activationCount: number;
}

/**
 * 投影刷新（FUNC-23 浏览/刷新清单、FUNC-24 安装/卸载后）：
 * 以 PluginManagerPort 为准覆写组合包/插件包投影，bundle.enableStatus 取自 profile 启用状态
 * （D5-OPEN-04）；未配置激活记录的插件包补「未配置 / 默认组合包」；运行时已不存在的对象逻辑删除。
 */
export function syncProjection(
  store: PluginStore,
  port: PluginManagerPort,
  actor: ActorContext,
): ProjectionSyncResult {
  const ctx = contextOf(actor);
  const bundleDescriptors = port.listBundles();
  const profile = new Map(port.readProfileEnablement().map((item) => [item.bundleName, item.enableStatus]));
  const pluginDescriptors = port.listPlugins();
  const activationDescriptors = port.listActivations();

  const existingBundles = store.bundles.list();
  const seenBundles = new Set<string>();
  for (const descriptor of bundleDescriptors) {
    seenBundles.add(descriptor.bundleName);
    const existing = existingBundles.find((item) => item.bundleName === descriptor.bundleName);
    const enableStatus = profile.get(descriptor.bundleName) ?? descriptor.enableStatus;
    if (existing) {
      store.bundles.update(
        touchRecord(
          {
            ...existing,
            bundleVersion: descriptor.bundleVersion,
            bundleDescription: descriptor.bundleDescription,
            installStatus: descriptor.installStatus,
            enableStatus,
          },
          ctx,
        ),
      );
    } else {
      store.bundles.insert({
        ...createBaseRecord(ctx, 'bnd'),
        bundleName: descriptor.bundleName,
        bundleVersion: descriptor.bundleVersion,
        bundleDescription: descriptor.bundleDescription,
        installStatus: descriptor.installStatus,
        enableStatus,
      });
    }
  }
  for (const bundle of existingBundles) {
    if (!seenBundles.has(bundle.bundleName)) {
      store.bundles.update(markDeleted(bundle, ctx));
    }
  }

  const existingPlugins = store.packages.list();
  const seenPlugins = new Set<string>();
  for (const descriptor of pluginDescriptors) {
    seenPlugins.add(descriptor.pluginName);
    const existing = existingPlugins.find((item) => item.pluginName === descriptor.pluginName);
    if (existing) {
      store.packages.update(
        touchRecord(
          {
            ...existing,
            pluginVersion: descriptor.pluginVersion,
            pluginDescription: descriptor.pluginDescription,
            bundleName: descriptor.bundleName,
            compatStatus: descriptor.compatStatus,
          },
          ctx,
        ),
      );
    } else {
      store.packages.insert({
        ...createBaseRecord(ctx, 'pkg'),
        pluginName: descriptor.pluginName,
        pluginVersion: descriptor.pluginVersion,
        pluginDescription: descriptor.pluginDescription,
        bundleName: descriptor.bundleName,
        compatStatus: descriptor.compatStatus,
      });
    }
  }
  for (const plugin of existingPlugins) {
    if (!seenPlugins.has(plugin.pluginName)) {
      store.packages.update(markDeleted(plugin, ctx));
    }
  }

  const existingActivations = store.activations.list();
  const activationByPlugin = new Map(activationDescriptors.map((item) => [item.pluginName, item]));
  const seenActivations = new Set<string>();
  const taken = store.activations.listAll().map((item) => item.activationCode);
  for (const pluginName of seenPlugins) {
    seenActivations.add(pluginName);
    const descriptor = activationByPlugin.get(pluginName);
    const enabledStatus = descriptor?.enabledStatus ?? '未配置';
    const configSource = descriptor?.configSource ?? '默认组合包';
    const lastModifiedTime = descriptor?.lastModifiedTime;
    const existing = existingActivations.find((item) => item.pluginName === pluginName);
    if (existing) {
      store.activations.update(
        touchRecord(
          {
            ...existing,
            enabledStatus,
            configSource,
            lastModifiedTime,
          },
          ctx,
        ),
      );
    } else {
      const activationCode = uniqueCode('AC', taken);
      taken.push(activationCode);
      store.activations.insert({
        ...createBaseRecord(ctx, 'act'),
        activationCode,
        pluginName,
        enabledStatus,
        configSource,
        lastModifiedTime,
      });
    }
  }
  for (const activation of existingActivations) {
    if (!seenActivations.has(activation.pluginName)) {
      store.activations.update(markDeleted(activation, ctx));
    }
  }

  return {
    bundleCount: bundleDescriptors.length,
    pluginCount: pluginDescriptors.length,
    activationCount: seenPlugins.size,
  };
}
