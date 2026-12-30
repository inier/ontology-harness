import { describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  REP02_COLUMN_LABELS,
  REP02_RESULT_COLUMNS,
} from '@ontology-harness/contracts';
import {
  ACTOR,
  codeOf,
  createEnabledKb,
  createHarness,
  createUploadDataSource,
  messageOf,
  patchDoc,
  patchKb,
  readZipParts,
  sheetRows,
  uploadDoc,
  type Harness,
} from './helpers.js';

/** 构造两库多状态文档夹具：alpha 库 3 篇（已索引/解析失败/待解析），beta 库 1 篇（解析中） */
function seed(harness: Harness) {
  const alpha = createEnabledKb(harness, 'alpha 库');
  const beta = createEnabledKb(harness, 'beta 库');
  const ds = createUploadDataSource(harness, alpha.kbCode);
  const indexed = uploadDoc(harness, alpha.kbCode, {
    dataSourceCode: ds.dataSourceCode,
    docName: 'Alpha 产品说明.pdf',
    fileSizeKb: 100,
  });
  const failed = uploadDoc(harness, alpha.kbCode, { docName: 'alpha 故障记录.txt', docType: 'TXT', fileSizeKb: 10 });
  const pending = uploadDoc(harness, alpha.kbCode, { docName: 'alpha 待解析.md', docType: 'MARKDOWN', fileSizeKb: 5 });
  const parsing = uploadDoc(harness, beta.kbCode, { docName: 'beta 解析中.pdf', fileSizeKb: 50 });
  patchDoc(harness, indexed.docCode, {
    docStatus: '已索引',
    lastIndexTime: '2026-12-29T10:00:00.000Z',
    indexDocId: 'idx-1',
    parseTaskId: 'TASK-1',
  });
  patchDoc(harness, failed.docCode, {
    docStatus: '解析失败',
    parseFailureReason: '解析器不可用',
    lastIndexTime: '2026-12-30T10:00:00.000Z',
    parseTaskId: 'TASK-2',
  });
  patchDoc(harness, parsing.docCode, { docStatus: '解析中', parseTaskId: 'TASK-3' });
  return { alpha, beta, ds, indexed, failed, pending, parsing };
}

