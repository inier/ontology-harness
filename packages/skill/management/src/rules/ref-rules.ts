import { ERROR_CODES } from '@ontology-harness/contracts';
import type { RuleViolation } from './types.js';

/** REF-10 技能标识长度（yaml/m1 AGG-SKILL.skillKey.refRules，保存时执行） */
export function checkRef10(skillKey: string): RuleViolation[] {
  const length = [...skillKey].length;
  if (length >= 2 && length <= 64) return [];
  return [
    {
      code: ERROR_CODES.REF_10,
      message: '技能标识长度必须为 2～64 个字符',
      details: { ruleRef: 'REF-10', attribute: 'skillKey', length },
    },
  ];
}

/** REF-11 来源路径非空（yaml/m1 AGG-SKILL-SOURCE.sourcePath.refRules，保存时执行） */
export function checkRef11(sourcePath: string): RuleViolation[] {
  if (sourcePath !== '') return [];
  return [
    {
      code: ERROR_CODES.REF_11,
      message: '来源路径不能为空',
      details: { ruleRef: 'REF-11', attribute: 'sourcePath', value: sourcePath },
    },
  ];
}