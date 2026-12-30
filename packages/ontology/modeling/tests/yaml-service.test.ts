import { beforeEach, describe, expect, it } from 'vitest';
import { ERROR_CODES, isDomainError } from '@ontology-harness/contracts';
import { OntologyApi } from '../src/api/ontology-api.js';
import { createMemoryStore, type MemoryOntologyStore } from '../src/repository/repository.js';
import { decodeOntologyYaml, encodeOntologyYaml } from '../src/services/ontology-yaml-document.js';
import { ACTOR, VALID_ELEMENTS, createDraft, createPublished, createValidated } from './helpers.js';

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

const MINIMAL_YAML = [
  'model:',
  '  modelName: "导入本体"',
  '  businessDomain: "供应链"',
  'elementDefinitions:',
  '  - elementType: "对象类型"',
  '    elementKey: "Supplier"',
  '    elementName: "供应商"',
  '    definitionContent: "供应商对象类型"',
  '    enabledStatus: "启用"',
  '    sortOrder: 1',
].join('\n');

function shapeOf(elements: readonly { elementType: string; elementKey: string; elementName: string; definitionContent: string; parentDefKey?: string; relatedDefKey?: string; enabledStatus?: string; sortOrder?: number }[]) {
  return elements.map((element) => ({
    elementType: element.elementType,
    elementKey: element.elementKey,
    elementName: element.elementName,
    definitionContent: element.definitionContent,
    parentDefKey: element.parentDefKey,
    relatedDefKey: element.relatedDefKey,
    enabledStatus: element.enabledStatus,
    sortOrder: element.sortOrder,
  }));
}

describe('FUNC-05 导出', () => {
  it('导出草稿定义包含模型头与全部有效元素', () => {
    const model = createDraft(api);
    const result = api.exportYaml(ACTOR, { modelCode: model.modelCode, source: '草稿定义' });
    expect(result.elementCount).toBe(8);
    expect(result.source).toBe('草稿定义');
    expect(result.releaseCode).toBeUndefined();
    const document = decodeOntologyYaml(result.yamlText);
    expect(document.model.modelName).toBe('供应链本体');
    expect(document.model.modelCode).toBe(model.modelCode);
    expect(document.elementDefinitions).toHaveLength(8);
  });

  it('逻辑删除的元素不参与导出', () => {
    const model = createDraft(api);
    api.saveElements(ACTOR, {
      modelCode: model.modelCode,
      mode: 'replace',
      elementDefinitions: [VALID_ELEMENTS[0]!],
    });
    const result = api.exportYaml(ACTOR, { modelCode: model.modelCode, source: '草稿定义' });
    expect(result.elementCount).toBe(1);
    expect(decodeOntologyYaml(result.yamlText).elementDefinitions).toHaveLength(1);
  });

  it('导出发布版本快照取快照内容，不受后续编辑影响', () => {
    const model = createValidated(api);
    const { release } = api.publishModel(ACTOR, { modelCode: model.modelCode, releaseVersionNo: 'v1.0' });
    api.saveElements(ACTOR, {
      modelCode: model.modelCode,
      elementDefinitions: [{ elementType: '对象类型', elementKey: 'Extra', elementName: '新增对象', definitionContent: 'x' }],
    });
    const result = api.exportYaml(ACTOR, { modelCode: model.modelCode, source: '发布版本快照', releaseCode: release.releaseCode });
    expect(result.elementCount).toBe(8);
    expect(result.releaseCode).toBe(release.releaseCode);
    expect(decodeOntologyYaml(result.yamlText).elementDefinitions).toHaveLength(8);
  });

  it('快照导出缺少版本编码、版本不属于该模型、已归档模型均拒绝', () => {
    const model = createValidated(api);
    const { release } = api.publishModel(ACTOR, { modelCode: model.modelCode, releaseVersionNo: 'v1.0' });
    expect(codeOf(() => api.exportYaml(ACTOR, { modelCode: model.modelCode, source: '发布版本快照' }))).toBe(
      ERROR_CODES.REQUIRED_FIELD_MISSING,
    );
    const other = createValidated(api, '另一个本体');
    expect(() => api.exportYaml(ACTOR, { modelCode: other.modelCode, source: '发布版本快照', releaseCode: release.releaseCode })).toThrowError(
      '发布版本不属于该本体模型',
    );
    api.archiveModel(ACTOR, { modelCode: model.modelCode });
    expect(() => api.exportYaml(ACTOR, { modelCode: model.modelCode, source: '草稿定义' })).toThrowError(
      '已归档的本体模型不允许导出本体定义',
    );
    expect(codeOf(() => api.exportYaml(ACTOR, { modelCode: 'MDL_不存在', source: '草稿定义' }))).toBe(ERROR_CODES.NOT_FOUND);
  });
});

