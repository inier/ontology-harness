import { describe, expect, it } from 'vitest';
import {
  DomainError,
  ERROR_CODES,
  REP05_PAGINATION,
  findBehavior,
  permissionsOfRoles,
} from '@ontology-harness/contracts';
import { assertPermission, grantedPermissionsOf } from '../src/api/permission-guard.js';
import {
  PLUGIN_BUNDLE_ENABLE_TRANSITIONS,
  PLUGIN_BUNDLE_INSTALL_TRANSITIONS,
  assertPluginInstallTransition,
} from '../src/models/plugin-bundle.js';
import { PLUGIN_TOGGLE_TARGET, capabilityStatusOf } from '../src/models/plugin-activation.js';
import {
  checkInstallPrecondition,
  checkTogglePrecondition,
  checkUninstallPrecondition,
  messagesOf,
  throwIfViolations,
  violationsToError,
} from '../src/rules/index.js';
import {
  compareNullableText,
  contextOf,
  normalizePage,
  nowOf,
  paginate,
  requireNonEmpty,
  uniqueCode,
} from '../src/services/support.js';
import { ACTOR, NO_ROLE } from './helpers.js';

describe('D5 模型状态机与规则', () => {
  it('组合包安装状态机覆盖全部迁移表', () => {
    expect(PLUGIN_BUNDLE_INSTALL_TRANSITIONS).toEqual({
      未安装: ['已安装', '安装失败'],
      安装失败: ['已安装', '安装失败'],
      已安装: ['未安装'],
    });
    expect(() => assertPluginInstallTransition('未安装', '已安装', 'FUNC-24')).not.toThrow();
    expect(() => assertPluginInstallTransition('未安装', '未安装', 'FUNC-24')).not.toThrow();
    expect(() => assertPluginInstallTransition('安装失败', '已安装', 'FUNC-24')).not.toThrow();
    expect(() => assertPluginInstallTransition('安装失败', '安装失败', 'FUNC-24')).not.toThrow();
    expect(() => assertPluginInstallTransition('已安装', '未安装', 'FUNC-24')).not.toThrow();
    expect(() => assertPluginInstallTransition('已安装', '已安装', 'FUNC-24')).not.toThrow();
    expect(() => assertPluginInstallTransition('已安装', '安装失败', 'FUNC-24')).toThrowError(
      '组合包安装状态不允许从「已安装」迁移到「安装失败」',
    );
    expect(() => assertPluginInstallTransition('未安装', '未安装', 'FUNC-24')).not.toThrow();
    expect(() => assertPluginInstallTransition('未安装', '已安装', 'FUNC-24')).not.toThrow();
    expect(() => assertPluginInstallTransition('安装失败', '未安装', 'FUNC-24')).toThrowError(DomainError);
    expect(PLUGIN_BUNDLE_ENABLE_TRANSITIONS).toEqual({ 已启用: ['未启用'], 未启用: ['已启用'] });
  });

  it('启用目标映射与能力状态文案', () => {
    expect(PLUGIN_TOGGLE_TARGET).toEqual({ 启用: '启用', 停用: '禁用' });
    expect(capabilityStatusOf('启用')).toBe('插件能力生效');
    expect(capabilityStatusOf('禁用')).toBe('插件能力撤销');
    expect(capabilityStatusOf('未配置')).toBe('插件能力撤销');
  });

  it('FUNC-24 安装/卸载前置条件', () => {
    expect(checkInstallPrecondition(undefined)).toEqual([]);
    expect(checkInstallPrecondition('未安装')).toEqual([]);
    expect(checkInstallPrecondition('安装失败')).toEqual([]);
    const blocked = checkInstallPrecondition('已安装');
    expect(blocked).toHaveLength(1);
    expect(blocked[0]).toMatchObject({
      code: ERROR_CODES.PRECONDITION_FAILED,
      message: '组合包已安装，不允许重复安装',
      details: { behaviorRef: 'FUNC-24', field: 'pluginBundle.installStatus', current: '已安装' },
    });
    expect(checkUninstallPrecondition('已安装')).toEqual([]);
    for (const status of [undefined, '未安装', '安装失败'] as const) {
      const violation = checkUninstallPrecondition(status);
      expect(violation).toHaveLength(1);
      expect(violation[0]).toMatchObject({
        code: ERROR_CODES.PRECONDITION_FAILED,
        message: '组合包未安装，不允许卸载',
        details: { behaviorRef: 'FUNC-24', current: status ?? null },
      });
    }
  });

  it('FUNC-25 启用/停用前置条件：存在、组合包已安装、兼容状态=兼容', () => {
    expect(checkTogglePrecondition({ pluginExists: false })).toEqual([
      {
        code: ERROR_CODES.NOT_FOUND,
        message: '插件包不存在或已卸载',
        details: { behaviorRef: 'FUNC-25', field: 'pluginPackage.pluginName' },
      },
    ]);
    expect(
      checkTogglePrecondition({ pluginExists: true, bundleInstallStatus: '未安装', compatStatus: '兼容' }),
    ).toEqual([
      {
        code: ERROR_CODES.PRECONDITION_FAILED,
        message: '所属组合包未安装，不允许启用/停用插件项',
        details: { behaviorRef: 'FUNC-25', field: 'pluginBundle.installStatus', current: '未安装' },
      },
    ]);
    expect(checkTogglePrecondition({ pluginExists: true, compatStatus: '兼容' })).toMatchObject([
      { code: ERROR_CODES.PRECONDITION_FAILED, details: { current: null } },
    ]);
    expect(
      checkTogglePrecondition({ pluginExists: true, bundleInstallStatus: '已安装', compatStatus: '不兼容' }),
    ).toEqual([
      {
        code: ERROR_CODES.PLUGIN_INCOMPATIBLE,
        message: '插件兼容状态不为「兼容」，不允许启用/停用插件项',
        details: { behaviorRef: 'FUNC-25', field: 'pluginPackage.compatStatus', current: '不兼容' },
      },
    ]);
    expect(checkTogglePrecondition({ pluginExists: true, bundleInstallStatus: '已安装', compatStatus: '未知' })).toMatchObject([
      { code: ERROR_CODES.PLUGIN_INCOMPATIBLE, details: { current: '未知' } },
    ]);
    expect(checkTogglePrecondition({ pluginExists: true, bundleInstallStatus: '已安装' })).toMatchObject([
      { code: ERROR_CODES.PLUGIN_INCOMPATIBLE, details: { current: null } },
    ]);
    expect(checkTogglePrecondition({ pluginExists: true, bundleInstallStatus: '已安装', compatStatus: '兼容' })).toEqual([]);
  });

  it('规则聚合出口：violationsToError / throwIfViolations / messagesOf', () => {
    expect(() => violationsToError([])).toThrowError('violationsToError 需要至少一条违反项');
    const violations = checkInstallPrecondition('已安装');
    expect(messagesOf(violations)).toEqual(['组合包已安装，不允许重复安装']);
    const error = violationsToError(violations, 'FUNC-24');
    expect(error).toBeInstanceOf(DomainError);
    expect(error.code).toBe(ERROR_CODES.PRECONDITION_FAILED);
    expect(error.details).toMatchObject({ behaviorRef: 'FUNC-24' });
    expect(() => throwIfViolations([])).not.toThrow();
    expect(() => throwIfViolations(violations)).toThrowError('组合包已安装，不允许重复安装');
    expect(() => throwIfViolations(violations, 'X')).toThrowError(DomainError);
  });
});

