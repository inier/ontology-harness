import { DomainError, ERROR_CODES } from '@ontology-harness/contracts';

export interface ChunkOptions {
  /** 单块最大字符数 */
  readonly chunkSize?: number;
  readonly overlap?: number;
}

export const DEFAULT_CHUNK_SIZE = 500;

/**
 * 文本切分：先按空行分段，再按 chunkSize 归并/切分，overlap 为相邻块重叠字符数。
 * 结果保证非空块、序号从 1 连续递增（REF-08 / REF-09 / INV-09 前置）。
 */
export function splitIntoChunks(text: string, options: ChunkOptions = {}): string[] {
  const chunkSize = options.chunkSize ?? DEFAULT_CHUNK_SIZE;
  const overlap = options.overlap ?? 0;
  if (!Number.isInteger(chunkSize) || chunkSize < 1) {
    throw new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, '分块大小必须是大于等于 1 的整数', {
      attribute: 'chunkSize',
      value: chunkSize,
    });
  }
  if (!Number.isInteger(overlap) || overlap < 0 || overlap >= chunkSize) {
    throw new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, '分块重叠必须小于分块大小且非负', {
      attribute: 'overlap',
      value: overlap,
    });
  }
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (normalized.length === 0) return [];
  const chunks: string[] = [];
  let buffer = '';
  const flush = (): void => {
    const trimmed = buffer.trim();
    if (trimmed.length > 0) chunks.push(trimmed);
    buffer = '';
  };
  for (const paragraph of normalized.split(/\n{2,}/)) {
    const trimmedParagraph = paragraph.trim();
    if (trimmedParagraph.length === 0) continue;
    if ([...buffer, ...trimmedParagraph].length + 1 <= chunkSize) {
      buffer = buffer.length === 0 ? trimmedParagraph : `${buffer}\n${trimmedParagraph}`;
      continue;
    }
    flush();
    let remaining = trimmedParagraph;
    while ([...remaining].length > chunkSize) {
      const chars = [...remaining];
      chunks.push(chars.slice(0, chunkSize).join(''));
      remaining = chars.slice(chunkSize - overlap).join('');
    }
    buffer = remaining;
  }
  flush();
  return chunks;
}
