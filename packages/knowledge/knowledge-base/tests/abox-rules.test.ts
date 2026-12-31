import { describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  LINK_STATUS_DEFAULT,
  OBJECT_STATUS_DEFAULT,
  type KnowledgeBaseBindingView,
  type LinkStatus,
  type ObjectStatus,
} from '@ontology-harness/contracts';
import {
  LINK_TRANSITIONS,
  OBJECT_TRANSITIONS,
  assertLinkTransition,
  assertObjectTransition,
  linkMergeKey,
  normalizeCanonicalName,
  objectMergeKey,
  parseAttributeValues,
  serializeAttributeValues,
} from '../src/models/index.js';
import { checkInv18, checkInv19 } from '../src/rules/invariants.js';
import { evaluateR01 } from '../src/rules/r01.js';
import { evaluateR05 } from '../src/rules/r05.js';
import { messagesOf, throwIfViolations } from '../src/rules/types.js';
import { codeOf, messageOf } from './helpers.js';

const INV18_MESSAGE = '同一知识库下对象类型标识+规范名称不可重复';
const INV19_MESSAGE = '所属知识库与源/目标对象实例一致且端点存在';

function object(
  objectInstanceCode: string,
  overrides: Partial<{ kbCode: string; objectTypeKey: string; canonicalName: string }> = {},
) {
  return {
    objectInstanceCode,
    kbCode: 'KB-1',
    objectTypeKey: 'Supplier',
    canonicalName: 'acme',
    ...overrides,
  };
}

function binding(overrides: Partial<KnowledgeBaseBindingView> = {}): KnowledgeBaseBindingView {
  return {
    bindingType: '知识库',
    bindingTargetKey: 'KB-1',
    bindingStatus: '有效',
    appCode: 'APP-1',
    appStatus: '已发布',
    refHealthStatus: '正常',
    ...overrides,
  };
}

describe('ABox 规范名称归一化与合并键（INV-18 / B-10）', () => {
  it('默认状态逐字取自 yaml/m1：对象与链接均为有效', () => {
    expect(OBJECT_STATUS_DEFAULT).toBe('有效');
    expect(LINK_STATUS_DEFAULT).toBe('有效');
  });

  it('归一化去首尾空白、全角转半角、统一小写', () => {
    expect(normalizeCanonicalName('  ＡＣＭＥ　供应商  ')).toBe('acme 供应商');
    expect(normalizeCanonicalName('ＡＣＭＥ')).toBe(normalizeCanonicalName('acme'));
    expect(normalizeCanonicalName('Acme-01')).toBe('acme-01');
    expect(normalizeCanonicalName('')).toBe('');
    expect(normalizeCanonicalName('   ')).toBe('');
  });

  it('对象合并键为（知识库、对象类型标识、归一化规范名称）三元组', () => {
    expect(objectMergeKey('KB-1', 'Supplier', 'ＡＣＭＥ')).toBe('KB-1#Supplier#acme');
    expect(objectMergeKey('KB-1', 'Supplier', 'ACME')).toBe(objectMergeKey('KB-1', 'Supplier', ' acme '));
    expect(objectMergeKey('KB-1', 'Supplier', 'acme')).not.toBe(objectMergeKey('KB-2', 'Supplier', 'acme'));
    expect(objectMergeKey('KB-1', 'Supplier', 'acme')).not.toBe(objectMergeKey('KB-1', 'Material', 'acme'));
  });

  it('链接合并键为（知识库、链接类型标识、源实例、目标实例）四元组', () => {
    expect(linkMergeKey('KB-1', 'supplies', 'OBJ-1', 'OBJ-2')).toBe('KB-1#supplies#OBJ-1#OBJ-2');
    expect(linkMergeKey('KB-1', 'supplies', 'OBJ-1', 'OBJ-2')).not.toBe(
      linkMergeKey('KB-1', 'supplies', 'OBJ-2', 'OBJ-1'),
    );
    expect(linkMergeKey('KB-1', 'supplies', 'OBJ-1', 'OBJ-2')).not.toBe(
      linkMergeKey('KB-1', 'contains', 'OBJ-1', 'OBJ-2'),
    );
  });

  it('属性值按键升序序列化，反序列化可还原', () => {
    const text = serializeAttributeValues({ supplierName: 'ACME', code: 'S-1' });
    expect(text).toBe('code=S-1;supplierName=ACME');
    expect(parseAttributeValues(text)).toEqual({ code: 'S-1', supplierName: 'ACME' });
    expect(serializeAttributeValues({})).toBe('');
    expect(parseAttributeValues(undefined)).toEqual({});
    expect(parseAttributeValues('   ')).toEqual({});
  });

  it('S-01 含分隔符与百分号的属性值可无损往返（含中文与 URL）', () => {
    const values = {
      url: 'https://example.invalid/a?b=1;c=2',
      note: '含分号;等号=百分号%25 的中文说明',
      'k;ey': 'v=al',
      percent: '%3B%3D%25',
    };
    const text = serializeAttributeValues(values);
    expect(text).toContain('%3B');
    expect(text).toContain('%3D');
    expect(text).toContain('%25');
    expect(parseAttributeValues(text)).toEqual(values);
    expect(serializeAttributeValues(parseAttributeValues(text))).toBe(text);
  });

  it('S-01 历史未转义文本按原样解析，不因转义规则丢值', () => {
    expect(parseAttributeValues('code=S-1;supplierName=ACME')).toEqual({ code: 'S-1', supplierName: 'ACME' });
    expect(parseAttributeValues('note=50%')).toEqual({ note: '50%' });
    expect(parseAttributeValues('note=%ZZ')).toEqual({ note: '%ZZ' });
  });

  it('属性值含等号或分号片段时按首个等号切分，非法片段跳过不抛错', () => {
    expect(parseAttributeValues('url=https://example.invalid/a=b;bad;;=novalue;k = v ')).toEqual({
      url: 'https://example.invalid/a=b',
      k: 'v',
    });
    expect(serializeAttributeValues({ a: '1', b: '2' })).toBe(
      serializeAttributeValues({ b: '2', a: '1' }),
    );
  });
});

