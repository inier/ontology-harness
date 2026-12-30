import { describe, expect, it } from 'vitest';
import { BEHAVIORS, ERROR_CODES, PERMISSION_IDS, ROLES } from '@ontology-harness/contracts';
import { assertPermission, grantedPermissionsOf } from '../src/api/permission-guard.js';
import { ACTOR, INDEXER, NO_ROLE, codeOf, createHarness, messageOf } from './helpers.js';

const KB_BEHAVIORS = [
  'FUNC-06',
  'FUNC-07',
  'FUNC-08',
  'FUNC-09',
  'FUNC-11',
  'FUNC-33',
  'FUNC-34',
  'Q-02',
] as const;

describe('D2 行为级权限守卫', () => {
  it('ROLE-02 知识库管理员获授全部知识库用户行为权限', () => {
    const granted = grantedPermissionsOf(ACTOR);
    for (const behaviorRef of KB_BEHAVIORS) {
      expect(() => assertPermission(ACTOR, behaviorRef)).not.toThrow();
    }
    expect(granted).toContain('PERM-FUNC-06');
    expect(granted).toContain('PERM-Q-02');
    expect(granted).not.toContain('PERM-B-07');
  });

  it('ROLE-AUTO-02 文档索引器只获授系统行为权限', () => {
    const granted = grantedPermissionsOf(INDEXER);
    expect(granted).toEqual(['PERM-B-07', 'PERM-B-09', 'PERM-B-10', 'PERM-B-11', 'PERM-B-12', 'PERM-B-13']);
    expect(() => assertPermission(INDEXER, 'B-07')).not.toThrow();
    expect(codeOf(() => assertPermission(INDEXER, 'FUNC-06'))).toBe(ERROR_CODES.PERMISSION_DENIED);
  });

  it('无角色主体执行用户行为被拒绝并给出缺失权限明细', () => {
    expect(messageOf(() => assertPermission(NO_ROLE, 'FUNC-06'))).toBe('缺少执行「新建/维护知识库」所需的权限');
    try {
      assertPermission(NO_ROLE, 'Q-02');
    } catch (error) {
      expect((error as { code: string }).code).toBe(ERROR_CODES.PERMISSION_DENIED);
      expect((error as { details: Record<string, unknown> }).details).toMatchObject({
        behaviorRef: 'Q-02',
        requiredPermissions: ['PERM-Q-02'],
        missingPermissions: ['PERM-Q-02'],
        roles: [],
      });
    }
  });

  it('显式授权位可补足角色缺失的权限，且与角色权限去重', () => {
    const actor = { actorId: 'mixed', roles: ['ROLE-02'], permissions: ['PERM-FUNC-06', 'PERM-B-07'] };
    expect(() => assertPermission(actor, 'FUNC-06')).not.toThrow();
    expect(grantedPermissionsOf(actor).filter((item) => item === 'PERM-FUNC-06')).toHaveLength(1);
    expect(grantedPermissionsOf(actor)).toContain('PERM-B-07');
  });

  it('未知角色不授予任何权限，未知行为编号抛 NOT_FOUND', () => {
    expect(grantedPermissionsOf({ actorId: 'x', roles: ['ROLE-UNKNOWN'] })).toEqual([]);
    expect(messageOf(() => assertPermission(ACTOR, 'FUNC-99'))).toBe('行为定义不存在于行为台账');
    expect(codeOf(() => assertPermission(ACTOR, 'FUNC-99'))).toBe(ERROR_CODES.NOT_FOUND);
  });

  it('requiredPermissions 为空的系统行为对所有主体放行', () => {
    for (const behavior of BEHAVIORS.filter((item) => item.requiredPermissions.length === 0)) {
      expect(() => assertPermission(NO_ROLE, behavior.id)).not.toThrow();
    }
  });

  it('台账与权限表一致：每条 requiredPermission 均已登记，角色权限均已登记', () => {
    for (const behavior of BEHAVIORS) {
      for (const permission of behavior.requiredPermissions) {
        expect(PERMISSION_IDS).toContain(permission);
      }
    }
    for (const role of ROLES) {
      for (const permission of role.permissions) {
        expect(PERMISSION_IDS).toContain(permission);
      }
    }
  });

  it('API 层在事务外守卫：无权限调用不落库', () => {
    const harness = createHarness();
    expect(codeOf(() => harness.api.saveKnowledgeBase(NO_ROLE, { kbName: '越权知识库' }))).toBe(
      ERROR_CODES.PERMISSION_DENIED,
    );
    expect(harness.store.knowledgeBases.list()).toHaveLength(0);
    expect(codeOf(() => harness.api.queryDocuments(NO_ROLE))).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(codeOf(() => harness.api.searchKnowledge(NO_ROLE, { kbCode: 'KB-1', keyword: '检索' }))).toBe(
      ERROR_CODES.PERMISSION_DENIED,
    );
  });
});
