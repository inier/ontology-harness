import { beforeEach, describe, expect, it } from 'vitest';
import {
  BEHAVIORS,
  ERROR_CODES,
  MODEL_STATUSES,
  VALIDATION_RESULTS,
  isDomainError,
  type ToolDefinitionLike,
} from '@ontology-harness/contracts';
import { OntologyApi } from '../src/api/ontology-api.js';
import { createOntologyTools } from '../src/api/tools.js';
import type { OntologyModelRecord } from '../src/models/ontology-model.js';
import { createMemoryStore, type MemoryOntologyStore } from '../src/repository/repository.js';
import { ACTOR, VALID_ELEMENTS } from './helpers.js';

let store: MemoryOntologyStore;
let api: OntologyApi;
let tools: ToolDefinitionLike[];

beforeEach(() => {
  store = createMemoryStore();
  api = new OntologyApi(store);
  tools = createOntologyTools(api, ACTOR);
});

function tool(name: string): ToolDefinitionLike {
  const found = tools.find((item) => item.name === name);
  if (!found) throw new Error(`工具未注册：${name}`);
  return found;
}

function codeOf(action: () => unknown): string {
  try {
    action();
  } catch (error) {
    return isDomainError(error) ? error.code : String(error);
  }
  return 'NO_ERROR';
}

function newModel(): OntologyModelRecord {
  return tool('ontology_model_save').handler({
    modelName: '供应链本体',
    businessDomain: '供应链',
  }) as OntologyModelRecord;
}

describe('工具台账与 yaml/m2 对齐', () => {
  it('注册 7 个 ontology_* 工具，behaviorRef 与行为台账一致', () => {
    expect(tools.map((item) => item.name)).toEqual([
      'ontology_model_save',
      'ontology_element_save',
      'ontology_model_validate',
      'ontology_model_publish',
      'ontology_release_transition',
      'ontology_model_archive',
      'ontology_asset_query',
    ]);
    for (const item of tools) {
      expect(item.name.startsWith('ontology_')).toBe(true);
      expect(item.description.length).toBeGreaterThan(0);
      expect(BEHAVIORS.some((behavior) => behavior.id === item.behaviorRef)).toBe(true);
      expect(item.parameters.type).toBe('object');
      expect(Array.isArray(item.parameters.required)).toBe(true);
    }
  });

  it('查询工具的枚举参数与模型枚举一致', () => {
    const parameters = tool('ontology_asset_query').parameters as {
      properties: Record<string, { items?: { enum?: string[] } }>;
    };
    expect(parameters.properties.currentStatus?.items?.enum).toEqual([...MODEL_STATUSES]);
    expect(parameters.properties.latestValidationResult?.items?.enum).toEqual([...VALIDATION_RESULTS]);
    expect(tool('ontology_release_transition').parameters).toMatchObject({
      properties: { action: { enum: ['下线', '归档'] } },
    });
  });
});

describe('工具主路径', () => {
  it('模型保存工具：无 modelCode 新建，有 modelCode 维护属性', () => {
    const created = newModel();
    expect(created.currentStatus).toBe('草稿');
    const updated = tool('ontology_model_save').handler({
      modelCode: created.modelCode,
      modelName: '供应链本体V2',
      businessOwner: '张三',
    }) as OntologyModelRecord;
    expect(updated.modelName).toBe('供应链本体V2');
    expect(updated.businessOwner).toBe('张三');
    expect(store.models.list()).toHaveLength(1);
  });

  it('元素保存工具支持 merge 与 replace', () => {
    const created = newModel();
    const merged = tool('ontology_element_save').handler({
      modelCode: created.modelCode,
      elementDefinitions: VALID_ELEMENTS,
    }) as OntologyModelRecord;
    expect(merged.elementDefinitions).toHaveLength(8);
    const replaced = tool('ontology_element_save').handler({
      modelCode: created.modelCode,
      mode: 'replace',
      elementDefinitions: [VALID_ELEMENTS[0]],
    }) as OntologyModelRecord;
    expect(replaced.elementDefinitions.filter((element) => element.flag === 0)).toHaveLength(1);
  });

  it('校验→发布→下线→归档→查询全链路可用', () => {
    const created = tool('ontology_element_save').handler({
      modelCode: newModel().modelCode,
      elementDefinitions: VALID_ELEMENTS,
    }) as OntologyModelRecord;
    const validation = tool('ontology_model_validate').handler({ modelCode: created.modelCode }) as {
      validationConclusion: string;
    };
    expect(validation.validationConclusion).toBe('通过');

    const published = tool('ontology_model_publish').handler({
      modelCode: created.modelCode,
      releaseVersionNo: 'v1.0',
      releaseNote: '首发',
    }) as { release: { releaseCode: string }; semanticEntryCount: number };
    expect(published.semanticEntryCount).toBe(8);

    const offline = tool('ontology_release_transition').handler({
      releaseCode: published.release.releaseCode,
      action: '下线',
    }) as { releaseStatus: string; invalidatedEntryCount: number };
    expect(offline.releaseStatus).toBe('已停用');
    expect(offline.invalidatedEntryCount).toBe(8);

    const archived = tool('ontology_model_archive').handler({ modelCode: created.modelCode }) as {
      archivedReleaseCodes: string[];
    };
    expect(archived.archivedReleaseCodes).toEqual([published.release.releaseCode]);

    const report = tool('ontology_asset_query').handler({
      currentStatus: ['已归档'],
      page: 1,
      pageSize: 10,
    }) as { total: number; rows: { elementCount: number; releaseCount: number }[] };
    expect(report.total).toBe(1);
    expect(report.rows[0]).toMatchObject({ elementCount: 8, releaseCount: 1 });
  });

  it('查询工具省略全部参数时返回默认分页', () => {
    newModel();
    const report = tool('ontology_asset_query').handler({}) as { pageSize: number; total: number };
    expect(report.pageSize).toBe(20);
    expect(report.total).toBe(1);
  });
});

