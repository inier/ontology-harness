import {
  DomainError,
  ERROR_CODES,
  PLUGIN_BUNDLE_ENABLE_STATUSES,
  PLUGIN_COMPAT_STATUSES,
  PLUGIN_ENABLED_STATUSES,
  PLUGIN_INSTALL_STATUSES,
  REP05_EXPORT_FORMATS,
  type PluginBundleEnableStatus,
  type PluginCompatStatus,
  type PluginEnabledStatus,
  type PluginInstallStatus,
  type Rep05ExportFormat,
  type ToolDefinitionLike,
} from '@ontology-harness/contracts';
import type { ActorContext, PluginStatusQueryInput } from '../dtos/index.js';
import type { PluginApi } from './plugin-api.js';
import { adaptPluginTool, type PluginToolSpec } from './tool-adapter.js';

function argError(message: string, attribute: string): DomainError {
  return new DomainError(ERROR_CODES.REQUIRED_FIELD_MISSING, message, { attribute });
}

function requireString(input: Record<string, unknown>, key: string): string {
  const value = input[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw argError(`工具参数「${key}」必须是非空字符串`, key);
  }
  return value;
}

function optionalString(input: Record<string, unknown>, key: string): string | undefined {
  const value = input[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') {
    throw argError(`工具参数「${key}」必须是字符串`, key);
  }
  return value;
}

function optionalNumber(input: Record<string, unknown>, key: string): number | undefined {
  const value = input[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw argError(`工具参数「${key}」必须是数字`, key);
  }
  return value;
}

function requireEnum<T extends string>(input: Record<string, unknown>, key: string, allowed: readonly T[]): T {
  const value = requireString(input, key);
  if (!allowed.includes(value as T)) {
    throw argError(`工具参数「${key}」取值不在模型枚举范围内`, key);
  }
  return value as T;
}

function optionalEnumArray<T extends string>(
  input: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
): T[] | undefined {
  const value = input[key];
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) {
    throw argError(`工具参数「${key}」必须是数组`, key);
  }
  return value.map((item) => {
    if (typeof item !== 'string' || !allowed.includes(item as T)) {
      throw argError(`工具参数「${key}」取值不在模型枚举范围内`, key);
    }
    return item as T;
  });
}

const STRING_SCHEMA = { type: 'string' } as const;
const NUMBER_SCHEMA = { type: 'number' } as const;
const EXPORT_FORMATS = REP05_EXPORT_FORMATS.map((item) => item.format);
const TOGGLE_ACTIONS = ['启用', '停用'] as const;

/** FUNC-23 / Q-05 查询条件（yaml C01~C06），清单、查询与导出共用 */
const PLUGIN_QUERY_PROPERTIES = {
  installStatus: { type: 'array', items: { type: 'string', enum: [...PLUGIN_INSTALL_STATUSES] } },
  bundleEnableStatus: { type: 'array', items: { type: 'string', enum: [...PLUGIN_BUNDLE_ENABLE_STATUSES] } },
  compatStatus: { type: 'array', items: { type: 'string', enum: [...PLUGIN_COMPAT_STATUSES] } },
  pluginEnabledStatus: { type: 'array', items: { type: 'string', enum: [...PLUGIN_ENABLED_STATUSES] } },
  bundleKeyword: STRING_SCHEMA,
  pluginKeyword: STRING_SCHEMA,
  page: NUMBER_SCHEMA,
  pageSize: NUMBER_SCHEMA,
} as const;

function pluginQueryOf(input: Record<string, unknown>): PluginStatusQueryInput {
  return {
    installStatus: optionalEnumArray<PluginInstallStatus>(input, 'installStatus', PLUGIN_INSTALL_STATUSES),
    bundleEnableStatus: optionalEnumArray<PluginBundleEnableStatus>(
      input,
      'bundleEnableStatus',
      PLUGIN_BUNDLE_ENABLE_STATUSES,
    ),
    compatStatus: optionalEnumArray<PluginCompatStatus>(input, 'compatStatus', PLUGIN_COMPAT_STATUSES),
    pluginEnabledStatus: optionalEnumArray<PluginEnabledStatus>(
      input,
      'pluginEnabledStatus',
      PLUGIN_ENABLED_STATUSES,
    ),
    bundleKeyword: optionalString(input, 'bundleKeyword'),
    pluginKeyword: optionalString(input, 'pluginKeyword'),
    page: optionalNumber(input, 'page'),
    pageSize: optionalNumber(input, 'pageSize'),
  };
}

