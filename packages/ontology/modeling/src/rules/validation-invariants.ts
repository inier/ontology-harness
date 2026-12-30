import { ERROR_CODES, type ValidationConclusion } from '@ontology-harness/contracts';
import type { RuleViolation } from './types.js';

export interface ValidationCountsInput {
  modelCode: string;
  totalCheckItems: number;
  passedCheckItems: number;
  validationConclusion: ValidationConclusion;
}

/** INV-02 通过项数不超总数（yaml/m1 L204~L207） */
export function checkInv02(input: ValidationCountsInput): RuleViolation[] {
  if (input.passedCheckItems <= input.totalCheckItems) return [];
  return [
    {
      code: ERROR_CODES.INV_02,
      message: '通过项数不得大于校验项总数',
      details: {
        ruleRef: 'INV-02',
        modelCode: input.modelCode,
        passedCheckItems: input.passedCheckItems,
        totalCheckItems: input.totalCheckItems,
      },
    },
  ];
}

/** INV-03 通过结论一致性（yaml/m1 L208~L211） */
export function checkInv03(input: ValidationCountsInput): RuleViolation[] {
  if (input.validationConclusion !== '通过' || input.passedCheckItems === input.totalCheckItems) {
    return [];
  }
  return [
    {
      code: ERROR_CODES.INV_03,
      message: '校验结论为通过时通过项数必须等于校验项总数',
      details: {
        ruleRef: 'INV-03',
        modelCode: input.modelCode,
        passedCheckItems: input.passedCheckItems,
        totalCheckItems: input.totalCheckItems,
      },
    },
  ];
}

export function checkValidationInvariants(input: ValidationCountsInput): RuleViolation[] {
  return [...checkInv02(input), ...checkInv03(input)];
}