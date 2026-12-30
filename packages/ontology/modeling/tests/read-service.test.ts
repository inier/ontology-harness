import { beforeEach, describe, expect, it } from 'vitest';
import { ERROR_CODES, isDomainError } from '@ontology-harness/contracts';
import { OntologyApi } from '../src/api/ontology-api.js';
import { createMemoryStore, type MemoryOntologyStore } from '../src/repository/repository.js';
import { ACTOR, VALID_ELEMENTS, actorAt } from './helpers.js';

let store: MemoryOntologyStore;
let api: OntologyApi;

const T_A = '2026-01-01T00:00:00.000Z';
const T_A_RELEASE = '2026-01-02T00:00:00.000Z';
const T_A_RELEASE_2 = '2026-01-03T00:00:00.000Z';
const T_B = '2026-02-01T00:00:00.000Z';

/** 无 PERM-FUNC-01/03 的角色：用于读接口权限拒绝 */
const NO_PERM_ACTOR = { actorId: 'outsider', roles: ['ROLE-UNKNOWN'], now: T_A };

let modelACode: string;
let modelBCode: string;

beforeEach(() => {
  store = createMemoryStore();
  api = new OntologyApi(store);

  const a = api.createModel(actorAt(T_A), {
    modelName: '供应链本体',
    businessDomain: '供应链',
    businessOwner: '张三',
    modelDescription: '主模型',
    elementDefinitions: VALID_ELEMENTS,
  });
  modelACode = a.modelCode;
  api.validateModel(actorAt(T_A_RELEASE), { modelCode: a.modelCode });
  api.publishModel(actorAt(T_A_RELEASE), { modelCode: a.modelCode, releaseVersionNo: 'v1.0', releaseNote: '首发' });
  api.publishModel(actorAt(T_A_RELEASE_2), { modelCode: a.modelCode, releaseVersionNo: 'v1.1' });

  const b = api.createModel(actorAt(T_B), { modelName: '物料清单', businessDomain: '生产' });
  modelBCode = b.modelCode;

  const deleted = api.createModel(actorAt(T_B), { modelName: '已删除草稿', businessDomain: '生产' });
  api.deleteDraft(actorAt(T_B), { modelCode: deleted.modelCode });
});

function codeOf(action: () => unknown): string {
  try {
    action();
  } catch (error) {
    return isDomainError(error) ? error.code : String(error);
  }
  return 'NO_ERROR';
}

describe('UI 支撑读接口 listModels（MU S01 grdList）', () => {
  it('只返回有效记录，按 updatedAt DESC + modelCode ASC 排序', () => {
    const page = api.listModels(ACTOR);
    expect(page.total).toBe(2);
    expect(page.rows.map((row) => row.modelCode)).toEqual([modelBCode, modelACode]);
    expect(page.rows.map((row) => row.modelName)).toEqual(['物料清单', '供应链本体']);
    expect(page.page).toBe(1);
    expect(page.pageSize).toBe(20);
    expect(page.totalPages).toBe(1);
  });

  it('分页切片正确，越界页返回空行但保留总数', () => {
    const first = api.listModels(ACTOR, { page: 1, pageSize: 1 });
    expect(first.rows.map((row) => row.modelCode)).toEqual([modelBCode]);
    expect(first.totalPages).toBe(2);
    const second = api.listModels(ACTOR, { page: 2, pageSize: 1 });
    expect(second.rows.map((row) => row.modelCode)).toEqual([modelACode]);
    expect(api.listModels(ACTOR, { page: 9, pageSize: 1 }).rows).toEqual([]);
  });

  it('列表行携带 S01 六列所需字段', () => {
    const row = api.listModels(ACTOR).rows.find((item) => item.modelCode === modelACode);
    expect(row).toMatchObject({
      modelName: '供应链本体',
      businessDomain: '供应链',
      currentStatus: '已发布',
      currentVersionNo: 'v1.1',
      latestValidationResult: '通过',
    });
  });

  it('非法分页参数报与 REP-01 相同的中文提示', () => {
    expect(() => api.listModels(ACTOR, { page: 0 })).toThrowError('页码必须是大于等于 1 的整数');
    expect(() => api.listModels(ACTOR, { pageSize: 0 })).toThrowError('每页条数必须是大于等于 1 的整数');
    expect(() => api.listModels(ACTOR, { pageSize: 101 })).toThrowError('每页条数不得超过 100');
    expect(codeOf(() => api.listModels(ACTOR, { page: 1.5 }))).toBe(ERROR_CODES.INVALID_QUERY_PARAM);
  });

  it('无 PERM-FUNC-01 时拒绝并给出中文权限提示', () => {
    expect(() => api.listModels(NO_PERM_ACTOR)).toThrowError('所需的权限');
    expect(codeOf(() => api.listModels(NO_PERM_ACTOR))).toBe(ERROR_CODES.PERMISSION_DENIED);
  });
});

