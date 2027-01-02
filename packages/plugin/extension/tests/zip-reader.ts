import { inflateRawSync } from 'node:zlib';
import { crc32 } from '../src/services/export/zip-writer.js';

/**
 * D5 测试用最小 ZIP/OOXML 回读器（纯 TS + Node 内置 zlib，零第三方依赖）。
 * 按 EOCD / 中央目录 / 本地文件头解析并校验 CRC，供 XLSX 导出断言直接检查部件与单元格。
 */
export interface ZipParts {
  readonly names: string[];
  readonly parts: ReadonlyMap<string, string>;
}

export function readZipParts(bytes: Uint8Array): ZipParts {
  const buf = Buffer.from(bytes);
  if (buf.length < 22) throw new Error('ZIP 字节不足 22 字节，缺少 EOCD');
  const eocd = buf.length - 22;
  if (buf.readUInt32LE(eocd) !== 0x06054b50) throw new Error('ZIP 缺少 EOCD 签名');
  const count = buf.readUInt16LE(eocd + 10);
  const centralSize = buf.readUInt32LE(eocd + 12);
  const centralOffset = buf.readUInt32LE(eocd + 16);
  if (centralOffset + centralSize !== eocd) throw new Error('ZIP 中央目录偏移与 EOCD 不一致');

  const parts = new Map<string, string>();
  const names: string[] = [];
  let cursor = centralOffset;
  for (let index = 0; index < count; index += 1) {
    if (buf.readUInt32LE(cursor) !== 0x02014b50) throw new Error(`ZIP 第 ${index} 个中央目录签名错误`);
    const method = buf.readUInt16LE(cursor + 10);
    if (method !== 8) throw new Error(`ZIP 部件 ${index} 压缩方法非 deflate：${method}`);
    const expectedCrc = buf.readUInt32LE(cursor + 16);
    const compressedSize = buf.readUInt32LE(cursor + 20);
    const uncompressedSize = buf.readUInt32LE(cursor + 24);
    const nameLength = buf.readUInt16LE(cursor + 28);
    const extraLength = buf.readUInt16LE(cursor + 30);
    const commentLength = buf.readUInt16LE(cursor + 32);
    const localOffset = buf.readUInt32LE(cursor + 42);
    const name = buf.subarray(cursor + 46, cursor + 46 + nameLength).toString('utf8');

    if (buf.readUInt32LE(localOffset) !== 0x04034b50) throw new Error(`ZIP 部件 ${name} 本地文件头签名错误`);
    const localNameLength = buf.readUInt16LE(localOffset + 26);
    const localExtraLength = buf.readUInt16LE(localOffset + 28);
    const localName = buf
      .subarray(localOffset + 30, localOffset + 30 + localNameLength)
      .toString('utf8');
    if (localName !== name) throw new Error(`ZIP 部件本地名与中央目录不一致：${localName} != ${name}`);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const raw = inflateRawSync(buf.subarray(dataStart, dataStart + compressedSize));
    if (raw.length !== uncompressedSize) {
      throw new Error(`ZIP 部件 ${name} 解压长度不符：${raw.length} != ${uncompressedSize}`);
    }
    if (crc32(new Uint8Array(raw)) !== expectedCrc) throw new Error(`ZIP 部件 ${name} CRC 校验失败`);
    names.push(name);
    parts.set(name, raw.toString('utf8'));

    cursor += 46 + nameLength + extraLength + commentLength;
  }
  if (cursor !== eocd) throw new Error('ZIP 中央目录游标未对齐 EOCD');
  if (parts.size !== count) throw new Error(`ZIP 部件数量不符：${parts.size} != ${count}`);
  return { names, parts };
}

/** 按单元格引用还原列位置（省略的空值单元格补空串），使断言与 14 列口径逐列对齐 */
export function sheetRows(xml: string): string[][] {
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
  const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
  return rows.map((row) => [...row, ...Array.from({ length: width - row.length }, () => '')]);
}

export function sheetXml(parts: ZipParts): string {
  const xml = parts.parts.get('xl/worksheets/sheet1.xml');
  if (xml === undefined) throw new Error('XLSX 缺少 xl/worksheets/sheet1.xml');
  return xml;
}
