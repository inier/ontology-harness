/**
 * Slice 9 增补权限与行为台账（独立追加，不修改既有 PERMISSIONS / ROLES / BEHAVIORS）。
 *
 * 工单 10012 技术方案 §4.5：既有权限表与行为表被既有精确等值测试逐条锁死，
 * 故治理观测相关权限/行为以独立台账增补，并提供并集解析器 permissionsOfRolesWithSupplements。
 */
import type { BehaviorDefinition } from './behaviors.js';
import { BEHAVIORS } from './behaviors.js';
import { permissionsOfRoles, type RoleDefinition } from './permissions.js';

export const SUPPLEMENT_SOURCE_REF = '工单 10012 Slice 9 后续增强';

/** 增补权限（PERM-GOV-*，与既有 PERM-* 无编号冲突） */
export const SUPPLEMENT_PERMISSIONS = [
  { id: 'PERM-GOV-01', name: '治理观测总览与台账查询', sourceRef: SUPPLEMENT_SOURCE_REF },
  { id: 'PERM-GOV-02', name: '知识保鲜校验与刷新', sourceRef: SUPPLEMENT_SOURCE_REF },
  { id: 'PERM-GOV-03', name: '纠错记忆维护与复用', sourceRef: SUPPLEMENT_SOURCE_REF },
  { id: 'PERM-GOV-04', name: '治理观测报表导出', sourceRef: SUPPLEMENT_SOURCE_REF },
] as const;

export type SupplementPermissionId = (typeof SUPPLEMENT_PERMISSIONS)[number]['id'];

export const SUPPLEMENT_PERMISSION_IDS: readonly string[] = SUPPLEMENT_PERMISSIONS.map((item) => item.id);

/**
 * 增补角色授权（仅追加到列出的既有角色；ROLE-AUTO-02 等自动化角色保持原授权不变）。
 * 角色名沿用既有 ROLE-01 本体建模师 / ROLE-02 知识库管理员 / ROLE-03 技能管理员 / ROLE-04 Agent 应用管理员。
 */
export const SUPPLEMENT_ROLE_GRANTS: Readonly<Record<string, readonly SupplementPermissionId[]>> = {
  'ROLE-01': ['PERM-GOV-01', 'PERM-GOV-02', 'PERM-GOV-04'],
  'ROLE-02': ['PERM-GOV-01', 'PERM-GOV-02', 'PERM-GOV-03', 'PERM-GOV-04'],
  'ROLE-03': ['PERM-GOV-01', 'PERM-GOV-04'],
  'ROLE-04': ['PERM-GOV-01', 'PERM-GOV-03', 'PERM-GOV-04'],
};

/** 增补角色视图（不影响既有 ROLES 常量） */
export const SUPPLEMENT_ROLE_DEFINITIONS: readonly RoleDefinition[] = [
  {
    roleId: 'ROLE-01',
    name: '本体建模师',
    permissions: [...SUPPLEMENT_ROLE_GRANTS['ROLE-01'] ?? []],
  },
  {
    roleId: 'ROLE-02',
    name: '知识库管理员',
    permissions: [...SUPPLEMENT_ROLE_GRANTS['ROLE-02'] ?? []],
  },
  {
    roleId: 'ROLE-03',
    name: '技能管理员',
    permissions: [...SUPPLEMENT_ROLE_GRANTS['ROLE-03'] ?? []],
  },
  {
    roleId: 'ROLE-04',
    name: 'Agent 应用管理员',
    permissions: [...SUPPLEMENT_ROLE_GRANTS['ROLE-04'] ?? []],
  },
];

/** 仅增补台账授权的权限并集（保持确定性顺序：角色表顺序） */
export function supplementPermissionsOfRoles(roles: readonly string[]): string[] {
  const granted: string[] = [];
  for (const role of roles) {
    for (const permission of SUPPLEMENT_ROLE_GRANTS[role] ?? []) {
      if (!granted.includes(permission)) granted.push(permission);
    }
  }
  return granted;
}

/** 既有权限 + 增补权限并集；既有 permissionsOfRoles 语义保持不变 */
export function permissionsOfRolesWithSupplements(roles: readonly string[]): string[] {
  const merged = [...permissionsOfRoles(roles)];
  for (const permission of supplementPermissionsOfRoles(roles)) {
    if (!merged.includes(permission)) merged.push(permission);
  }
  return merged;
}

/** 增补行为台账：GOV-01..04，全部标注 implementedInSlice 与降级口径 */
export const SUPPLEMENT_BEHAVIORS: readonly BehaviorDefinition[] = [
  {
    id: 'GOV-01',
    name: '治理观测总览与台账查询',
    ownerAggregate: 'AGG-GOVERNANCE-OBSERVABILITY',
    behaviorType: 'QUERY',
    requiredPermissions: ['PERM-GOV-01'],
    syncTriggers: [],
    implementedInSlice: true,
    queryReportRef: 'REP-SUPP-S9-01',
  },
  {
    id: 'GOV-02',
    name: '知识保鲜校验与刷新',
    ownerAggregate: 'AGG-GOVERNANCE-OBSERVABILITY',
    behaviorType: 'COMMAND',
    requiredPermissions: ['PERM-GOV-02'],
    syncTriggers: ['失鲜标记', '刷新任务入队', '刷新执行'],
    implementedInSlice: true,
  },
  {
    id: 'GOV-03',
    name: '纠错记忆维护与复用',
    ownerAggregate: 'AGG-GOVERNANCE-OBSERVABILITY',
    behaviorType: 'COMMAND',
    requiredPermissions: ['PERM-GOV-03'],
    syncTriggers: ['纠错记忆保存', '纠错记忆停用'],
    implementedInSlice: true,
  },
  {
    id: 'GOV-04',
    name: '治理观测报表导出',
    ownerAggregate: 'AGG-GOVERNANCE-OBSERVABILITY',
    behaviorType: 'QUERY',
    requiredPermissions: ['PERM-GOV-04'],
    syncTriggers: [],
    implementedInSlice: true,
    queryReportRef: 'REP-SUPP-S9-01/02/03',
  },
];

export const SUPPLEMENT_BEHAVIOR_IDS: readonly string[] = SUPPLEMENT_BEHAVIORS.map((item) => item.id);

export function findSupplementBehavior(behaviorRef: string): BehaviorDefinition | undefined {
  return SUPPLEMENT_BEHAVIORS.find((item) => item.id === behaviorRef);
}

/** 先查既有行为台账，再查增补台账；既有行为语义不变 */
export function findAnyBehavior(behaviorRef: string): BehaviorDefinition | undefined {
  return BEHAVIORS.find((item) => item.id === behaviorRef) ?? findSupplementBehavior(behaviorRef);
}
