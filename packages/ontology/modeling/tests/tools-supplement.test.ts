import { beforeEach, describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  REP01_RESULT_COLUMNS,
  isDomainError,
  type ToolDefinitionLike,
} from '@ontology-harness/contracts';
import { OntologyApi } from '../src/api/ontology-api.js';
import { createOntologyTools } from '../src/api/tools.js';
import { createMemoryStore, type MemoryOntologyStore } from '../src/repository/repository.js';
import type { AssetQueryResult } from '../src/services/ontology-query-service.js';
import { ACTOR, VALID_ELEMENTS, actorAt } from './helpers.js';

const T_A = '2026-01-01T00:00:00.000Z';
const T_A_REL = '2026-01-05T00:00:00.000Z';
const T_B = '2026-02-01T00:00:00.000Z';

let store: MemoryOntologyStore;
let api: OntologyApi;
let tools: ToolDefinitionLike[];
let codeA: string;
let codeB: string;

beforeEach(() => {
  store = createMemoryStore();
  api = new OntologyApi(store);
  tools = createOntologyTools(api, ACTOR);

  const a = api.createModel(actorAt(T_A), {
    modelName: '供应链本体',
    businessDomain: '供应链',
    elementDefinitions: VALID_ELEMENTS,
  });
  codeA = a.modelCode;
  api.validateModel(actorAt(T_A), { modelCode: codeA });
  api.publishModel(actorAt(T_A_REL), { modelCode: codeA, releaseVersionNo: 'v1.0' });

  const b = api.createModel(actorAt(T_B), { modelName: '物料清单', businessDomain: '生产' });
  codeB = b.modelCode;
});

function queryTool(): ToolDefinitionLike {
  const found = tools.find((item) => item.name === 'ontology_asset_query');
  if (!found) throw new Error('工具未注册：ontology_asset_query');
  return found;
}

function query(input: Record<string, unknown> = {}): AssetQueryResult {
  return queryTool().handler(input) as AssetQueryResult;
}

function codeOf(input: Record<string, unknown>): string {
  try {
    query(input);
  } catch (error) {
    return isDomainError(error) ? error.code : String(error);
  }
  return 'NO_ERROR';
}

describe('工具面未扩张：仍是 7 个工具', () => {
  it('增补口径通过既有 ontology_asset_query 参数暴露，不新增工具', () => {
    expect(tools).toHaveLength(7);
    expect(tools.map((item) => item.name)).toContain('ontology_asset_query');
    expect(queryTool().behaviorRef).toBe('Q-01');
  });

  it('schema 增补 releasedFrom/releasedTo 为字符串参数，且均为可选', () => {
    const parameters = queryTool().parameters as {
      properties: Record<string, { type: string }>;
      required: string[];
    };
    expect(parameters.properties.releasedFrom?.type).toBe('string');
    expect(parameters.properties.releasedTo?.type).toBe('string');
    expect(parameters.required).toEqual([]);
    expect(Object.keys(parameters.properties)).toEqual([
      'modelKeyword',
      'businessDomain',
      'currentStatus',
      'latestValidationResult',
      'createdFrom',
      'createdTo',
      'releasedFrom',
      'releasedTo',
      'page',
      'pageSize',
    ]);
  });

  it('描述文本说明关键词覆盖名称与编码，并声明返回汇总', () => {
    expect(queryTool().description).toContain('名称或编码');
    expect(queryTool().description).toContain('最近发布时间范围');
    expect(queryTool().description).toContain('汇总');
  });
});

describe('工具 handler 透传增补参数', () => {
  it('OPEN-01：关键词按模型编码命中', () => {
    expect(query({ modelKeyword: codeA }).rows.map((row) => row.modelCode)).toEqual([codeA]);
    expect(query({ modelKeyword: '供应链' }).rows.map((row) => row.modelCode)).toEqual([codeA]);
  });

  it('OPEN-02：releasedFrom/releasedTo 透传后按最近发布时间过滤', () => {
    expect(query({ releasedFrom: T_A_REL }).rows.map((row) => row.modelCode)).toEqual([codeA]);
    expect(query({ releasedTo: T_A_REL }).rows.map((row) => row.modelCode)).toEqual([codeA]);
    expect(query({ releasedFrom: T_B }).rows).toEqual([]);
  });

  it('OPEN-03：结果带汇总与 yaml 列序，分页不改变汇总', () => {
    const result = query({ page: 1, pageSize: 1 });
    expect(result.columns).toEqual(REP01_RESULT_COLUMNS);
    expect(result.summary).toEqual({
      totalModels: 2,
      publishedModels: 1,
      validationFailedModels: 0,
    });
    expect(result.rows).toHaveLength(1);
    expect(result.total).toBe(2);
  });

  it('空串与缺省参数等价，非字符串参数按既有工具口径拒绝', () => {
    expect(query({ releasedFrom: '', releasedTo: '   ' }).total).toBe(2);
    expect(query().total).toBe(2);
    expect(() => query({ releasedFrom: 123 })).toThrowError('工具参数「releasedFrom」必须是字符串');
    expect(codeOf({ releasedFrom: 123 })).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
    expect(codeOf({ releasedTo: {} })).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
  });

  it('非法时间字符串仍报既有中文提示', () => {
    expect(() => query({ releasedFrom: '不是日期' })).toThrowError(
      '时间参数必须是可解析的日期时间字符串',
    );
    expect(codeOf({ releasedTo: '不是日期' })).toBe(ERROR_CODES.INVALID_QUERY_PARAM);
  });

  it('增补条件与既有条件可组合，且不影响其他工具', () => {
    expect(
      query({ businessDomain: '供应链', releasedFrom: T_A, currentStatus: ['已发布'] }).rows.map(
        (row) => row.modelCode,
      ),
    ).toEqual([codeA]);
    expect(query({ modelKeyword: codeB }).rows.map((row) => row.modelCode)).toEqual([codeB]);
    expect(store.releases.list()).toHaveLength(1);
  });
});