import { ERROR_CODES } from '@ontology-harness/contracts';
import type { RuleViolation } from './types.js';

/** REF-04 知识库名称长度（yaml/m1 AGG-KNOWLEDGE-BASE.refRules，保存时执行） */
export function checkRef04(kbName: string): RuleViolation[] {
  const length = [...kbName].length;
  if (length >= 2 && length <= 50) return [];
  return [
    {
      code: ERROR_CODES.REF_04,
      message: '知识库名称长度必须为 2～50 个字符',
      details: { ruleRef: 'REF-04', attribute: 'kbName', length },
    },
  ];
}

/** REF-05 文档数量非负 */
export function checkRef05(documentCount: number): RuleViolation[] {
  if (documentCount >= 0) return [];
  return [
    {
      code: ERROR_CODES.REF_05,
      message: '文档数量不能为负数',
      details: { ruleRef: 'REF-05', attribute: 'documentCount', value: documentCount },
    },
  ];
}

/** REF-06 已索引文档数非负 */
export function checkRef06(indexedDocumentCount: number): RuleViolation[] {
  if (indexedDocumentCount >= 0) return [];
  return [
    {
      code: ERROR_CODES.REF_06,
      message: '已索引文档数不能为负数',
      details: { ruleRef: 'REF-06', attribute: 'indexedDocumentCount', value: indexedDocumentCount },
    },
  ];
}

/** REF-07 文件大小大于 0 */
export function checkRef07(fileSizeKb: number): RuleViolation[] {
  if (fileSizeKb > 0) return [];
  return [
    {
      code: ERROR_CODES.REF_07,
      message: '文件大小必须大于 0',
      details: { ruleRef: 'REF-07', attribute: 'fileSizeKb', value: fileSizeKb },
    },
  ];
}

/** REF-08 分块序号大于等于 1 */
export function checkRef08(chunkSeq: number): RuleViolation[] {
  if (chunkSeq >= 1) return [];
  return [
    {
      code: ERROR_CODES.REF_08,
      message: '分块序号必须大于等于 1',
      details: { ruleRef: 'REF-08', attribute: 'chunkSeq', value: chunkSeq },
    },
  ];
}

/** REF-09 分块字符数大于 0 */
export function checkRef09(charCount: number): RuleViolation[] {
  if (charCount > 0) return [];
  return [
    {
      code: ERROR_CODES.REF_09,
      message: '分块字符数必须大于 0',
      details: { ruleRef: 'REF-09', attribute: 'charCount', value: charCount },
    },
  ];
}
