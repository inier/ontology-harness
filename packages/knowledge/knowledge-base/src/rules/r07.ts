import type { DocStatus } from '@ontology-harness/contracts';

/**
 * R-07 文档解析结果判定（yaml/m3，VALIDATION，outputType String，reusedBy B-07）：
 * if docStatus == '已索引' then '已索引' else if docStatus == '解析失败' then '解析失败' else '解析中'
 */
export function judgeParseResult(docStatus: DocStatus): string {
  if (docStatus === '已索引') return '已索引';
  if (docStatus === '解析失败') return '解析失败';
  return '解析中';
}