describe('Q-02 / REP-02 查询口径', () => {
  it('返回 yaml 口径标识、11 列与默认分页', () => {
    const harness = createHarness();
    seed(harness);
    const view = harness.api.queryDocuments(ACTOR);
    expect(view.reportRef).toBe('REP-02');
    expect(view.behaviorRef).toBe('Q-02');
    expect(view.columns).toEqual(REP02_RESULT_COLUMNS);
    expect(view.columns).toHaveLength(11);
    expect(view.pageSize).toBe(20);
    expect(view.page).toBe(1);
    expect(view.total).toBe(4);
    expect(REP02_COLUMN_LABELS.fileSizeKb).toBe('文件大小(KB)');
  });

  it('默认排序：知识库名称 ASC、最后索引时间 DESC NULLS LAST、文档编码 ASC', () => {
    const harness = createHarness();
    const { indexed, failed, pending, parsing } = seed(harness);
    const rows = harness.api.queryDocuments(ACTOR).rows;
    expect(rows.map((row) => row.docCode)).toEqual([failed.docCode, indexed.docCode, pending.docCode, parsing.docCode]);
    expect(rows.map((row) => row.kbName)).toEqual(['alpha 库', 'alpha 库', 'alpha 库', 'beta 库']);
    expect(rows[2]?.lastIndexTime).toBeNull();
  });

  it('同库同索引时间按文档编码升序', () => {
    const harness = createHarness();
    const { alpha } = seed(harness);
    const extra = uploadDoc(harness, alpha.kbCode, { docName: 'alpha 同时间.pdf' });
    patchDoc(harness, extra.docCode, { docStatus: '已索引', lastIndexTime: '2026-12-30T10:00:00.000Z' });
    const rows = harness.api.queryDocuments(ACTOR, { kbCode: alpha.kbCode }).rows;
    const sameTime = rows.filter((row) => row.lastIndexTime === '2026-12-30T10:00:00.000Z');
    expect(sameTime.map((row) => row.docCode)).toEqual([...sameTime.map((row) => row.docCode)].sort());
  });

  it('C01~C06 条件逐项生效', () => {
    const harness = createHarness();
    const { alpha, beta, ds, indexed, failed } = seed(harness);
    expect(harness.api.queryDocuments(ACTOR, { kbCode: beta.kbCode }).total).toBe(1);
    expect(harness.api.queryDocuments(ACTOR, { dataSourceCode: ds.dataSourceCode }).total).toBe(1);
    expect(harness.api.queryDocuments(ACTOR, { docStatus: ['已索引', '解析失败'] }).total).toBe(2);
    expect(harness.api.queryDocuments(ACTOR, { docType: ['TXT'] }).rows.map((row) => row.docCode)).toEqual([failed.docCode]);
    expect(
      harness.api.queryDocuments(ACTOR, { indexFrom: '2026-12-30T00:00:00.000Z' }).rows.map((row) => row.docCode),
    ).toEqual([failed.docCode]);
    expect(
      harness.api.queryDocuments(ACTOR, { indexTo: '2026-12-29T23:59:59.000Z' }).rows.map((row) => row.docCode),
    ).toEqual([indexed.docCode]);
    expect(harness.api.queryDocuments(ACTOR, { indexFrom: '2026-12-01T00:00:00.000Z', indexTo: '2026-12-31T00:00:00.000Z' }).total).toBe(2);
    expect(harness.api.queryDocuments(ACTOR, { kbCode: alpha.kbCode, docStatus: ['待解析'] }).total).toBe(1);
  });

  it('增补条件：关键词模糊（大小写不敏感）与文件大小范围', () => {
    const harness = createHarness();
    seed(harness);
    expect(harness.api.queryDocuments(ACTOR, { keyword: 'ALPHA 产品' }).total).toBe(1);
    expect(harness.api.queryDocuments(ACTOR, { keyword: '  ' }).total).toBe(4);
    expect(harness.api.queryDocuments(ACTOR, { keyword: '不存在' }).total).toBe(0);
    expect(harness.api.queryDocuments(ACTOR, { fileSizeFrom: 50 }).total).toBe(2);
    expect(harness.api.queryDocuments(ACTOR, { fileSizeTo: 10 }).total).toBe(2);
    expect(harness.api.queryDocuments(ACTOR, { fileSizeFrom: 10, fileSizeTo: 50 }).total).toBe(2);
  });

  it('LEFT JOIN 缺失侧输出 null（无数据源、知识库已删除）', () => {
    const harness = createHarness();
    const { alpha, pending } = seed(harness);
    const row = harness.api.queryDocuments(ACTOR, { docStatus: ['待解析'] }).rows[0];
    expect(row?.docCode).toBe(pending.docCode);
    expect(row?.dataSourceName).toBeNull();
    expect(row?.parseTaskId).toBeNull();
    expect(row?.indexDocId).toBeNull();
    expect(row?.parseFailureReason).toBeNull();
    patchKb(harness, alpha.kbCode, { flag: 1 });
    expect(harness.api.queryDocuments(ACTOR, { docStatus: ['待解析'] }).rows[0]?.kbName).toBeNull();
  });

  it('汇总与分组基于过滤后全量结果集，不受分页影响', () => {
    const harness = createHarness();
    const { alpha, beta } = seed(harness);
    const view = harness.api.queryDocuments(ACTOR, { page: 1, pageSize: 1 });
    expect(view.rows).toHaveLength(1);
    expect(view.summary).toEqual({ totalDocs: 4, indexedDocs: 1, parsingDocs: 1, failedDocs: 1, deletingDocs: 0 });
    expect(view.groups).toHaveLength(2);
    const alphaGroup = view.groups.find((group) => group.kbCode === alpha.kbCode);
    expect(alphaGroup).toMatchObject({ kbName: 'alpha 库', totalDocs: 3, indexedDocs: 1, failedDocs: 1, parsingDocs: 0 });
    expect(view.groups.find((group) => group.kbCode === beta.kbCode)).toMatchObject({ totalDocs: 1, parsingDocs: 1 });
    const filtered = harness.api.queryDocuments(ACTOR, { docStatus: ['已索引'] });
    expect(filtered.summary).toEqual({ totalDocs: 1, indexedDocs: 1, parsingDocs: 0, failedDocs: 0, deletingDocs: 0 });
    expect(filtered.groups).toHaveLength(1);
  });

  it('作废中计入 deletingDocs（Slice 4 状态口径已就位）', () => {
    const harness = createHarness();
    const { pending } = seed(harness);
    patchDoc(harness, pending.docCode, { docStatus: '作废中' });
    expect(harness.api.queryDocuments(ACTOR).summary.deletingDocs).toBe(1);
  });

  it('空结果集返回零汇总与空分组', () => {
    const harness = createHarness();
    const view = harness.api.queryDocuments(ACTOR);
    expect(view.rows).toEqual([]);
    expect(view.total).toBe(0);
    expect(view.totalPages).toBe(1);
    expect(view.summary).toEqual({ totalDocs: 0, indexedDocs: 0, parsingDocs: 0, failedDocs: 0, deletingDocs: 0 });
    expect(view.groups).toEqual([]);
  });

  it('非法查询参数抛中文校验错误并带 REP-02 上下文', () => {
    const harness = createHarness();
    seed(harness);
    expect(messageOf(() => harness.api.queryDocuments(ACTOR, { docStatus: ['非法状态'] as never }))).toBe(
      '文档状态不在允许范围内',
    );
    expect(messageOf(() => harness.api.queryDocuments(ACTOR, { docType: ['EXE'] as never }))).toBe(
      '文档类型不在 DOC_TYPE 字典范围内',
    );
    expect(messageOf(() => harness.api.queryDocuments(ACTOR, { indexFrom: 'not-a-date' }))).toBe(
      '索引时间必须是合法时间字符串',
    );
    expect(messageOf(() => harness.api.queryDocuments(ACTOR, { indexTo: 'not-a-date' }))).toBe(
      '索引时间必须是合法时间字符串',
    );
    expect(messageOf(() => harness.api.queryDocuments(ACTOR, { fileSizeFrom: -1 }))).toBe('文件大小范围必须是非负数值');
    expect(messageOf(() => harness.api.queryDocuments(ACTOR, { fileSizeTo: Number.NaN }))).toBe(
      '文件大小范围必须是非负数值',
    );
    expect(messageOf(() => harness.api.queryDocuments(ACTOR, { pageSize: 101 }))).toBe('每页条数不得超过 100');
    try {
      harness.api.queryDocuments(ACTOR, { docType: ['EXE'] as never });
    } catch (error) {
      expect((error as { code: string }).code).toBe(ERROR_CODES.INVALID_QUERY_PARAM);
      expect((error as { details: { reportRef: string } }).details.reportRef).toBe('REP-02');
    }
  });
});

