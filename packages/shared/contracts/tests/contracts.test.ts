import { describe, expect, it } from 'vitest';
import {
  BEHAVIORS,
  BEHAVIOR_IDS,
  DomainError,
  ELEMENT_TYPES,
  ENABLED_STATUSES,
  ENTRY_STATUSES,
  ERROR_CODES,
  FLAG_ACTIVE,
  FLAG_DELETED,
  InMemoryEventSink,
  MODEL_STATUSES,
  ONTOLOGY_RELEASE_INVALIDATED,
  PERMISSIONS,
  PERMISSION_IDS,
  REP01_ORDER_BY,
  REP01_PAGINATION,
  REP01_PARAMETERS,
  REP01_RESULT_COLUMNS,
  ROLES,
  RELEASE_STATUSES,
  VALIDATION_CONCLUSIONS,
  VALIDATION_RECORD_LIFECYCLE,
  VALIDATION_RESULTS,
  createBaseRecord,
  findBehavior,
  findRole,
  generateCode,
  isActive,
  isDomainError,
  markDeleted,
  permissionsOfRoles,
  touchRecord,
} from '../src/index.js';

describe('枚举逐字对齐 yaml/m1', () => {
  it('模型状态、校验结论、元素类型、启用状态、版本状态、条目状态取值固定', () => {
    expect([...MODEL_STATUSES]).toEqual(['草稿', '已发布', '已归档']);
    expect([...VALIDATION_RESULTS]).toEqual(['未校验', '通过', '不通过']);
    expect([...ELEMENT_TYPES]).toEqual(['对象类型', '属性类型', '链接类型', '操作类型', '函数', '接口']);
    expect([...ENABLED_STATUSES]).toEqual(['启用', '停用']);
    expect([...VALIDATION_CONCLUSIONS]).toEqual(['通过', '不通过']);
    expect([...VALIDATION_RECORD_LIFECYCLE]).toEqual(['已记录']);
    expect([...RELEASE_STATUSES]).toEqual(['可用', '已停用', '已归档']);
    expect([...ENTRY_STATUSES]).toEqual(['有效', '失效']);
    expect(FLAG_ACTIVE).toBe(0);
    expect(FLAG_DELETED).toBe(1);
  });
});