describe('D5 权限守卫', () => {
  it('ROLE-05 具备 D5 用户行为权限；ROLE-AUTO-04 仅具备 B-08', () => {
    expect(permissionsOfRoles(['ROLE-05'])).toEqual([
      'PERM-FUNC-23',
      'PERM-FUNC-24',
      'PERM-FUNC-25',
      'PERM-FUNC-26',
      'PERM-Q-05',
    ]);
    expect(permissionsOfRoles(['ROLE-AUTO-04'])).toEqual(['PERM-B-08']);
    expect(grantedPermissionsOf(ACTOR)).toContain('PERM-Q-05');
    expect(grantedPermissionsOf({ actorId: 'x', roles: [], permissions: ['CUSTOM'] })).toEqual(['CUSTOM']);
    expect(grantedPermissionsOf({ actorId: 'x', roles: ['ROLE-05'], permissions: ['PERM-Q-05'] })).toHaveLength(5);
  });

  it('permission guard 对缺失权限与未知行为给出中文错误', () => {
    expect(() => assertPermission(ACTOR, 'FUNC-23')).not.toThrow();
    expect(() => assertPermission(ACTOR, 'B-08')).not.toThrow();
    expect(findBehavior('B-08')?.requiredPermissions).toEqual([]);
    expect(() => assertPermission(NO_ROLE, 'FUNC-24')).toThrowError('缺少执行「安装/卸载组合包」所需的权限');
    try {
      assertPermission(NO_ROLE, 'FUNC-23');
      throw new Error('应拒绝');
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe(ERROR_CODES.PERMISSION_DENIED);
      expect((error as DomainError).details).toMatchObject({
        behaviorRef: 'FUNC-23',
        requiredPermissions: ['PERM-FUNC-23'],
        missingPermissions: ['PERM-FUNC-23'],
      });
    }
    expect(() => assertPermission(ACTOR, 'NO-SUCH-BEHAVIOR')).toThrowError('行为定义不存在于行为台账');
  });
});

