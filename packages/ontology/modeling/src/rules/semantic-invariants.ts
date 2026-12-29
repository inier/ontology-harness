import { ERROR_CODES } from '@ontology-harness/contracts';
import type { OntologyReleaseRecord } from '../models/ontology-release.js';
import type { SemanticEntryRecord } from '../models/semantic-entry.js';
import type { RuleViolation } from './types.js';

/** INV-05 语义条目归属一致：modelCode == release.modelCode（yaml/m1 L322~L325） */
export function checkInv05(
  entry: Pick<SemanticEntryRecord, 'entryCode' | 'modelCode' | 'releaseCode'>,
  release: Pick<OntologyReleaseRecord, 'releaseCode' | 'modelCode'>,
): RuleViolation[] {
  if (entry.modelCode === release.modelCode) return [];
  return [
    {
      code: ERROR_CODES.INV_05,
      message: '所属本体模型必须等于所属发布版本的本体模型',
      details: {
        ruleRef: 'INV-05',
        entryCode: entry.entryCode,
        releaseCode: entry.releaseCode,
        entryModelCode: entry.modelCode,
        releaseModelCode: release.modelCode,
      },
    },
  ];
}

/** INV-06 语义标识唯一：UNIQUE(releaseCode, semanticKey)（yaml/m1 L326~L329） */
export function checkInv06(entries: readonly SemanticEntryRecord[]): RuleViolation[] {
  const seen = new Set<string>();
  const violations: RuleViolation[] = [];
  for (const entry of entries) {
    const identity = `${entry.releaseCode}::${entry.semanticKey}`;
    if (seen.has(identity)) {
      violations.push({
        code: ERROR_CODES.INV_06,
        message: '同一发布版本内语义标识不可重复',
        details: {
          ruleRef: 'INV-06',
          releaseCode: entry.releaseCode,
          semanticKey: entry.semanticKey,
        },
      });
    }
    seen.add(identity);
  }
  return violations;
}