import type { BaseRecord, PluginCompatStatus } from '@ontology-harness/contracts';

/** AGG-PLUGIN-PACKAGE 聚合根 插件包（DSH 运行时单个插件的能力登记视图投影，生命周期：投影） */
export interface PluginPackageRecord extends BaseRecord {
  pluginName: string;
  pluginVersion: string;
  pluginDescription?: string;
  bundleName: string;
  compatStatus: PluginCompatStatus;
}
