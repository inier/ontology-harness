import { ERROR_CODES } from '@ontology-harness/contracts';
import type { RuleViolation } from './types.js';

/** REF-01 模型名称长度（yaml/m1 L29~L34，需求 2.3.1，保存时执行） */
export function checkRef01(modelName: string): RuleViolation[] {
  const length = [...modelName].length;
  if (length >= 2 && length <= 50) return [];
  return [
    {
      code: ERROR_CODES.REF_01,
      message: '模型名称长度必须为 2～50 个字符',
      details: { ruleRef: 'REF-01', attribute: 'modelName', length },
    },
  ];
}

/** REF-02 校验项总数非负（yaml/m1 L175~L180） */
export function checkRef02(totalCheckItems: number): RuleViolation[] {
  if (totalCheckItems >= 0) return [];
  return [
    {
      code: ERROR_CODES.REF_02,
      message: '校验项总数不能为负数',
      details: { ruleRef: 'REF-02', attribute: 'totalCheckItems', value: totalCheckItems },
    },
  ];
}

/** REF-03 通过项数非负（yaml/m1 L185~L190） */
export function checkRef03(passedCheckItems: number): RuleViolation[] {
  if (passedCheckItems >= 0) return [];
  return [
    {
      code: ERROR_CODES.REF_03,
      message: '通过项数不能为负数',
      details: { ruleRef: 'REF-03', attribute: 'passedCheckItems', value: passedCheckItems },
    },
  ];
}