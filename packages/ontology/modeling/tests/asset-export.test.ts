import { inflateRawSync } from 'node:zlib';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  REP01_COLUMN_LABELS,
  REP01_EXPORT_FORMATS,
  REP01_RESULT_COLUMNS,
  isDomainError,
} from '@ontology-harness/contracts';
import { OntologyApi } from '../src/api/ontology-api.js';
import { createMemoryStore, type MemoryOntologyStore } from '../src/repository/repository.js';
import {
  ASSET_EXPORT_FILE_STEM,
  ASSET_EXPORT_SHEET_NAME,
  AssetExportService,
} from '../src/services/asset-export-service.js';
import { buildCsv } from '../src/services/export/csv-writer.js';
import { columnName, escapeXml } from '../src/services/export/xlsx-writer.js';
import { crc32 } from '../src/services/export/zip-writer.js';
import { ACTOR, VALID_ELEMENTS, actorAt } from './helpers.js';

const NO_PERM_ACTOR = { actorId: 'outsider', roles: ['ROLE-UNKNOWN'], now: '2026-01-01T00:00:00.000Z' };
const T_A = '2026-01-01T00:00:00.000Z';
const T_A_REL = '2026-01-05T00:00:00.000Z';
const T_B = '2026-02-01T00:00:00.000Z';
const T_C = '2026-03-01T00:00:00.000Z';

/** 含逗号与双引号的名称，用于验证 RFC4180 转义 */
const TRICKY_NAME = '物料,清单"甲"';

let store: MemoryOntologyStore;
let api: OntologyApi;
let codeA: string;
let codeB: string;
let codeC: string;

beforeEach(() => {
  store = createMemoryStore();
  api = new OntologyApi(store);

  const a = api.createModel(actorAt(T_A), {
    modelName: '供应链本体',
    businessDomain: '供应链',
    businessOwner: '张三',
    elementDefinitions: VALID_ELEMENTS,
  });
  codeA = a.modelCode;
  api.validateModel(actorAt(T_A), { modelCode: codeA });
  api.publishModel(actorAt(T_A_REL), { modelCode: codeA, releaseVersionNo: 'v1.0' });

  const b = api.createModel(actorAt(T_B), {
    modelName: TRICKY_NAME,
    businessDomain: '生产',
    elementDefinitions: VALID_ELEMENTS,
  });
  codeB = b.modelCode;

  const c = api.createModel(actorAt(T_C), { modelName: '供应链草稿', businessDomain: '供应链' });
  codeC = c.modelCode;
});

function codeOf(action: () => unknown): string {
  try {
    action();
  } catch (error) {
    return isDomainError(error) ? error.code : String(error);
  }
  return 'NO_ERROR';
}

/** 按中央目录解析 ZIP，并校验每个部件的 CRC 与解压后字节 */
function readZip(bytes: Uint8Array): Map<string, string> {
  const buf = Buffer.from(bytes);
  const eocd = buf.length - 22;
  expect(buf.readUInt32LE(eocd)).toBe(0x06054b50);
  const count = buf.readUInt16LE(eocd + 10);
  const centralSize = buf.readUInt32LE(eocd + 12);
  const centralOffset = buf.readUInt32LE(eocd + 16);
  expect(centralOffset + centralSize).toBe(eocd);

  const parts = new Map<string, string>();
  let cursor = centralOffset;
  for (let index = 0; index < count; index += 1) {
    expect(buf.readUInt32LE(cursor)).toBe(0x02014b50);
    const method = buf.readUInt16LE(cursor + 10);
    const expectedCrc = buf.readUInt32LE(cursor + 16);
    const compressedSize = buf.readUInt32LE(cursor + 20);
    const nameLength = buf.readUInt16LE(cursor + 28);
    const extraLength = buf.readUInt16LE(cursor + 30);
    const commentLength = buf.readUInt16LE(cursor + 32);
    const localOffset = buf.readUInt32LE(cursor + 42);
    const name = buf.subarray(cursor + 46, cursor + 46 + nameLength).toString('utf8');

    expect(buf.readUInt32LE(localOffset)).toBe(0x04034b50);
    expect(method).toBe(8);
    const localNameLength = buf.readUInt16LE(localOffset + 26);
    const localExtraLength = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const raw = inflateRawSync(buf.subarray(dataStart, dataStart + compressedSize));
    expect(crc32(new Uint8Array(raw))).toBe(expectedCrc);
    parts.set(name, raw.toString('utf8'));

    cursor += 46 + nameLength + extraLength + commentLength;
  }
  expect(cursor).toBe(eocd);
  expect(parts.size).toBe(count);
  return parts;
}

