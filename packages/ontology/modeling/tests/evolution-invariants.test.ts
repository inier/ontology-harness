import { beforeEach, describe, expect, it } from 'vitest';
import { ERROR_CODES, createBaseRecord, isDomainError, type ElementType } from '@ontology-harness/contracts';
import { OntologyApi } from '../src/api/ontology-api.js';
import type { OntologyElementDefinition } from '../src/models/ontology-model.js';
import { createMemoryStore, type MemoryOntologyStore } from '../src/repository/repository.js';
import {
  checkEvo01,
  checkEvo02,
  checkEvo03,
  checkEvolutionInvariants,
} from '../src/rules/evolution-invariants.js';
import { ACTOR, VALID_ELEMENTS, actorAt, createDraft } from './helpers.js';

function element(
  elementType: ElementType,
  elementKey: string,
  extra: Partial<OntologyElementDefinition> = {},
): OntologyElementDefinition {
  return {
    ...createBaseRecord({ actorId: 'tester' }, 'elem'),
    definitionCode: `DEF_${elementKey}`,
    modelCode: 'MDL_1',
    elementType,
    elementKey,
    elementName: elementKey,
    definitionContent: '定义内容',
    enabledStatus: '启用',
    ...extra,
  };
}

function codeOf(work: () => unknown): string {
  try {
    work();
  } catch (error) {
    return isDomainError(error) ? error.code : String(error);
  }
  return 'NO_ERROR';
}

describe('EVO-01 替代引用有效', () => {
  it('同模型同元素类型的既有元素为合法替代目标', () => {
    const elements = [
      element('对象类型', 'Supplier', { evolution: { supersededBy: 'Vendor' } }),
      element('对象类型', 'Vendor'),
    ];
    expect(checkEvo01(elements)).toEqual([]);
  });

  it('指向不存在的元素、跨元素类型或自身时给出中文提示与 EVO-01 溯源', () => {
    const missing = checkEvo01([element('对象类型', 'Supplier', { evolution: { supersededBy: 'Ghost' } })]);
    expect(missing).toHaveLength(1);
    expect(missing[0]?.code).toBe(ERROR_CODES.EVOLUTION_REF_INVALID);
    expect(missing[0]?.message).toBe(
      '替代元素标识必须指向同一模型下同一元素类型的既有元素，且不能指向自身',
    );
    expect(missing[0]?.details).toMatchObject({ ruleRef: 'EVO-01', elementKey: 'Supplier', supersededBy: 'Ghost' });

    const crossType = checkEvo01([
      element('对象类型', 'Supplier', { evolution: { supersededBy: 'vendorLabel' } }),
      element('函数', 'vendorLabel'),
    ]);
    expect(crossType).toHaveLength(1);

    const selfReference = checkEvo01([
      element('对象类型', 'Supplier', { evolution: { supersededBy: 'Supplier' } }),
    ]);
    expect(selfReference).toHaveLength(1);
  });

  it('未标记 supersededBy 的元素不参与校验', () => {
    expect(checkEvo01([element('对象类型', 'Supplier'), element('对象类型', 'Vendor', { evolution: { deprecated: true } })])).toEqual([]);
  });
});

