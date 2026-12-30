import type { ActorContext, ElementInput } from '../src/dtos/index.js';
import type { OntologyApi } from '../src/api/ontology-api.js';
import type { OntologyModelRecord } from '../src/models/ontology-model.js';
import type { PublishModelResult } from '../src/api/ontology-api.js';

export const ACTOR: ActorContext = {
  actorId: 'tester',
  roles: ['ROLE-01'],
  now: '2026-01-01T00:00:00.000Z',
};

export function actorAt(now: string, roles: readonly string[] = ['ROLE-01']): ActorContext {
  return { actorId: 'tester', roles, now };
}

/** 覆盖六类元素且满足全部校验项的最小本体 */
export const VALID_ELEMENTS: ElementInput[] = [
  { elementType: '对象类型', elementKey: 'Supplier', elementName: '供应商', definitionContent: '供应商对象类型' },
  { elementType: '对象类型', elementKey: 'Material', elementName: '物料', definitionContent: '物料对象类型' },
  { elementType: '属性类型', elementKey: 'supplierName', elementName: '供应商名称', parentDefKey: 'Supplier', definitionContent: '供应商名称属性' },
  { elementType: '属性类型', elementKey: 'materialCode', elementName: '物料编码', parentDefKey: 'Material', definitionContent: '物料编码属性' },
  { elementType: '链接类型', elementKey: 'supplies', elementName: '供应关系', relatedDefKey: 'Supplier->Material', definitionContent: '供应商供应物料' },
  { elementType: '接口', elementKey: 'ISupplier', elementName: '供应商接口', parentDefKey: 'Supplier', relatedDefKey: 'supplierName', definitionContent: '供应商接口契约' },
  { elementType: '操作类型', elementKey: 'renameSupplier', elementName: '重命名供应商', parentDefKey: 'Supplier', relatedDefKey: 'supplierName', definitionContent: '写回供应商名称' },
  { elementType: '函数', elementKey: 'supplierLabel', elementName: '供应商标签', relatedDefKey: 'supplierName', definitionContent: '拼接供应商标签' },
];

export function createDraft(
  api: OntologyApi,
  modelName = '供应链本体',
  elements: ElementInput[] = VALID_ELEMENTS,
): OntologyModelRecord {
  return api.createModel(ACTOR, { modelName, businessDomain: '供应链', elementDefinitions: elements });
}

export function createValidated(api: OntologyApi, modelName = '供应链本体'): OntologyModelRecord {
  const model = createDraft(api, modelName);
  api.validateModel(ACTOR, { modelCode: model.modelCode });
  return model;
}

export function createPublished(api: OntologyApi, modelName = '供应链本体'): PublishModelResult {
  const model = createValidated(api, modelName);
  return api.publishModel(ACTOR, { modelCode: model.modelCode, releaseVersionNo: 'v1.0' });
}