describe('INV-18 对象实例唯一（yaml/m1 L649~L652）', () => {
  it('无重复时通过', () => {
    expect(checkInv18([], 'KB-1', 'Supplier', 'acme')).toEqual([]);
    expect(checkInv18([object('OBJ-1')], 'KB-1', 'Supplier', 'other')).toEqual([]);
  });

  it('同知识库同对象类型同规范名称重复时输出 yaml 逐字文案', () => {
    const violations = checkInv18([object('OBJ-1')], 'KB-1', 'Supplier', 'acme');
    expect(messagesOf(violations)).toEqual([INV18_MESSAGE]);
    expect(violations[0]?.code).toBe(ERROR_CODES.INV_18);
    expect(violations[0]?.details).toMatchObject({
      ruleRef: 'INV-18',
      kbCode: 'KB-1',
      objectTypeKey: 'Supplier',
      canonicalName: 'acme',
    });
    expect(() => throwIfViolations(violations)).toThrowError(INV18_MESSAGE);
  });

  it('大小写与全半角变体视为同一规范名称', () => {
    expect(checkInv18([object('OBJ-1', { canonicalName: 'ＡＣＭＥ' })], 'KB-1', 'Supplier', 'acme')).toHaveLength(1);
    expect(checkInv18([object('OBJ-1', { canonicalName: ' Acme ' })], 'KB-1', 'Supplier', 'ACME')).toHaveLength(1);
  });

  it('excludeCode 排除自身，供 B-09 合并更新既有实例', () => {
    expect(checkInv18([object('OBJ-1')], 'KB-1', 'Supplier', 'acme', 'OBJ-1')).toEqual([]);
    expect(checkInv18([object('OBJ-1'), object('OBJ-2')], 'KB-1', 'Supplier', 'acme', 'OBJ-1')).toHaveLength(1);
  });

  it('跨知识库或跨对象类型不构成重复', () => {
    expect(checkInv18([object('OBJ-1', { kbCode: 'KB-2' })], 'KB-1', 'Supplier', 'acme')).toEqual([]);
    expect(checkInv18([object('OBJ-1', { objectTypeKey: 'Material' })], 'KB-1', 'Supplier', 'acme')).toEqual([]);
  });
});

