/**
 * 权限台账：取自 yaml/m5-actor-model.yaml。
 * 本切片只登记本体建模域相关角色与权限（ROLE-01、ROLE-AUTO-01），
 * dataScope 保留为可扩展参数，首版不实现账号/多租户/行级数据权限。
 */

export interface PermissionDefinition {
  readonly permissionId: string;
  readonly targetType: 'BEHAVIOR';
  readonly targetRef: string;
  readonly dataScope: string;
}

export interface RoleDefinition {
  readonly roleId: string;
  readonly name: string;
  readonly permissions: readonly string[];
}

export const PERMISSIONS: readonly PermissionDefinition[] = [
  { permissionId: 'PERM-FUNC-01', targetType: 'BEHAVIOR', targetRef: 'FUNC-01', dataScope: 'ALL' },
  { permissionId: 'PERM-FUNC-02', targetType: 'BEHAVIOR', targetRef: 'FUNC-02', dataScope: 'ALL' },
  { permissionId: 'PERM-FUNC-03', targetType: 'BEHAVIOR', targetRef: 'FUNC-03', dataScope: 'ALL' },
  { permissionId: 'PERM-FUNC-04', targetType: 'BEHAVIOR', targetRef: 'FUNC-04', dataScope: 'ALL' },
  { permissionId: 'PERM-FUNC-05', targetType: 'BEHAVIOR', targetRef: 'FUNC-05', dataScope: 'ALL' },
  { permissionId: 'PERM-FUNC-27', targetType: 'BEHAVIOR', targetRef: 'FUNC-27', dataScope: 'ALL' },
  { permissionId: 'PERM-FUNC-28', targetType: 'BEHAVIOR', targetRef: 'FUNC-28', dataScope: 'ALL' },
  { permissionId: 'PERM-Q-01', targetType: 'BEHAVIOR', targetRef: 'Q-01', dataScope: 'ALL' },
  // Q-06 本体图谱查询属 D1 但不在本切片范围，仅按 yaml 登记权限元数据
  { permissionId: 'PERM-Q-06', targetType: 'BEHAVIOR', targetRef: 'Q-06', dataScope: 'ALL' },
  { permissionId: 'PERM-B-01', targetType: 'BEHAVIOR', targetRef: 'B-01', dataScope: 'ALL' },
  { permissionId: 'PERM-B-02', targetType: 'BEHAVIOR', targetRef: 'B-02', dataScope: 'ALL' },
  { permissionId: 'PERM-B-03', targetType: 'BEHAVIOR', targetRef: 'B-03', dataScope: 'ALL' },
  { permissionId: 'PERM-B-04', targetType: 'BEHAVIOR', targetRef: 'B-04', dataScope: 'ALL' },
  { permissionId: 'PERM-B-05', targetType: 'BEHAVIOR', targetRef: 'B-05', dataScope: 'ALL' },
];

export const ROLES: readonly RoleDefinition[] = [
  {
    roleId: 'ROLE-01',
    name: '本体建模师',
    permissions: [
      'PERM-FUNC-01',
      'PERM-FUNC-02',
      'PERM-FUNC-03',
      'PERM-FUNC-04',
      'PERM-FUNC-05',
      'PERM-FUNC-27',
      'PERM-FUNC-28',
      'PERM-Q-01',
      'PERM-Q-06',
    ],
  },
  {
    roleId: 'ROLE-AUTO-01',
    name: '本体校验器',
    permissions: ['PERM-B-01', 'PERM-B-02', 'PERM-B-03', 'PERM-B-04', 'PERM-B-05'],
  },
];

export const PERMISSION_IDS: readonly string[] = PERMISSIONS.map((p) => p.permissionId);

export function findRole(roleId: string): RoleDefinition | undefined {
  return ROLES.find((r) => r.roleId === roleId);
}

export function permissionsOfRoles(roleIds: readonly string[]): string[] {
  const granted = new Set<string>();
  for (const roleId of roleIds) {
    const role = findRole(roleId);
    if (role) {
      for (const permission of role.permissions) granted.add(permission);
    }
  }
  return [...granted];
}