describe('FUNC-05 导入', () => {
  it('未指定模型时按 YAML 头新建草稿，编码本地生成', () => {
    const result = api.importYaml(ACTOR, { yamlText: MINIMAL_YAML });
    expect(result.mode).toBe('新建草稿');
    expect(result.elementCount).toBe(1);
    const created = store.models.list()[0]!;
    expect(created.currentStatus).toBe('草稿');
    expect(created.latestValidationResult).toBe('未校验');
    expect(created.modelName).toBe('导入本体');
    expect(created.modelCode.startsWith('MDL_')).toBe(true);
    expect(created.elementDefinitions[0]?.sortOrder).toBe(1);
  });

  it('YAML 头中的模型编码与元素编码不被沿用', () => {
    const yamlText = [
      'model:',
      '  modelCode: "MDL_EXTERNAL"',
      '  modelName: "外部编码本体"',
      '  businessDomain: "供应链"',
      'elementDefinitions:',
      '  - definitionCode: "DEF_EXTERNAL"',
      '    elementType: "对象类型"',
      '    elementKey: "Supplier"',
      '    elementName: "供应商"',
      '    definitionContent: "x"',
    ].join('\n');
    api.importYaml(ACTOR, { yamlText });
    const created = store.models.list()[0]!;
    expect(created.modelCode).not.toBe('MDL_EXTERNAL');
    expect(created.elementDefinitions[0]?.definitionCode).not.toBe('DEF_EXTERNAL');
  });

  it('覆盖草稿：整体替换元素并把最近校验结论重置为未校验', () => {
    const model = createValidated(api);
    expect(store.models.list()[0]?.latestValidationResult).toBe('通过');
    const result = api.importYaml(ACTOR, { modelCode: model.modelCode, yamlText: MINIMAL_YAML });
    expect(result.mode).toBe('覆盖草稿');
    const updated = store.models.list()[0]!;
    expect(updated.latestValidationResult).toBe('未校验');
    expect(updated.currentStatus).toBe('草稿');
    expect(updated.modelName).toBe('导入本体');
    expect(updated.elementDefinitions.filter((element) => element.flag === 0)).toHaveLength(1);
    expect(updated.elementDefinitions.filter((element) => element.flag === 1)).toHaveLength(7);
  });

  it('导出→导入往返等价（元素语义形状不变）', () => {
    const model = createDraft(api);
    const before = shapeOf(store.models.list()[0]!.elementDefinitions);
    const exported = api.exportYaml(ACTOR, { modelCode: model.modelCode, source: '草稿定义' });
    api.importYaml(ACTOR, { modelCode: model.modelCode, yamlText: exported.yamlText });
    const after = shapeOf(store.models.list()[0]!.elementDefinitions.filter((element) => element.flag === 0));
    expect(after).toEqual(before);
  });

  it('非草稿模型拒绝导入，未知模型报 NOT_FOUND', () => {
    const published = createPublished(api);
    expect(() => api.importYaml(ACTOR, { modelCode: published.model.modelCode, yamlText: MINIMAL_YAML })).toThrowError(
      '仅草稿状态的本体模型允许导入本体定义',
    );
    expect(codeOf(() => api.importYaml(ACTOR, { modelCode: 'MDL_不存在', yamlText: MINIMAL_YAML }))).toBe(ERROR_CODES.NOT_FOUND);
  });

  it('导入沿用模型名称唯一约束与 REF-01', () => {
    createDraft(api, '导入本体');
    expect(() => api.importYaml(ACTOR, { yamlText: MINIMAL_YAML })).toThrowError('本体模型名称不可重复');
    const shortName = MINIMAL_YAML.replace('"导入本体"', '"a"');
    expect(() => api.importYaml(ACTOR, { yamlText: shortName })).toThrowError('模型名称长度必须为 2～50 个字符');
  });

  it.each([
    ['顶层不是映射', '- 1', 'YAML 顶层必须是包含 model 与 elementDefinitions 的映射'],
    ['缺少 model', 'elementDefinitions: []', 'YAML 缺少 model 映射'],
    ['缺少模型名称', 'model:\n  businessDomain: "供应链"', 'YAML 字段「modelName」必须是非空字符串'],
    ['元素类型越界', 'model:\n  modelName: "非法本体"\n  businessDomain: "供应链"\nelementDefinitions:\n  - elementType: "实体"\n    elementKey: "A"\n    elementName: "A"\n    definitionContent: "x"', 'YAML 元素类型「实体」不在模型枚举范围内'],
    ['启用状态越界', 'model:\n  modelName: "非法状态"\n  businessDomain: "供应链"\nelementDefinitions:\n  - elementType: "对象类型"\n    elementKey: "A"\n    elementName: "A"\n    definitionContent: "x"\n    enabledStatus: "开启"', 'YAML 启用状态「开启」不在模型枚举范围内'],
    ['排序号非数字', 'model:\n  modelName: "非法排序"\n  businessDomain: "供应链"\nelementDefinitions:\n  - elementType: "对象类型"\n    elementKey: "A"\n    elementName: "A"\n    definitionContent: "x"\n    sortOrder: "一"', 'YAML 字段「sortOrder」必须是数字'],
    ['元素定义不是序列', 'model:\n  modelName: "非法结构"\n  businessDomain: "供应链"\nelementDefinitions: "x"', 'YAML elementDefinitions 必须是序列'],
    ['元素项不是映射', 'model:\n  modelName: "非法元素"\n  businessDomain: "供应链"\nelementDefinitions:\n  - 1', 'YAML 第 1 个元素定义必须是映射'],
  ])('%s 报中文错误', (_label, yamlText, message) => {
    expect(() => api.importYaml(ACTOR, { yamlText: yamlText as string })).toThrowError(message as string);
    expect(codeOf(() => api.importYaml(ACTOR, { yamlText: yamlText as string }))).toBe(ERROR_CODES.INVALID_YAML);
    expect(store.models.listAll()).toEqual([]);
  });
});

