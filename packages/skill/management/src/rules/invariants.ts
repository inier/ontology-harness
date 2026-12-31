import { ERROR_CODES } from '@ontology-harness/contracts';
import type { RuleViolation } from './types.js';

/** INV-11 同一技能下版本号不可重复（yaml/m1 AGG-SKILL.invariants，enforcedAt ALWAYS） */
export function checkInv11(
  versions: readonly { skillCode: string; versionNo: string }[],
): RuleViolation[] {
  const seen = new Set<string>();
  const violations: RuleViolation[] = [];
  for (const version of versions) {
    const key = `${version.skillCode}#${version.versionNo}`;
    if (seen.has(key)) {
      violations.push({
        code: ERROR_CODES.INV_11,
        message: '同一技能下版本号不可重复',
        details: {
          ruleRef: 'INV-11',
          skillCode: version.skillCode,
          versionNo: version.versionNo,
        },
      });
    }
    seen.add(key);
  }
  return violations;
}

/** INV-12 同一技能下有且仅有一个当前版本（yaml/m1 AGG-SKILL.invariants，enforcedAt ALWAYS） */
export function checkInv12(
  skillCode: string,
  versions: readonly { skillCode: string; versionNo: string; isCurrentVersion: boolean }[],
): RuleViolation[] {
  const current = versions.filter((version) => version.skillCode === skillCode && version.isCurrentVersion);
  if (current.length === 1) return [];
  return [
    {
      code: ERROR_CODES.INV_12,
      message: '同一技能下有且仅有一个当前版本',
      details: {
        ruleRef: 'INV-12',
        skillCode,
        currentVersionCount: current.length,
        currentVersionNos: current.map((version) => version.versionNo),
      },
    },
  ];
}