describe('工具参数校验（关键异常与边界）', () => {
  it.each([
    ['modelName 缺失', 'ontology_model_save', { businessDomain: '供应链' }, '工具参数「modelName」必须是非空字符串'],
    ['businessDomain 空白', 'ontology_model_save', { modelName: '本体', businessDomain: ' ' }, '工具参数「businessDomain」必须是非空字符串'],
    ['modelCode 空白', 'ontology_model_validate', { modelCode: ' ' }, '工具参数「modelCode」必须是非空字符串'],
    ['releaseVersionNo 缺失', 'ontology_model_publish', { modelCode: 'MDL_X' }, '工具参数「releaseVersionNo」必须是非空字符串'],
    ['releaseCode 缺失', 'ontology_release_transition', { action: '下线' }, '工具参数「releaseCode」必须是非空字符串'],
    ['action 非法', 'ontology_release_transition', { releaseCode: 'REL_X', action: '删除' }, '工具参数「action」只允许下线或归档'],
    ['mode 非法', 'ontology_element_save', { modelCode: 'MDL_X', elementDefinitions: [], mode: '覆盖' }, '工具参数「mode」只允许 merge 或 replace'],
    ['elementDefinitions 非数组', 'ontology_element_save', { modelCode: 'MDL_X', elementDefinitions: 'x' }, '工具参数「elementDefinitions」必须是数组'],
    ['元素项非对象', 'ontology_element_save', { modelCode: 'MDL_X', elementDefinitions: [1] }, '第 1 个元素定义必须是对象'],
    ['elementType 越界', 'ontology_element_save', { modelCode: 'MDL_X', elementDefinitions: [{ elementType: '实体', elementKey: 'A', elementName: 'A', definitionContent: 'x' }] }, '工具参数「elementType」取值不在模型枚举范围内'],
    ['enabledStatus 越界', 'ontology_element_save', { modelCode: 'MDL_X', elementDefinitions: [{ elementType: '对象类型', elementKey: 'A', elementName: 'A', definitionContent: 'x', enabledStatus: '开启' }] }, '工具参数「enabledStatus」取值不在模型枚举范围内'],
    ['sortOrder 非数字', 'ontology_element_save', { modelCode: 'MDL_X', elementDefinitions: [{ elementType: '对象类型', elementKey: 'A', elementName: 'A', definitionContent: 'x', sortOrder: '一' }] }, '工具参数「sortOrder」必须是数字'],
    ['currentStatus 非数组', 'ontology_asset_query', { currentStatus: '草稿' }, '工具参数「currentStatus」必须是数组'],
    ['currentStatus 越界', 'ontology_asset_query', { currentStatus: ['未知'] }, '工具参数「currentStatus」取值不在模型枚举范围内'],
    ['latestValidationResult 越界', 'ontology_asset_query', { latestValidationResult: ['未知'] }, '工具参数「latestValidationResult」取值不在模型枚举范围内'],
    ['page 非数字', 'ontology_asset_query', { page: '1' }, '工具参数「page」必须是数字'],
    ['pageSize 非有限数', 'ontology_asset_query', { pageSize: Number.NaN }, '工具参数「pageSize」必须是数字'],
    ['businessDomain 非字符串', 'ontology_asset_query', { businessDomain: 3 }, '工具参数「businessDomain」必须是字符串'],
  ])('%s 报中文错误', (_label, name, input, message) => {
    expect(() => tool(name as string).handler(input as Record<string, unknown>)).toThrowError(message as string);
    expect(codeOf(() => tool(name as string).handler(input as Record<string, unknown>))).toBe(
      ERROR_CODES.REQUIRED_FIELD_MISSING,
    );
  });

  it('元素可选字段透传，null 视为未提供', () => {
    const created = newModel();
    const saved = tool('ontology_element_save').handler({
      modelCode: created.modelCode,
      elementDefinitions: [
        {
          elementType: '属性类型',
          elementKey: 'supplierName',
          elementName: '供应商名称',
          parentDefKey: 'Supplier',
          relatedDefKey: null,
          definitionContent: '名称属性',
          enabledStatus: '停用',
          sortOrder: 3,
        },
        { elementType: '对象类型', elementKey: 'Supplier', elementName: '供应商', definitionContent: 'x' },
      ],
    }) as OntologyModelRecord;
    const property = saved.elementDefinitions.find((element) => element.elementKey === 'supplierName')!;
    expect(property.parentDefKey).toBe('Supplier');
    expect(property.relatedDefKey).toBeUndefined();
    expect(property.enabledStatus).toBe('停用');
    expect(property.sortOrder).toBe(3);
  });

  it('工具沿用应用服务的权限守卫', () => {
    const guestTools = createOntologyTools(api, { actorId: 'guest', roles: [] });
    expect(codeOf(() => guestTools[0]!.handler({ modelName: '越权本体', businessDomain: '供应链' }))).toBe(
      ERROR_CODES.PERMISSION_DENIED,
    );
    expect(store.models.listAll()).toEqual([]);
  });
});