describe('UI 支撑读接口 getModelDetail（MU S02 主表 + grdElements）', () => {
  it('返回主表三属性与六类有效元素定义全字段', () => {
    const detail = api.getModelDetail(ACTOR, { modelCode: modelACode });
    expect(detail.modelName).toBe('供应链本体');
    expect(detail.businessDomain).toBe('供应链');
    expect(detail.businessOwner).toBe('张三');
    expect(detail.modelDescription).toBe('主模型');
    expect(detail.elementDefinitions).toHaveLength(VALID_ELEMENTS.length);
    expect(new Set(detail.elementDefinitions.map((item) => item.elementType))).toEqual(
      new Set(['对象类型', '属性类型', '链接类型', '操作类型', '函数', '接口']),
    );
    const link = detail.elementDefinitions.find((item) => item.elementType === '链接类型');
    expect(link?.relatedDefKey).toBe('Supplier->Material');
    expect(link?.enabledStatus).toBe('启用');
    expect(link?.definitionCode).toMatch(/^DEF_/);
  });

  it('replace 覆盖后逻辑删除的旧元素不出现在从表', () => {
    api.saveElements(ACTOR, {
      modelCode: modelBCode,
      elementDefinitions: [
        { elementType: '对象类型', elementKey: 'Material', elementName: '物料', definitionContent: 'x' },
      ],
    });
    const before = api.getModelDetail(ACTOR, { modelCode: modelBCode });
    expect(before.elementDefinitions.map((item) => item.elementKey)).toEqual(['Material']);

    api.saveElements(ACTOR, {
      modelCode: modelBCode,
      mode: 'replace',
      elementDefinitions: [
        { elementType: '对象类型', elementKey: 'Product', elementName: '产品', definitionContent: 'y' },
      ],
    });
    const after = api.getModelDetail(ACTOR, { modelCode: modelBCode });
    expect(after.elementDefinitions.map((item) => item.elementKey)).toEqual(['Product']);
    const raw = store.models.list().find((item) => item.modelCode === modelBCode);
    expect(raw?.elementDefinitions.filter((item) => item.flag === 1)).toHaveLength(1);
  });

  it('模型不存在或已删除报中文提示', () => {
    expect(() => api.getModelDetail(ACTOR, { modelCode: 'MDL-NOT-EXIST' })).toThrowError(
      '本体模型不存在或已删除',
    );
    expect(codeOf(() => api.getModelDetail(ACTOR, { modelCode: 'MDL-NOT-EXIST' }))).toBe(
      ERROR_CODES.NOT_FOUND,
    );
  });

  it('无 PERM-FUNC-01 时拒绝', () => {
    expect(codeOf(() => api.getModelDetail(NO_PERM_ACTOR, { modelCode: modelACode }))).toBe(
      ERROR_CODES.PERMISSION_DENIED,
    );
  });
});

describe('UI 支撑读接口 listReleases（MU S03 grdList）', () => {
  it('返回五列所需字段并补齐所属模型名称，按发布时间倒序', () => {
    const page = api.listReleases(ACTOR);
    expect(page.total).toBe(2);
    expect(page.rows.map((row) => row.releaseVersionNo)).toEqual(['v1.1', 'v1.0']);
    expect(page.rows[1]).toMatchObject({
      modelCode: modelACode,
      modelName: '供应链本体',
      releaseTime: T_A_RELEASE,
      releaseStatus: '可用',
      releaseNote: '首发',
    });
    expect(page.rows[0]?.releaseNote).toBeUndefined();
  });

  it('按所属模型过滤，无版本的模型返回空列表', () => {
    expect(api.listReleases(ACTOR, { modelCode: modelACode }).total).toBe(2);
    const empty = api.listReleases(ACTOR, { modelCode: modelBCode });
    expect(empty.rows).toEqual([]);
    expect(empty.total).toBe(0);
    expect(empty.totalPages).toBe(0);
  });

  it('分页与非法参数口径同 listModels', () => {
    const page = api.listReleases(ACTOR, { page: 2, pageSize: 1 });
    expect(page.rows.map((row) => row.releaseVersionNo)).toEqual(['v1.0']);
    expect(page.totalPages).toBe(2);
    expect(() => api.listReleases(ACTOR, { pageSize: 101 })).toThrowError('每页条数不得超过 100');
  });

  it('下线后的版本仍在列表中且状态为已停用', () => {
    const release = api.listReleases(ACTOR).rows[1];
    api.transitionRelease(ACTOR, { releaseCode: release!.releaseCode, action: '下线' });
    const after = api.listReleases(ACTOR).rows.find((row) => row.releaseCode === release!.releaseCode);
    expect(after?.releaseStatus).toBe('已停用');
  });

  it('无 PERM-FUNC-03 时拒绝', () => {
    expect(codeOf(() => api.listReleases(NO_PERM_ACTOR))).toBe(ERROR_CODES.PERMISSION_DENIED);
  });
});