describe('行为与权限台账一致性', () => {
  it('本体建模域 14 个行为齐全且顺序不变，B-06 只声明契约不实现', () => {
    const ontologyIds = [
      'FUNC-01', 'FUNC-02', 'FUNC-03', 'FUNC-04', 'FUNC-05', 'FUNC-27', 'FUNC-28', 'Q-01',
      'B-01', 'B-02', 'B-03', 'B-04', 'B-05', 'B-06',
    ];
    expect(BEHAVIOR_IDS.slice(0, ontologyIds.length)).toEqual(ontologyIds);
    expect(findBehavior('B-06')?.implementedInSlice).toBe(false);
    expect(findBehavior('B-06')?.ownerAggregate).toBe('AGG-AGENT-APP');
    expect(findBehavior('不存在')).toBeUndefined();
  });

  it('知识库域行为按加法追加在台账尾部，Slice 4 作废与 ABox 行为已落地', () => {
    const knowledgeIds = [
      'FUNC-06', 'FUNC-07', 'FUNC-08', 'FUNC-09', 'FUNC-11', 'FUNC-33', 'FUNC-34', 'Q-02',
      'B-07', 'B-13', 'FUNC-10', 'FUNC-29', 'Q-06', 'B-09', 'B-10', 'B-11', 'B-12',
    ];
    expect(BEHAVIOR_IDS.slice(14, 14 + knowledgeIds.length)).toEqual(knowledgeIds);
    const knowledgeOwnerIds = [
      'FUNC-06', 'FUNC-07', 'FUNC-08', 'FUNC-09', 'FUNC-11', 'FUNC-33', 'FUNC-34', 'Q-02',
      'B-07', 'B-13', 'FUNC-10', 'FUNC-29', 'B-12',
    ];
    for (const id of knowledgeOwnerIds) {
      expect(findBehavior(id)?.ownerAggregate).toBe('AGG-KNOWLEDGE-BASE');
    }
    // ABox 行为的 ownerEntity 逐字取自 yaml/m2，不随知识库域改写
    expect(findBehavior('Q-06')?.ownerAggregate).toBe('AGG-ONTOLOGY-OBJECT-INSTANCE');
    expect(findBehavior('B-09')?.ownerAggregate).toBe('AGG-ONTOLOGY-OBJECT-INSTANCE');
    expect(findBehavior('B-10')?.ownerAggregate).toBe('AGG-ONTOLOGY-LINK-INSTANCE');
    expect(findBehavior('B-11')?.ownerAggregate).toBe('AGG-ONTOLOGY-OBJECT-INSTANCE');
    expect(findBehavior('FUNC-08')?.syncTriggers).toEqual(['B-07']);
    expect(findBehavior('FUNC-09')?.syncTriggers).toEqual(['B-06']);
    expect(findBehavior('FUNC-34')?.syncTriggers).toEqual(['B-13']);
    expect(findBehavior('Q-02')?.queryReportRef).toBe('REP-02');
    expect(findBehavior('Q-06')?.queryReportRef).toBe('REP-06');
    expect(findBehavior('Q-06')?.behaviorType).toBe('QUERY');
    expect(findBehavior('B-07')?.requiredPermissions).toEqual([]);
    expect(findBehavior('B-13')?.requiredPermissions).toEqual([]);
    expect(findBehavior('FUNC-10')?.implementedInSlice).toBe(true);
    expect(findBehavior('FUNC-29')?.implementedInSlice).toBe(true);
    for (const id of ['Q-06', 'B-09', 'B-10', 'B-11', 'B-12']) {
      expect(findBehavior(id)?.implementedInSlice).toBe(true);
    }
  });

  it('Slice 4 syncTriggers 与 yaml/m2 一致（LJ-09~LJ-12）', () => {
    expect(findBehavior('B-07')?.syncTriggers).toEqual(['B-09']);
    expect(findBehavior('B-09')?.syncTriggers).toEqual(['B-10']);
    expect(findBehavior('B-10')?.syncTriggers).toEqual([]);
    expect(findBehavior('FUNC-10')?.syncTriggers).toEqual(['B-11']);
    expect(findBehavior('FUNC-29')?.syncTriggers).toEqual(['B-12']);
    expect(findBehavior('B-12')?.syncTriggers).toEqual(['B-11']);
    expect(findBehavior('B-11')?.syncTriggers).toEqual([]);
    for (const id of ['B-09', 'B-10', 'B-11', 'B-12']) {
      expect(findBehavior(id)?.requiredPermissions).toEqual([]);
    }
    expect(findBehavior('FUNC-10')?.requiredPermissions).toEqual(['PERM-FUNC-10']);
    expect(findBehavior('FUNC-29')?.requiredPermissions).toEqual(['PERM-FUNC-29']);
    expect(findBehavior('Q-06')?.requiredPermissions).toEqual(['PERM-Q-06']);
  });

  it('syncTriggers 与 yaml/m2 一致', () => {
    expect(findBehavior('FUNC-02')?.syncTriggers).toEqual(['B-03']);
    expect(findBehavior('FUNC-03')?.syncTriggers).toEqual(['B-01']);
    expect(findBehavior('B-01')?.syncTriggers).toEqual(['B-02']);
    expect(findBehavior('FUNC-04')?.syncTriggers).toEqual(['B-04']);
    expect(findBehavior('B-04')?.syncTriggers).toEqual(['B-05', 'B-06']);
    expect(findBehavior('FUNC-27')?.syncTriggers).toEqual(['B-05', 'B-06']);
    expect(findBehavior('Q-01')?.queryReportRef).toBe('REP-01');
    expect(findBehavior('Q-01')?.behaviorType).toBe('QUERY');
  });

  it('行为所需权限都在权限台账内，系统行为不需要用户权限', () => {
    for (const behavior of BEHAVIORS) {
      for (const permission of behavior.requiredPermissions) {
        expect(PERMISSION_IDS).toContain(permission);
      }
    }
    for (const id of ['B-01', 'B-02', 'B-03', 'B-04', 'B-05', 'B-06']) {
      expect(findBehavior(id)?.requiredPermissions).toEqual([]);
    }
  });

  it('ROLE-01 与 ROLE-AUTO-01 权限映射取自 yaml/m5', () => {
    expect(findRole('ROLE-01')?.permissions).toEqual([
      'PERM-FUNC-01', 'PERM-FUNC-02', 'PERM-FUNC-03', 'PERM-FUNC-04', 'PERM-FUNC-05',
      'PERM-FUNC-27', 'PERM-FUNC-28', 'PERM-Q-01', 'PERM-Q-06',
    ]);
    expect(findRole('ROLE-AUTO-01')?.permissions).toEqual([
      'PERM-B-01', 'PERM-B-02', 'PERM-B-03', 'PERM-B-04', 'PERM-B-05',
    ]);
    expect(findRole('ROLE-不存在')).toBeUndefined();
    for (const role of ROLES) {
      for (const permission of role.permissions) {
        expect(PERMISSION_IDS).toContain(permission);
      }
    }
    expect(PERMISSIONS.every((permission) => permission.targetType === 'BEHAVIOR')).toBe(true);
    expect(PERMISSIONS.every((permission) => permission.dataScope === 'ALL')).toBe(true);
  });

  it('permissionsOfRoles 合并去重并忽略未知角色', () => {
    expect(permissionsOfRoles(['ROLE-01', 'ROLE-01'])).toHaveLength(9);
    expect(permissionsOfRoles(['ROLE-01', 'ROLE-AUTO-01'])).toHaveLength(14);
    expect(permissionsOfRoles(['ROLE-未知'])).toEqual([]);
    expect(permissionsOfRoles([])).toEqual([]);
  });
});

