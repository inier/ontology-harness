import { inflateRawSync } from 'node:zlib';
import { expect } from 'vitest';
import {
  createBaseRecord,
  type CorrectionMemoryView,
  type FreshnessAssetView,
  type FreshnessListCommand,
  type FreshnessRefreshCommand,
  type FreshnessRefreshView,
  type FreshnessRunTaskCommand,
  type FreshnessRunTaskView,
  type FreshnessScanResult,
  type KnowledgeFreshnessReadPort,
  type KnowledgeFreshnessSnapshot,
  type KnowledgeFreshnessSnapshotCommand,
  type PagedView,
} from '@ontology-harness/contracts';
import type { ActorContext } from '../src/dtos/index.js';
import type { CorrectionMemoryRecord } from '../src/models/correction-memory.js';
import { MemoryGovernanceStore } from '../src/repository/repository.js';

export const ROLE_ADMIN: ActorContext = {
  actorId: 'gov-admin',
  roles: ['ROLE-02'],
  now: '2027-01-02T00:00:00.000Z',
};
export const ROLE_READER: ActorContext = {
  actorId: 'gov-reader',
  roles: ['ROLE-03'],
  now: '2027-01-02T00:00:00.000Z',
};
export const ROLE_MEMORY: ActorContext = {
  actorId: 'gov-memory',
  roles: ['ROLE-04'],
  now: '2027-01-02T00:00:00.000Z',
};
export const ROLE_OPERATOR: ActorContext = {
  actorId: 'gov-operator',
  roles: ['ROLE-01'],
  now: '2027-01-02T00:00:00.000Z',
};
export const NO_ROLE: ActorContext = { actorId: 'guest', roles: [], now: '2027-01-02T00:00:00.000Z' };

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

export function detailsOf(action: () => unknown): Record<string, unknown> | undefined {
  try {
    action();
  } catch (error) {
    return typeof error === 'object' && error !== null && 'details' in error
      ? ((error as { details: unknown }).details as Record<string, unknown>)
      : undefined;
  }
  return undefined;
}

export function emptySnapshot(overrides: Partial<KnowledgeFreshnessSnapshot> = {}): KnowledgeFreshnessSnapshot {
  return {
    totalAssets: 0,
    labeledAssets: 0,
    freshCount: 0,
    pendingCount: 0,
    expiredCount: 0,
    unlabeledCount: 0,
    staleRatio: 0,
    pendingRefreshTaskCount: 0,
    staleAssetCount: 0,
    objectTotal: 0,
    objectDrifted: 0,
    linkTotal: 0,
    linkDrifted: 0,
    basisAssetCount: 0,
    driftedAssetCount: 0,
    driftRatio: 0,
    confidenceBuckets: {
      '[0,0.6)': 0,
      '[0.6,0.8)': 0,
      '[0.8,1)': 0,
      '=1': 0,
      未标注: 0,
    },
    confidenceTotalLabeled: 0,
    confidenceUnlabeled: 0,
    ...overrides,
  };
}

export function assetView(overrides: Partial<FreshnessAssetView> = {}): FreshnessAssetView {
  return {
    assetType: '文档',
    assetId: 'DOC-0001',
    assetName: '说明.pdf',
    kbCode: 'KB-0001',
    docCode: 'DOC-0001',
    status: '新鲜',
    verifiedAtCaliber: 'lastVerifiedAt',
    freshnessTtlDays: 90,
    missingData: false,
    ...overrides,
  };
}

export interface FreshnessPortCalls {
  snapshot: KnowledgeFreshnessSnapshotCommand[];
  listAssets: FreshnessListCommand[];
  scan: { readonly now?: string }[];
  refresh: FreshnessRefreshCommand[];
  runRefreshTasks: FreshnessRunTaskCommand[];
}

export interface RecordingFreshnessPort extends KnowledgeFreshnessReadPort {
  calls: FreshnessPortCalls;
  pages: PagedView<FreshnessAssetView>[];
  pageResponder: ((input: FreshnessListCommand) => PagedView<FreshnessAssetView>) | undefined;
  snapshotValue: KnowledgeFreshnessSnapshot;
  refreshValue: FreshnessRefreshView | undefined;
  runValue: FreshnessRunTaskView | undefined;
  scanValue: FreshnessScanResult | undefined;
  snapshotError: unknown;
}