describe('Q-02 导出（过滤后全量结果集）', () => {
  it('CSV 带 UTF-8 BOM、CRLF 与逐字中文表头，行数不受分页限制', () => {
    const harness = createHarness();
    seed(harness);
    const result = harness.api.exportDocuments(ACTOR, { format: 'CSV', page: 1, pageSize: 1 });
    expect(result.format).toBe('CSV');
    expect(result.fileName).toBe('REP-02-知识库文档与索引状态.csv');
    expect(result.mimeType).toBe('text/csv;charset=utf-8');
    expect(result.rowCount).toBe(4);
    const text = Buffer.from(result.content).toString('utf8');
    expect(text.startsWith('﻿')).toBe(true);
    expect(text.replace(/^﻿/, '').split('\r\n')[0]).toBe(REP02_RESULT_COLUMNS.map((column) => REP02_COLUMN_LABELS[column]).join(','));
    expect(text.trim().split('\r\n')).toHaveLength(5);
    expect(text).toContain('解析器不可用');
  });

  it('CSV 对含逗号/引号/换行的字段按 RFC4180 转义', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    uploadDoc(harness, kb.kbCode, { docName: '含,逗号与"引号"的文档.pdf' });
    const text = Buffer.from(harness.api.exportDocuments(ACTOR, { format: 'CSV' }).content).toString('utf8');
    expect(text).toContain('"含,逗号与""引号""的文档.pdf"');
  });

  it('XLSX 为合法 ZIP 包并含工作表与逐字表头', () => {
    const harness = createHarness();
    seed(harness);
    const result = harness.api.exportDocuments(ACTOR, { format: 'XLSX' });
    expect(result.format).toBe('XLSX');
    expect(result.fileName).toBe('REP-02-知识库文档与索引状态.xlsx');
    expect(result.mimeType).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(result.rowCount).toBe(4);
    const bytes = Buffer.from(result.content);
    expect(bytes.subarray(0, 2).toString('latin1')).toBe('PK');
    const parts = readZipParts(result.content);
    expect([...parts.keys()]).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/worksheets/sheet1.xml',
    ]);
    expect(parts.get('xl/workbook.xml')).toContain('name="知识库文档与索引状态"');
    const rows = sheetRows(parts.get('xl/worksheets/sheet1.xml') as string);
    expect(rows[0]).toEqual(REP02_RESULT_COLUMNS.map((column) => REP02_COLUMN_LABELS[column]));
    expect(rows).toHaveLength(5);
    expect(rows[1]?.[0]).toBe('alpha 库');
    expect(rows[1]?.[8]).toBe('10');
    // 契约：null 值在 XLSX 中省略单元格，故待解析文档行只到 fileSizeKb 列
    const pendingRow = rows.find((row) => row[3] === 'alpha 待解析.md');
    expect(pendingRow?.[8]).toBe('5');
    expect(pendingRow).toHaveLength(9);
  });

  it('导出同样应用过滤条件，空结果集仍产出表头', () => {
    const harness = createHarness();
    seed(harness);
    expect(harness.api.exportDocuments(ACTOR, { format: 'CSV', docStatus: ['已索引'] }).rowCount).toBe(1);
    const empty = harness.api.exportDocuments(ACTOR, { format: 'CSV', keyword: '不存在' });
    expect(empty.rowCount).toBe(0);
    expect(Buffer.from(empty.content).toString('utf8').trim().split('\r\n')).toHaveLength(1);
  });

  it('非法导出格式与非法过滤参数被拒绝', () => {
    const harness = createHarness();
    expect(messageOf(() => harness.api.exportDocuments(ACTOR, { format: 'PDF' as never }))).toBe(
      '导出格式仅支持 XLSX 与 CSV',
    );
    expect(codeOf(() => harness.api.exportDocuments(ACTOR, { format: 'CSV', docStatus: ['非法'] as never }))).toBe(
      ERROR_CODES.INVALID_QUERY_PARAM,
    );
  });
});
