/** 导出单元格取值：null 表示空值（CSV 空串、XLSX 省略单元格） */
export type ExportCell = string | number | null;

const UTF8_BOM = '﻿';

function csvField(value: ExportCell): string {
  if (value === null) return '';
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** RFC4180 CSV：UTF-8 BOM + CRLF 换行，含逗号/引号/换行的字段加引号并转义双引号 */
export function buildCsv(
  headers: readonly string[],
  rows: readonly (readonly ExportCell[])[],
): Uint8Array {
  const lines = [headers, ...rows].map((row) => row.map(csvField).join(','));
  return new Uint8Array(Buffer.from(`${UTF8_BOM}${lines.join('\r\n')}\r\n`, 'utf8'));
}