describe('EVO-02 替代关系无环', () => {
  it('单向替代链合法', () => {
    const elements = [
      element('函数', 'labelV1', { evolution: { supersededBy: 'labelV2' } }),
      element('函数', 'labelV2', { evolution: { supersededBy: 'labelV3' } }),
      element('函数', 'labelV3'),
    ];
    expect(checkEvo02(elements)).toEqual([]);
  });

  it('两元素互指与三元素成环均被拒绝，环上标识按行走顺序给出', () => {
    const pair = [
      element('函数', 'labelV1', { evolution: { supersededBy: 'labelV2' } }),
      element('函数', 'labelV2', { evolution: { supersededBy: 'labelV1' } }),
    ];
    const violations = checkEvo02(pair);
    expect(violations.length).toBeGreaterThan(0);
    expect(violations[0]?.code).toBe(ERROR_CODES.EVOLUTION_CYCLE);
    expect(violations[0]?.message).toBe('元素替代关系不得成环');
    expect(violations[0]?.details).toMatchObject({ ruleRef: 'EVO-02', cycle: ['labelV1', 'labelV2', 'labelV1'] });

    const triple = [
      element('函数', 'a', { evolution: { supersededBy: 'b' } }),
      element('函数', 'b', { evolution: { supersededBy: 'c' } }),
      element('函数', 'c', { evolution: { supersededBy: 'a' } }),
    ];
    expect(checkEvo02(triple).length).toBeGreaterThan(0);
  });

  it('自指不重复报环（由 EVO-01 负责），替代目标不存在时停止行走', () => {
    expect(checkEvo02([element('函数', 'a', { evolution: { supersededBy: 'a' } })])).toEqual([]);
    expect(checkEvo02([element('函数', 'a', { evolution: { supersededBy: 'ghost' } })])).toEqual([]);
  });

  it('汇入同一终点的多条链只判定一次，不产生重复违规', () => {
    const elements = [
      element('函数', 'a', { evolution: { supersededBy: 'c' } }),
      element('函数', 'b', { evolution: { supersededBy: 'c' } }),
      element('函数', 'c'),
    ];
    expect(checkEvo02(elements)).toEqual([]);
  });
});

describe('EVO-03 别名合法', () => {
  it('历史别名不冲突时通过', () => {
    const elements = [
      element('对象类型', 'Vendor', { evolution: { aliases: ['Supplier', 'OldVendor'] } }),
      element('对象类型', 'Material'),
    ];
    expect(checkEvo03(elements)).toEqual([]);
  });

  it('别名与自身标识、其他元素标识或其他元素别名冲突时给出中文提示', () => {
    const message = '别名不能与自身元素标识、其他元素标识或其他元素的别名重复';
    const self = checkEvo03([element('对象类型', 'Vendor', { evolution: { aliases: ['Vendor'] } })]);
    expect(self).toHaveLength(1);
    expect(self[0]?.code).toBe(ERROR_CODES.EVOLUTION_ALIAS_INVALID);
    expect(self[0]?.message).toBe(message);
    expect(self[0]?.details).toMatchObject({ ruleRef: 'EVO-03', alias: 'Vendor' });

    const otherKey = checkEvo03([
      element('对象类型', 'Vendor', { evolution: { aliases: ['Material'] } }),
      element('对象类型', 'Material'),
    ]);
    expect(otherKey).toHaveLength(1);

    const sharedAlias = checkEvo03([
      element('对象类型', 'Vendor', { evolution: { aliases: ['OldKey'] } }),
      element('对象类型', 'Trader', { evolution: { aliases: ['OldKey'] } }),
    ]);
    expect(sharedAlias).toHaveLength(1);
    expect(sharedAlias[0]?.details).toMatchObject({ elementKey: 'Trader', alias: 'OldKey' });
  });

  it('无别名的元素集合不产生违规', () => {
    expect(checkEvo03([element('对象类型', 'Vendor'), element('对象类型', 'Material')])).toEqual([]);
  });
});

describe('checkEvolutionInvariants 汇总', () => {
  it('三类违规按 EVO-01/02/03 顺序汇总，干净集合为空', () => {
    const dirty = [
      element('对象类型', 'Vendor', { evolution: { supersededBy: 'Ghost', aliases: ['Vendor'] } }),
    ];
    expect(checkEvolutionInvariants(dirty).map((item) => item.details?.['ruleRef'])).toEqual([
      'EVO-01',
      'EVO-03',
    ]);
    expect(checkEvolutionInvariants([element('对象类型', 'Vendor')])).toEqual([]);
  });
});

