import { beforeEach, describe, expect, it } from 'vitest';
import { OntologyApi } from '../src/api/ontology-api.js';
import type { OntologyElementDefinition, OntologyModelRecord } from '../src/models/ontology-model.js';
import { createMemoryStore, type MemoryOntologyStore } from '../src/repository/repository.js';
import {
  EXTRACTION_ELEMENT_TYPES,
  compileOntologySchema,
} from '../src/services/ontology-schema-compiler.js';
import { ACTOR, VALID_ELEMENTS, createDraft } from './helpers.js';

let store: MemoryOntologyStore;
let api: OntologyApi;
let model: OntologyModelRecord;

beforeEach(() => {
  store = createMemoryStore();
  api = new OntologyApi(store);
  model = createDraft(api);
});

/** 直接改写记录以构造保存期不变式拦截的编译边界（编译本身不做校验） */
function withElements(transform: (elements: OntologyElementDefinition[]) => OntologyElementDefinition[]): OntologyModelRecord {
  const current = store.models.list()[0]!;
  const next = { ...current, elementDefinitions: transform(current.elementDefinitions) };
  store.models.update(next);
  return next;
}

function cloneAs(source: OntologyElementDefinition, overrides: Partial<OntologyElementDefinition>): OntologyElementDefinition {
  return { ...source, id: `${source.id}_clone`, definitionCode: `${source.definitionCode}_CLONE`, ...overrides };
}

describe('本体定义编译为抽取 Schema（C-04）', () => {
  it('对象类型→实体类型，属性按宿主归属挂载，接口回填实现清单', () => {
    const schema = compileOntologySchema(model);
    expect(schema.modelCode).toBe(model.modelCode);
    expect(schema.modelName).toBe('供应链本体');
    expect(schema.entityTypes.map((entity) => entity.objectKey)).toEqual(['Supplier', 'Material']);
    const supplier = schema.entityTypes[0]!;
    expect(supplier.properties.map((property) => property.propertyKey)).toEqual(['supplierName']);
    expect(supplier.properties[0]).toMatchObject({
      propertyName: '供应商名称',
      ownerObjectKey: 'Supplier',
      enabledStatus: '启用',
    });
    expect(supplier.implementedInterfaces).toEqual(['ISupplier']);
    expect(schema.entityTypes[1]?.properties.map((property) => property.propertyKey)).toEqual(['materialCode']);
    expect(schema.entityTypes[1]?.implementedInterfaces).toEqual([]);
  });

  it('链接类型→关系类型，端点来自 relatedDefKey', () => {
    const schema = compileOntologySchema(model);
    expect(schema.relationTypes).toHaveLength(1);
    expect(schema.relationTypes[0]).toMatchObject({
      linkKey: 'supplies',
      linkName: '供应关系',
      sourceObjectKey: 'Supplier',
      targetObjectKey: 'Material',
    });
  });

  it('接口→接口契约，保留宿主对象标识', () => {
    const schema = compileOntologySchema(model);
    expect(schema.interfaces).toHaveLength(1);
    expect(schema.interfaces[0]).toMatchObject({
      interfaceKey: 'ISupplier',
      interfaceName: '供应商接口',
      ownerObjectKey: 'Supplier',
    });
  });

  it('操作类型与函数只保留元数据，不参与抽取', () => {
    const schema = compileOntologySchema(model);
    expect(schema.actionTypes).toHaveLength(1);
    expect(schema.actionTypes[0]).toMatchObject({
      elementKey: 'renameSupplier',
      ownerObjectKey: 'Supplier',
      referencedKeys: ['supplierName'],
      participatesInExtraction: false,
    });
    expect(schema.functions).toHaveLength(1);
    expect(schema.functions[0]).toMatchObject({
      elementKey: 'supplierLabel',
      referencedKeys: ['supplierName'],
      participatesInExtraction: false,
    });
    expect(schema.functions[0]?.ownerObjectKey).toBeUndefined();
    expect(schema.extractionElementTypes).toEqual(EXTRACTION_ELEMENT_TYPES);
    expect(schema.extractionElementTypes).not.toContain('操作类型');
    expect(schema.extractionElementTypes).not.toContain('函数');
  });

  it('逻辑删除的元素不参与编译', () => {
    api.saveElements(ACTOR, {
      modelCode: model.modelCode,
      mode: 'replace',
      elementDefinitions: [VALID_ELEMENTS[0]!],
    });
    const schema = compileOntologySchema(store.models.list()[0]!);
    expect(schema.entityTypes.map((entity) => entity.objectKey)).toEqual(['Supplier']);
    expect(schema.entityTypes[0]?.properties).toEqual([]);
    expect(schema.relationTypes).toEqual([]);
    expect(schema.interfaces).toEqual([]);
    expect(schema.actionTypes).toEqual([]);
    expect(schema.functions).toEqual([]);
  });

  it('停用元素保留定义并透传启用状态', () => {
    api.saveElements(ACTOR, {
      modelCode: model.modelCode,
      elementDefinitions: [
        { elementType: '对象类型', elementKey: 'Supplier', elementName: '供应商', definitionContent: '停用对象', enabledStatus: '停用' },
      ],
    });
    const schema = compileOntologySchema(store.models.list()[0]!);
    expect(schema.entityTypes[0]?.enabledStatus).toBe('停用');
    expect(schema.entityTypes[0]?.definitionContent).toBe('停用对象');
  });

  it('无宿主属性不挂载到任何实体，多引用键按分隔符拆分', () => {
    const next = withElements((elements) => {
      const property = elements.find((element) => element.elementKey === 'supplierName')!;
      const fn = elements.find((element) => element.elementKey === 'supplierLabel')!;
      return [
        ...elements.filter((element) => element.elementKey !== 'supplierName'),
        cloneAs(property, { elementKey: 'orphanProp', parentDefKey: undefined }),
        cloneAs(fn, { elementKey: 'multiRef', relatedDefKey: 'supplierName, materialCode' }),
      ];
    });
    const schema = compileOntologySchema(next);
    expect(schema.entityTypes[0]?.properties).toEqual([]);
    expect(schema.functions.find((item) => item.elementKey === 'multiRef')?.referencedKeys).toEqual([
      'supplierName',
      'materialCode',
    ]);
  });

  it('链接端点缺失时编译为空端点（由 INV-16 在校验期拦截）', () => {
    const next = withElements((elements) => {
      const link = elements.find((element) => element.elementType === '链接类型')!;
      return [...elements, cloneAs(link, { elementKey: 'badLink', relatedDefKey: 'Supplier' })];
    });
    const schema = compileOntologySchema(next);
    expect(schema.relationTypes.find((item) => item.linkKey === 'badLink')).toMatchObject({
      sourceObjectKey: '',
      targetObjectKey: '',
    });
  });

  it('空模型编译出空 Schema', () => {
    const empty = api.createModel(ACTOR, { modelName: '空模型', businessDomain: '供应链' });
    const schema = compileOntologySchema(empty);
    expect(schema.entityTypes).toEqual([]);
    expect(schema.relationTypes).toEqual([]);
    expect(schema.interfaces).toEqual([]);
    expect(schema.actionTypes).toEqual([]);
    expect(schema.functions).toEqual([]);
  });
});