export function createRecordingFreshnessPort(
  snapshotValue: KnowledgeFreshnessSnapshot = emptySnapshot(),
): RecordingFreshnessPort {
  const port: RecordingFreshnessPort = {
    calls: { snapshot: [], listAssets: [], scan: [], refresh: [], runRefreshTasks: [] },
    pages: [],
    pageResponder: undefined,
    snapshotValue,
    refreshValue: undefined,
    runValue: undefined,
    scanValue: undefined,
    snapshotError: undefined,
    snapshot(input = {}) {
      port.calls.snapshot.push(input);
      if (port.snapshotError !== undefined) throw port.snapshotError;
      return port.snapshotValue;
    },
    listAssets(input) {
      port.calls.listAssets.push(input);
      if (port.pageResponder !== undefined) return port.pageResponder(input);
      return port.pages.shift() ?? { rows: [], total: 0, page: input.page ?? 1, pageSize: input.pageSize ?? 20, totalPages: 1 };
    },
    scan(input) {
      port.calls.scan.push(input);
      return (
        port.scanValue ?? {
          scannedAt: input.now ?? '2027-01-02T00:00:00.000Z',
          scannedCount: 0,
          freshCount: 0,
          pendingCount: 0,
          expiredCount: 0,
          unlabeledCount: 0,
          updatedAssetIds: [],
        }
      );
    },
    refresh(input) {
      port.calls.refresh.push(input);
      if (port.refreshValue === undefined) throw new Error('refreshValue 未设置');
      return port.refreshValue;
    },
    runRefreshTasks(input) {
      port.calls.runRefreshTasks.push(input);
      return port.runValue ?? { tasks: [], refreshedCount: 0, failedCount: 0, skippedCount: 0 };
    },
  };
  return port;
}

export function memoryRecord(
  overrides: Partial<CorrectionMemoryRecord> & Pick<CorrectionMemoryRecord, 'memoryId'>,
): CorrectionMemoryRecord {
  const base = createBaseRecord(
    { actorId: ROLE_ADMIN.actorId, now: ROLE_ADMIN.now as string },
    'cm',
  );
  return {
    ...base,
    memoryId: overrides.memoryId,
    question: 'ACME 供应商所在城市',
    wrongAnswer: '北京',
    correction: '上海',
    memoryType: '纠错',
    memoryStatus: '生效',
    submitterId: ROLE_ADMIN.actorId,
    submitterRole: 'ROLE-02',
    reuseCount: 0,
    ...overrides,
  };
}

export function memoryView(overrides: Partial<CorrectionMemoryView> = {}): CorrectionMemoryView {
  return {
    memoryId: 'CM-0001',
    question: 'ACME 供应商所在城市',
    wrongAnswer: '北京',
    correction: '上海',
    memoryType: '纠错',
    memoryStatus: '生效',
    submitterId: ROLE_ADMIN.actorId,
    submitterRole: 'ROLE-02',
    reuseCount: 0,
    createdAt: ROLE_ADMIN.now as string,
    updatedAt: ROLE_ADMIN.now as string,
    ...overrides,
  };
}

export function storeWithMemories(...records: CorrectionMemoryRecord[]): MemoryGovernanceStore {
  const store = new MemoryGovernanceStore();
  for (const record of records) store.correctionMemories.insert(record);
  return store;
}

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
    const crcTable = (() => {
      const table = new Uint32Array(256);
      for (let i = 0; i < 256; i += 1) {
        let value = i;
        for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
        table[i] = value >>> 0;
      }
      return table;
    })();
    let crc = 0xffffffff;
    for (const byte of raw) crc = (crcTable[(crc ^ byte) & 0xff] as number) ^ (crc >>> 8);
    expect((crc ^ 0xffffffff) >>> 0).toBe(expectedCrc);
    parts.set(name, raw.toString('utf8'));
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  expect(cursor).toBe(eocd);
  expect(parts.size).toBe(count);
  return parts;
}

export function decodeBase64Text(contentBase64: string): string {
  return Buffer.from(contentBase64, 'base64').toString('utf8');
}
