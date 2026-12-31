import { createZip } from './zip-writer.js';
import type { ExportCell } from './csv-writer.js';

/**
 * 最小 OOXML XLSX 写入器（纯 TS，零第三方依赖）。
 * 字符串走 inlineStr 以避免 sharedStrings 部件；数值走 <v>；null 省略单元格。
 * 未经真实 Excel 打开验证，正确性以 ZIP 结构 + 部件 XML 回读断言为准。
 */

export interface XlsxSheet {
  readonly name: string;
  readonly headers: readonly string[];
  readonly rows: readonly (readonly ExportCell[])[];
}

const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const MAIN_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG_REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** 0 → A、25 → Z、26 → AA */
export function columnName(index: number): string {
  let remaining = index;
  let name = '';
  do {
    name = String.fromCharCode(65 + (remaining % 26)) + name;
    remaining = Math.floor(remaining / 26) - 1;
  } while (remaining >= 0);
  return name;
}

function cellXml(reference: string, value: ExportCell): string {
  if (value === null) return '';
  if (typeof value === 'number') return `<c r="${reference}"><v>${value}</v></c>`;
  return `<c r="${reference}" t="inlineStr"><is><t>${escapeXml(value)}</t></is></c>`;
}

function rowXml(rowNumber: number, values: readonly ExportCell[]): string {
  const cells = values
    .map((value, index) => cellXml(`${columnName(index)}${rowNumber}`, value))
    .join('');
  return `<row r="${rowNumber}">${cells}</row>`;
}

function sheetXml(sheet: XlsxSheet): string {
  const rows = [sheet.headers as readonly ExportCell[], ...sheet.rows]
    .map((values, index) => rowXml(index + 1, values))
    .join('');
  return `${XML_DECL}<worksheet xmlns="${MAIN_NS}"><sheetData>${rows}</sheetData></worksheet>`;
}

export function buildXlsx(sheet: XlsxSheet): Uint8Array {
  return buildXlsxWorkbook([sheet]);
}

/** 多工作表工作簿（REP-06 导出「对象实例」「链接实例」两个工作表） */
export function buildXlsxWorkbook(sheets: readonly XlsxSheet[]): Uint8Array {
  const sheetOverrides = sheets
    .map(
      (_, index) =>
        `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join('');
  const contentTypes =
    `${XML_DECL}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    sheetOverrides +
    '</Types>';
  const rootRels =
    `${XML_DECL}<Relationships xmlns="${PKG_REL_NS}">` +
    `<Relationship Id="rId1" Type="${REL_NS}/officeDocument" Target="xl/workbook.xml"/>` +
    '</Relationships>';
  const workbook =
    `${XML_DECL}<workbook xmlns="${MAIN_NS}" xmlns:r="${REL_NS}">` +
    `<sheets>${sheets
      .map(
        (sheet, index) =>
          `<sheet name="${escapeXml(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`,
      )
      .join('')}</sheets>` +
    '</workbook>';
  const workbookRels =
    `${XML_DECL}<Relationships xmlns="${PKG_REL_NS}">` +
    sheets
      .map(
        (_, index) =>
          `<Relationship Id="rId${index + 1}" Type="${REL_NS}/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`,
      )
      .join('') +
    '</Relationships>';

  return createZip([
    { name: '[Content_Types].xml', content: new Uint8Array(Buffer.from(contentTypes, 'utf8')) },
    { name: '_rels/.rels', content: new Uint8Array(Buffer.from(rootRels, 'utf8')) },
    { name: 'xl/workbook.xml', content: new Uint8Array(Buffer.from(workbook, 'utf8')) },
    { name: 'xl/_rels/workbook.xml.rels', content: new Uint8Array(Buffer.from(workbookRels, 'utf8')) },
    ...sheets.map((sheet, index) => ({
      name: `xl/worksheets/sheet${index + 1}.xml`,
      content: new Uint8Array(Buffer.from(sheetXml(sheet), 'utf8')),
    })),
  ]);
}
