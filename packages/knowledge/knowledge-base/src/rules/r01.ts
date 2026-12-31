import {
  ERROR_CODES,
  type KnowledgeBaseBindingView,
} from '@ontology-harness/contracts';
import type { KnowledgeBaseRecord } from '../models/knowledge-base.js';
import type { RuleViolation } from './types.js';

export interface R01Result {
  /** true 表示 R-01 通过（无阻止作废的绑定引用），FUNC-10 前置条件成立 */
  passed: boolean;
  violations: RuleViolation[];
  blockingBindings: KnowledgeBaseBindingView[];
}

/**
 * R-01 知识库作废引用校验（yaml/m3 L5~L34，VALIDATION，outputType Boolean，reusedBy FUNC-10）。
 * yaml 表达式判定「存在阻止作废的绑定」：
 *   exists b in appCapabilityBinding where b.bindingType == '知识库'
 *     and b.bindingTargetKey == knowledgeBase.kbCode
 *     and (b.bindingStatus == '有效' or (agentApp.appStatus == '已发布' and agentApp.refHealthStatus == '需重新发布'))
 * FUNC-10 前置为「无有效应用能力绑定引用（R-01 通过）」，故 passed 取该存在性判定的否定。
 * yaml 未给 R 规则配置 violationMessage，提示按 m3 description 与需求 2.3.3 表述生成。
 */
export function evaluateR01(
  kb: Pick<KnowledgeBaseRecord, 'kbCode'>,
  bindings: readonly KnowledgeBaseBindingView[],
): R01Result {
  const blockingBindings = bindings.filter(
    (binding) =>
      binding.bindingType === '知识库' &&
      binding.bindingTargetKey === kb.kbCode &&
      (binding.bindingStatus === '有效' ||
        (binding.appStatus === '已发布' && binding.refHealthStatus === '需重新发布')),
  );
  if (blockingBindings.length === 0) return { passed: true, violations: [], blockingBindings };
  return {
    passed: false,
    blockingBindings,
    violations: [
      {
        code: ERROR_CODES.R01,
        message: '知识库作废引用校验不通过：存在有效应用能力绑定引用，不能作废知识库',
        details: {
          ruleRef: 'R-01',
          behaviorRef: 'FUNC-10',
          kbCode: kb.kbCode,
          blockingBindingCount: blockingBindings.length,
          blockingAppCodes: blockingBindings.map((binding) => binding.appCode),
        },
      },
    ],
  };
}