/** 按单元格引用还原列位置（省略的空值单元格补空串），使断言与 yaml 列序对齐 */
function sheetRows(xml: string): string[][] {
  const rows: string[][] = [];
  for (const rowMatch of xml.matchAll(/<row r="\d+">([\s\S]*?)<\/row>/g)) {
    const cells: string[] = [];
    for (const cellMatch of rowMatch[1]!.matchAll(/<c r="([A-Z]+)\d+"[^>]*>([\s\S]*?)<\/c>/g)) {
      let column = 0;
      for (const letter of cellMatch[1]!) {
        column = column * 26 + (letter.charCodeAt(0) - 64);
      }
      const inner = cellMatch[2]!;
      const text = /<t>([\s\S]*?)<\/t>/.exec(inner);
      const numeric = /<v>([\s\S]*?)<\/v>/.exec(inner);
      while (cells.length < column - 1) cells.push('');
      cells[column - 1] = text ? text[1]! : numeric ? numeric[1]! : '';
    }
    rows.push(cells);
  }
  return rows;
}

describe('OPEN-04 CSV 导出', () => {
  it('文件名、MIME 与 rowCount 取自契约常量与过滤后全量结果集', () => {
    const meta = REP01_EXPORT_FORMATS.find((item) => item.format === 'CSV')!;
    const view = api.exportAssetList(ACTOR, { format: 'CSV', page: 1, pageSize: 1 });
    expect(view.format).toBe('CSV');
    expect(view.fileName).toBe(`${ASSET_EXPORT_FILE_STEM}.${meta.extension}`);
    expect(view.mimeType).toBe(meta.mimeType);
    expect(view.rowCount).toBe(3);
    expect(view.content).toBeInstanceOf(Uint8Array);
  });

  it('UTF-8 BOM 开头、CRLF 换行、表头为中文列标签且列序与 yaml 一致', () => {
    const text = Buffer.from(api.exportAssetList(ACTOR, { format: 'CSV' }).content).toString('utf8');
    expect(text.startsWith('﻿')).toBe(true);
    expect(text.endsWith('\r\n')).toBe(true);
    expect(text).not.toMatch(/[^\r]\n/);
    const lines = text.slice(1).trimEnd().split('\r\n');
    expect(lines[0]).toBe(REP01_RESULT_COLUMNS.map((column) => REP01_COLUMN_LABELS[column]).join(','));
    expect(lines).toHaveLength(4);
  });

  it('行值与 Q-01 查询结果逐字段一致，空值导出为空串', () => {
    const query = api.queryAssetList(ACTOR);
    const text = Buffer.from(api.exportAssetList(ACTOR, { format: 'CSV' }).content).toString('utf8');
    const lines = text.slice(1).trimEnd().split('\r\n');
    const rowC = lines.find((line) => line.startsWith(codeC))!;
    const cellsC = rowC.split(',');
    expect(cellsC[4]).toBe('');
    expect(cellsC[8]).toBe('');
    const recordC = query.rows.find((row) => row.modelCode === codeC)!;
    expect(recordC.currentVersionNo).toBeNull();
    expect(recordC.businessOwner).toBeNull();
    expect(cellsC[6]).toBe(String(recordC.elementCount));
    expect(cellsC[7]).toBe(String(recordC.releaseCount));
    const rowA = lines.find((line) => line.startsWith(codeA))!;
    expect(rowA.split(',')[8]).toBe('张三');
    expect(lines.slice(1).map((line) => line.split(',')[0])).toEqual(
      query.rows.map((row) => row.modelCode),
    );
  });

  it('含逗号与双引号的字段加引号并把双引号转义为两个', () => {
    const text = Buffer.from(api.exportAssetList(ACTOR, { format: 'CSV' }).content).toString('utf8');
    expect(text).toContain(`"${TRICKY_NAME.replace(/"/g, '""')}"`);
  });

  it('过滤条件与排序在导出中同样生效', () => {
    const view = api.exportAssetList(ACTOR, { format: 'CSV', businessDomain: '生产' });
    expect(view.rowCount).toBe(1);
    const text = Buffer.from(view.content).toString('utf8');
    expect(text).toContain(codeB);
    expect(text).not.toContain(codeA);
  });

  it('空结果集仍导出 BOM + 表头', () => {
    const view = api.exportAssetList(ACTOR, { format: 'CSV', modelKeyword: '不存在' });
    expect(view.rowCount).toBe(0);
    const text = Buffer.from(view.content).toString('utf8');
    expect(text.slice(1).trimEnd().split('\r\n')).toHaveLength(1);
  });
});

