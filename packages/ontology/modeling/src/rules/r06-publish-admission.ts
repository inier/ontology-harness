import { ERROR_CODES } from '@ontology-harness/contracts';
import type { OntologyModelRecord } from '../models/ontology-model.js';
import type { RuleViolation } from './types.js';

export interface R06Result {
  passed: boolean;
  violations: RuleViolation[];
}

/**
 * R-06 本体发布准入校验（yaml/m3 L128~L145）：
 * currentStatus ∈ {草稿,已发布} 且 latestValidationResult == 通过。
 * yaml 未给 R 规则配置 violationMessage，提示按 m3 description 与需求 2.3.3 表述生成。
 */
export function evaluateR06(
  model: Pick<OntologyModelRecord, 'modelCode' | 'currentStatus' | 'latestValidationResult'>,
): R06Result {
  const statusOk = model.currentStatus === '草稿' || model.currentStatus === '已发布';
  const validationOk = model.latestValidationResult === '通过';
  if (statusOk && validationOk) return { passed: true, violations: [] };

  const failedItems: string[] = [];
  if (!statusOk) failedItems.push(`当前状态=${model.currentStatus}（要求草稿或已发布）`);
  if (!validationOk) failedItems.push(`最近校验结论=${model.latestValidationResult}（要求通过）`);

  return {
    passed: false,
    violations: [
      {
        code: ERROR_CODES.R06,
        message: '本体发布准入校验不通过：本体模型状态必须为草稿或已发布，且最近一次校验结论必须为通过',
        details: {
          ruleRef: 'R-06',
          behaviorRef: 'FUNC-03',
          modelCode: model.modelCode,
          currentStatus: model.currentStatus,
          latestValidationResult: model.latestValidationResult,
          failedItems,
        },
      },
    ],
  };
}