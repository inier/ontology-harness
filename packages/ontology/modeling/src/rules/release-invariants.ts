import { ERROR_CODES } from '@ontology-harness/contracts';
import type { OntologyReleaseRecord } from '../models/ontology-release.js';
import type { RuleViolation } from './types.js';

/** INV-04 发布版本号唯一：UNIQUE(modelCode, releaseVersionNo)（yaml/m1 L261~L264） */
export function checkInv04(
  modelCode: string,
  releaseVersionNo: string,
  existingReleases: readonly OntologyReleaseRecord[],
): RuleViolation[] {
  const duplicated = existingReleases.some(
    (release) => release.modelCode === modelCode && release.releaseVersionNo === releaseVersionNo,
  );
  if (!duplicated) return [];
  return [
    {
      code: ERROR_CODES.INV_04,
      message: '同一本体模型下发布版本号不可重复',
      details: { ruleRef: 'INV-04', modelCode, releaseVersionNo },
    },
  ];
}