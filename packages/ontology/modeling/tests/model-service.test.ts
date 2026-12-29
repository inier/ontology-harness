import { beforeEach, describe, expect, it } from 'vitest';
import { ERROR_CODES, createBaseRecord, isDomainError } from '@ontology-harness/contracts';
import { OntologyApi } from '../src/api/ontology-api.js';
import { createMemoryStore, type MemoryOntologyStore } from '../src/repository/repository.js';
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

describe('FUNC-01 新建本体模型', () => {
  it('默认草稿 + 未校验，编码本地生成，默认字段齐全', () => {
    const model = api.createModel(ACTOR, { modelName: '供应链本体', businessDomain: '供应链' });
    expect(model.currentStatus).toBe('草稿');
    expect(model.latestValidationResult).toBe('未校验');
    expect(model.modelCode.startsWith('MDL_')).toBe(true);
    expect(model.currentVersionNo).toBeUndefined();
    expect(model.createdBy).toBe('tester');
    expect(model.createdAt).toBe('2026-01-01T00:00:00.000Z');
    expect(model.flag).toBe(0);
    expect(model.elementDefinitions).toEqual([]);
  });

  it('必填字段缺失给出中文提示', () => {
    expect(() => api.createModel(ACTOR, { modelName: '  ', businessDomain: '供应链' })).toThrowError('模型名称不能为空');
    expect(() => api.createModel(ACTOR, { modelName: '供应链本体', businessDomain: '' })).toThrowError('业务域不能为空');
  });

  it('REF-01 名称长度边界在入口生效', () => {
    expect(() => api.createModel(ACTOR, { modelName: 'a', businessDomain: '供应链' })).toThrowError(
      '模型名称长度必须为 2～50 个字符',
    );
    expect(api.createModel(ACTOR, { modelName: 'ab', businessDomain: '供应链' }).modelName).toBe('ab');
    expect(api.createModel(ACTOR, { modelName: 'x'.repeat(50), businessDomain: '供应链' }).modelName).toHaveLength(50);
    expect(() => api.createModel(ACTOR, { modelName: 'x'.repeat(51), businessDomain: '供应链' })).toThrowError(
      '模型名称长度必须为 2～50 个字符',
    );
  });

  it('模型名称唯一', () => {
    createDraft(api);
    expect(() => api.createModel(ACTOR, { modelName: '供应链本体', businessDomain: '供应链' })).toThrowError(
      '本体模型名称不可重复',
    );
    expect(codeOf(() => api.createModel(ACTOR, { modelName: '供应链本体', businessDomain: '供应链' }))).toBe(
      ERROR_CODES.DUPLICATE_CODE,
    );
  });

  it('新建时携带元素定义并执行不变式，失败整体回滚', () => {
    const model = createDraft(api);
    expect(model.elementDefinitions).toHaveLength(8);
    expect(model.elementDefinitions.every((element) => element.definitionCode.startsWith('DEF_'))).toBe(true);

    expect(
      codeOf(() =>
        api.createModel(ACTOR, {
          modelName: '非法本体',
          businessDomain: '供应链',
          elementDefinitions: [
            { elementType: '对象类型', elementKey: 'A', elementName: 'A', definitionContent: 'a' },
            { elementType: '对象类型', elementKey: 'A', elementName: 'A2', definitionContent: 'a' },
          ],
        }),
      ),
    ).toBe(ERROR_CODES.INV_01);
    expect(store.models.list().map((item) => item.modelName)).toEqual(['供应链本体']);
  });

  it('元素必填字段缺失给出中文提示', () => {
    expect(
      codeOf(() =>
        api.createModel(ACTOR, {
          modelName: '元素缺字段',
          businessDomain: '供应链',
          elementDefinitions: [{ elementType: '对象类型', elementKey: '', elementName: 'A', definitionContent: 'a' }],
        }),
      ),
    ).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
    expect(() =>
      api.createModel(ACTOR, {
        modelName: '元素缺名称',
        businessDomain: '供应链',
        elementDefinitions: [{ elementType: '对象类型', elementKey: 'A', elementName: '', definitionContent: 'a' }],
      }),
    ).toThrowError('元素名称不能为空');
    expect(() =>
      api.createModel(ACTOR, {
        modelName: '元素缺内容',
        businessDomain: '供应链',
        elementDefinitions: [{ elementType: '对象类型', elementKey: 'A', elementName: 'A', definitionContent: '' }],
      }),
    ).toThrowError('定义内容不能为空');
  });
});

