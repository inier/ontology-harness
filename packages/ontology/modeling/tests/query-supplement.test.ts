import { beforeEach, describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  REP01_ORDER_BY,
  REP01_PAGINATION,
  REP01_RESULT_COLUMNS,
  isDomainError,
} from '@ontology-harness/contracts';
import { OntologyApi } from '../src/api/ontology-api.js';
import type { AssetQueryInput } from '../src/dtos/index.js';
import { createMemoryStore, type MemoryOntologyStore } from '../src/repository/repository.js';
import { OntologyQueryService } from '../src/services/ontology-query-service.js';
import { ACTOR, VALID_ELEMENTS, actorAt } from './helpers.js';

let store: MemoryOntologyStore;
let api: OntologyApi;

const T_A = '2026-01-01T00:00:00.000Z';
const T_A_REL1 = '2026-01-05T00:00:00.000Z';
const T_A_REL2 = '2026-01-20T00:00:00.000Z';
const T_B = '2026-02-01T00:00:00.000Z';
const T_B_REL = '2026-02-10T00:00:00.000Z';
const T_C = '2026-03-01T00:00:00.000Z';

let codeA: string;
let codeB: string;
let codeC: string;

beforeEach(() => {
  store = createMemoryStore();
  api = new OntologyApi(store);

  // A：已发布 + 校验通过，两个版本，最近发布时间 T_A_REL2
  const a = api.createModel(actorAt(T_A), {
    modelName: '供应链本体',
    businessDomain: '供应链',
    elementDefinitions: VALID_ELEMENTS,
  });
  codeA = a.modelCode;
  api.validateModel(actorAt(T_A), { modelCode: codeA });
  api.publishModel(actorAt(T_A_REL1), { modelCode: codeA, releaseVersionNo: 'v1.0' });
  api.publishModel(actorAt(T_A_REL2), { modelCode: codeA, releaseVersionNo: 'v1.1' });

  // B：已发布 + 校验通过，一个版本，最近发布时间 T_B_REL
  const b = api.createModel(actorAt(T_B), {
    modelName: '物料清单',
    businessDomain: '生产',
    elementDefinitions: VALID_ELEMENTS,
  });
  codeB = b.modelCode;
  api.validateModel(actorAt(T_B), { modelCode: codeB });
  api.publishModel(actorAt(T_B_REL), { modelCode: codeB, releaseVersionNo: 'v1.0' });

  // C：草稿 + 校验不通过（接口声明了不属于其对象类型的属性），无发布版本
  const c = api.createModel(actorAt(T_C), {
    modelName: '供应链草稿',
    businessDomain: '供应链',
    elementDefinitions: VALID_ELEMENTS.map((element) =>
      element.elementType === '接口' ? { ...element, relatedDefKey: 'materialCode' } : element,
    ),
  });
  codeC = c.modelCode;
  api.validateModel(actorAt(T_C), { modelCode: codeC });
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

describe('OPEN-01 关键词同时匹配模型名称与模型编码', () => {
  it('按名称模糊命中（yaml 原口径保持）', () => {
    expect(query({ modelKeyword: '供应链' }).rows.map((row) => row.modelCode).sort()).toEqual(
      [codeA, codeC].sort(),
    );
  });

  it('按模型编码模糊命中（需求 §5.2.1 增补分支）', () => {
    const rows = query({ modelKeyword: codeA }).rows;
    expect(rows.map((row) => row.modelCode)).toEqual([codeA]);
  });

  it('编码片段也能命中，名称与编码任一命中即返回', () => {
    const suffix = codeA.slice(-4);
    const rows = query({ modelKeyword: suffix }).rows;
    expect(rows.map((row) => row.modelCode)).toContain(codeA);
    expect(query({ modelKeyword: '物料' }).rows.map((row) => row.modelCode)).toEqual([codeB]);
  });

  it('空白关键词视为空参跳过，不匹配任何字段时返回空', () => {
    expect(query({ modelKeyword: '   ' }).total).toBe(3);
    expect(query({ modelKeyword: '不存在的关键词' }).rows).toEqual([]);
  });
});

describe('OPEN-02 最近发布时间范围（C07/C08）', () => {
  it('releasedFrom 命中最近发布时间不早于该值的模型', () => {
    expect(query({ releasedFrom: T_B_REL }).rows.map((row) => row.modelCode)).toEqual([codeB]);
  });

  it('releasedTo 命中最近发布时间不晚于该值的模型', () => {
    expect(query({ releasedTo: T_A_REL2 }).rows.map((row) => row.modelCode)).toEqual([codeA]);
  });

  it('区间取模型下发布版本 releaseTime 的最大值，而非首个版本', () => {
    const rows = query({ releasedFrom: T_A_REL2, releasedTo: T_A_REL2 }).rows;
    expect(rows.map((row) => row.modelCode)).toEqual([codeA]);
    expect(query({ releasedFrom: T_A_REL1, releasedTo: T_A_REL1 }).rows).toEqual([]);
  });

  it('无发布版本的模型在条件非空时不命中', () => {
    const rows = query({ releasedFrom: T_A, releasedTo: T_C }).rows;
    expect(rows.map((row) => row.modelCode).sort()).toEqual([codeA, codeB].sort());
    expect(rows.map((row) => row.modelCode)).not.toContain(codeC);
  });

  it('空参跳过；非法时间字符串报既有中文提示与错误码', () => {
    expect(query({ releasedFrom: '  ', releasedTo: '' }).total).toBe(3);
    expect(() => query({ releasedFrom: '不是日期' })).toThrowError('时间参数必须是可解析的日期时间字符串');
    expect(() => query({ releasedTo: '不是日期' })).toThrowError('时间参数必须是可解析的日期时间字符串');
    expect(codeOf({ releasedFrom: '不是日期' })).toBe(ERROR_CODES.INVALID_QUERY_PARAM);
    expect(codeOf({ releasedTo: '不是日期' })).toBe(ERROR_CODES.INVALID_QUERY_PARAM);
  });

  it('与 yaml C01~C06 全 AND 组合生效', () => {
    const rows = query({
      businessDomain: '供应链',
      currentStatus: ['已发布'],
      releasedFrom: T_A_REL1,
    }).rows;
    expect(rows.map((row) => row.modelCode)).toEqual([codeA]);
  });
});

describe('OPEN-03 顶部汇总基于过滤后全量结果集', () => {
  it('无过滤时三指标统计全部有效模型', () => {
    expect(query().summary).toEqual({
      totalModels: 3,
      publishedModels: 2,
      validationFailedModels: 1,
    });
  });

  it('汇总随过滤条件变化，而不是固定全库统计', () => {
    expect(query({ businessDomain: '供应链' }).summary).toEqual({
      totalModels: 2,
      publishedModels: 1,
      validationFailedModels: 1,
    });
    expect(query({ currentStatus: ['草稿'] }).summary).toEqual({
      totalModels: 1,
      publishedModels: 0,
      validationFailedModels: 1,
    });
    expect(query({ modelKeyword: '不存在' }).summary).toEqual({
      totalModels: 0,
      publishedModels: 0,
      validationFailedModels: 0,
    });
  });

  it('分页只影响 rows，不影响 summary 与 total', () => {
    const first = query({ page: 1, pageSize: 1 });
    const second = query({ page: 2, pageSize: 1 });
    expect(first.rows).toHaveLength(1);
    expect(second.rows).toHaveLength(1);
    expect(first.summary).toEqual(second.summary);
    expect(first.summary.totalModels).toBe(3);
    expect(first.total).toBe(3);
  });
});

describe('yaml REP-01 原口径未被增补覆盖', () => {
  it('10 结果列、列序与默认分页保持不变', () => {
    const result = query();
    expect(result.columns).toEqual(REP01_RESULT_COLUMNS);
    expect(Object.keys(result.rows[0]!)).toEqual([...REP01_RESULT_COLUMNS]);
    expect(result.pageSize).toBe(REP01_PAGINATION.defaultPageSize);
    expect(result.reportRef).toBe('REP-01');
    expect(result.behaviorRef).toBe('Q-01');
  });

  it('默认排序仍为 updatedAt DESC + modelCode ASC', () => {
    expect(REP01_ORDER_BY.map((item) => item.direction)).toEqual(['DESC', 'ASC']);
    const rows = query().rows;
    const updatedAts = rows.map((row) => row.updatedAt);
    expect([...updatedAts].sort().reverse()).toEqual(updatedAts);
  });

  it('创建时间范围与枚举过滤口径不变', () => {
    expect(query({ createdFrom: T_C }).rows.map((row) => row.modelCode)).toEqual([codeC]);
    expect(query({ createdTo: T_A }).rows.map((row) => row.modelCode)).toEqual([codeA]);
    expect(query({ latestValidationResult: ['不通过'] }).rows.map((row) => row.modelCode)).toEqual([codeC]);
  });

  it('逻辑删除模型不进入结果集与汇总', () => {
    const draft = api.createModel(ACTOR, { modelName: '待删除', businessDomain: '供应链' });
    api.deleteDraft(ACTOR, { modelCode: draft.modelCode });
    expect(query().summary.totalModels).toBe(3);
    expect(query().rows.map((row) => row.modelCode)).not.toContain(draft.modelCode);
  });
});

describe('导出用全量结果集（OPEN-04 数据口径）', () => {
  it('queryExportRows 返回过滤后全量行与同一汇总，忽略分页参数', () => {
    const service = new OntologyQueryService(store);
    const all = service.queryExportRows({ page: 1, pageSize: 1 });
    expect(all.rows).toHaveLength(3);
    expect(all.summary).toEqual(query().summary);
    expect(all.rows.map((row) => row.modelCode)).toEqual(query().rows.map((row) => row.modelCode));
  });

  it('导出行序与查询一致，过滤条件同样生效', () => {
    const service = new OntologyQueryService(store);
    const filtered = service.queryExportRows({ businessDomain: '生产' });
    expect(filtered.rows.map((row) => row.modelCode)).toEqual([codeB]);
    expect(filtered.summary).toEqual({ totalModels: 1, publishedModels: 1, validationFailedModels: 0 });
  });

  it('导出同样校验非法过滤参数', () => {
    const service = new OntologyQueryService(store);
    expect(() => service.queryExportRows({ releasedFrom: '不是日期' })).toThrowError(
      '时间参数必须是可解析的日期时间字符串',
    );
  });
});