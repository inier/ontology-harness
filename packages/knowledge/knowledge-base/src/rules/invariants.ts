import { ERROR_CODES, type DocStatus } from '@ontology-harness/contracts';
import type { RuleViolation } from './types.js';

/** INV-07 已索引文档数不得大于文档数量 */
export function checkInv07(indexedDocumentCount: number, documentCount: number): RuleViolation[] {
  if (indexedDocumentCount <= documentCount) return [];
  return [
    {
      code: ERROR_CODES.INV_07,
      message: '已索引文档数不得大于文档数量',
      details: { ruleRef: 'INV-07', indexedDocumentCount, documentCount },
    },
  ];
}

/** INV-08 解析失败时失败原因必填 */
export function checkInv08(docStatus: DocStatus, parseFailureReason?: string): RuleViolation[] {
  if (docStatus !== '解析失败' || (parseFailureReason ?? '').trim().length > 0) return [];
  return [
    {
      code: ERROR_CODES.INV_08,
      message: '文档状态为解析失败时解析失败原因必填',
      details: { ruleRef: 'INV-08', attribute: 'parseFailureReason', docStatus },
    },
  ];
}

/** INV-09 同一文档内分块序号不可重复 */
export function checkInv09(
  chunks: readonly { docCode: string; chunkSeq: number }[],
): RuleViolation[] {
  const seen = new Set<string>();
  const violations: RuleViolation[] = [];
  for (const chunk of chunks) {
    const key = `${chunk.docCode}#${chunk.chunkSeq}`;
    if (seen.has(key)) {
      violations.push({
        code: ERROR_CODES.INV_09,
        message: '同一文档内分块序号不可重复',
        details: { ruleRef: 'INV-09', docCode: chunk.docCode, chunkSeq: chunk.chunkSeq },
      });
      continue;
    }
    seen.add(key);
  }
  return violations;
}

/** INV-10 分块所属知识库必须等于所属文档的所属知识库 */
export function checkInv10(chunkKbCode: string, documentKbCode: string): RuleViolation[] {
  if (chunkKbCode === documentKbCode) return [];
  return [
    {
      code: ERROR_CODES.INV_10,
      message: '分块所属知识库必须等于所属文档的所属知识库',
      details: { ruleRef: 'INV-10', chunkKbCode, documentKbCode },
    },
  ];
}

/** INV-20 同一知识库下数据源名称不可重复（excludeCode 用于维护自身时排除） */
export function checkInv20(
  dataSources: readonly { dataSourceCode: string; kbCode: string; dataSourceName: string }[],
  kbCode: string,
  dataSourceName: string,
  excludeCode?: string,
): RuleViolation[] {
  const duplicated = dataSources.some(
    (item) =>
      item.kbCode === kbCode &&
      item.dataSourceName === dataSourceName &&
      item.dataSourceCode !== excludeCode,
  );
  if (!duplicated) return [];
  return [
    {
      code: ERROR_CODES.INV_20,
      message: '同一知识库下数据源名称不可重复',
      details: { ruleRef: 'INV-20', kbCode, dataSourceName },
    },
  ];
}