/** 面向模型的 plugin_* 工具：behaviorRef 与 yaml/m2 一一对应，权限由 PluginApi 守卫 */
export function createPluginTools(api: PluginApi, actor: ActorContext): ToolDefinitionLike[] {
  const specs: PluginToolSpec[] = [
    {
      name: 'plugin_bundle_list',
      description: '浏览插件与组合包清单（FUNC-23）；读取已落库投影，支持安装状态/启用状态/兼容状态/关键词过滤',
      behaviorRef: 'FUNC-23',
      parameters: { type: 'object', properties: { ...PLUGIN_QUERY_PROPERTIES } },
      handler: (input) => api.listPlugins(actor, pluginQueryOf(input)),
    },
    {
      name: 'plugin_bundle_refresh',
      description: '浏览/刷新插件与组合包清单（FUNC-23）；先从 DSH plugin-manager 端口刷新投影再返回清单',
      behaviorRef: 'FUNC-23',
      parameters: { type: 'object', properties: { ...PLUGIN_QUERY_PROPERTIES } },
      handler: (input) => api.refreshPluginList(actor, pluginQueryOf(input)),
    },
    {
      name: 'plugin_bundle_install',
      description: '安装组合包（FUNC-24）；仅未安装/安装失败可安装，成功后刷新插件包投影，失败落库安装失败态',
      behaviorRef: 'FUNC-24',
      parameters: {
        type: 'object',
        properties: { bundleName: STRING_SCHEMA, bundleVersion: STRING_SCHEMA },
        required: ['bundleName'],
      },
      handler: (input) =>
        api.installBundle(actor, {
          bundleName: requireString(input, 'bundleName'),
          ...(optionalString(input, 'bundleVersion') === undefined
            ? {}
            : { bundleVersion: optionalString(input, 'bundleVersion') }),
        }),
    },
    {
      name: 'plugin_bundle_uninstall',
      description: '卸载组合包（FUNC-24）；仅已安装可卸载，置组合包为未安装、插件项投影保留并复位启用配置',
      behaviorRef: 'FUNC-24',
      parameters: {
        type: 'object',
        properties: { bundleName: STRING_SCHEMA },
        required: ['bundleName'],
      },
      handler: (input) => api.uninstallBundle(actor, { bundleName: requireString(input, 'bundleName') }),
    },
    {
      name: 'plugin_toggle',
      description: '启用/停用插件项（FUNC-25）；要求插件包已安装且兼容状态=兼容，写回用户覆盖并同步触发 B-08 装载/撤销能力',
      behaviorRef: 'FUNC-25',
      parameters: {
        type: 'object',
        properties: { pluginName: STRING_SCHEMA, action: { type: 'string', enum: [...TOGGLE_ACTIONS] } },
        required: ['pluginName', 'action'],
      },
      handler: (input) =>
        api.togglePlugin(actor, {
          pluginName: requireString(input, 'pluginName'),
          action: requireEnum(input, 'action', TOGGLE_ACTIONS),
        }),
    },
    {
      name: 'plugin_compat_config',
      description: '查看插件兼容性与配置（FUNC-26）；只读返回兼容状态、启用项状态、配置来源与配置摘要',
      behaviorRef: 'FUNC-26',
      parameters: {
        type: 'object',
        properties: { pluginName: STRING_SCHEMA },
        required: ['pluginName'],
      },
      handler: (input) => api.getPluginCompatConfig(actor, { pluginName: requireString(input, 'pluginName') }),
    },
    {
      name: 'plugin_status_query',
      description: '查询插件与组合包启用状态（Q-05 / REP-05）；14 列、顶部三指标汇总、默认每页 20 最大 100',
      behaviorRef: 'Q-05',
      parameters: { type: 'object', properties: { ...PLUGIN_QUERY_PROPERTIES } },
      handler: (input) => api.queryPluginStatus(actor, pluginQueryOf(input)),
    },
    {
      name: 'plugin_status_export',
      description: '导出插件与组合包启用状态（Q-05 / REP-05）；XLSX 与 CSV，导出过滤后全量结果集',
      behaviorRef: 'Q-05',
      parameters: {
        type: 'object',
        properties: { ...PLUGIN_QUERY_PROPERTIES, format: { type: 'string', enum: EXPORT_FORMATS } },
        required: ['format'],
      },
      handler: (input) =>
        api.exportPluginStatus(actor, {
          ...pluginQueryOf(input),
          format: requireEnum<Rep05ExportFormat>(input, 'format', EXPORT_FORMATS),
        }),
    },
  ];
  return specs.map(adaptPluginTool);
}