describe('OPEN-04 XLSX 导出', () => {
  it('产出可解析的 OOXML 包：五个部件齐备且 CRC 校验通过', () => {
    const meta = REP01_EXPORT_FORMATS.find((item) => item.format === 'XLSX')!;
    const view = api.exportAssetList(ACTOR, { format: 'XLSX' });
    expect(view.fileName).toBe(`${ASSET_EXPORT_FILE_STEM}.${meta.extension}`);
    expect(view.mimeType).toBe(meta.mimeType);
    expect(view.rowCount).toBe(3);
    const parts = readZip(view.content);
    expect([...parts.keys()]).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/worksheets/sheet1.xml',
    ]);
    expect(parts.get('[Content_Types].xml')).toContain('spreadsheetml.sheet.main+xml');
    expect(parts.get('_rels/.rels')).toContain('Target="xl/workbook.xml"');
    expect(parts.get('xl/_rels/workbook.xml.rels')).toContain('Target="worksheets/sheet1.xml"');
    expect(parts.get('xl/workbook.xml')).toContain(`name="${ASSET_EXPORT_SHEET_NAME}"`);
  });

  it('工作表首行为中文表头，数据行数等于过滤后全量行数（不受分页限制）', () => {
    const parts = readZip(api.exportAssetList(ACTOR, { format: 'XLSX', page: 1, pageSize: 1 }).content);
    const rows = sheetRows(parts.get('xl/worksheets/sheet1.xml')!);
    expect(rows).toHaveLength(4);
    expect(rows[0]).toEqual(REP01_RESULT_COLUMNS.map((column) => REP01_COLUMN_LABELS[column]));
    expect(rows.slice(1).map((row) => row[0])).toEqual(
      api.queryAssetList(ACTOR).rows.map((row) => row.modelCode),
    );
  });

  it('数值列走 <v>、文本列走 inlineStr、空值省略单元格', () => {
    const parts = readZip(api.exportAssetList(ACTOR, { format: 'XLSX' }).content);
    const xml = parts.get('xl/worksheets/sheet1.xml')!;
    const rows = sheetRows(xml);
    const rowIndexC = rows.findIndex((row) => row[0] === codeC);
    expect(rowIndexC).toBeGreaterThan(0);
    const rowNumberC = rowIndexC + 1;
    expect(xml).toContain(`<c r="G${rowNumberC}"><v>`);
    expect(xml).toContain(`<c r="B${rowNumberC}" t="inlineStr">`);
    expect(xml).not.toContain(`<c r="E${rowNumberC}"`);
    expect(xml).not.toContain(`<c r="I${rowNumberC}"`);
    const recordC = api.queryAssetList(ACTOR).rows.find((row) => row.modelCode === codeC)!;
    expect(rows[rowIndexC]![6]).toBe(String(recordC.elementCount));
  });

  it('XML 特殊字符被转义，含引号的名称不破坏包结构', () => {
    const parts = readZip(api.exportAssetList(ACTOR, { format: 'XLSX', businessDomain: '生产' }).content);
    const xml = parts.get('xl/worksheets/sheet1.xml')!;
    expect(xml).toContain('物料,清单&quot;甲&quot;');
    expect(xml).not.toContain('<t>物料,清单"甲"</t>');
  });

  it('同参数两次导出字节完全一致（时间戳固定，可复现）', () => {
    const first = api.exportAssetList(ACTOR, { format: 'XLSX' }).content;
    const second = api.exportAssetList(ACTOR, { format: 'XLSX' }).content;
    expect(Buffer.from(first).equals(Buffer.from(second))).toBe(true);
  });
});

