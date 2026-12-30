import { beforeEach, describe, expect, it } from 'vitest';
import { ERROR_CODES, createBaseRecord, isDomainError } from '@ontology-harness/contracts';
import { OntologyApi } from '../src/api/ontology-api.js';
import type { ElementInput } from '../src/dtos/index.js';
import { createMemoryStore, type MemoryOntologyStore } from '../src/repository/repository.js';
import { deserializeValidationReport } from '../src/models/ontology-validation.js';
import { ValidationService, VALIDATION_CHECK_ITEMS } from '../src/services/validation-service.js';
import { ACTOR, VALID_ELEMENTS, createDraft } from './helpers.js';

let store: MemoryOntologyStore;
let api: OntologyApi;

beforeEach(() => {
  store = createMemoryStore();
  api = new OntologyApi(store);
});

/** 直接注入元素以覆盖校验期才能发现的结构性问题（保存期不变式已拦截的路径无法构造） */
function injectElements(modelCode: string, inputs: ElementInput[]): void {
  const model = store.models.list().find((item) => item.modelCode === modelCode)!;
  const injected = inputs.map((input, index) => ({
    ...createBaseRecord({ actorId: 'tester' }, 'elem'),
    definitionCode: `DEF_INJ_${index}`,
    modelCode,
    enabledStatus: '启用' as const,
    ...input,
  }));
  store.models.update({ ...model, elementDefinitions: [...model.elementDefinitions, ...injected] });
}

function failingItems(modelCode: string): string[] {
  const result = api.validateModel(ACTOR, { modelCode });
  return result.checkItems.filter((item) => !item.passed).map((item) => item.checkItem);
}

describe('FUNC-02 校验通过路径 + B-03 记录', () => {
  it('六项全部通过并回填模型最近校验结论', () => {
    const model = createDraft(api);
    const result = api.validateModel(ACTOR, { modelCode: model.modelCode });
    expect(result.totalCheckItems).toBe(6);
    expect(result.passedCheckItems).toBe(6);
    expect(result.validationConclusion).toBe('通过');
    expect(result.checkItems.map((item) => item.checkItem)).toEqual([...VALIDATION_CHECK_ITEMS]);
    expect(store.models.list()[0]?.latestValidationResult).toBe('通过');

    const record = store.validations.list()[0]!;
    expect(record.validationCode.startsWith('VAL_')).toBe(true);
    expect(record.validationTime).toBe('2026-01-01T00:00:00.000Z');
    expect(record.totalCheckItems).toBe(6);
    expect(record.passedCheckItems).toBe(6);
    expect(record.validationConclusion).toBe('通过');
    expect(deserializeValidationReport(record.validationReport)).toHaveLength(6);
  });

  it('校验记录只增不改，重复校验追加新记录', () => {
    const model = createDraft(api);
    const first = api.validateModel(ACTOR, { modelCode: model.modelCode });
    const firstRecord = store.validations.list()[0]!;
    const second = api.validateModel(ACTOR, { modelCode: model.modelCode });
    expect(second.validationCode).not.toBe(first.validationCode);
    expect(store.validations.list()).toHaveLength(2);
    expect(store.validations.list()[0]).toEqual(firstRecord);
  });

  it('已归档模型禁止校验', () => {
    const model = createDraft(api);
    api.archiveModel(ACTOR, { modelCode: model.modelCode });
    expect(() => api.validateModel(ACTOR, { modelCode: model.modelCode })).toThrowError(
      '本体模型已归档，不可编辑、不可校验、不可发布',
    );
  });
});

