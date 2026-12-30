import type { BaseRecord, ValidationConclusion } from '@ontology-harness/contracts';

/** 单项校验结果（FUNC-02 操作步骤 2 的逐项校验） */
export interface ValidationCheckItem {
  checkItem: string;
  passed: boolean;
  violations: string[];
}

/** AGG-ONTOLOGY-VALIDATION（yaml/m1 L147~L211）：一次性只增，不可修改 */
export interface OntologyValidationRecord extends BaseRecord {
  validationCode: string;
  modelCode: string;
  validationTime: string;
  totalCheckItems: number;
  passedCheckItems: number;
  validationConclusion: ValidationConclusion;
  validationReport: string;
}

export function serializeValidationReport(items: readonly ValidationCheckItem[]): string {
  return JSON.stringify(items);
}

export function deserializeValidationReport(report: string): ValidationCheckItem[] {
  return JSON.parse(report) as ValidationCheckItem[];
}