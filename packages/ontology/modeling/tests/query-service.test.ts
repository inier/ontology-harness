import { beforeEach, describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  REP01_RESULT_COLUMNS,
  isDomainError,
  type ModelStatus,
  type ValidationResult,
} from '@ontology-harness/contracts';
import { OntologyApi } from '../src/api/ontology-api.js';
import type { AssetQueryInput } from '../src/dtos/index.js';
import { createMemoryStore, type MemoryOntologyStore } from '../src/repository/repository.js';
import { ACTOR, VALID_ELEMENTS, actorAt } from './helpers.js';

let store: MemoryOntologyStore;
let api: OntologyApi;

const T_A = '2026-01-01T00:00:00.000Z';
const T_A_PUBLISH = '2026-01-02T00:00:00.000Z';
const T_B = '2026-02-01T00:00:00.000Z';
const T_C = '2026-03-01T00:00:00.000Z';

beforeEach(() => {
  store = createMemoryStore();
  api = new OntologyApi(store);

  const a = api.createModel(actorAt(T_A), {
    modelName: '供应链本体',
    businessDomain: '供应链',
    businessOwner: '张三',
    elementDefinitions: VALID_ELEMENTS,
  });
  api.validateModel(actorAt(T_A_PUBLISH), { modelCode: a.modelCode });
  api.publishModel(actorAt(T_A_PUBLISH), { modelCode: a.modelCode, releaseVersionNo: 'v1.0' });
  api.publishModel(actorAt(T_A_PUBLISH), { modelCode: a.modelCode, releaseVersionNo: 'v1.1' });

  api.createModel(actorAt(T_B), {
    modelName: '物料清单',
    businessDomain: '生产',
    elementDefinitions: [{ elementType: '对象类型', elementKey: 'Material', elementName: '物料', definitionContent: 'x' }],
  });

  const c = api.createModel(actorAt(T_C), {
    modelName: '供应链副本',
    businessDomain: '供应链',
    elementDefinitions: VALID_ELEMENTS,
  });
  api.validateModel(actorAt(T_C), { modelCode: c.modelCode });

  const deleted = api.createModel(ACTOR, { modelName: '待删除本体', businessDomain: '供应链' });
  api.deleteDraft(ACTOR, { modelCode: deleted.modelCode });
});

function query(input: AssetQueryInput = {}) {
  return api.queryAssetList(ACTOR, input);
}

function codeOf(input: AssetQueryInput): string {
  try {
    query(input);
  } catch (error) {
    return isDomainError(error) ? error.code : String(error);
  }
  return 'NO_ERROR';
}

describe('Q-01 / REP-01 报表契约', () => {
  it('返回报表标识、行为标识与 10 列结果列', () => {
    const result = query();
    expect(result.reportRef).toBe('REP-01');
    expect(result.behaviorRef).toBe('Q-01');
    expect(result.columns).toEqual(REP01_RESULT_COLUMNS);
    expect(result.columns).toHaveLength(10);
    expect(Object.keys(result.rows[0]!)).toEqual([...REP01_RESULT_COLUMNS]);
  });

  it('默认按 updatedAt DESC 排序、默认每页 20 条，逻辑删除模型不参与统计', () => {
    const result = query();
    expect(result.total).toBe(3);
    expect(result.page).toBe(1);
    expect(result.pageSize).toBe(20);
    expect(result.totalPages).toBe(1);
    expect(result.rows.map((row) => row.modelName)).toEqual(['供应链副本', '物料清单', '供应链本体']);
  });

  it('updatedAt 相同时按 modelCode ASC 兜底排序', () => {
    const fresh = new OntologyApi(createMemoryStore());
    const first = fresh.createModel(ACTOR, { modelName: '乙本体', businessDomain: '供应链' });
    const second = fresh.createModel(ACTOR, { modelName: '甲本体', businessDomain: '供应链' });
    const rows = fresh.queryAssetList(ACTOR, {}).rows;
    expect(rows.map((row) => row.modelCode)).toEqual([first.modelCode, second.modelCode].sort());
  });

  it('元素数与发布数分别预聚合，多版本不放大元素计数', () => {
    const row = query({ modelKeyword: '供应链本体' }).rows[0]!;
    expect(row.elementCount).toBe(8);
    expect(row.releaseCount).toBe(2);
    expect(row.currentVersionNo).toBe('v1.1');
    expect(row.currentStatus).toBe('已发布');
    expect(row.latestValidationResult).toBe('通过');
    expect(row.businessOwner).toBe('张三');
    expect(row.updatedAt).toBe(T_A_PUBLISH);
  });

  it('无版本号与无负责人时输出 null，无发布版本时发布数为 0', () => {
    const row = query({ modelKeyword: '物料清单' }).rows[0]!;
    expect(row.currentVersionNo).toBeNull();
    expect(row.businessOwner).toBeNull();
    expect(row.releaseCount).toBe(0);
    expect(row.elementCount).toBe(1);
  });

  it('逻辑删除的元素不计入元素数', () => {
    const model = store.models.list().find((item) => item.modelName === '供应链副本')!;
    api.saveElements(ACTOR, {
      modelCode: model.modelCode,
      mode: 'replace',
      elementDefinitions: [VALID_ELEMENTS[0]!],
    });
    const row = query({ modelKeyword: '供应链副本' }).rows[0]!;
    expect(row.elementCount).toBe(1);
    expect(store.models.listAll().find((item) => item.modelCode === model.modelCode)?.elementDefinitions).toHaveLength(8);
  });
});

