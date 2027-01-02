import { ERROR_CODES, type OntologyEvolutionMetadata } from '@ontology-harness/contracts';
import type { OntologyElementDefinition } from '../models/ontology-model.js';
import type { RuleViolation } from './types.js';

/**
 * SUPP-D1-EVO-02 演化治理增补规则（yaml/m3 未建模，登记在 contracts 台账）。
 * 与既有 INV/REF 规则同范式：只输出判断结果，不修改对象状态，提示为中文。
 */

function evolutionOf(element: OntologyElementDefinition): OntologyEvolutionMetadata | undefined {
  return element.evolution;
}

/** EVO-01 替代引用有效：同模型、同元素类型、非自身 */
export function checkEvo01(elements: readonly OntologyElementDefinition[]): RuleViolation[] {
  const violations: RuleViolation[] = [];
  for (const element of elements) {
    const supersededBy = evolutionOf(element)?.supersededBy;
    if (supersededBy === undefined) continue;
    const target = elements.find(
      (item) => item.elementKey === supersededBy && item.elementType === element.elementType,
    );
    const selfReference = supersededBy === element.elementKey;
    if (!target || selfReference) {
      violations.push({
        code: ERROR_CODES.EVOLUTION_REF_INVALID,
        message: '替代元素标识必须指向同一模型下同一元素类型的既有元素，且不能指向自身',
        details: {
          ruleRef: 'EVO-01',
          modelCode: element.modelCode,
          elementType: element.elementType,
          elementKey: element.elementKey,
          supersededBy,
        },
      });
    }
  }
  return violations;
}

/** EVO-02 替代关系无环：沿 supersededBy 行走不得回到路径上的任一元素 */
export function checkEvo02(elements: readonly OntologyElementDefinition[]): RuleViolation[] {
  const nextOf = new Map<string, string>();
  for (const element of elements) {
    const supersededBy = evolutionOf(element)?.supersededBy;
    if (supersededBy !== undefined && supersededBy !== element.elementKey) {
      nextOf.set(identityOf(element), supersededBy);
    }
  }
  const violations: RuleViolation[] = [];
  const settled = new Set<string>();
  for (const element of elements) {
    const start = identityOf(element);
    if (settled.has(start) || !nextOf.has(start)) continue;
    const path: string[] = [];
    const onPath = new Set<string>();
    let cursor: string | undefined = start;
    while (cursor !== undefined && !settled.has(cursor)) {
      if (onPath.has(cursor)) {
        violations.push({
          code: ERROR_CODES.EVOLUTION_CYCLE,
          message: '元素替代关系不得成环',
          details: {
            ruleRef: 'EVO-02',
            modelCode: element.modelCode,
            cycle: [...path.slice(path.indexOf(cursor)), cursor].map(keyOfIdentity),
          },
        });
        break;
      }
      path.push(cursor);
      onPath.add(cursor);
      const nextKey = nextOf.get(cursor);
      cursor = nextKey === undefined ? undefined : identityOfKey(elements, nextKey, cursor);
    }
    for (const node of path) settled.add(node);
  }
  return violations;
}

/** EVO-03 别名合法：不与自身标识、其他元素标识或其他元素别名冲突 */
export function checkEvo03(elements: readonly OntologyElementDefinition[]): RuleViolation[] {
  const allKeys = new Set(elements.map((element) => element.elementKey));
  const aliasOwners = new Map<string, string>();
  for (const element of elements) {
    for (const alias of evolutionOf(element)?.aliases ?? []) {
      const owner = aliasOwners.get(alias);
      if (owner === undefined) aliasOwners.set(alias, identityOf(element));
    }
  }
  const violations: RuleViolation[] = [];
  for (const element of elements) {
    for (const alias of evolutionOf(element)?.aliases ?? []) {
      const owner = aliasOwners.get(alias);
      const conflict =
        allKeys.has(alias) || (owner !== undefined && owner !== identityOf(element));
      if (conflict) {
        violations.push({
          code: ERROR_CODES.EVOLUTION_ALIAS_INVALID,
          message: '别名不能与自身元素标识、其他元素标识或其他元素的别名重复',
          details: {
            ruleRef: 'EVO-03',
            modelCode: element.modelCode,
            elementType: element.elementType,
            elementKey: element.elementKey,
            alias,
          },
        });
      }
    }
  }
  return violations;
}

export function checkEvolutionInvariants(
  elements: readonly OntologyElementDefinition[],
): RuleViolation[] {
  return [...checkEvo01(elements), ...checkEvo02(elements), ...checkEvo03(elements)];
}

function identityOf(element: OntologyElementDefinition): string {
  return `${element.elementType}::${element.elementKey}`;
}

function keyOfIdentity(identity: string): string {
  return identity.slice(identity.indexOf('::') + 2);
}

/** 替代目标按同元素类型解析（EVO-01 已保证类型一致），找不到时停止行走 */
function identityOfKey(
  elements: readonly OntologyElementDefinition[],
  elementKey: string,
  fromIdentity: string,
): string | undefined {
  const elementType = fromIdentity.slice(0, fromIdentity.indexOf('::'));
  const target = elements.find(
    (item) => item.elementKey === elementKey && item.elementType === elementType,
  );
  return target ? identityOf(target) : undefined;
}
