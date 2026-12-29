import { ERROR_CODES } from '@ontology-harness/contracts';
import { parseLinkEndpoints, type OntologyElementDefinition } from '../models/ontology-model.js';
import type { RuleViolation } from './types.js';

/** INV-01 元素标识唯一：UNIQUE(elementType, elementKey)（yaml/m1 L135~L138） */
export function checkInv01(elements: readonly OntologyElementDefinition[]): RuleViolation[] {
  const seen = new Set<string>();
  const violations: RuleViolation[] = [];
  for (const element of elements) {
    const identity = `${element.elementType}::${element.elementKey}`;
    if (seen.has(identity)) {
      violations.push({
        code: ERROR_CODES.INV_01,
        message: '同一本体模型下同一元素类型的元素标识不可重复',
        details: {
          ruleRef: 'INV-01',
          modelCode: element.modelCode,
          elementType: element.elementType,
          elementKey: element.elementKey,
        },
      });
    }
    seen.add(identity);
  }
  return violations;
}

/** INV-16 链接类型端点对象类型有效（yaml/m1 L139~L142） */
export function checkInv16(elements: readonly OntologyElementDefinition[]): RuleViolation[] {
  const objectTypeKeys = new Set(
    elements.filter((element) => element.elementType === '对象类型').map((element) => element.elementKey),
  );
  const violations: RuleViolation[] = [];
  for (const element of elements) {
    if (element.elementType !== '链接类型') continue;
    const endpoints = parseLinkEndpoints(element.relatedDefKey);
    const valid = endpoints !== undefined && endpoints.every((key) => objectTypeKeys.has(key));
    if (!valid) {
      violations.push({
        code: ERROR_CODES.INV_16,
        message: '链接类型的源/目标对象类型标识必须存在于同一模型的对象类型定义中',
        details: {
          ruleRef: 'INV-16',
          modelCode: element.modelCode,
          elementKey: element.elementKey,
          relatedDefKey: element.relatedDefKey ?? null,
        },
      });
    }
  }
  return violations;
}

/**
 * INV-17 属性/操作/函数/接口引用定义有效（yaml/m1 L143~L146）。
 * 按 yaml 表达式只校验 parentDefKey；relatedDefKey 的写回目标/函数引用完整性
 * 属 FUNC-02 校验项，不在保存时拦截。
 */
export function checkInv17(elements: readonly OntologyElementDefinition[]): RuleViolation[] {
  const allKeys = new Set(elements.map((element) => element.elementKey));
  const violations: RuleViolation[] = [];
  for (const element of elements) {
    if (element.elementType === '对象类型') continue;
    if (!element.parentDefKey) continue;
    if (!allKeys.has(element.parentDefKey)) {
      violations.push({
        code: ERROR_CODES.INV_17,
        message: '属性/操作/函数/接口引用定义必须存在于同一模型定义中',
        details: {
          ruleRef: 'INV-17',
          modelCode: element.modelCode,
          elementKey: element.elementKey,
          parentDefKey: element.parentDefKey,
        },
      });
    }
  }
  return violations;
}

export function checkOntologyInvariants(
  elements: readonly OntologyElementDefinition[],
): RuleViolation[] {
  return [...checkInv01(elements), ...checkInv16(elements), ...checkInv17(elements)];
}