describe('C01~C06 条件（全部 AND、空参数跳过）', () => {
  it('C01 模型关键词模糊匹配名称', () => {
    expect(query({ modelKeyword: '供应链' }).rows.map((row) => row.modelName)).toEqual(['供应链副本', '供应链本体']);
    expect(query({ modelKeyword: '不存在' }).total).toBe(0);
  });

  it('C02 业务域精确匹配', () => {
    expect(query({ businessDomain: '生产' }).rows.map((row) => row.modelName)).toEqual(['物料清单']);
  });

  it('C03 当前状态 IN 匹配（多值）', () => {
    expect(query({ currentStatus: ['已发布'] }).total).toBe(1);
    expect(query({ currentStatus: ['草稿', '已发布'] }).total).toBe(3);
    expect(query({ currentStatus: ['已归档'] }).total).toBe(0);
  });

  it('C04 最近校验结论 IN 匹配', () => {
    expect(query({ latestValidationResult: ['未校验'] }).rows.map((row) => row.modelName)).toEqual(['物料清单']);
    expect(query({ latestValidationResult: ['通过'] }).total).toBe(2);
    expect(query({ latestValidationResult: ['不通过'] }).total).toBe(0);
  });

  it('C05 创建时间从（含边界）', () => {
    expect(query({ createdFrom: T_B }).total).toBe(2);
    expect(query({ createdFrom: T_C }).rows.map((row) => row.modelName)).toEqual(['供应链副本']);
  });

  it('C06 创建时间到（含边界）', () => {
    expect(query({ createdTo: T_A }).rows.map((row) => row.modelName)).toEqual(['供应链本体']);
    expect(query({ createdTo: '2025-12-31T00:00:00.000Z' }).total).toBe(0);
  });

  it('时间区间双端闭合', () => {
    expect(query({ createdFrom: T_A, createdTo: T_A_PUBLISH }).total).toBe(1);
    expect(query({ createdFrom: T_B, createdTo: T_C }).total).toBe(2);
  });

  it('多条件组合按 AND 收敛', () => {
    expect(query({ modelKeyword: '供应链', businessDomain: '生产' }).total).toBe(0);
    expect(query({ currentStatus: ['草稿'], latestValidationResult: ['通过'] }).rows.map((row) => row.modelName)).toEqual([
      '供应链副本',
    ]);
    expect(
      query({ modelKeyword: '供应链', currentStatus: ['已发布'], createdFrom: T_A, createdTo: T_B }).total,
    ).toBe(1);
  });

  it('空字符串、空数组参数一律跳过', () => {
    const result = query({
      modelKeyword: '  ',
      businessDomain: '',
      currentStatus: [],
      latestValidationResult: [],
      createdFrom: '',
      createdTo: '',
    });
    expect(result.total).toBe(3);
  });
});

describe('分页与非法参数', () => {
  it('分页切片与总页数计算', () => {
    const first = query({ page: 1, pageSize: 2 });
    expect(first.rows.map((row) => row.modelName)).toEqual(['供应链副本', '物料清单']);
    expect(first.total).toBe(3);
    expect(first.totalPages).toBe(2);
    const second = query({ page: 2, pageSize: 2 });
    expect(second.rows.map((row) => row.modelName)).toEqual(['供应链本体']);
    expect(query({ page: 5, pageSize: 2 }).rows).toEqual([]);
    expect(query({ pageSize: 100 }).rows).toHaveLength(3);
    expect(query({ pageSize: 1 }).totalPages).toBe(3);
  });

  it.each([
    ['页码为 0', { page: 0 }, '页码必须是大于等于 1 的整数'],
    ['页码非整数', { page: 1.5 }, '页码必须是大于等于 1 的整数'],
    ['每页条数为 0', { pageSize: 0 }, '每页条数必须是大于等于 1 的整数'],
    ['每页条数非整数', { pageSize: 2.5 }, '每页条数必须是大于等于 1 的整数'],
    ['每页条数超过 100', { pageSize: 101 }, '每页条数不得超过 100'],
    ['创建时间不可解析', { createdFrom: '不是日期' }, '时间参数必须是可解析的日期时间字符串'],
    ['创建时间到不可解析', { createdTo: '不是日期' }, '时间参数必须是可解析的日期时间字符串'],
  ])('%s 报中文错误', (_label, input, message) => {
    expect(() => query(input as AssetQueryInput)).toThrowError(message as string);
    expect(codeOf(input as AssetQueryInput)).toBe(ERROR_CODES.INVALID_QUERY_PARAM);
  });

  it('枚举越界报中文错误并携带参数名', () => {
    expect(() => query({ currentStatus: ['未知状态'] as unknown as ModelStatus[] })).toThrowError(
      '当前状态取值不在模型枚举范围内',
    );
    expect(() => query({ latestValidationResult: ['未知结论'] as unknown as ValidationResult[] })).toThrowError(
      '最近校验结论取值不在模型枚举范围内',
    );
    try {
      query({ pageSize: 101 });
    } catch (error) {
      expect(isDomainError(error) && error.details).toMatchObject({ attribute: 'pageSize', reportRef: 'REP-01' });
    }
  });
});