describe('INV-19 链接实例归属一致（yaml/m1 L704~L707）', () => {
  const link = {
    linkInstanceCode: 'LNK-1',
    kbCode: 'KB-1',
    srcObjectInstanceCode: 'OBJ-1',
    tgtObjectInstanceCode: 'OBJ-2',
  };
  const endpoints = [
    { objectInstanceCode: 'OBJ-1', kbCode: 'KB-1' },
    { objectInstanceCode: 'OBJ-2', kbCode: 'KB-1' },
  ];

  it('两端存在且同知识库时通过', () => {
    expect(checkInv19(link, endpoints)).toEqual([]);
  });

  it('端点缺失时逐端点输出违反项，文案逐字取自 yaml', () => {
    const violations = checkInv19(link, [endpoints[0] as { objectInstanceCode: string; kbCode: string }]);
    expect(violations).toHaveLength(1);
    expect(messagesOf(violations)).toEqual([INV19_MESSAGE]);
    expect(violations[0]?.code).toBe(ERROR_CODES.INV_19);
    expect(violations[0]?.details).toMatchObject({
      ruleRef: 'INV-19',
      linkInstanceCode: 'LNK-1',
      endpoint: 'tgt',
      objectInstanceCode: 'OBJ-2',
      reason: '端点不存在',
    });
  });

  it('两端均缺失时输出两条违反项', () => {
    const violations = checkInv19(link, []);
    expect(violations.map((item) => item.details.endpoint)).toEqual(['src', 'tgt']);
    expect(messagesOf(violations)).toEqual([INV19_MESSAGE, INV19_MESSAGE]);
  });

  it('端点属于其它知识库时判归属不一致', () => {
    const violations = checkInv19(link, [
      { objectInstanceCode: 'OBJ-1', kbCode: 'KB-2' },
      { objectInstanceCode: 'OBJ-2', kbCode: 'KB-1' },
    ]);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.details).toMatchObject({
      endpoint: 'src',
      kbCode: 'KB-1',
      endpointKbCode: 'KB-2',
      reason: '端点所属知识库不一致',
    });
  });

  it('源目标同时跨库时两条违反项均命中', () => {
    const violations = checkInv19(link, [
      { objectInstanceCode: 'OBJ-1', kbCode: 'KB-2' },
      { objectInstanceCode: 'OBJ-2', kbCode: 'KB-3' },
    ]);
    expect(violations).toHaveLength(2);
    expect(() => throwIfViolations(violations)).toThrowError(INV19_MESSAGE);
  });
});

describe('R-01 知识库作废引用校验（yaml/m3 L5~L34，reusedBy FUNC-10）', () => {
  it('无绑定时通过（D4 未落地的默认空端口即此分支）', () => {
    const result = evaluateR01({ kbCode: 'KB-1' }, []);
    expect(result.passed).toBe(true);
    expect(result.violations).toEqual([]);
    expect(result.blockingBindings).toEqual([]);
  });

  it('绑定有效时阻止作废', () => {
    const result = evaluateR01({ kbCode: 'KB-1' }, [binding()]);
    expect(result.passed).toBe(false);
    expect(result.blockingBindings).toHaveLength(1);
    expect(messagesOf(result.violations)).toEqual([
      '请先解除应用能力绑定或重新发布应用后再作废知识库',
    ]);
    expect(result.violations[0]?.code).toBe(ERROR_CODES.R01);
    expect(result.violations[0]?.details).toMatchObject({
      ruleRef: 'R-01',
      behaviorRef: 'FUNC-10',
      kbCode: 'KB-1',
      blockingBindingCount: 1,
      blockingAppCodes: ['APP-1'],
    });
  });

  it('绑定失效但应用已发布且引用健康=需重新发布时仍阻止作废', () => {
    const result = evaluateR01({ kbCode: 'KB-1' }, [
      binding({ bindingStatus: '失效', appStatus: '已发布', refHealthStatus: '需重新发布' }),
    ]);
    expect(result.passed).toBe(false);
  });

  it('绑定失效且应用已发布但引用健康正常时放行', () => {
    expect(
      evaluateR01({ kbCode: 'KB-1' }, [binding({ bindingStatus: '失效', refHealthStatus: '正常' })]).passed,
    ).toBe(true);
  });

  it('绑定失效且应用非已发布时放行（穷举应用状态）', () => {
    for (const appStatus of ['草稿', '已停用', '已归档'] as const) {
      expect(
        evaluateR01({ kbCode: 'KB-1' }, [
          binding({ bindingStatus: '失效', appStatus, refHealthStatus: '需重新发布' }),
        ]).passed,
      ).toBe(true);
    }
  });

  it('绑定类型非知识库或目标非本知识库时不参与判定', () => {
    expect(evaluateR01({ kbCode: 'KB-1' }, [binding({ bindingType: '技能' })]).passed).toBe(true);
    expect(evaluateR01({ kbCode: 'KB-1' }, [binding({ bindingType: '本体版本' })]).passed).toBe(true);
    expect(evaluateR01({ kbCode: 'KB-1' }, [binding({ bindingTargetKey: 'KB-2' })]).passed).toBe(true);
  });

  it('混合绑定只统计命中项，全部失效且应用健康时通过', () => {
    const result = evaluateR01({ kbCode: 'KB-1' }, [
      binding({ appCode: 'APP-A', bindingTargetKey: 'KB-2' }),
      binding({ appCode: 'APP-B', bindingType: '技能' }),
      binding({ appCode: 'APP-C', bindingStatus: '失效' }),
      binding({ appCode: 'APP-D', bindingStatus: '失效', refHealthStatus: '需重新发布' }),
    ]);
    expect(result.passed).toBe(false);
    expect(result.blockingBindings.map((item) => item.appCode)).toEqual(['APP-D']);
  });
});

