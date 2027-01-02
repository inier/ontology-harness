/**
 * 权限台账：取自 yaml/m5-actor-model.yaml。
 * 登记本体建模域（ROLE-01、ROLE-AUTO-01）与知识库域（ROLE-02、ROLE-AUTO-02）角色与权限，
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
  // Q-06 本体图谱查询：权限按 M5 登记，查询行为由 D2 知识库域落地（REP-06）
  { permissionId: 'PERM-Q-06', targetType: 'BEHAVIOR', targetRef: 'Q-06', dataScope: 'ALL' },
  { permissionId: 'PERM-B-01', targetType: 'BEHAVIOR', targetRef: 'B-01', dataScope: 'ALL' },
  { permissionId: 'PERM-B-02', targetType: 'BEHAVIOR', targetRef: 'B-02', dataScope: 'ALL' },
  { permissionId: 'PERM-B-03', targetType: 'BEHAVIOR', targetRef: 'B-03', dataScope: 'ALL' },
  { permissionId: 'PERM-B-04', targetType: 'BEHAVIOR', targetRef: 'B-04', dataScope: 'ALL' },
  { permissionId: 'PERM-B-05', targetType: 'BEHAVIOR', targetRef: 'B-05', dataScope: 'ALL' },
  /* ===== D2 知识库域 ===== */
  { permissionId: 'PERM-FUNC-06', targetType: 'BEHAVIOR', targetRef: 'FUNC-06', dataScope: 'ALL' },
  { permissionId: 'PERM-FUNC-07', targetType: 'BEHAVIOR', targetRef: 'FUNC-07', dataScope: 'ALL' },
  { permissionId: 'PERM-FUNC-08', targetType: 'BEHAVIOR', targetRef: 'FUNC-08', dataScope: 'ALL' },
  { permissionId: 'PERM-FUNC-09', targetType: 'BEHAVIOR', targetRef: 'FUNC-09', dataScope: 'ALL' },
  { permissionId: 'PERM-FUNC-10', targetType: 'BEHAVIOR', targetRef: 'FUNC-10', dataScope: 'ALL' },
  { permissionId: 'PERM-FUNC-29', targetType: 'BEHAVIOR', targetRef: 'FUNC-29', dataScope: 'ALL' },
  { permissionId: 'PERM-FUNC-11', targetType: 'BEHAVIOR', targetRef: 'FUNC-11', dataScope: 'ALL' },
  { permissionId: 'PERM-FUNC-33', targetType: 'BEHAVIOR', targetRef: 'FUNC-33', dataScope: 'ALL' },
  { permissionId: 'PERM-FUNC-34', targetType: 'BEHAVIOR', targetRef: 'FUNC-34', dataScope: 'ALL' },
  { permissionId: 'PERM-Q-02', targetType: 'BEHAVIOR', targetRef: 'Q-02', dataScope: 'ALL' },
  { permissionId: 'PERM-B-07', targetType: 'BEHAVIOR', targetRef: 'B-07', dataScope: 'ALL' },
  // B-09~B-12 本体抽取/链接/失效/作废清理：ROLE-AUTO-02 系统自动执行，行为 requiredPermissions 为空
  { permissionId: 'PERM-B-09', targetType: 'BEHAVIOR', targetRef: 'B-09', dataScope: 'ALL' },
  { permissionId: 'PERM-B-10', targetType: 'BEHAVIOR', targetRef: 'B-10', dataScope: 'ALL' },
  { permissionId: 'PERM-B-11', targetType: 'BEHAVIOR', targetRef: 'B-11', dataScope: 'ALL' },
  { permissionId: 'PERM-B-12', targetType: 'BEHAVIOR', targetRef: 'B-12', dataScope: 'ALL' },
  { permissionId: 'PERM-B-13', targetType: 'BEHAVIOR', targetRef: 'B-13', dataScope: 'ALL' },
  /* ===== D3 技能管理域 ===== */
  { permissionId: 'PERM-FUNC-12', targetType: 'BEHAVIOR', targetRef: 'FUNC-12', dataScope: 'ALL' },
  { permissionId: 'PERM-FUNC-13', targetType: 'BEHAVIOR', targetRef: 'FUNC-13', dataScope: 'ALL' },
  { permissionId: 'PERM-FUNC-14', targetType: 'BEHAVIOR', targetRef: 'FUNC-14', dataScope: 'ALL' },
  { permissionId: 'PERM-FUNC-15', targetType: 'BEHAVIOR', targetRef: 'FUNC-15', dataScope: 'ALL' },
  { permissionId: 'PERM-FUNC-16', targetType: 'BEHAVIOR', targetRef: 'FUNC-16', dataScope: 'ALL' },
  { permissionId: 'PERM-FUNC-30', targetType: 'BEHAVIOR', targetRef: 'FUNC-30', dataScope: 'ALL' },
  { permissionId: 'PERM-Q-03', targetType: 'BEHAVIOR', targetRef: 'Q-03', dataScope: 'ALL' },
  // B-06 由 ROLE-AUTO-03 应用装配器执行，D4 落地；本域只发事件并调用写侧端口
  { permissionId: 'PERM-B-06', targetType: 'BEHAVIOR', targetRef: 'B-06', dataScope: 'ALL' },
  /* ===== D5 插件扩展域 ===== */
  { permissionId: 'PERM-FUNC-23', targetType: 'BEHAVIOR', targetRef: 'FUNC-23', dataScope: 'ALL' },
  { permissionId: 'PERM-FUNC-24', targetType: 'BEHAVIOR', targetRef: 'FUNC-24', dataScope: 'ALL' },
  { permissionId: 'PERM-FUNC-25', targetType: 'BEHAVIOR', targetRef: 'FUNC-25', dataScope: 'ALL' },
  { permissionId: 'PERM-FUNC-26', targetType: 'BEHAVIOR', targetRef: 'FUNC-26', dataScope: 'ALL' },
  { permissionId: 'PERM-Q-05', targetType: 'BEHAVIOR', targetRef: 'Q-05', dataScope: 'ALL' },
  // B-08 由 ROLE-AUTO-04 插件装载器（DSH Cordis 运行时）执行，行为 requiredPermissions 为空
  { permissionId: 'PERM-B-08', targetType: 'BEHAVIOR', targetRef: 'B-08', dataScope: 'ALL' },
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
  {
    roleId: 'ROLE-02',
    name: '知识库管理员',
    permissions: [
      'PERM-FUNC-06',
      'PERM-FUNC-07',
      'PERM-FUNC-08',
      'PERM-FUNC-09',
      'PERM-FUNC-10',
      'PERM-FUNC-29',
      'PERM-FUNC-11',
      'PERM-FUNC-33',
      'PERM-FUNC-34',
      'PERM-Q-02',
      'PERM-Q-06',
    ],
  },
  {
    roleId: 'ROLE-AUTO-02',
    name: '文档索引器',
    permissions: ['PERM-B-07', 'PERM-B-09', 'PERM-B-10', 'PERM-B-11', 'PERM-B-12', 'PERM-B-13'],
  },
  {
    roleId: 'ROLE-03',
    name: '技能管理员',
    permissions: [
      'PERM-FUNC-12',
      'PERM-FUNC-13',
      'PERM-FUNC-14',
      'PERM-FUNC-15',
      'PERM-FUNC-16',
      'PERM-FUNC-30',
      'PERM-Q-03',
    ],
  },
  {
    // D4 Agent 应用域角色：本切片只登记与技能域相交的 PERM-Q-03，其余权限随 Slice 6 落地
    roleId: 'ROLE-04',
    name: 'Agent 应用管理员',
    permissions: ['PERM-Q-03'],
  },
  {
    roleId: 'ROLE-AUTO-03',
    name: '应用装配器',
    permissions: ['PERM-B-06'],
  },
  /* ===== D5 插件扩展域 ===== */
  {
    roleId: 'ROLE-05',
    name: '平台管理员',
    permissions: ['PERM-FUNC-23', 'PERM-FUNC-24', 'PERM-FUNC-25', 'PERM-FUNC-26', 'PERM-Q-05'],
  },
  {
    roleId: 'ROLE-AUTO-04',
    name: '插件装载器（DSH Cordis 运行时）',
    permissions: ['PERM-B-08'],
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