describe('本体 YAML 文档编解码', () => {
  it('encodeOntologyYaml 省略未定义字段并可解码回等价结构', () => {
    const text = encodeOntologyYaml(
      { modelName: '供应链本体', businessDomain: '供应链' },
      [{ elementType: '对象类型', elementKey: 'Supplier', elementName: '供应商', definitionContent: 'x' }],
    );
    const document = decodeOntologyYaml(text);
    expect(document.model.modelCode).toBeUndefined();
    expect(document.model.modelDescription).toBeUndefined();
    expect(document.elementDefinitions[0]).toEqual({
      elementType: '对象类型',
      elementKey: 'Supplier',
      elementName: '供应商',
      definitionContent: 'x',
    });
  });

  it('可选字符串字段类型错误时报中文提示', () => {
    const text = 'model:\n  modelName: "本体"\n  businessDomain: "供应链"\n  businessOwner: 3';
    expect(() => decodeOntologyYaml(text)).toThrowError('YAML 字段「businessOwner」必须是字符串');
  });

  it('空字符串可选字段视为未提供', () => {
    const text = 'model:\n  modelName: "本体"\n  businessDomain: "供应链"\n  modelDescription: ""\nelementDefinitions: []';
    const document = decodeOntologyYaml(text);
    expect(document.model.modelDescription).toBeUndefined();
    expect(document.elementDefinitions).toEqual([]);
  });
});