describe('导出异常与权限边界', () => {
  it('不支持的格式报中文提示与 INVALID_QUERY_PARAM', () => {
    const service = new AssetExportService(store);
    expect(() =>
      service.exportAssetList({ format: 'PDF' as never }),
    ).toThrowError('导出格式只支持 XLSX 或 CSV');
    expect(codeOf(() => service.exportAssetList({ format: 'PDF' as never }))).toBe(
      ERROR_CODES.INVALID_QUERY_PARAM,
    );
    expect(codeOf(() => service.exportAssetList({ format: '' as never }))).toBe(
      ERROR_CODES.INVALID_QUERY_PARAM,
    );
  });

  it('非法过滤参数在生成字节前就被拒绝', () => {
    expect(() => api.exportAssetList(ACTOR, { format: 'CSV', releasedFrom: '不是日期' })).toThrowError(
      '时间参数必须是可解析的日期时间字符串',
    );
    expect(() => api.exportAssetList(ACTOR, { format: 'CSV', pageSize: 101 })).not.toThrow();
  });

  it('无 PERM-Q-01 时拒绝导出', () => {
    expect(codeOf(() => api.exportAssetList(NO_PERM_ACTOR, { format: 'CSV' }))).toBe(
      ERROR_CODES.PERMISSION_DENIED,
    );
    expect(() => api.exportAssetList(NO_PERM_ACTOR, { format: 'CSV' })).toThrowError('所需的权限');
  });

  it('逻辑删除模型不进入导出', () => {
    api.deleteDraft(ACTOR, { modelCode: codeC });
    expect(api.exportAssetList(ACTOR, { format: 'CSV' }).rowCount).toBe(2);
    expect(api.exportAssetList(ACTOR, { format: 'XLSX' }).rowCount).toBe(2);
  });
});

describe('纯 TS 导出写入器单元口径', () => {
  it('CSV 字段转义：逗号、双引号、CR/LF 加引号，null 输出空串', () => {
    const text = Buffer.from(
      buildCsv(['甲', '乙'], [['a,b', 'c"d'], ['e\nf', null], [1, 'g\rh']]),
    ).toString('utf8');
    expect(text).toBe('﻿甲,乙\r\n"a,b","c""d"\r\n"e\nf",\r\n1,"g\rh"\r\n');
  });

  it('XLSX 列名：A、Z、AA、AB、AZ、BA', () => {
    expect([0, 25, 26, 27, 51, 52].map(columnName)).toEqual(['A', 'Z', 'AA', 'AB', 'AZ', 'BA']);
  });

  it('XML 转义覆盖五个特殊字符', () => {
    expect(escapeXml('&<>"\'')).toBe('&amp;&lt;&gt;&quot;&apos;');
  });

  it('CRC32 与标准校验向量一致', () => {
    expect(crc32(new Uint8Array(Buffer.from('123456789', 'utf8')))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });
});