describe('OntologyApi.saveEvolution 演化标记维护', () => {
  let store: MemoryOntologyStore;
  let api: OntologyApi;
  let modelCode: string;

  beforeEach(() => {
    store = createMemoryStore();
    api = new OntologyApi(store);
    modelCode = createDraft(api).modelCode;
  });

  it('主路径：标记落库并规范化，模型状态与最近校验结论不变', () => {
    api.validateModel(ACTOR, { modelCode });
    const before = store.models.list()[0];
    const saved = api.saveEvolution(ACTOR, {
      modelCode,
      elementType: '对象类型',
      elementKey: 'Supplier',
      evolution: {
        deprecated: true,
        aliases: ['OldSupplier', ' OldSupplier ', 'Provider'],
        changeSummary: '  供应商类型废弃  ',
        effectiveRelease: 'v2.0',
      },
    });
    expect(saved.evolution).toEqual({
      deprecated: true,
      aliases: ['OldSupplier', 'Provider'],
      changeSummary: '供应商类型废弃',
      effectiveRelease: 'v2.0',
    });
    expect(saved.element.evolution).toEqual(saved.evolution);
    const after = store.models.list()[0];
    expect(after?.currentStatus).toBe(before?.currentStatus);
    expect(after?.latestValidationResult).toBe('通过');
    expect(after?.elementDefinitions.find((item) => item.elementKey === 'Supplier')?.definitionContent).toBe(
      '供应商对象类型',
    );
  });

  it('省略 evolution 保留既有标记，空对象清除全部标记', () => {
    api.saveEvolution(ACTOR, {
      modelCode,
      elementType: '函数',
      elementKey: 'supplierLabel',
      evolution: { aliases: ['oldLabel'], changeSummary: '待重命名' },
    });
    const kept = api.saveEvolution(ACTOR, { modelCode, elementType: '函数', elementKey: 'supplierLabel' });
    expect(kept.evolution).toEqual({ aliases: ['oldLabel'], changeSummary: '待重命名' });

    const cleared = api.saveEvolution(ACTOR, {
      modelCode,
      elementType: '函数',
      elementKey: 'supplierLabel',
      evolution: {},
    });
    expect(cleared.evolution).toBeUndefined();
    expect('evolution' in cleared.element).toBe(false);
    expect(api.saveEvolution(ACTOR, { modelCode, elementType: '函数', elementKey: 'supplierLabel', evolution: { deprecated: false } }).evolution).toBeUndefined();
  });

  it('整表保存元素时省略演化字段不抹掉既有标记', () => {
    api.saveEvolution(ACTOR, {
      modelCode,
      elementType: '属性类型',
      elementKey: 'supplierName',
      evolution: { aliases: ['vendorName'] },
    });
    api.saveElements(ACTOR, { modelCode, elementDefinitions: VALID_ELEMENTS });
    const stored = store.models
      .list()[0]
      ?.elementDefinitions.find((item) => item.elementKey === 'supplierName');
    expect(stored?.evolution).toEqual({ aliases: ['vendorName'] });
  });

  it('整表保存新增元素时可直接携带演化标记', () => {
    api.saveElements(ACTOR, {
      modelCode,
      elementDefinitions: [
        ...VALID_ELEMENTS,
        {
          elementType: '属性类型',
          elementKey: 'materialSpec',
          elementName: '物料规格',
          parentDefKey: 'Material',
          definitionContent: '物料规格属性',
          evolution: { aliases: ['spec'], changeSummary: '新增规格属性' },
        },
      ],
    });
    const stored = store.models
      .list()[0]
      ?.elementDefinitions.find((item) => item.elementKey === 'materialSpec');
    expect(stored?.evolution).toEqual({ aliases: ['spec'], changeSummary: '新增规格属性' });
  });

  it('整表保存给空演化对象时清除既有标记', () => {
    api.saveEvolution(ACTOR, {
      modelCode,
      elementType: '属性类型',
      elementKey: 'supplierName',
      evolution: { aliases: ['vendorName'] },
    });
    api.saveElements(ACTOR, {
      modelCode,
      elementDefinitions: VALID_ELEMENTS.map((item) =>
        item.elementKey === 'supplierName' ? { ...item, evolution: {} } : item,
      ),
    });
    const stored = store.models
      .list()[0]
      ?.elementDefinitions.find((item) => item.elementKey === 'supplierName');
    expect(stored?.evolution).toBeUndefined();
    expect(Object.hasOwn(stored ?? {}, 'evolution')).toBe(false);
  });

  it('EVO-01/02/03 违规时整体不写入，错误码与中文提示透传', () => {
    api.saveEvolution(ACTOR, {
      modelCode,
      elementType: '对象类型',
      elementKey: 'Material',
      evolution: { aliases: ['LegacyMaterial'] },
    });
    const snapshot = JSON.stringify(store.models.list());

    expect(
      codeOf(() =>
        api.saveEvolution(ACTOR, {
          modelCode,
          elementType: '对象类型',
          elementKey: 'Supplier',
          evolution: { supersededBy: 'Supplier' },
        }),
      ),
    ).toBe(ERROR_CODES.EVOLUTION_REF_INVALID);
    expect(
      codeOf(() =>
        api.saveEvolution(ACTOR, {
          modelCode,
          elementType: '对象类型',
          elementKey: 'Supplier',
          evolution: { aliases: ['LegacyMaterial'] },
        }),
      ),
    ).toBe(ERROR_CODES.EVOLUTION_ALIAS_INVALID);
    expect(JSON.stringify(store.models.list())).toBe(snapshot);

    api.saveEvolution(ACTOR, {
      modelCode,
      elementType: '对象类型',
      elementKey: 'Supplier',
      evolution: { supersededBy: 'Material' },
    });
    expect(
      codeOf(() =>
        api.saveEvolution(ACTOR, {
          modelCode,
          elementType: '对象类型',
          elementKey: 'Material',
          evolution: { supersededBy: 'Supplier' },
        }),
      ),
    ).toBe(ERROR_CODES.EVOLUTION_CYCLE);
  });

  it('已归档模型只读，元素不存在与非法入参按既有码位拒绝', () => {
    api.validateModel(ACTOR, { modelCode });
    api.publishModel(ACTOR, { modelCode, releaseVersionNo: 'v1.0' });
    api.archiveModel(ACTOR, { modelCode });
    expect(
      codeOf(() =>
        api.saveEvolution(ACTOR, {
          modelCode,
          elementType: '对象类型',
          elementKey: 'Supplier',
          evolution: { deprecated: true },
        }),
      ),
    ).toBe(ERROR_CODES.PRECONDITION_FAILED);
    expect(() =>
      api.saveEvolution(ACTOR, { modelCode, elementType: '对象类型', elementKey: 'Supplier' }),
    ).toThrowError('本体模型已归档，不可编辑、不可校验、不可发布');

    const draft = createDraft(api, '物料清单').modelCode;
    expect(
      codeOf(() => api.saveEvolution(ACTOR, { modelCode: draft, elementType: '对象类型', elementKey: 'Ghost' })),
    ).toBe(ERROR_CODES.NOT_FOUND);
    expect(
      codeOf(() => api.saveEvolution(ACTOR, { modelCode: draft, elementType: '对象类型', elementKey: '   ' })),
    ).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
    expect(
      codeOf(() =>
        api.saveEvolution(ACTOR, {
          modelCode: draft,
          elementType: '不存在的类型' as ElementType,
          elementKey: 'Supplier',
        }),
      ),
    ).toBe(ERROR_CODES.INVALID_QUERY_PARAM);
    expect(codeOf(() => api.saveEvolution(ACTOR, { modelCode: 'MDL_GHOST', elementType: '对象类型', elementKey: 'Supplier' }))).toBe(
      ERROR_CODES.NOT_FOUND,
    );
  });

  it('无 FUNC-01 权限的主体被拒绝，且不改动仓储', () => {
    const snapshot = JSON.stringify(store.models.list());
    const other = actorAt('2026-01-02T00:00:00.000Z', ['ROLE-02']);
    expect(
      codeOf(() =>
        api.saveEvolution(other, {
          modelCode,
          elementType: '对象类型',
          elementKey: 'Supplier',
          evolution: { deprecated: true },
        }),
      ),
    ).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(JSON.stringify(store.models.list())).toBe(snapshot);
  });
});