describe('FUNC-02 各校验项的失败分支', () => {
  it('元素结构完整性：无元素定义违反 ONE_OR_MORE 基数', () => {
    const model = api.createModel(ACTOR, { modelName: '空模型', businessDomain: '供应链' });
    const result = api.validateModel(ACTOR, { modelCode: model.modelCode });
    expect(result.validationConclusion).toBe('不通过');
    expect(result.passedCheckItems).toBe(5);
    const structure = result.checkItems.find((item) => item.checkItem === '元素结构完整性')!;
    expect(structure.violations).toContain('本体模型至少需要一个本体元素定义');
    expect(store.models.list()[0]?.latestValidationResult).toBe('不通过');
  });

  it('元素结构完整性：枚举越界与空字段被逐项列出', () => {
    const model = createDraft(api);
    injectElements(model.modelCode, [
      { elementType: '对象类型', elementKey: ' ', elementName: '', definitionContent: '', enabledStatus: '启用' },
      // QA-S-01：保存期入口会拦截越界枚举，只能经 injectElements 直写仓储触达校验期守卫分支
      { elementType: '实体' as never, elementKey: 'BadEnum', elementName: '越界元素', definitionContent: 'x', enabledStatus: '开启' as never },
    ]);
    const result = api.validateModel(ACTOR, { modelCode: model.modelCode });
    const structure = result.checkItems.find((item) => item.checkItem === '元素结构完整性')!;
    expect(structure.passed).toBe(false);
    expect(structure.violations).toContain('元素标识不能为空');
    expect(structure.violations).toContain('元素「BadEnum」的元素类型不在模型枚举范围内');
    expect(structure.violations).toContain('元素「BadEnum」的启用状态不在模型枚举范围内');
  });

  it('INV-01：同类型重复标识在校验期被识别', () => {
    const model = createDraft(api);
    injectElements(model.modelCode, [
      { elementType: '对象类型', elementKey: 'Supplier', elementName: '重复供应商', definitionContent: 'x' },
    ]);
    expect(failingItems(model.modelCode)).toContain('元素标识唯一性（INV-01）');
  });

  it('INV-16：链接端点缺失在校验期被识别', () => {
    const model = createDraft(api);
    injectElements(model.modelCode, [
      { elementType: '链接类型', elementKey: 'danglingLink', elementName: '悬空链接', relatedDefKey: 'Supplier->Ghost', definitionContent: 'x' },
    ]);
    expect(failingItems(model.modelCode)).toContain('链接类型端点有效性（INV-16）');
  });

  it('INV-17：引用定义悬空在校验期被识别', () => {
    const model = createDraft(api);
    injectElements(model.modelCode, [
      { elementType: '属性类型', elementKey: 'danglingProp', elementName: '悬空属性', parentDefKey: 'Ghost', definitionContent: 'x' },
    ]);
    expect(failingItems(model.modelCode)).toContain('引用定义有效性（INV-17）');
  });

  it('接口实现一致性：声明属性不属于宿主对象类型', () => {
    const model = api.createModel(ACTOR, {
      modelName: '接口不一致',
      businessDomain: '供应链',
      elementDefinitions: VALID_ELEMENTS.map((element) =>
        element.elementKey === 'ISupplier' ? { ...element, relatedDefKey: 'materialCode' } : element,
      ),
    });
    const result = api.validateModel(ACTOR, { modelCode: model.modelCode });
    const item = result.checkItems.find((entry) => entry.checkItem === '接口实现一致性')!;
    expect(item.passed).toBe(false);
    expect(item.violations[0]).toContain('不属于对象类型「Supplier」');
  });

  it('接口实现一致性：接口未挂载在对象类型上', () => {
    const model = createDraft(api);
    injectElements(model.modelCode, [
      { elementType: '接口', elementKey: 'IProp', elementName: '挂错接口', parentDefKey: 'supplierName', definitionContent: 'x' },
    ]);
    const result = api.validateModel(ACTOR, { modelCode: model.modelCode });
    const item = result.checkItems.find((entry) => entry.checkItem === '接口实现一致性')!;
    expect(item.violations).toContain('接口「IProp」必须挂载在同一模型的对象类型上');
  });

  it('操作类型写回目标不属于宿主对象类型', () => {
    const model = api.createModel(ACTOR, {
      modelName: '写回越界',
      businessDomain: '供应链',
      elementDefinitions: VALID_ELEMENTS.map((element) =>
        element.elementKey === 'renameSupplier' ? { ...element, relatedDefKey: 'materialCode' } : element,
      ),
    });
    const result = api.validateModel(ACTOR, { modelCode: model.modelCode });
    const item = result.checkItems.find((entry) => entry.checkItem === '操作类型写回目标与函数引用有效')!;
    expect(item.violations[0]).toContain('写回目标属性「materialCode」');
  });

  it('操作类型未挂载对象类型 / 函数引用不存在', () => {
    const model = createDraft(api);
    injectElements(model.modelCode, [
      { elementType: '操作类型', elementKey: 'badAction', elementName: '挂错操作', parentDefKey: 'supplierName', definitionContent: 'x' },
      { elementType: '函数', elementKey: 'badFn', elementName: '悬空函数', relatedDefKey: 'Ghost', definitionContent: 'x' },
    ]);
    const result = api.validateModel(ACTOR, { modelCode: model.modelCode });
    const item = result.checkItems.find((entry) => entry.checkItem === '操作类型写回目标与函数引用有效')!;
    expect(item.violations).toContain('操作类型「badAction」必须挂载在同一模型的对象类型上');
    expect(item.violations).toContain('函数「badFn」引用的定义「Ghost」不存在于同一模型');
  });

  it('多项失败时通过项数与结论一致', () => {
    const model = createDraft(api);
    injectElements(model.modelCode, [
      { elementType: '对象类型', elementKey: 'Supplier', elementName: '重复', definitionContent: 'x' },
      { elementType: '函数', elementKey: 'badFn2', elementName: '悬空函数', relatedDefKey: 'Ghost', definitionContent: 'x' },
    ]);
    const result = api.validateModel(ACTOR, { modelCode: model.modelCode });
    expect(result.validationConclusion).toBe('不通过');
    expect(result.passedCheckItems).toBe(4);
    expect(result.totalCheckItems).toBe(6);
  });
});

describe('B-03 校验记录不变式守卫', () => {
  it('REF-02/REF-03/INV-02/INV-03 在写入前拦截', () => {
    const service = new ValidationService(store);
    const base = { modelCode: 'MDL_X', checkItems: [] };
    const cases: [number, number, '通过' | '不通过', string][] = [
      [-1, 0, '不通过', ERROR_CODES.REF_02],
      [6, -1, '不通过', ERROR_CODES.REF_03],
      [6, 7, '不通过', ERROR_CODES.INV_02],
      [6, 5, '通过', ERROR_CODES.INV_03],
    ];
    for (const [total, passed, conclusion, expectedCode] of cases) {
      let code = 'NO_ERROR';
      try {
        service.recordValidation(ACTOR, { ...base, totalCheckItems: total, passedCheckItems: passed, validationConclusion: conclusion });
      } catch (error) {
        code = isDomainError(error) ? error.code : String(error);
      }
      expect(code).toBe(expectedCode);
    }
    expect(store.validations.listAll()).toEqual([]);
  });

  it('合法计数写入成功', () => {
    const record = new ValidationService(store).recordValidation(ACTOR, {
      modelCode: 'MDL_X',
      totalCheckItems: 6,
      passedCheckItems: 5,
      validationConclusion: '不通过',
      checkItems: [{ checkItem: '元素结构完整性', passed: false, violations: ['x'] }],
    });
    expect(record.validationConclusion).toBe('不通过');
    expect(store.validations.list()).toHaveLength(1);
  });
});