describe('R-05 知识库本体抽取条件校验（yaml/m3 L106~L127，reusedBy B-07）', () => {
  const kb = { kbCode: 'KB-1', ontologyEnabled: '启用' as const, ontologyModelCode: 'MDL-1' };
  const doc = { docCode: 'DOC-1', docStatus: '已索引' as const };

  it('三项条件全部满足时通过', () => {
    const result = evaluateR05(kb, doc, true);
    expect(result.passed).toBe(true);
    expect(result.violations).toEqual([]);
  });

  it('本体未启用时不通过并记录失败项', () => {
    const result = evaluateR05({ ...kb, ontologyEnabled: '停用' }, doc, true);
    expect(result.passed).toBe(false);
    expect(result.violations[0]?.code).toBe(ERROR_CODES.R05);
    expect(result.violations[0]?.details).toMatchObject({
      ruleRef: 'R-05',
      behaviorRef: 'B-09',
      kbCode: 'KB-1',
      docCode: 'DOC-1',
      failedItems: ['本体启用状态=停用（要求启用）'],
    });
  });

  it('无可用发布版本时不通过（含未关联本体模型）', () => {
    expect(evaluateR05(kb, doc, false).passed).toBe(false);
    const unlinked = evaluateR05({ ...kb, ontologyModelCode: undefined }, doc, false);
    expect(unlinked.passed).toBe(false);
    expect(unlinked.violations[0]?.details.failedItems).toEqual([
      '关联本体模型无可用发布版本（modelCode=未关联）',
    ]);
  });

  it('文档非已索引时不通过（穷举其余文档状态）', () => {
    for (const docStatus of ['待解析', '解析中', '解析失败', '作废中', '已作废'] as const) {
      const result = evaluateR05(kb, { docCode: 'DOC-1', docStatus }, true);
      expect(result.passed).toBe(false);
      expect(result.violations[0]?.details.failedItems).toEqual([`文档状态=${docStatus}（要求已索引）`]);
    }
  });

  it('三项同时不满足时失败项按 yaml 条件顺序列出', () => {
    const result = evaluateR05(
      { ...kb, ontologyEnabled: '停用' },
      { docCode: 'DOC-1', docStatus: '待解析' },
      false,
    );
    expect(result.violations[0]?.details.failedItems).toEqual([
      '本体启用状态=停用（要求启用）',
      '关联本体模型无可用发布版本（modelCode=MDL-1）',
      '文档状态=待解析（要求已索引）',
    ]);
    expect(() => throwIfViolations(result.violations)).toThrowError(
      '知识库本体抽取条件校验不通过：本体启用状态必须为启用、关联本体模型存在可用发布版本，且文档状态必须为已索引',
    );
  });
});

describe('ABox 生命周期迁移（yaml/m1 lifecycle 只有「有效/失效」两态）', () => {
  it('迁移表只含 B-11 失效与 B-09/B-10 重抽取复活两条边', () => {
    expect(OBJECT_TRANSITIONS).toEqual({ 有效: ['失效'], 失效: ['有效'] });
    expect(LINK_TRANSITIONS).toEqual({ 有效: ['失效'], 失效: ['有效'] });
  });

  it('同态迁移幂等放行（重复合并/重复失效不抛错）', () => {
    expect(() => assertObjectTransition('有效', '有效', 'B-09')).not.toThrow();
    expect(() => assertObjectTransition('失效', '失效', 'B-11')).not.toThrow();
    expect(() => assertLinkTransition('有效', '有效', 'B-10')).not.toThrow();
    expect(() => assertLinkTransition('失效', '失效', 'B-11')).not.toThrow();
  });

  it('B-11 有效→失效、B-09/B-10 失效→有效 均放行', () => {
    expect(() => assertObjectTransition('有效', '失效', 'B-11')).not.toThrow();
    expect(() => assertObjectTransition('失效', '有效', 'B-09')).not.toThrow();
    expect(() => assertLinkTransition('有效', '失效', 'B-11')).not.toThrow();
    expect(() => assertLinkTransition('失效', '有效', 'B-10')).not.toThrow();
  });

  it('生命周期外的目标状态抛 INVALID_STATE_TRANSITION，中文提示带行为引用', () => {
    expect(codeOf(() => assertObjectTransition('有效', '已作废' as ObjectStatus, 'B-11'))).toBe(
      ERROR_CODES.INVALID_STATE_TRANSITION,
    );
    expect(messageOf(() => assertObjectTransition('有效', '已作废' as ObjectStatus, 'B-11'))).toBe(
      '本体对象实例不允许从「有效」迁移到「已作废」',
    );
    expect(codeOf(() => assertLinkTransition('失效', '已作废' as LinkStatus, 'B-10'))).toBe(
      ERROR_CODES.INVALID_STATE_TRANSITION,
    );
    expect(messageOf(() => assertLinkTransition('失效', '已作废' as LinkStatus, 'B-10'))).toBe(
      '本体链接实例不允许从「失效」迁移到「已作废」',
    );
  });
});
