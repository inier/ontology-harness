import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from '@ontology-harness/contracts';
import {
  checkInv07,
  checkInv08,
  checkInv09,
  checkInv10,
  checkInv20,
  checkRef04,
  checkRef05,
  checkRef06,
  checkRef07,
  checkRef08,
  checkRef09,
  judgeParseResult,
  messagesOf,
  throwIfViolations,
  violationsToError,
} from '../src/rules/index.js';

describe('D2 引用规则 REF-04~REF-09', () => {
  it('REF-04 知识库名称 2~50 字符边界通过，越界返回中文原文', () => {
    expect(checkRef04('产品')).toEqual([]);
    expect(checkRef04('a'.repeat(50))).toEqual([]);
    expect(messagesOf(checkRef04('a'))).toEqual(['知识库名称长度必须为 2～50 个字符']);
    expect(messagesOf(checkRef04('a'.repeat(51)))).toEqual(['知识库名称长度必须为 2～50 个字符']);
    expect(checkRef04('a')[0]?.details).toMatchObject({ ruleRef: 'REF-04', attribute: 'kbName', length: 1 });
  });

  it('REF-04 按字符计数而非 UTF-16 码元（含 emoji 名称）', () => {
    expect(checkRef04('知识库😀')).toEqual([]);
  });

  it('REF-05/REF-06 计数非负，负数命中', () => {
    expect(checkRef05(0)).toEqual([]);
    expect(checkRef06(0)).toEqual([]);
    expect(checkRef05(-1)[0]?.code).toBe(ERROR_CODES.REF_05);
    expect(messagesOf(checkRef05(-1))).toEqual(['文档数量不能为负数']);
    expect(checkRef06(-2)[0]?.code).toBe(ERROR_CODES.REF_06);
    expect(messagesOf(checkRef06(-2))).toEqual(['已索引文档数不能为负数']);
  });

  it('REF-07 文件大小必须大于 0（0 与负数都命中）', () => {
    expect(checkRef07(0.1)).toEqual([]);
    expect(messagesOf(checkRef07(0))).toEqual(['文件大小必须大于 0']);
    expect(checkRef07(-1)[0]?.code).toBe(ERROR_CODES.REF_07);
  });

  it('REF-08 分块序号 >=1，REF-09 分块字符数 >0', () => {
    expect(checkRef08(1)).toEqual([]);
    expect(messagesOf(checkRef08(0))).toEqual(['分块序号必须大于等于 1']);
    expect(checkRef09(1)).toEqual([]);
    expect(messagesOf(checkRef09(0))).toEqual(['分块字符数必须大于 0']);
  });
});

describe('D2 不变式 INV-07~INV-10 / INV-20', () => {
  it('INV-07 已索引文档数不得大于文档数量', () => {
    expect(checkInv07(2, 2)).toEqual([]);
    expect(checkInv07(3, 2)[0]?.code).toBe(ERROR_CODES.INV_07);
    expect(messagesOf(checkInv07(3, 2))).toEqual(['已索引文档数不得大于文档数量']);
  });

  it('INV-08 解析失败时原因必填，其他状态不校验', () => {
    expect(checkInv08('已索引')).toEqual([]);
    expect(checkInv08('解析失败', '解析器不可用')).toEqual([]);
    expect(checkInv08('解析失败')[0]?.code).toBe(ERROR_CODES.INV_08);
    expect(messagesOf(checkInv08('解析失败', '   '))).toEqual(['文档状态为解析失败时解析失败原因必填']);
  });

  it('INV-09 同文档分块序号重复命中，跨文档同序号不命中', () => {
    expect(checkInv09([{ docCode: 'DOC-1', chunkSeq: 1 }, { docCode: 'DOC-2', chunkSeq: 1 }])).toEqual([]);
    const violations = checkInv09([
      { docCode: 'DOC-1', chunkSeq: 1 },
      { docCode: 'DOC-1', chunkSeq: 1 },
      { docCode: 'DOC-1', chunkSeq: 2 },
    ]);
    expect(violations).toHaveLength(1);
    expect(messagesOf(violations)).toEqual(['同一文档内分块序号不可重复']);
  });

  it('INV-10 分块所属知识库必须与文档一致', () => {
    expect(checkInv10('KB-1', 'KB-1')).toEqual([]);
    expect(checkInv10('KB-2', 'KB-1')[0]?.code).toBe(ERROR_CODES.INV_10);
    expect(messagesOf(checkInv10('KB-2', 'KB-1'))).toEqual(['分块所属知识库必须等于所属文档的所属知识库']);
  });

  it('INV-20 同库数据源名称唯一，跨库同名与维护自身放行', () => {
    const rows = [{ dataSourceCode: 'DS-1', kbCode: 'KB-1', dataSourceName: '上传' }];
    expect(checkInv20(rows, 'KB-2', '上传')).toEqual([]);
    expect(checkInv20(rows, 'KB-1', '上传', 'DS-1')).toEqual([]);
    expect(checkInv20(rows, 'KB-1', '上传')[0]?.code).toBe(ERROR_CODES.INV_20);
    expect(messagesOf(checkInv20(rows, 'KB-1', '上传'))).toEqual(['同一知识库下数据源名称不可重复']);
  });
});

describe('R-07 文档解析结果判定', () => {
  it('已索引/解析失败/其余状态三分支与 yaml 一致', () => {
    expect(judgeParseResult('已索引')).toBe('已索引');
    expect(judgeParseResult('解析失败')).toBe('解析失败');
    expect(judgeParseResult('解析中')).toBe('解析中');
    expect(judgeParseResult('待解析')).toBe('解析中');
  });
});

describe('规则输出转错误', () => {
  it('throwIfViolations 空数组放行、非空抛首条 DomainError 并附全部违反项', () => {
    expect(() => throwIfViolations([])).not.toThrow();
    try {
      throwIfViolations([...checkRef05(-1), ...checkRef06(-1)]);
      throw new Error('should throw');
    } catch (error) {
      expect((error as { code: string }).code).toBe(ERROR_CODES.REF_05);
      expect((error as { details: { violations: unknown[] } }).details.violations).toHaveLength(2);
    }
  });

  it('violationsToError 空数组视为编程错误', () => {
    expect(() => violationsToError([])).toThrow('violationsToError 需要至少一条违反项');
  });
});
