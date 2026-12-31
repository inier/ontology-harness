import { ERROR_CODES, type SkillBindingView } from '@ontology-harness/contracts';
import type { SkillRecord } from '../models/skill.js';
import type { RuleViolation } from './types.js';

export interface R02Result {
  /** true 表示 R-02 通过（无阻止下架的绑定引用），FUNC-16 前置条件成立 */
  passed: boolean;
  violations: RuleViolation[];
  blockingBindings: SkillBindingView[];
}

/**
 * R-02 技能下架引用校验（yaml/m3 R-02，VALIDATION，outputType Boolean，reusedBy FUNC-16）。
 * yaml 表达式判定「存在阻止下架的绑定」：
 *   exists b in appCapabilityBinding where b.bindingType == '技能'
 *     and b.bindingTargetKey == skill.skillCode
 *     and (b.bindingStatus == '有效' or (agentApp.appStatus == '已发布' and agentApp.refHealthStatus == '需重新发布'))
 * FUNC-16 前置为「无有效应用能力绑定引用（R-02 通过）」，故 passed 取该存在性判定的否定。
 * yaml 未给 R 规则配置 violationMessage，提示按 m3 description 与需求 2.3.3 表述生成。
 */
export function evaluateR02(
  skill: Pick<SkillRecord, 'skillCode'>,
  bindings: readonly SkillBindingView[],
): R02Result {
  const blockingBindings = bindings.filter(
    (binding) =>
      binding.bindingType === '技能' &&
      binding.bindingTargetKey === skill.skillCode &&
      (binding.bindingStatus === '有效' ||
        (binding.appStatus === '已发布' && binding.refHealthStatus === '需重新发布')),
  );
  if (blockingBindings.length === 0) return { passed: true, violations: [], blockingBindings };
  return {
    passed: false,
    blockingBindings,
    violations: [
      {
        code: ERROR_CODES.R02,
        message: '请先解除应用能力绑定或重新发布应用后再下架技能',
        details: {
          ruleRef: 'R-02',
          behaviorRef: 'FUNC-16',
          skillCode: skill.skillCode,
          blockingBindingCount: blockingBindings.length,
          blockingAppCodes: blockingBindings.map((binding) => binding.appCode),
        },
      },
    ],
  };
}