describe('FUNC-01 维护模型属性', () => {
  it('修改属性不改变状态与最近校验结论', () => {
    const model = createValidated(api);
    const updated = api.updateModel(ACTOR, {
      modelCode: model.modelCode,
      modelName: '供应链本体V2',
      modelDescription: '新说明',
      businessOwner: '张三',
    });
    expect(updated.currentStatus).toBe('草稿');
    expect(updated.latestValidationResult).toBe('通过');
    expect(updated.modelName).toBe('供应链本体V2');
    expect(updated.businessOwner).toBe('张三');
    expect(updated.updatedBy).toBe('tester');
  });

  it('保持自身名称不算重复，业务域不可清空', () => {
    const model = createDraft(api);
    expect(api.updateModel(ACTOR, { modelCode: model.modelCode, modelName: '供应链本体' }).modelName).toBe('供应链本体');
    createDraft(api, '另一个本体');
    expect(() => api.updateModel(ACTOR, { modelCode: model.modelCode, modelName: '另一个本体' })).toThrowError(
      '本体模型名称不可重复',
    );
    expect(() => api.updateModel(ACTOR, { modelCode: model.modelCode, businessDomain: ' ' })).toThrowError(
      '业务域不能为空',
    );
    expect(() => api.updateModel(ACTOR, { modelCode: model.modelCode, modelName: 'a' })).toThrowError(
      '模型名称长度必须为 2～50 个字符',
    );
  });

  it('已归档模型禁止维护，未知模型报 NOT_FOUND', () => {
    const model = createDraft(api);
    api.archiveModel(ACTOR, { modelCode: model.modelCode });
    expect(() => api.updateModel(ACTOR, { modelCode: model.modelCode, modelName: '新名称' })).toThrowError(
      '本体模型已归档，不可编辑、不可校验、不可发布',
    );
    expect(codeOf(() => api.updateModel(ACTOR, { modelCode: 'MDL_不存在' }))).toBe(ERROR_CODES.NOT_FOUND);
  });
});

