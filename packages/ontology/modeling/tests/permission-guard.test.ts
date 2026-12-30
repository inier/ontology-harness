import { beforeEach, describe, expect, it } from 'vitest';
import {
  BEHAVIORS,
  ERROR_CODES,
  isDomainError,
  permissionsOfRoles,
} from '@ontology-harness/contracts';
import { OntologyApi } from '../src/api/ontology-api.js';
import { assertPermission, grantedPermissionsOf } from '../src/api/permission-guard.js';
import type { ActorContext } from '../src/dtos/index.js';
import { createMemoryStore, type MemoryOntologyStore } from '../src/repository/repository.js';
import { ACTOR, VALID_ELEMENTS, createValidated } from './helpers.js';

let store: MemoryOntologyStore;
let api: OntologyApi;

beforeEach(() => {
  store = createMemoryStore();
  api = new OntologyApi(store);
});

function codeOf(action: () => unknown): string {
  try {
    action();
  } catch (error) {
    return isDomainError(error) ? error.code : String(error);
  }
  return 'NO_ERROR';
}

const NO_ROLE: ActorContext = { actorId: 'guest', roles: [] };

describe('角色到权限的映射（yaml/m5）', () => {
  it('ROLE-01 拥有本体建模域全部功能与查询权限', () => {
    expect(grantedPermissionsOf(ACTOR)).toEqual(permissionsOfRoles(['ROLE-01']));
    expect(grantedPermissionsOf(ACTOR)).toHaveLength(9);
  });

  it('显式 permissions 与角色权限合并去重', () => {
    const actor: ActorContext = {
      actorId: 'mixed',
      roles: ['ROLE-AUTO-01'],
      permissions: ['PERM-B-01', 'PERM-FUNC-03'],
    };
    const granted = grantedPermissionsOf(actor);
    expect(granted).toHaveLength(6);
    expect(granted).toContain('PERM-FUNC-03');
    expect(new Set(granted).size).toBe(granted.length);
  });

  it('未知角色不授予任何权限', () => {
    expect(grantedPermissionsOf({ actorId: 'x', roles: ['ROLE-UNKNOWN'] })).toEqual([]);
    expect(grantedPermissionsOf(NO_ROLE)).toEqual([]);
  });
});

describe('行为级权限守卫', () => {
  it('ROLE-01 对全部本切片行为放行', () => {
    for (const behaviorRef of ['FUNC-01', 'FUNC-02', 'FUNC-03', 'FUNC-04', 'FUNC-05', 'FUNC-27', 'FUNC-28', 'Q-01']) {
      expect(() => assertPermission(ACTOR, behaviorRef)).not.toThrow();
    }
  });

  it('系统行为 requiredPermissions 为空，任何主体可执行', () => {
    for (const behavior of BEHAVIORS.filter((item) => item.requiredPermissions.length === 0)) {
      expect(() => assertPermission(NO_ROLE, behavior.id)).not.toThrow();
    }
  });

  it('未知行为编号报 NOT_FOUND', () => {
    expect(codeOf(() => assertPermission(ACTOR, 'FUNC-99'))).toBe(ERROR_CODES.NOT_FOUND);
    expect(() => assertPermission(ACTOR, 'FUNC-99')).toThrowError('行为定义不存在于行为台账');
  });

  it('缺少权限时给出中文提示与缺失清单', () => {
    try {
      assertPermission(NO_ROLE, 'FUNC-03');
      throw new Error('应当拒绝');
    } catch (error) {
      expect(isDomainError(error)).toBe(true);
      if (isDomainError(error)) {
        expect(error.code).toBe(ERROR_CODES.PERMISSION_DENIED);
        expect(error.message).toContain('缺少执行「');
        expect(error.details).toMatchObject({
          behaviorRef: 'FUNC-03',
          missingPermissions: ['PERM-FUNC-03'],
          roles: [],
        });
      }
    }
  });

  it('显式授权可补齐角色缺失的权限', () => {
    expect(() => assertPermission({ actorId: 'guest', roles: [], permissions: ['PERM-Q-01'] }, 'Q-01')).not.toThrow();
  });
});

describe('权限守卫在应用服务入口生效', () => {
  it('无权限主体不能新建、校验、发布、归档、删除、导入导出与查询', () => {
    const model = createValidated(api);
    const calls: [string, () => unknown][] = [
      ['FUNC-01', () => api.createModel(NO_ROLE, { modelName: '越权本体', businessDomain: '供应链' })],
      ['FUNC-01', () => api.updateModel(NO_ROLE, { modelCode: model.modelCode, modelName: '越权改名' })],
      ['FUNC-01', () => api.saveElements(NO_ROLE, { modelCode: model.modelCode, elementDefinitions: [] })],
      ['FUNC-02', () => api.validateModel(NO_ROLE, { modelCode: model.modelCode })],
      ['FUNC-03', () => api.publishModel(NO_ROLE, { modelCode: model.modelCode, releaseVersionNo: 'v1.0' })],
      ['FUNC-04', () => api.archiveModel(NO_ROLE, { modelCode: model.modelCode })],
      ['FUNC-05', () => api.exportYaml(NO_ROLE, { modelCode: model.modelCode, source: '草稿定义' })],
      ['FUNC-05', () => api.importYaml(NO_ROLE, { yamlText: 'model:\n  modelName: "越权"\n  businessDomain: "供应链"' })],
      ['FUNC-28', () => api.deleteDraft(NO_ROLE, { modelCode: model.modelCode })],
      ['Q-01', () => api.queryAssetList(NO_ROLE, {})],
    ];
    for (const [, call] of calls) {
      expect(codeOf(call)).toBe(ERROR_CODES.PERMISSION_DENIED);
    }
    expect(store.models.list()[0]?.modelName).toBe('供应链本体');
    expect(store.releases.listAll()).toEqual([]);
    expect(store.validations.listAll()).toHaveLength(1);
  });

  it('缺少 PERM-FUNC-27 时不能下线发布版本', () => {
    const model = createValidated(api);
    const { release } = api.publishModel(ACTOR, { modelCode: model.modelCode, releaseVersionNo: 'v1.0' });
    expect(codeOf(() => api.transitionRelease(NO_ROLE, { releaseCode: release.releaseCode, action: '下线' }))).toBe(
      ERROR_CODES.PERMISSION_DENIED,
    );
    expect(store.releases.list()[0]?.releaseStatus).toBe('可用');
  });

  it('只读查询同样受 PERM-Q-01 约束', () => {
    api.createModel(ACTOR, { modelName: '供应链本体', businessDomain: '供应链', elementDefinitions: VALID_ELEMENTS });
    expect(codeOf(() => api.queryAssetList(NO_ROLE, {}))).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(api.queryAssetList({ actorId: 'guest', roles: [], permissions: ['PERM-Q-01'] }, {}).total).toBe(1);
  });
});