import { describe, expect, it } from 'vitest';
import { DEFAULT_CHUNK_SIZE, splitIntoChunks } from '../src/services/chunk-service.js';
import { codeOf, messageOf } from './helpers.js';
import { ERROR_CODES } from '@ontology-harness/contracts';

describe('文本分块', () => {
  it('默认块大小 500，空文本返回空数组', () => {
    expect(DEFAULT_CHUNK_SIZE).toBe(500);
    expect(splitIntoChunks('')).toEqual([]);
    expect(splitIntoChunks('  \r\n \n ')).toEqual([]);
  });

  it('短段落合并为一块，段落以换行拼接', () => {
    expect(splitIntoChunks('第一段\n\n第二段', { chunkSize: 50 })).toEqual(['第一段\n第二段']);
  });

  it('超长段落按块大小切分，序号连续且无空块', () => {
    const chunks = splitIntoChunks('a'.repeat(25), { chunkSize: 10 });
    expect(chunks).toEqual(['a'.repeat(10), 'a'.repeat(10), 'a'.repeat(5)]);
    expect(chunks.every((chunk) => chunk.length > 0)).toBe(true);
  });

  it('overlap 生效：相邻块共享重叠字符', () => {
    const chunks = splitIntoChunks('abcdefghij', { chunkSize: 5, overlap: 2 });
    expect(chunks[0]).toBe('abcde');
    expect(chunks[1]?.startsWith('de')).toBe(true);
  });

  it('按字符而非码元切分（含 emoji 与中文）', () => {
    const chunks = splitIntoChunks('知识库😀检索链路说明', { chunkSize: 4 });
    expect(chunks[0]).toBe('知识库😀');
    expect(chunks.join('').length).toBeGreaterThan(0);
  });

  it('CRLF 归一化为 LF', () => {
    expect(splitIntoChunks('第一行\r\n第二行', { chunkSize: 50 })).toEqual(['第一行\n第二行']);
  });

  it('块大小与重叠参数非法时抛中文校验错误', () => {
    expect(messageOf(() => splitIntoChunks('文本', { chunkSize: 0 }))).toBe('分块大小必须是大于等于 1 的整数');
    expect(messageOf(() => splitIntoChunks('文本', { chunkSize: 1.5 }))).toBe('分块大小必须是大于等于 1 的整数');
    expect(messageOf(() => splitIntoChunks('文本', { chunkSize: 5, overlap: -1 }))).toBe(
      '分块重叠必须小于分块大小且非负',
    );
    expect(messageOf(() => splitIntoChunks('文本', { chunkSize: 5, overlap: 5 }))).toBe(
      '分块重叠必须小于分块大小且非负',
    );
    expect(codeOf(() => splitIntoChunks('文本', { chunkSize: 0 }))).toBe(ERROR_CODES.INVALID_QUERY_PARAM);
  });

  it('多段落超限时先冲刷缓冲再切分，末块保留剩余文本', () => {
    const chunks = splitIntoChunks('短段\n\n' + 'b'.repeat(12), { chunkSize: 6 });
    expect(chunks).toEqual(['短段', 'bbbbbb', 'bbbbbb']);
  });
});