describe('FUNC-01 维护元素定义', () => {
  it('merge 模式按标识增量维护，按定义编码亦可命中', () => {
    const model = createDraft(api);
    const supplier = model.elementDefinitions.find((element) => element.elementKey === 'Supplier')!;
    const merged = api.saveElements(ACTOR, {
      modelCode: model.modelCode,
      elementDefinitions: [
        { definitionCode: supplier.definitionCode, elementType: '对象类型', elementKey: 'Supplier', elementName: '供应商改名', definitionContent: '新定义' },
        { elementType: '属性类型', elementKey: 'supplierLevel', elementName: '供应商等级', parentDefKey: 'Supplier', definitionContent: '等级属性' },
      ],
    });
    expect(merged.elementDefinitions).toHaveLength(9);
    const renamed = merged.elementDefinitions.find((element) => element.definitionCode === supplier.definitionCode)!;
    expect(renamed.elementName).toBe('供应商改名');
    expect(renamed.createdAt).toBe(supplier.createdAt);
  });

  it('merge 模式按 elementType+elementKey 命中既有条目', () => {
    const model = createDraft(api);
    const merged = api.saveElements(ACTOR, {
      modelCode: model.modelCode,
      elementDefinitions: [
        { elementType: '对象类型', elementKey: 'Supplier', elementName: '供应商别名', definitionContent: '别名定义', enabledStatus: '停用' },
      ],
    });
    expect(merged.elementDefinitions).toHaveLength(8);
    const supplier = merged.elementDefinitions.find((element) => element.elementKey === 'Supplier')!;
    expect(supplier.elementName).toBe('供应商别名');
    expect(supplier.enabledStatus).toBe('停用');
  });

  it('replace 模式逻辑删除未覆盖的既有定义', () => {
    const model = createDraft(api);
    const replaced = api.saveElements(ACTOR, {
      modelCode: model.modelCode,
      mode: 'replace',
      elementDefinitions: [
        { elementType: '对象类型', elementKey: 'Supplier', elementName: '供应商', definitionContent: '保留' },
      ],
    });
    expect(replaced.elementDefinitions.filter((element) => element.flag === 0)).toHaveLength(1);
    expect(replaced.elementDefinitions.filter((element) => element.flag === 1)).toHaveLength(7);
  });

  it('不变式失败时整体回滚，元素数量不变', () => {
    const model = createDraft(api);
    expect(
      codeOf(() =>
        api.saveElements(ACTOR, {
          modelCode: model.modelCode,
          elementDefinitions: [
            { elementType: '链接类型', elementKey: 'badLink', elementName: '非法链接', relatedDefKey: 'Supplier->Ghost', definitionContent: 'x' },
          ],
        }),
      ),
    ).toBe(ERROR_CODES.INV_16);
    expect(store.models.list()[0]?.elementDefinitions).toHaveLength(8);
  });

  it('已归档模型禁止维护元素', () => {
    const model = createDraft(api);
    api.archiveModel(ACTOR, { modelCode: model.modelCode });
    expect(() =>
      api.saveElements(ACTOR, { modelCode: model.modelCode, elementDefinitions: [] }),
    ).toThrowError('本体模型已归档，不可编辑、不可校验、不可发布');
  });

  it('yaml FUNC-01 未规定编辑后重置校验结论，保持原值（残留风险已登记）', () => {
    const model = createValidated(api);
    const edited = api.saveElements(ACTOR, {
      modelCode: model.modelCode,
      elementDefinitions: [
        { elementType: '对象类型', elementKey: 'Extra', elementName: '额外对象', definitionContent: 'x' },
      ],
    });
    expect(edited.latestValidationResult).toBe('通过');
  });
});

describe('FUNC-28 删除草稿模型', () => {
  it('从未发布的草稿逻辑删除模型、元素与校验记录', () => {
    const model = createValidated(api);
    const result = api.deleteDraft(ACTOR, { modelCode: model.modelCode });
    expect(result).toEqual({ modelCode: model.modelCode, deletedElementCount: 8, deletedValidationCount: 1 });
    expect(store.models.list()).toEqual([]);
    const deleted = store.models.listAll()[0]!;
    expect(deleted.flag).toBe(1);
    expect(deleted.elementDefinitions.every((element) => element.flag === 1)).toBe(true);
    expect(store.validations.list()).toEqual([]);
    expect(store.validations.listAll()[0]?.flag).toBe(1);
    expect(api.queryAssetList(ACTOR, {}).rows).toEqual([]);
  });

  it('已发布或已归档模型拒绝删除', () => {
    const published = createPublished(api);
    expect(() => api.deleteDraft(ACTOR, { modelCode: published.model.modelCode })).toThrowError(
      '仅草稿状态的本体模型允许删除',
    );
    api.archiveModel(ACTOR, { modelCode: published.model.modelCode });
    expect(() => api.deleteDraft(ACTOR, { modelCode: published.model.modelCode })).toThrowError(
      '仅草稿状态的本体模型允许删除',
    );
  });

  it('草稿但已存在发布版本时拒绝删除', () => {
    const model = createDraft(api);
    store.releases.insert({
      ...createBaseRecord({ actorId: 'tester' }, 'release'),
      releaseCode: 'REL_MANUAL',
      modelCode: model.modelCode,
      releaseVersionNo: 'v0.9',
      versionSnapshot: '{}',
      releaseTime: '2026-01-01T00:00:00.000Z',
      releaseStatus: '已停用',
    });
    expect(() => api.deleteDraft(ACTOR, { modelCode: model.modelCode })).toThrowError(
      '存在发布版本的本体模型不得删除，只能归档',
    );
    expect(store.models.list()).toHaveLength(1);
  });

  it('未知模型报 NOT_FOUND', () => {
    expect(codeOf(() => api.deleteDraft(ACTOR, { modelCode: 'MDL_不存在' }))).toBe(ERROR_CODES.NOT_FOUND);
  });
});