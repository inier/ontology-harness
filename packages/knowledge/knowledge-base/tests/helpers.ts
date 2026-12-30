import { inflateRawSync } from 'node:zlib';
import { expect } from 'vitest';
import {
  InMemoryKnowledgeEventSink,
  EventOnlyKnowledgeBaseBindingPort,
  type KnowledgeBaseView,
  type KnowledgeDataSourceView,
  type KnowledgeDocumentView,
} from '@ontology-harness/contracts';
import { KnowledgeApi, type KnowledgeApiDependencies } from '../src/api/knowledge-api.js';
import type { ActorContext } from '../src/dtos/index.js';
import { LocalCredentialCipher } from '../src/integrations/credential-cipher.js';
import { LocalDataSourceProvider } from '../src/integrations/local-data-source-provider.js';
import { LocalVectorIndexProvider } from '../src/integrations/local-index-provider.js';
import { LocalIndexStore } from '../src/integrations/local-index-store.js';
import { LocalParseProvider } from '../src/integrations/local-parse-provider.js';
import { LocalRetrievalProvider } from '../src/integrations/local-retrieval-provider.js';
import { UnavailableGraphRetrievalProvider } from '../src/integrations/unavailable-graph-provider.js';
import { createMemoryKnowledgeStore, type MemoryKnowledgeStore } from '../src/repository/repository.js';
import type { KnowledgeBaseRecord, KnowledgeDocumentRecord } from '../src/models/index.js';
import { crc32 } from '../src/services/export/zip-writer.js';

export const ACTOR: ActorContext = { actorId: 'kb-admin', roles: ['ROLE-02'], now: '2026-12-30T10:00:00.000Z' };
export const INDEXER: ActorContext = { actorId: 'kb-indexer', roles: ['ROLE-AUTO-02'], now: '2026-12-30T10:05:00.000Z' };
export const NO_ROLE: ActorContext = { actorId: 'guest', roles: [] };

export const TEST_SECRET = 'unit-test-secret';

export interface Harness {
  store: MemoryKnowledgeStore;
  api: KnowledgeApi;
  events: InMemoryKnowledgeEventSink;
  indexStore: LocalIndexStore;
}

export function createHarness(overrides: Partial<KnowledgeApiDependencies> = {}): Harness {
  const store = createMemoryKnowledgeStore();
  const events = new InMemoryKnowledgeEventSink();
  const indexStore = new LocalIndexStore();
  const api = new KnowledgeApi(store, {
    cipher: new LocalCredentialCipher(TEST_SECRET),
    parseProvider: new LocalParseProvider(),
    indexProvider: new LocalVectorIndexProvider(indexStore),
    dataSourceProvider: new LocalDataSourceProvider(),
    retrievalProvider: new LocalRetrievalProvider(indexStore, (docCode) =>
      store.documents.list().find((doc) => doc.docCode === docCode)?.docType,
    ),
    graphProvider: new UnavailableGraphRetrievalProvider(),
    bindingPort: new EventOnlyKnowledgeBaseBindingPort(events),
    ...overrides,
  });
  return { store, api, events, indexStore };
}

export function createKb(harness: Harness, kbName = '产品知识库'): KnowledgeBaseView {
  return harness.api.saveKnowledgeBase(ACTOR, { kbName });
}

export function createEnabledKb(harness: Harness, kbName = '产品知识库'): KnowledgeBaseView {
  const kb = createKb(harness, kbName);
  harness.api.toggleKnowledgeBase(ACTOR, { kbCode: kb.kbCode, action: '启用' });
  return harness.api.getKnowledgeBase(ACTOR, { kbCode: kb.kbCode });
}

export function createUploadDataSource(harness: Harness, kbCode: string): KnowledgeDataSourceView {
  return harness.api.saveDataSource(ACTOR, {
    kbCode,
    dataSourceName: '手工上传',
    accessType: '文件上传',
    accessConfig: '{"bucket":"local"}',
  });
}

export function createPullDataSource(harness: Harness, kbCode: string, documents: unknown[] = []): KnowledgeDataSourceView {
  return harness.api.saveDataSource(ACTOR, {
    kbCode,
    dataSourceName: '远端拉取',
    accessType: 'API 拉取',
    accessConfig: JSON.stringify({ endpoint: 'https://example.invalid/api', token: 'secret-token', documents }),
  });
}

export function uploadDoc(
  harness: Harness,
  kbCode: string,
  overrides: Partial<Parameters<KnowledgeApi['uploadDocument']>[1]> = {},
): KnowledgeDocumentView {
  return harness.api.uploadDocument(ACTOR, {
    kbCode,
    docName: '产品说明.pdf',
    docType: 'PDF',
    fileSource: 'local/product.pdf',
    fileSizeKb: 12.5,
    content: '本体驱动 Harness 知识库链路说明。',
    ...overrides,
  }).document;
}

export function codeOf(action: () => unknown): string {
  try {
    action();
  } catch (error) {
    return typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code)
      : String(error);
  }
  return 'NO_ERROR';
}

export function messageOf(action: () => unknown): string {
  try {
    action();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return 'NO_ERROR';
}

/** 直接改写仓储记录，用于构造前置状态/异常统计等测试夹具 */
export function patchKb(harness: Harness, kbCode: string, patch: Partial<KnowledgeBaseRecord>): KnowledgeBaseRecord {
  const record = harness.store.knowledgeBases.list().find((item) => item.kbCode === kbCode);
  if (!record) throw new Error(`测试夹具知识库不存在：${kbCode}`);
  const updated = { ...record, ...patch };
  harness.store.knowledgeBases.update(updated);
  return updated;
}

export function patchDoc(harness: Harness, docCode: string, patch: Partial<KnowledgeDocumentRecord>): KnowledgeDocumentRecord {
  const record = harness.store.documents.list().find((item) => item.docCode === docCode);
  if (!record) throw new Error(`测试夹具文档不存在：${docCode}`);
  const updated = { ...record, ...patch };
  harness.store.documents.update(updated);
  return updated;
}

/** 按中央目录解析导出 ZIP，逐部件校验 CRC 与解压字节（导出正确性以部件回读为准） */
export function readZipParts(bytes: Uint8Array): Map<string, string> {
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

/** 按单元格引用还原列位置（null 省略的单元格补空串），使断言与 yaml 列序对齐 */
export function sheetRows(xml: string): string[][] {
  const rows: string[][] = [];
  for (const rowMatch of xml.matchAll(/<row r="\d+">([\s\S]*?)<\/row>/g)) {
    const cells: string[] = [];
    for (const cellMatch of (rowMatch[1] as string).matchAll(/<c r="([A-Z]+)\d+"[^>]*>([\s\S]*?)<\/c>/g)) {
      let column = 0;
      for (const letter of cellMatch[1] as string) {
        column = column * 26 + (letter.charCodeAt(0) - 64);
      }
      const inner = cellMatch[2] as string;
      const text = /<t>([\s\S]*?)<\/t>/.exec(inner);
      const numeric = /<v>([\s\S]*?)<\/v>/.exec(inner);
      while (cells.length < column - 1) cells.push('');
      cells[column - 1] = text ? (text[1] as string) : numeric ? (numeric[1] as string) : '';
    }
    rows.push(cells);
  }
  return rows;
}
