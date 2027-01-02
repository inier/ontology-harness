import {
  DomainError,
  ERROR_CODES,
  findAnyBehavior,
  permissionsOfRolesWithSupplements,
} from '@ontology-harness/contracts';
import type { ActorContext } from '../dtos/index.js';

/** 治理域已授予权限：既有权限 + Slice 9 增补权限并集 + 显式授权位 */
export function grantedGovernancePermissionsOf(actor: ActorContext): string[] {
  return [
    ...new Set([...permissionsOfRolesWithSupplements(actor.roles), ...(actor.permissions ?? [])]),
  ];
}

/**
 * 治理行为权限守卫（GOV-01..04），并统计「实际拒绝次数」供拦截指标口径使用。
 * 行为定义取自 contracts 的 findAnyBehavior（既有台账 + 增补台账并集）。
 */
export class GovernancePermissionGuard {
  private deniedCount = 0;

  unauthorizedCount(): number {
    return this.deniedCount;
  }

  assert(actor: ActorContext, behaviorRef: string): void {
    const behavior = findAnyBehavior(behaviorRef);
    if (!behavior) {
      throw new DomainError(ERROR_CODES.NOT_FOUND, '行为定义不存在于行为台账', { behaviorRef });
    }
    if (behavior.requiredPermissions.length === 0) return;
    const granted = new Set(grantedGovernancePermissionsOf(actor));
    const missing = behavior.requiredPermissions.filter((permission) => !granted.has(permission));
    if (missing.length > 0) {
      this.deniedCount += 1;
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
}
