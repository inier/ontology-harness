import { describe, expect, it } from 'vitest';
import { ERROR_CODES, createBaseRecord, type ElementType } from '@ontology-harness/contracts';
import type { OntologyElementDefinition } from '../src/models/ontology-model.js';
import type { OntologyReleaseRecord } from '../src/models/ontology-release.js';
import type { SemanticEntryRecord } from '../src/models/semantic-entry.js';
import {
  checkInv01,
  checkInv02,
  checkInv03,
  checkInv04,
  checkInv05,
  checkInv06,
  checkInv16,
  checkInv17,
  checkOntologyInvariants,
  checkRef01,
  checkRef02,
  checkRef03,
  checkValidationInvariants,
  evaluateR06,
  messagesOf,
  throwIfViolations,
  violationsToError,
} from '../src/rules/index.js';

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

function release(modelCode: string, releaseVersionNo: string): OntologyReleaseRecord {
  return {
    ...createBaseRecord({ actorId: 'tester' }, 'release'),
    releaseCode: `REL_${modelCode}_${releaseVersionNo}`,
    modelCode,
    releaseVersionNo,
    versionSnapshot: '{}',
    releaseTime: '2026-01-01T00:00:00.000Z',
    releaseStatus: '可用',
  };
}

function entry(releaseCode: string, semanticKey: string, modelCode = 'MDL_1'): SemanticEntryRecord {
  return {
    ...createBaseRecord({ actorId: 'tester' }, 'entry'),
    entryCode: `ENT_${releaseCode}_${semanticKey}`,
    releaseCode,
    modelCode,
    elementType: '对象类型',
    semanticName: semanticKey,
    semanticKey,
    entryStatus: '有效',
  };
}

describe('REF-01 模型名称长度', () => {
  it.each([
    ['a', 1, false],
    ['ab', 2, true],
    ['x'.repeat(50), 50, true],
    ['x'.repeat(51), 51, false],
  ])('长度 %s 的判定为 %s', (name, length, allowed) => {
    const violations = checkRef01(name as string);
    expect(violations.length === 0).toBe(allowed);
    if (!allowed) {
      expect(violations[0]?.message).toBe('模型名称长度必须为 2～50 个字符');
      expect(violations[0]?.code).toBe(ERROR_CODES.REF_01);
      expect(violations[0]?.details).toMatchObject({ ruleRef: 'REF-01', length });
    }
  });

  it('按码点计数，代理对不被拆成两个字符', () => {
    expect(checkRef01('👍👍')).toEqual([]);
    expect(checkRef01('👍')).toHaveLength(1);
  });
});

describe('REF-02 / REF-03 非负校验', () => {
  it('负数被拒绝并给出模型提示', () => {
    expect(checkRef02(0)).toEqual([]);
    expect(checkRef02(-1)[0]?.message).toBe('校验项总数不能为负数');
    expect(checkRef03(0)).toEqual([]);
    expect(checkRef03(-2)[0]?.message).toBe('通过项数不能为负数');
  });
});

describe('INV-01 元素标识唯一', () => {
  it('同类型重复标识被拒绝', () => {
    const violations = checkInv01([element('对象类型', 'Supplier'), element('对象类型', 'Supplier')]);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.message).toBe('同一本体模型下同一元素类型的元素标识不可重复');
  });

  it('跨类型同标识允许', () => {
    expect(checkInv01([element('对象类型', 'Supplier'), element('属性类型', 'Supplier')])).toEqual([]);
  });
});

describe('INV-16 链接端点有效性', () => {
  const objects = [element('对象类型', 'Supplier'), element('对象类型', 'Material')];

  it('两端对象类型存在时通过', () => {
    expect(checkInv16([...objects, element('链接类型', 'supplies', { relatedDefKey: 'Supplier->Material' })])).toEqual([]);
  });

  it.each([
    ['缺少 relatedDefKey', undefined],
    ['只有单端', 'Supplier'],
    ['目标对象不存在', 'Supplier->Ghost'],
    ['端点为空', '->Material'],
  ])('%s 时拒绝', (_label, relatedDefKey) => {
    const violations = checkInv16([...objects, element('链接类型', 'supplies', { relatedDefKey })]);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.message).toBe('链接类型的源/目标对象类型标识必须存在于同一模型的对象类型定义中');
    expect(violations[0]?.code).toBe(ERROR_CODES.INV_16);
  });
});

describe('INV-17 引用定义有效性', () => {
  it('parentDefKey 悬空被拒绝', () => {
    const violations = checkInv17([element('属性类型', 'name', { parentDefKey: 'Ghost' })]);
    expect(violations[0]?.message).toBe('属性/操作/函数/接口引用定义必须存在于同一模型定义中');
  });

  it('parentDefKey 为空或对象类型自身跳过校验', () => {
    expect(checkInv17([element('属性类型', 'name')])).toEqual([]);
    expect(checkInv17([element('对象类型', 'Supplier', { parentDefKey: 'Ghost' })])).toEqual([]);
  });

  it('parentDefKey 指向同模型任意定义即通过', () => {
    expect(checkInv17([element('对象类型', 'Supplier'), element('属性类型', 'name', { parentDefKey: 'Supplier' })])).toEqual([]);
  });

  it('checkOntologyInvariants 汇总三条不变式', () => {
    const violations = checkOntologyInvariants([
      element('对象类型', 'Supplier'),
      element('对象类型', 'Supplier'),
      element('链接类型', 'bad', { relatedDefKey: 'Ghost->Ghost' }),
      element('属性类型', 'dangling', { parentDefKey: 'Ghost' }),
    ]);
    expect(violations.map((violation) => violation.details.ruleRef)).toEqual(['INV-01', 'INV-16', 'INV-17']);
  });
});

