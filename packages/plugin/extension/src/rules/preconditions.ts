import {
  ERROR_CODES,
  type PluginCompatStatus,
  type PluginInstallStatus,
} from '@ontology-harness/contracts';
import type { RuleViolation } from './types.js';

/**
 * FUNC-24 安装前置：安装：未安装/安装失败（yaml/m2 FUNC-24 前置）；
 * 无投影记录视为未安装，可首次安装。
 */
export function checkInstallPrecondition(current: PluginInstallStatus | undefined): RuleViolation[] {
  if (current === undefined || current === '未安装' || current === '安装失败') return [];
  return [
    {
      code: ERROR_CODES.PRECONDITION_FAILED,
      message: '组合包已安装，不允许重复安装',
      details: {
        behaviorRef: 'FUNC-24',
        field: 'pluginBundle.installStatus',
        current,
      },
    },
  ];
}

/** FUNC-24 卸载前置：卸载：已安装（yaml/m2 FUNC-24 前置） */
export function checkUninstallPrecondition(current: PluginInstallStatus | undefined): RuleViolation[] {
  if (current === '已安装') return [];
  return [
    {
      code: ERROR_CODES.PRECONDITION_FAILED,
      message: '组合包未安装，不允许卸载',
      details: {
        behaviorRef: 'FUNC-24',
        field: 'pluginBundle.installStatus',
        current: current ?? null,
      },
    },
  ];
}

/**
 * FUNC-25 前置：插件包已安装且兼容状态=兼容（yaml/m2 FUNC-25 前置）。
 * 插件包不存在单列为 NOT_FOUND；所属组合包未安装或兼容状态不为「兼容」拒绝启停。
 */
export function checkTogglePrecondition(input: {
  readonly pluginExists: boolean;
  readonly bundleInstallStatus?: PluginInstallStatus;
  readonly compatStatus?: PluginCompatStatus;
}): RuleViolation[] {
  if (!input.pluginExists) {
    return [
      {
        code: ERROR_CODES.NOT_FOUND,
        message: '插件包不存在或已卸载',
        details: { behaviorRef: 'FUNC-25', field: 'pluginPackage.pluginName' },
      },
    ];
  }
  if (input.bundleInstallStatus !== '已安装') {
    return [
      {
        code: ERROR_CODES.PRECONDITION_FAILED,
        message: '所属组合包未安装，不允许启用/停用插件项',
        details: {
          behaviorRef: 'FUNC-25',
          field: 'pluginBundle.installStatus',
          current: input.bundleInstallStatus ?? null,
        },
      },
    ];
  }
  if (input.compatStatus !== '兼容') {
    return [
      {
        code: ERROR_CODES.PLUGIN_INCOMPATIBLE,
        message: '插件兼容状态不为「兼容」，不允许启用/停用插件项',
        details: {
          behaviorRef: 'FUNC-25',
          field: 'pluginPackage.compatStatus',
          current: input.compatStatus ?? null,
        },
      },
    ];
  }
  return [];
}