describe('D5 支撑工具函数', () => {
  it('上下文与必填空值校验', () => {
    expect(contextOf({ actorId: 'a', roles: [] })).toEqual({ actorId: 'a' });
    expect(contextOf(ACTOR)).toEqual({ actorId: 'plugin-admin', now: '2026-12-31T10:00:00.000Z' });
    expect(nowOf({ actorId: 'a', roles: [] })).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(nowOf(ACTOR)).toBe('2026-12-31T10:00:00.000Z');
    expect(requireNonEmpty(' 值 ', '空', 'x')).toBe(' 值 ');
    for (const value of [undefined, '', '   ']) {
      expect(() => requireNonEmpty(value, '组合包名称不能为空', 'bundleName')).toThrowError('组合包名称不能为空');
    }
  });

  it('uniqueCode 跳过已占用编码', () => {
    const first = uniqueCode('AC', []);
    const second = uniqueCode('AC', [first]);
    expect(first).not.toBe(second);
    expect(second.startsWith('AC_')).toBe(true);
  });

  it('normalizePage 校验页码/每页条数上限并套用 REP-05 默认 20/100', () => {
    expect(normalizePage({})).toEqual({ page: 1, pageSize: REP05_PAGINATION.defaultPageSize });
    expect(normalizePage({ page: 2, pageSize: 100 })).toEqual({ page: 2, pageSize: 100 });
    expect(() => normalizePage({ page: 0 })).toThrowError('页码必须是大于等于 1 的整数');
    expect(() => normalizePage({ page: 1.5 })).toThrowError('页码必须是大于等于 1 的整数');
    expect(() => normalizePage({ pageSize: 0 })).toThrowError('每页条数必须是大于等于 1 的整数');
    expect(() => normalizePage({ pageSize: 2.5 })).toThrowError('每页条数必须是大于等于 1 的整数');
    expect(() => normalizePage({ pageSize: 101 }, { reportRef: 'REP-05' })).toThrowError('每页条数不得超过 100');
  });

  it('paginate 计算总页数与切片，compareNullableText 把 null 排最后', () => {
    expect(paginate([1, 2, 3, 4], 2, 2)).toEqual({ rows: [3, 4], total: 4, page: 2, pageSize: 2, totalPages: 2 });
    expect(paginate([], 1, 20)).toEqual({ rows: [], total: 0, page: 1, pageSize: 20, totalPages: 1 });
    expect(compareNullableText('a', 'a')).toBe(0);
    expect(compareNullableText(null, null)).toBe(0);
    expect(compareNullableText(null, 'a')).toBe(1);
    expect(compareNullableText('a', null)).toBe(-1);
    expect(compareNullableText('a', 'b')).toBeLessThan(0);
  });
});