describe('REP-01 口径', () => {
  it('参数、结果列、排序与分页逐字取自 yaml/m7', () => {
    expect(REP01_PARAMETERS.map((parameter) => parameter.conditionId)).toEqual([
      'C01', 'C02', 'C03', 'C04', 'C05', 'C06',
    ]);
    expect(REP01_PARAMETERS.map((parameter) => parameter.operator)).toEqual([
      'LIKE', 'EQ', 'IN', 'IN', 'GE', 'LE',
    ]);
    expect(REP01_RESULT_COLUMNS).toHaveLength(10);
    expect(REP01_RESULT_COLUMNS[0]).toBe('modelCode');
    expect(REP01_RESULT_COLUMNS[9]).toBe('updatedAt');
    expect(REP01_ORDER_BY).toEqual([
      { expression: 'model.updatedAt', direction: 'DESC' },
      { expression: 'model.modelCode', direction: 'ASC' },
    ]);
    expect(REP01_PAGINATION).toEqual({ enabled: true, defaultPageSize: 20, maxPageSize: 100 });
  });
});

describe('默认字段与编码生成', () => {
  it('createBaseRecord 补齐六个默认字段', () => {
    const record = createBaseRecord({ actorId: 'u1', now: '2026-01-01T00:00:00.000Z' }, 'model');
    expect(record).toEqual({
      id: record.id,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      createdBy: 'u1',
      updatedBy: 'u1',
      flag: 0,
    });
    expect(record.id.startsWith('model_')).toBe(true);
    expect(isActive(record)).toBe(true);
  });

  it('缺省时间取当前时间，touchRecord 只改更新字段', () => {
    const record = createBaseRecord({ actorId: 'u1', now: '2026-01-01T00:00:00.000Z' });
    const touched = touchRecord(record, { actorId: 'u2', now: '2026-02-01T00:00:00.000Z' });
    expect(touched.createdAt).toBe(record.createdAt);
    expect(touched.createdBy).toBe('u1');
    expect(touched.updatedAt).toBe('2026-02-01T00:00:00.000Z');
    expect(touched.updatedBy).toBe('u2');
    const auto = createBaseRecord({ actorId: 'u3' });
    expect(Number.isNaN(Date.parse(auto.createdAt))).toBe(false);
    expect(touchRecord(auto, { actorId: 'u4' }).updatedBy).toBe('u4');
  });

  it('markDeleted 置 flag=1 且 isActive 为假', () => {
    const record = createBaseRecord({ actorId: 'u1' });
    const deleted = markDeleted(record, { actorId: 'u2' });
    expect(deleted.flag).toBe(1);
    expect(isActive(deleted)).toBe(false);
    expect(record.flag).toBe(0);
  });

  it('generateCode 连续生成不重复', () => {
    const codes = new Set(Array.from({ length: 200 }, () => generateCode('MDL')));
    expect(codes.size).toBe(200);
  });
});

describe('统一错误结构与事件契约', () => {
  it('DomainError 输出 code/message/details', () => {
    const error = new DomainError(ERROR_CODES.INV_01, '同一本体模型下同一元素类型的元素标识不可重复', {
      ruleRef: 'INV-01',
    });
    expect(error.toJSON()).toEqual({
      code: 'INV_01_VIOLATION',
      message: '同一本体模型下同一元素类型的元素标识不可重复',
      details: { ruleRef: 'INV-01' },
    });
    expect(isDomainError(error)).toBe(true);
    expect(isDomainError(new Error('x'))).toBe(false);
    expect(new DomainError(ERROR_CODES.NOT_FOUND, '不存在').details).toEqual({});
  });

  it('InMemoryEventSink 收集 B-06 事件', () => {
    const sink = new InMemoryEventSink();
    sink.publish({
      eventName: ONTOLOGY_RELEASE_INVALIDATED,
      behaviorRef: 'B-06',
      triggeredBy: 'FUNC-27',
      releaseCode: 'REL_1',
      modelCode: 'MDL_1',
      releaseStatus: '已停用',
      occurredAt: '2026-01-01T00:00:00.000Z',
    });
    expect(sink.events).toHaveLength(1);
    expect(sink.events[0]?.behaviorRef).toBe('B-06');
    expect(ONTOLOGY_RELEASE_INVALIDATED).toBe('ONTOLOGY_RELEASE_INVALIDATED');
  });
});
