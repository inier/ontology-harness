import {
  DomainError,
  ERROR_CODES,
  findAnyBehavior,
  permissionsOfRoles,
  permissionsOfRolesWithSupplements,
} from '@ontology-harness/contracts';
import type { ActorContext } from '../dtos/index.js';

export function grantedPermissionsOf(actor: ActorContext): string[] {
  return [...new Set([...permissionsOfRoles(actor.roles), ...(actor.permissions ?? [])])];
}

/** 行为级权限守卫：requiredPermissions 逐条取自 yaml/m2，角色映射取自 yaml/m5 */
export function grantedPermissionsOfWithSupplements(actor: ActorContext): string[] {
  return [...new Set([...permissionsOfRolesWithSupplements(actor.roles), ...(actor.permissions ?? [])])];
}

/** 行为级权限守卫：行为与角色权限均取「既有台账 + Slice 9 增补台账」并集 */
export function assertPermission(actor: ActorContext, behaviorRef: string): void {
  const behavior = findAnyBehavior(behaviorRef);
  if (!behavior) {
    throw new DomainError(ERROR_CODES.NOT_FOUND, '行为定义不存在于行为台账', { behaviorRef });
  }
  if (behavior.requiredPermissions.length === 0) return;

  const granted = new Set(grantedPermissionsOfWithSupplements(actor));
  const missing = behavior.requiredPermissions.filter((permission) => !granted.has(permission));
  if (missing.length > 0) {
    throw new DomainError(
      ERROR_CODES.PERMISSION_DENIED,
      `缺少执行「${behavior.name}」所需的权限`,
      {
        behaviorRef,
        requiredPermissions: behavior.requiredPermissions,
        missingPermissions: missing,
        roles: actor.roles,
      },
    );
  }
}