describe('INV-02 / INV-03 校验记录一致性', () => {
  const base = { modelCode: 'MDL_1', totalCheckItems: 6, passedCheckItems: 6, validationConclusion: '通过' as const };

  it('通过项数大于总数被拒绝', () => {
    expect(checkInv02({ ...base, passedCheckItems: 7 })[0]?.message).toBe('通过项数不得大于校验项总数');
    expect(checkInv02(base)).toEqual([]);
  });

  it('结论为通过但项数不等被拒绝', () => {
    expect(checkInv03({ ...base, passedCheckItems: 5 })[0]?.message).toBe('校验结论为通过时通过项数必须等于校验项总数');
    expect(checkInv03({ ...base, passedCheckItems: 5, validationConclusion: '不通过' })).toEqual([]);
    expect(checkInv03(base)).toEqual([]);
  });

  it('checkValidationInvariants 汇总两条不变式', () => {
    expect(checkValidationInvariants({ ...base, passedCheckItems: 7 })).toHaveLength(2);
  });
});

describe('INV-04 发布版本号唯一', () => {
  it('同模型同版本号被拒绝，跨模型同版本号允许', () => {
    const existing = [release('MDL_1', 'v1.0')];
    expect(checkInv04('MDL_1', 'v1.0', existing)[0]?.message).toBe('同一本体模型下发布版本号不可重复');
    expect(checkInv04('MDL_2', 'v1.0', existing)).toEqual([]);
    expect(checkInv04('MDL_1', 'v1.1', existing)).toEqual([]);
  });
});

describe('INV-05 / INV-06 语义条目约束', () => {
  it('条目模型与版本模型不一致被拒绝', () => {
    const violations = checkInv05(entry('REL_1', 'Supplier', 'MDL_2'), release('MDL_1', 'v1.0'));
    expect(violations[0]?.message).toBe('所属本体模型必须等于所属发布版本的本体模型');
    expect(checkInv05(entry('REL_1', 'Supplier'), release('MDL_1', 'v1.0'))).toEqual([]);
  });

  it('同版本内语义标识重复被拒绝，跨版本允许', () => {
    expect(checkInv06([entry('REL_1', 'Supplier'), entry('REL_1', 'Supplier')])[0]?.message).toBe('同一发布版本内语义标识不可重复');
    expect(checkInv06([entry('REL_1', 'Supplier'), entry('REL_2', 'Supplier')])).toEqual([]);
  });
});

describe('R-06 发布准入', () => {
  it('草稿或已发布且最近校验通过时放行', () => {
    expect(evaluateR06({ modelCode: 'MDL_1', currentStatus: '草稿', latestValidationResult: '通过' }).passed).toBe(true);
    expect(evaluateR06({ modelCode: 'MDL_1', currentStatus: '已发布', latestValidationResult: '通过' }).violations).toEqual([]);
  });

  it.each([
    ['草稿', '未校验'],
    ['草稿', '不通过'],
    ['已归档', '通过'],
  ] as const)('状态=%s 结论=%s 时阻止', (currentStatus, latestValidationResult) => {
    const result = evaluateR06({ modelCode: 'MDL_1', currentStatus, latestValidationResult });
    expect(result.passed).toBe(false);
    expect(result.violations[0]?.code).toBe(ERROR_CODES.R06);
    expect(result.violations[0]?.message).toBe(
      '本体发布准入校验不通过：本体模型状态必须为草稿或已发布，且最近一次校验结论必须为通过',
    );
    expect(result.violations[0]?.details.ruleRef).toBe('R-06');
  });

  it('已归档且未校验时列出两项失败原因', () => {
    const result = evaluateR06({ modelCode: 'MDL_1', currentStatus: '已归档', latestValidationResult: '未校验' });
    expect(result.violations[0]?.details.failedItems).toHaveLength(2);
  });
});

describe('违反项到统一错误的转换', () => {
  it('throwIfViolations 空数组不抛错，非空抛首条错误', () => {
    expect(() => throwIfViolations([])).not.toThrow();
    const violations = checkRef01('a');
    expect(() => throwIfViolations(violations)).toThrowError('模型名称长度必须为 2～50 个字符');
    try {
      throwIfViolations(violations);
    } catch (error) {
      expect((error as { code: string }).code).toBe(ERROR_CODES.REF_01);
      expect((error as { details: { violations: unknown[] } }).details.violations).toHaveLength(1);
    }
  });

  it('messagesOf 提取提示文案，violationsToError 要求至少一条', () => {
    expect(messagesOf(checkRef01('a'))).toEqual(['模型名称长度必须为 2～50 个字符']);
    expect(() => violationsToError([])).toThrowError('violationsToError 需要至少一条违反项');
  });
});