import type {
  BaseRecord,
  PluginConfigSource,
  PluginEnabledStatus,
} from '@ontology-harness/contracts';

/** AGG-PLUGIN-ACTIVATION 聚合根 插件启用配置（当前 DSH profile 中插件项的启用/禁用配置记录） */
export interface PluginActivationRecord extends BaseRecord {
  activationCode: string;
  pluginName: string;
  enabledStatus: PluginEnabledStatus;
  configSource: PluginConfigSource;
  lastModifiedTime?: string;
}

/** FUNC-25 动作 → 目标启用状态（yaml/m2 post：enabledStatus = 启用/禁用） */
export const PLUGIN_TOGGLE_TARGET: Readonly<Record<'启用' | '停用', PluginEnabledStatus>> = {
  启用: '启用',
  停用: '禁用',
};

/** B-08 能力生效/撤销文案（yaml/m2 B-08 post） */
export function capabilityStatusOf(enabledStatus: PluginEnabledStatus): '插件能力生效' | '插件能力撤销' {
  return enabledStatus === '启用' ? '插件能力生效' : '插件能力撤销';
}
