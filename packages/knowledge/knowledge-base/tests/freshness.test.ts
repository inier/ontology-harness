import { beforeEach, describe, expect, it } from 'vitest';
import {
  DOC_MISSING_TASK_SKIP_REASON,
  DOC_VOIDED_TASK_SKIP_REASON,
  ERROR_CODES,
  STALE_TASK_SKIP_REASON,
  createBaseRecord,
  freshMetadata,
  type RefreshTaskView,
} from '@ontology-harness/contracts';
import { createKnowledgeTools } from '../src/api/tools.js';
import type { RefreshRunner } from '../src/workers/refresh-worker.js';
import { RefreshWorker } from '../src/workers/refresh-worker.js';
import { KnowledgeFreshnessAdapter } from '../src/integrations/knowledge-freshness-adapter.js';
import { confidenceBucketOf, round4 } from '../src/services/knowledge-freshness-service.js';
import type { RefreshTaskRecord } from '../src/models/refresh-task.js';
import {
  ANNOTATED_CONTENT,
  MODEL_CODE,
  SCHEMA,
  createOntologyKb,
  createSlice4Harness,
  parseIndexedDoc,
} from './abox-helpers.js';
import {
  ACTOR,
  INDEXER,
  NO_ROLE,
  codeOf,
  createEnabledKb,
  createHarness,
  messageOf,
  patchDoc,
  patchKb,
  uploadDoc,
  type Harness,
} from './helpers.js';

const LATER = '2027-06-01T00:00:00.000Z';

function makeTask(
  harness: Harness,
  overrides: Partial<RefreshTaskRecord> & Pick<RefreshTaskRecord, 'docCode' | 'kbCode'>,
): RefreshTaskRecord {
  const base = createBaseRecord({ actorId: ACTOR.actorId, now: ACTOR.now }, 'rftask');
  return harness.store.refreshTasks.insert({
    ...base,
    refreshTaskId: overrides.refreshTaskId ?? `RFT-TEST-${Math.random().toString(36).slice(2, 8)}`,
    triggerType: '人工',
    refreshScope: '重新解析',
    taskStatus: '待执行',
    attemptCount: 0,
    assetIds: [],
    ...overrides,
  } as RefreshTaskRecord);
}

describe('知识保鲜快照与置信度分桶口径', () => {
  it('confidenceBucketOf 边界与非法值归未标注', () => {
    expect(confidenceBucketOf(undefined)).toBe('未标注');
    expect(confidenceBucketOf(Number.NaN)).toBe('未标注');
    expect(confidenceBucketOf(-0.01)).toBe('未标注');
    expect(confidenceBucketOf(1.01)).toBe('未标注');
    expect(confidenceBucketOf(0)).toBe('[0,0.6)');
    expect(confidenceBucketOf(0.5999)).toBe('[0,0.6)');
    expect(confidenceBucketOf(0.6)).toBe('[0.6,0.8)');
    expect(confidenceBucketOf(0.7999)).toBe('[0.6,0.8)');
    expect(confidenceBucketOf(0.8)).toBe('[0.8,1)');
    expect(confidenceBucketOf(0.9999)).toBe('[0.8,1)');
    expect(confidenceBucketOf(1)).toBe('=1');
    expect(round4(1 / 3)).toBe(0.3333);
  });

  it('空库快照：全 0、staleRatio 0、driftRatio 0', () => {
    const { api } = createHarness();
    const snapshot = api.getFreshnessSnapshot(ACTOR);
    expect(snapshot).toEqual({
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
    });
  });

  it('解析后的资产未写保鲜字段时全部按未标注，confidence 来自溯源', () => {
    const harness = createSlice4Harness();
    const kb = createOntologyKb(harness);
    parseIndexedDoc(harness, kb.kbCode);
    const snapshot = harness.api.getFreshnessSnapshot(ACTOR, { now: ACTOR.now });
    expect(snapshot.totalAssets).toBeGreaterThanOrEqual(4);
    expect(snapshot.unlabeledCount).toBe(snapshot.totalAssets);
    expect(snapshot.labeledAssets).toBe(0);
    expect(snapshot.staleRatio).toBe(0);
    expect(snapshot.objectTotal).toBeGreaterThan(0);
    expect(snapshot.linkTotal).toBeGreaterThan(0);
    expect(snapshot.confidenceTotalLabeled).toBe(snapshot.objectTotal + snapshot.linkTotal);
    expect(snapshot.confidenceUnlabeled).toBe(0);
    expect(snapshot.confidenceBuckets['=1']).toBe(snapshot.objectTotal + snapshot.linkTotal);
    expect(snapshot.pendingRefreshTaskCount).toBe(0);
  });
});

describe('知识保鲜清单与权限', () => {
  let harness: ReturnType<typeof createSlice4Harness>;
  let kbCode: string;
  let docCode: string;

  beforeEach(() => {
    harness = createSlice4Harness();
    kbCode = createOntologyKb(harness).kbCode;
    docCode = parseIndexedDoc(harness, kbCode).document.docCode;
  });

  it('清单按资产类型排序聚合四类资产，支持类型/状态/知识库/关键词过滤与分页', () => {
    const all = harness.api.listFreshnessAssets(ACTOR, { pageSize: 100 });
    expect(all.total).toBeGreaterThanOrEqual(4);
    const types = new Set(all.rows.map((row) => row.assetType));
    expect(types).toEqual(new Set(['文档', '分块', '对象实例', '链接实例']));
    const typeOrder = ['文档', '分块', '对象实例', '链接实例'];
    const orderIndexes = all.rows.map((row) => typeOrder.indexOf(row.assetType));
    expect(orderIndexes).toEqual([...orderIndexes].sort((a, b) => a - b));
    expect(all.rows.every((row) => row.status === '未标注' && row.missingData)).toBe(true);

    const docOnly = harness.api.listFreshnessAssets(ACTOR, { assetType: '文档' });
    expect(docOnly.total).toBe(1);
    expect(docOnly.rows[0]?.assetId).toBe(docCode);
    expect(docOnly.rows[0]?.assetName).toBe('供应链说明.pdf');
    expect(docOnly.rows[0]?.docCode).toBe(docCode);

    const chunks = harness.api.listFreshnessAssets(ACTOR, { assetType: '分块' });
    expect(chunks.rows[0]?.assetName).toContain(`${docCode}#`);

    const none = harness.api.listFreshnessAssets(ACTOR, { status: '新鲜' });
    expect(none.total).toBe(0);
    const kbMatched = harness.api.listFreshnessAssets(ACTOR, { kbCode });
    expect(kbMatched.total).toBe(all.total);
    const kbMissed = harness.api.listFreshnessAssets(ACTOR, { kbCode: 'KB-NO-SUCH' });
    expect(kbMissed.total).toBe(0);
    const keyword = harness.api.listFreshnessAssets(ACTOR, { keyword: '供应链说明' });
    expect(keyword.total).toBeGreaterThanOrEqual(1);
    const keywordMiss = harness.api.listFreshnessAssets(ACTOR, { keyword: '不存在的关键词' });
    expect(keywordMiss.total).toBe(0);

    const paged = harness.api.listFreshnessAssets(ACTOR, { page: 1, pageSize: 1 });
    expect(paged.rows).toHaveLength(1);
    expect(paged.total).toBe(all.total);
    expect(paged.totalPages).toBe(all.total);
  });

  it('清单分页参数非法报 INVALID_QUERY_PARAM', () => {
    expect(codeOf(() => harness.api.listFreshnessAssets(ACTOR, { page: 0 }))).toBe(ERROR_CODES.INVALID_QUERY_PARAM);
    expect(codeOf(() => harness.api.listFreshnessAssets(ACTOR, { pageSize: 101 }))).toBe(ERROR_CODES.INVALID_QUERY_PARAM);
  });

  it('无对应治理权限的角色被拒（GOV-01/GOV-02）', () => {
    expect(codeOf(() => harness.api.listFreshnessAssets(NO_ROLE))).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(codeOf(() => harness.api.getFreshnessSnapshot(NO_ROLE))).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(codeOf(() => harness.api.scanFreshness(NO_ROLE))).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(codeOf(() => harness.api.verifyFreshness(NO_ROLE, { docCode }))).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(codeOf(() => harness.api.refreshFreshness(NO_ROLE, { docCode }))).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(codeOf(() => harness.api.runRefreshTasks(NO_ROLE))).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(codeOf(() => harness.api.markOntologyAffected(NO_ROLE, { modelCode: MODEL_CODE }))).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(codeOf(() => harness.api.listFreshnessAssets(INDEXER))).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(messageOf(() => harness.api.listFreshnessAssets(NO_ROLE))).toContain('缺少执行');
  });
});

describe('知识保鲜扫描/校验/刷新入队', () => {
  let harness: ReturnType<typeof createSlice4Harness>;
  let kbCode: string;
  let docCode: string;

  beforeEach(() => {
    harness = createSlice4Harness();
    kbCode = createOntologyKb(harness).kbCode;
    docCode = parseIndexedDoc(harness, kbCode).document.docCode;
  });

  it('verify 缺少参数与未命中报错，命中后置新鲜并保留既有基线与 TTL', () => {
    expect(codeOf(() => harness.api.verifyFreshness(ACTOR, {}))).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
    expect(messageOf(() => harness.api.verifyFreshness(ACTOR, {}))).toBe('必须指定 assetId 或 docCode');
    expect(codeOf(() => harness.api.verifyFreshness(ACTOR, { assetId: 'NO-SUCH' }))).toBe(ERROR_CODES.NOT_FOUND);
    expect(codeOf(() => harness.api.verifyFreshness(ACTOR, { assetId: docCode, assetType: '分块' }))).toBe(ERROR_CODES.NOT_FOUND);

    patchDoc(harness, docCode, {
      freshness: {
        freshnessStatus: '已过期',
        freshnessTtlDays: 30,
        ontologyReleaseId: 'REL-OLD',
        schemaDigest: 'digest-old',
        staleReason: '旧原因',
      },
    });
    const verified = harness.api.verifyFreshness(ACTOR, { assetId: docCode, assetType: '文档', now: LATER });
    expect(verified.verifiedAt).toBe(LATER);
    expect(verified.verifiedCount).toBe(1);
    expect(verified.assetIds).toEqual([docCode]);
    expect(verified.assets[0]).toMatchObject({
      status: '新鲜',
      missingData: false,
      freshnessTtlDays: 30,
      ontologyReleaseId: 'REL-OLD',
      schemaDigest: 'digest-old',
      lastVerifiedAt: LATER,
      verifiedAtCaliber: 'lastVerifiedAt',
    });
    expect(verified.assets[0]?.staleReason).toBeUndefined();
    const stored = harness.store.documents.list().find((item) => item.docCode === docCode);
    expect(stored?.freshness).toMatchObject({
      freshnessStatus: '新鲜',
      lastVerifiedAt: LATER,
      ontologyReleaseId: 'REL-OLD',
      schemaDigest: 'digest-old',
    });
    expect(stored?.freshness?.staleReason).toBeUndefined();
  });

  it('verify 按 docCode 批量校验文档及子资产（未填 assetId）', () => {
    const verified = harness.api.verifyFreshness(ACTOR, { docCode, now: LATER });
    expect(verified.verifiedCount).toBeGreaterThanOrEqual(4);
    expect(verified.assets.every((asset) => asset.docCode === docCode)).toBe(true);
    expect(harness.api.listFreshnessAssets(ACTOR, { status: '新鲜' }).total).toBe(verified.verifiedCount);
  });

  it('scan 按 TTL 把到期已标注资产置为已过期；未标注旧数据保持原样不回填', () => {
    const oldUnlabeled = uploadDoc(harness, kbCode, { docName: '旧数据.pdf', content: '旧正文' });
    harness.api.verifyFreshness(ACTOR, { assetId: docCode, assetType: '文档', now: ACTOR.now });
    patchDoc(harness, docCode, {
      freshness: { ...freshMetadata({ now: '2026-01-01T00:00:00.000Z' }), freshnessTtlDays: 10 },
    });
    const scan = harness.api.scanFreshness(ACTOR, { now: '2026-01-20T00:00:00.000Z' });
    expect(scan.scannedAt).toBe('2026-01-20T00:00:00.000Z');
    expect(scan.scannedCount).toBeGreaterThanOrEqual(5);
    expect(scan.expiredCount).toBe(1);
    expect(scan.unlabeledCount).toBe(scan.scannedCount - 1);
    expect(scan.updatedAssetIds).toEqual([docCode]);
    const stored = harness.store.documents.list().find((item) => item.docCode === docCode);
    expect(stored?.freshness).toMatchObject({
      freshnessStatus: '已过期',
      freshnessTtlDays: 10,
      staleReason: '超过保鲜有效期 10 天未刷新',
    });
    const unlabeledStored = harness.store.documents.list().find((item) => item.docCode === oldUnlabeled.docCode);
    expect(unlabeledStored?.freshness).toBeUndefined();
    // 已标为已过期的资产再次扫描不重复写入 updatedAssetIds
    const again = harness.api.scanFreshness(ACTOR, { now: '2026-01-21T00:00:00.000Z' });
    expect(again.expiredCount).toBe(1);
    expect(again.updatedAssetIds).toEqual([]);
  });

  it('scan 保留既有 staleReason，统计新鲜与待刷新', () => {
    harness.api.verifyFreshness(ACTOR, { docCode, now: LATER });
    const scan = harness.api.scanFreshness(ACTOR, { now: LATER });
    expect(scan.freshCount).toBeGreaterThanOrEqual(4);
    expect(scan.expiredCount).toBe(0);
    patchDoc(harness, docCode, {
      freshness: {
        freshnessStatus: '待刷新',
        freshnessTtlDays: 1,
        lastVerifiedAt: '2026-01-01T00:00:00.000Z',
        staleReason: '人工原因',
      },
    });
    const scan2 = harness.api.scanFreshness(ACTOR, { now: '2026-02-01T00:00:00.000Z' });
    expect(scan2.pendingCount).toBe(1);
    expect(scan2.expiredCount).toBe(0);
    const pendingStored = harness.store.documents.list().find((item) => item.docCode === docCode);
    expect(pendingStored?.freshness?.freshnessStatus).toBe('待刷新');
    patchDoc(harness, docCode, {
      freshness: {
        freshnessStatus: '新鲜',
        freshnessTtlDays: 1,
        lastVerifiedAt: '2026-01-01T00:00:00.000Z',
        staleReason: '人工原因',
      },
    });
    const scan3 = harness.api.scanFreshness(ACTOR, { now: '2026-02-01T00:00:00.000Z' });
    expect(scan3.expiredCount).toBe(1);
    const stored = harness.store.documents.list().find((item) => item.docCode === docCode);
    expect(stored?.freshness?.freshnessStatus).toBe('已过期');
    expect(stored?.freshness?.staleReason).toBe('人工原因');
  });

  it('refresh 参数与前置校验：缺参、资产不存在、未关联文档、作废/解析中拒绝', () => {
    expect(codeOf(() => harness.api.refreshFreshness(ACTOR, {}))).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
    expect(messageOf(() => harness.api.refreshFreshness(ACTOR, {}))).toBe('必须指定 docCode 或 assetId');
    expect(codeOf(() => harness.api.refreshFreshness(ACTOR, { assetId: 'NO-SUCH' }))).toBe(ERROR_CODES.NOT_FOUND);

    const objectInstance = harness.store.objectInstances.list()[0];
    expect(objectInstance).toBeDefined();
    const objectCode = objectInstance?.objectInstanceCode as string;
    harness.store.objectInstances.update({ ...objectInstance!, sourceDocCode: undefined });
    expect(codeOf(() => harness.api.refreshFreshness(ACTOR, { assetId: objectCode }))).toBe(ERROR_CODES.PRECONDITION_FAILED);
    expect(messageOf(() => harness.api.refreshFreshness(ACTOR, { assetId: objectCode }))).toBe('资产未关联来源文档，无法刷新');

    patchDoc(harness, docCode, { docStatus: '解析中' });
    expect(messageOf(() => harness.api.refreshFreshness(ACTOR, { docCode }))).toBe('文档正在解析中，无法入队刷新');

    patchDoc(harness, docCode, { docStatus: '已作废' });
    expect(messageOf(() => harness.api.refreshFreshness(ACTOR, { docCode }))).toBe('文档或所属知识库已作废，无法刷新');
    patchDoc(harness, docCode, { docStatus: '待解析' });
    patchKb(harness, kbCode, { kbStatus: '已作废' });
    expect(codeOf(() => harness.api.refreshFreshness(ACTOR, { docCode }))).toBe(ERROR_CODES.PRECONDITION_FAILED);
  });

  it('refresh 已索引且本体启用：重新抽取，标记文档及子资产待刷新并登记任务', () => {
    const view = harness.api.refreshFreshness(ACTOR, { docCode, triggerType: '本体变更' });
    expect(view.status).toBe('待刷新');
    expect(view.task).toMatchObject({
      docCode,
      kbCode,
      triggerType: '本体变更',
      refreshScope: '重新抽取',
      taskStatus: '待执行',
      attemptCount: 0,
    });
    expect(view.task.refreshTaskId).toMatch(/^RFT/);
    expect(view.affectedAssetCount).toBeGreaterThanOrEqual(4);
    expect(view.assetIds).toContain(docCode);
    expect(view.task.assetIds).toEqual(view.assetIds);
    const assets = harness.api.listFreshnessAssets(ACTOR, { status: '待刷新', pageSize: 100 });
    expect(assets.total).toBe(view.affectedAssetCount);
    expect(assets.rows.every((row) => row.refreshTaskId === view.task.refreshTaskId)).toBe(true);
    expect(assets.rows.every((row) => row.staleReason === '本体发布或 Schema 变化，待重新抽取')).toBe(true);
    expect(assets.rows.every((row) => row.freshnessTtlDays === 90)).toBe(true);
    expect(harness.api.getFreshnessSnapshot(ACTOR).pendingRefreshTaskCount).toBe(1);
  });

  it('refresh 触发类型与自定义原因、按资产定位到文档、重复入队累加 attemptCount', () => {
    const assetId = docCode;
    const first = harness.api.refreshFreshness(ACTOR, { assetId, assetType: '文档', triggerType: '到期' });
    expect(first.task.triggerType).toBe('到期');
    expect(first.task.attemptCount).toBe(0);
    const firstAssets = harness.api.listFreshnessAssets(ACTOR, { status: '待刷新', pageSize: 100 });
    expect(firstAssets.rows[0]?.staleReason).toBe('超过保鲜有效期，待刷新');
    const second = harness.api.refreshFreshness(ACTOR, { docCode, reason: '人工指定原因' });
    expect(second.task.attemptCount).toBe(1);
    expect(second.task.triggerType).toBe('人工');
    const assets = harness.api.listFreshnessAssets(ACTOR, { status: '待刷新', pageSize: 100 });
    expect(assets.rows.every((row) => row.staleReason === '人工指定原因')).toBe(true);
    expect(assets.rows.every((row) => row.refreshTaskId === second.task.refreshTaskId)).toBe(true);
    const defaultReason = harness.api.refreshFreshness(ACTOR, { docCode });
    expect(defaultReason.task.attemptCount).toBe(2);
    expect(harness.api.listFreshnessAssets(ACTOR, { status: '待刷新', pageSize: 100 }).rows[0]?.staleReason).toBe('人工触发刷新');
  });

  it('refresh 普通知识库未启用本体：已索引走重新解析；待解析文档同样重新解析', () => {
    const plain = createEnabledKb(harness);
    const indexed = parseIndexedDoc(harness, plain.kbCode).document.docCode;
    const refreshed = harness.api.refreshFreshness(ACTOR, { docCode: indexed, now: LATER });
    expect(refreshed.task.refreshScope).toBe('重新解析');
    expect(refreshed.affectedAssetCount).toBeGreaterThanOrEqual(2);
    const pending = uploadDoc(harness, plain.kbCode, { docName: '待解析.pdf' });
    const pendingView = harness.api.refreshFreshness(ACTOR, { docCode: pending.docCode });
    expect(pendingView.task.refreshScope).toBe('重新解析');
    expect(pendingView.task.assetIds).toEqual([pending.docCode]);
  });

  it('markAffectedByOntology 仅标记已标注且基线变更的资产，默认/自定义原因与摘要前缀', () => {
    harness.api.verifyFreshness(ACTOR, { docCode, now: ACTOR.now });
    patchDoc(harness, docCode, {
      freshness: { ...freshMetadata({ now: ACTOR.now, ontologyReleaseId: SCHEMA.releaseCode, schemaDigest: SCHEMA.schemaDigest }) },
    });
    const result = harness.api.markOntologyAffected(ACTOR, {
      modelCode: MODEL_CODE,
      releaseCode: 'REL-NEXT-1',
      schemaDigest: 'abcdef1234567890',
      now: LATER,
    });
    expect(result.markedCount).toBeGreaterThanOrEqual(1);
    expect(result.staleReason).toBe('本体发布变更：REL-NEXT-1（Schema abcdef12）');
    expect(result.assetIds).toContain(docCode);
    const stored = harness.store.documents.list().find((item) => item.docCode === docCode);
    expect(stored?.freshness).toMatchObject({
      freshnessStatus: '待刷新',
      staleReason: result.staleReason,
      ontologyReleaseId: SCHEMA.releaseCode,
      schemaDigest: SCHEMA.schemaDigest,
    });
    // 相同基线再次标记不重复命中
    const again = harness.api.markOntologyAffected(ACTOR, {
      modelCode: MODEL_CODE,
      releaseCode: 'REL-NEXT-1',
      schemaDigest: 'abcdef1234567890',
    });
    expect(again.markedCount).toBe(0);
    // 只变更摘要同样命中，自定义原因生效
    const digestOnly = harness.api.markOntologyAffected(ACTOR, {
      modelCode: MODEL_CODE,
      schemaDigest: 'ffffffff0000',
      reason: '人工标记失鲜',
    });
    expect(digestOnly.markedCount).toBeGreaterThanOrEqual(1);
    expect(digestOnly.assetIds).toContain(docCode);
    expect(digestOnly.staleReason).toBe('人工标记失鲜');
  });

  it('markAffectedByOntology 不标记未标注资产、其它模型/知识库资产，默认原因缺省发布号', () => {
    const plain = createEnabledKb(harness);
    const oldDoc = uploadDoc(harness, plain.kbCode, { docName: '旧文档.pdf', content: '旧正文' });
    harness.api.verifyFreshness(ACTOR, { docCode: oldDoc.docCode, now: ACTOR.now });
    // 其它模型的对象实例已标注基线
    const otherKb = harness.api.saveKnowledgeBase(ACTOR, { kbName: '其它模型', ontologyEnabled: '启用', ontologyModelCode: 'MDL-OTHER' });
    harness.api.toggleKnowledgeBase(ACTOR, { kbCode: otherKb.kbCode, action: '启用' });
    const other = parseIndexedDoc(harness, otherKb.kbCode, ANNOTATED_CONTENT, 'other.pdf');
    harness.api.verifyFreshness(ACTOR, { docCode: other.document.docCode, now: ACTOR.now });
    const result = harness.api.markOntologyAffected(ACTOR, { modelCode: MODEL_CODE, releaseCode: 'REL-NEXT-2' });
    expect(result.staleReason).toBe('本体发布变更：REL-NEXT-2');
    expect(result.assetIds).not.toContain(oldDoc.docCode);
    expect(result.assetIds).not.toContain(other.document.docCode);
    expect(result.markedCount).toBe(0);
  });
});

describe('刷新任务执行与联动', () => {
  let harness: ReturnType<typeof createSlice4Harness>;
  let kbCode: string;
  let docCode: string;

  beforeEach(() => {
    harness = createSlice4Harness();
    kbCode = createOntologyKb(harness).kbCode;
    docCode = parseIndexedDoc(harness, kbCode).document.docCode;
  });

  it('重新抽取刷新成功：文档及子资产置新鲜并续写本体基线（releaseCode/schemaDigest）', () => {
    const queued = harness.api.refreshFreshness(ACTOR, { docCode, triggerType: '本体变更' });
    const result = harness.api.runRefreshTasks(ACTOR, { refreshTaskId: queued.task.refreshTaskId, now: LATER });
    expect(result.refreshedCount).toBe(1);
    expect(result.failedCount).toBe(0);
    expect(result.skippedCount).toBe(0);
    const task = result.tasks[0] as RefreshTaskView;
    expect(task).toMatchObject({ refreshTaskId: queued.task.refreshTaskId, taskStatus: '成功', attemptCount: 1, finishedAt: LATER });
    const fresh = harness.api.listFreshnessAssets(ACTOR, { status: '新鲜', pageSize: 100 });
    expect(fresh.total).toBe(queued.affectedAssetCount);
    expect(fresh.rows.every((row) => row.ontologyReleaseId === SCHEMA.releaseCode)).toBe(true);
    expect(fresh.rows.every((row) => row.schemaDigest === SCHEMA.schemaDigest)).toBe(true);
    expect(fresh.rows.every((row) => row.lastVerifiedAt === LATER)).toBe(true);
    // 刷新成功后快照中没有待刷新/失鲜资产
    const snapshot = harness.api.getFreshnessSnapshot(ACTOR, {
      now: LATER,
      currentBasisByModel: { [MODEL_CODE]: { releaseCode: SCHEMA.releaseCode, schemaDigest: SCHEMA.schemaDigest } },
    });
    expect(snapshot.staleAssetCount).toBe(0);
    expect(snapshot.staleRatio).toBe(0);
    expect(snapshot.basisAssetCount).toBeGreaterThan(0);
    expect(snapshot.driftedAssetCount).toBe(0);
    expect(snapshot.driftRatio).toBe(0);
  });

  it('漂移判定：当前基线发布号或摘要变化计入漂移，缺失模型基线不判漂移', () => {
    harness.api.refreshFreshness(ACTOR, { docCode });
    harness.api.runRefreshTasks(ACTOR, { now: LATER });
    const drifted = harness.api.getFreshnessSnapshot(ACTOR, {
      now: LATER,
      currentBasisByModel: { [MODEL_CODE]: { releaseCode: 'REL-NEXT', schemaDigest: SCHEMA.schemaDigest } },
    });
    expect(drifted.objectDrifted).toBeGreaterThan(0);
    expect(drifted.linkDrifted).toBeGreaterThan(0);
    expect(drifted.driftedAssetCount).toBe(drifted.objectDrifted + drifted.linkDrifted);
    expect(drifted.basisAssetCount).toBeGreaterThanOrEqual(drifted.driftedAssetCount);
    expect(drifted.driftRatio).toBe(round4(drifted.driftedAssetCount / drifted.basisAssetCount));
    const digestDrift = harness.api.getFreshnessSnapshot(ACTOR, {
      now: LATER,
      currentBasisByModel: { [MODEL_CODE]: { releaseCode: SCHEMA.releaseCode, schemaDigest: 'other-digest' } },
    });
    expect(digestDrift.driftedAssetCount).toBe(drifted.driftedAssetCount);
    const noBasisForModel = harness.api.getFreshnessSnapshot(ACTOR, { now: LATER, currentBasisByModel: {} });
    expect(noBasisForModel.basisAssetCount).toBeGreaterThan(0);
    expect(noBasisForModel.driftedAssetCount).toBe(0);
  });

  it('排空全部待执行任务：普通知识库重新解析成功并回写新鲜', () => {
    const plainHarness = createHarness();
    const plainKb = createEnabledKb(plainHarness);
    const doc = uploadDoc(plainHarness, plainKb.kbCode, { docName: '待解析刷新.pdf', content: '需要重新解析的正文内容。' });
    const queued = plainHarness.api.refreshFreshness(ACTOR, { docCode: doc.docCode });
    expect(queued.task.refreshScope).toBe('重新解析');
    const result = plainHarness.api.runRefreshTasks(ACTOR, { now: LATER });
    expect(result.refreshedCount).toBe(1);
    expect(result.tasks[0]).toMatchObject({ taskStatus: '成功', finishedAt: LATER });
    const stored = plainHarness.store.documents.list().find((item) => item.docCode === doc.docCode);
    expect(stored?.docStatus).toBe('已索引');
    expect(stored?.freshness).toMatchObject({ freshnessStatus: '新鲜', lastVerifiedAt: LATER });
    const chunks = plainHarness.api.listFreshnessAssets(ACTOR, { assetType: '分块', status: '新鲜' });
    expect(chunks.total).toBeGreaterThanOrEqual(1);
  });

  it('已索引文档未启用本体抽取时重新解析跳过并保留原保鲜基线', () => {
    const plainHarness = createHarness();
    const plainKb = createEnabledKb(plainHarness);
    const indexed = parseIndexedDoc(plainHarness, plainKb.kbCode).document.docCode;
    const queued = plainHarness.api.refreshFreshness(ACTOR, { docCode: indexed });
    const result = plainHarness.api.runRefreshTasks(ACTOR, { now: LATER });
    expect(result.skippedCount).toBe(1);
    expect(result.refreshedCount).toBe(0);
    expect(result.tasks[0]?.taskStatus).toBe('成功');
    expect(result.tasks[0]?.skipReason).toBe('已索引文档未启用本体抽取，无法重新解析，保留原保鲜基线');
    const token = plainHarness.store.documents.list().find((item) => item.docCode === indexed)?.freshness?.refreshTaskId;
    expect(token).toBe(queued.task.refreshTaskId);
  });

  it('本体抽取链未装配：已索引重新抽取失败并保留待刷新', () => {
    const bare = createHarness();
    const kb = bare.api.saveKnowledgeBase(ACTOR, { kbName: '本体无抽取链', ontologyEnabled: '启用', ontologyModelCode: MODEL_CODE });
    bare.api.toggleKnowledgeBase(ACTOR, { kbCode: kb.kbCode, action: '启用' });
    const doc = uploadDoc(bare, kb.kbCode, { docName: '无链.pdf', content: '正文内容用于解析。' });
    const triggered = bare.api.triggerParse(ACTOR, { docCode: doc.docCode });
    bare.api.runParseTask(INDEXER, { parseTaskId: triggered.task.parseTaskId });
    bare.api.verifyFreshness(ACTOR, { docCode: doc.docCode, now: ACTOR.now });
    bare.api.refreshFreshness(ACTOR, { docCode: doc.docCode });
    const result = bare.api.runRefreshTasks(ACTOR, { now: LATER });
    expect(result.failedCount).toBe(1);
    expect(result.tasks[0]?.taskStatus).toBe('失败');
    expect(result.tasks[0]?.failureReason).toBe('本体抽取链未装配，无法重新抽取');
    const stored = bare.store.documents.list().find((item) => item.docCode === doc.docCode);
    expect(stored?.freshness?.freshnessStatus).toBe('待刷新');
  });

  it('R-05 不通过（模型无可用 Schema）时重新抽取跳过并保留基线', () => {
    const queued = harness.api.refreshFreshness(ACTOR, { docCode });
    harness.schemaPort.setSchema(null);
    const result = harness.api.runRefreshTasks(ACTOR, { now: LATER });
    expect(result.skippedCount).toBe(1);
    expect(result.refreshedCount).toBe(0);
    expect(result.failedCount).toBe(0);
    expect(result.tasks[0]?.taskStatus).toBe('成功');
    expect(result.tasks[0]?.skipReason).toContain('无可用发布版本');
    const stored = harness.store.documents.list().find((item) => item.docCode === docCode);
    expect(stored?.freshness?.freshnessStatus).toBe('待刷新');
    expect(stored?.freshness?.refreshTaskId).toBe(queued.task.refreshTaskId);
  });

  it('本体抽取失败时刷新任务失败并保留待刷新', () => {
    const failing = createSlice4Harness({
      extractionProvider: {
        name: 'unavailable-extraction',
        available: () => false,
        unavailableReason: () => '本体抽取服务连接超时',
        extract: () => {
          throw new Error('不可用 provider 不应被调用');
        },
      } as never,
    });
    const kb = createOntologyKb(failing);
    const doc = parseIndexedDoc(failing, kb.kbCode).document.docCode;
    failing.api.refreshFreshness(ACTOR, { docCode: doc });
    const result = failing.api.runRefreshTasks(ACTOR, { now: LATER });
    expect(result.failedCount).toBe(1);
    expect(result.tasks[0]?.taskStatus).toBe('失败');
    expect(result.tasks[0]?.failureReason).toBe('本体抽取服务连接超时');
    const stored = failing.store.documents.list().find((item) => item.docCode === doc);
    expect(stored?.freshness?.freshnessStatus).toBe('待刷新');
  });

  it('排空时文档已作废的待执行任务就地收敛跳过；显式执行非待执行任务报前置错误', () => {
    const queued = harness.api.refreshFreshness(ACTOR, { docCode });
    patchDoc(harness, docCode, { docStatus: '已作废' });
    const result = harness.api.runRefreshTasks(ACTOR, { now: LATER });
    expect(result.skippedCount).toBe(1);
    expect(result.tasks[0]).toMatchObject({ taskStatus: '成功', skipReason: DOC_VOIDED_TASK_SKIP_REASON });
    expect(codeOf(() => harness.api.runRefreshTasks(ACTOR, { refreshTaskId: queued.task.refreshTaskId }))).toBe(
      ERROR_CODES.PRECONDITION_FAILED,
    );
    expect(codeOf(() => harness.api.runRefreshTasks(ACTOR, { refreshTaskId: 'RFT-NO-SUCH' }))).toBe(ERROR_CODES.NOT_FOUND);
  });

  it('runRefreshTasks 使用 input.now 覆盖执行时间', () => {
    const queued = harness.api.refreshFreshness(ACTOR, { docCode });
    const result = harness.api.runRefreshTasks(ACTOR, { refreshTaskId: queued.task.refreshTaskId, now: LATER });
    expect(result.tasks[0]?.finishedAt).toBe(LATER);
    expect(result.tasks[0]?.startedAt).toBe(LATER);
  });
});

describe('RefreshWorker 状态机直测', () => {
  let harness: Harness;
  let kbCode: string;
  let docCode: string;
  let runner: RefreshRunner;
  let worker: RefreshWorker;

  beforeEach(() => {
    harness = createHarness();
    kbCode = createEnabledKb(harness).kbCode;
    docCode = uploadDoc(harness, kbCode, { docName: '工作线程.pdf', content: '正文' }).docCode;
    runner = () => ({ outcome: '已刷新' });
    worker = new RefreshWorker(harness.store, (actor, task, document, kb) => runner(actor, task, document, kb));
  });

  it('drain：文档缺失/已作废/状态不支持/知识库缺失或作废均就地收敛跳过且不调用 runner', () => {
    let calls = 0;
    runner = () => {
      calls += 1;
      return { outcome: '已刷新' };
    };
    const missingDocTask = makeTask(harness, { docCode: 'DOC-MISSING', kbCode });
    const voidedDoc = uploadDoc(harness, kbCode, { docName: '作废.pdf', content: '正文' }).docCode;
    patchDoc(harness, voidedDoc, { docStatus: '已作废' });
    const voidedTask = makeTask(harness, { docCode: voidedDoc, kbCode });
    const badStatus = uploadDoc(harness, kbCode, { docName: '作废中.pdf', content: '正文' }).docCode;
    patchDoc(harness, badStatus, { docStatus: '作废中' });
    const badStatusTask = makeTask(harness, { docCode: badStatus, kbCode });
    const missingKbTask = makeTask(harness, { docCode, kbCode: 'KB-MISSING' });
    const voidedKb = createEnabledKb(harness, '作废知识库');
    const voidedKbDoc = uploadDoc(harness, voidedKb.kbCode, { docName: '库作废.pdf', content: '正文' }).docCode;
    patchKb(harness, voidedKb.kbCode, { kbStatus: '已作废' });
    const voidedKbTask = makeTask(harness, { docCode: voidedKbDoc, kbCode: voidedKb.kbCode });

    const results = worker.drain({ ...ACTOR, now: LATER });
    expect(calls).toBe(0);
    expect(results).toHaveLength(5);
    expect(results.every((item) => item.skipped && !item.refreshed && !item.failed)).toBe(true);
    const byId = new Map(results.map((item) => [item.task.refreshTaskId, item.task]));
    expect(byId.get(missingDocTask.refreshTaskId)?.skipReason).toBe(DOC_MISSING_TASK_SKIP_REASON);
    expect(byId.get(voidedTask.refreshTaskId)?.skipReason).toBe(DOC_VOIDED_TASK_SKIP_REASON);
    expect(byId.get(badStatusTask.refreshTaskId)?.skipReason).toBe(STALE_TASK_SKIP_REASON);
    expect(byId.get(missingKbTask.refreshTaskId)?.skipReason).toBe(STALE_TASK_SKIP_REASON);
    expect(byId.get(voidedKbTask.refreshTaskId)?.skipReason).toBe(STALE_TASK_SKIP_REASON);
    expect(worker.pendingTasks()).toEqual([]);
  });

  it('execute：已刷新回写新鲜与基线并清理跳过/失败原因', () => {
    harness.api.verifyFreshness(ACTOR, { docCode, now: ACTOR.now });
    const task = makeTask(harness, { docCode, kbCode, skipReason: '旧跳过', failureReason: '旧失败' });
    runner = () => ({ outcome: '已刷新', releaseCode: 'REL-W', schemaDigest: 'digest-w' });
    const result = worker.execute({ ...ACTOR, now: LATER }, task.refreshTaskId);
    expect(result).toMatchObject({ refreshed: true, skipped: false, failed: false, affectedAssetCount: 0 });
    expect(result.task).toMatchObject({ taskStatus: '成功', attemptCount: 1, startedAt: LATER, finishedAt: LATER });
    expect(result.task.skipReason).toBeUndefined();
    expect(result.task.failureReason).toBeUndefined();
    const stored = harness.store.documents.list().find((item) => item.docCode === docCode);
    expect(stored?.freshness).toMatchObject({
      freshnessStatus: '新鲜',
      ontologyReleaseId: 'REL-W',
      schemaDigest: 'digest-w',
      lastVerifiedAt: LATER,
    });
    const views = new KnowledgeFreshnessAdapter(harness.api).listAssets({ assetType: '文档' });
    expect(views.rows[0]?.status).toBe('新鲜');
  });

  it('execute：跳过与失败分支保留资产待刷新', () => {
    const skipTask = makeTask(harness, { docCode, kbCode });
    runner = () => ({ outcome: '跳过', skipReason: '条件不满足' });
    const skipped = worker.execute({ ...ACTOR, now: LATER }, skipTask.refreshTaskId);
    expect(skipped).toMatchObject({ refreshed: false, skipped: true, failed: false });
    expect(skipped.task).toMatchObject({ taskStatus: '成功', skipReason: '条件不满足' });

    const failTask = makeTask(harness, { docCode, kbCode });
    runner = () => ({ outcome: '失败', failureReason: '抽取失败' });
    const failed = worker.execute({ ...ACTOR, now: LATER }, failTask.refreshTaskId);
    expect(failed).toMatchObject({ refreshed: false, skipped: false, failed: true });
    expect(failed.task).toMatchObject({ taskStatus: '失败', failureReason: '抽取失败' });
  });

  it('execute：runner 抛 DomainError/Error/字符串统一记为失败原因', () => {
    const domainTask = makeTask(harness, { docCode, kbCode });
    runner = () => {
      throw new Error('普通错误');
    };
    expect(worker.execute(ACTOR, domainTask.refreshTaskId).task.failureReason).toBe('普通错误');

    const stringTask = makeTask(harness, { docCode, kbCode });
    runner = () => {
      throw '字符串错误';
    };
    expect(worker.execute(ACTOR, stringTask.refreshTaskId).task.failureReason).toBe('字符串错误');
  });

  it('execute：前置校验拒绝非待执行任务及文档/知识库状态不允许刷新', () => {
    const task = makeTask(harness, { docCode, kbCode });
    expect(codeOf(() => worker.execute(ACTOR, 'RFT-NO-SUCH'))).toBe(ERROR_CODES.NOT_FOUND);
    patchDoc(harness, docCode, { docStatus: '解析中' });
    expect(messageOf(() => worker.execute(ACTOR, task.refreshTaskId))).toBe('文档或知识库当前状态不允许刷新');
    patchDoc(harness, docCode, { docStatus: '待解析' });
    patchKb(harness, kbCode, { kbStatus: '已作废' });
    expect(codeOf(() => worker.execute(ACTOR, task.refreshTaskId))).toBe(ERROR_CODES.PRECONDITION_FAILED);
    patchKb(harness, kbCode, { kbStatus: '启用' });
    worker.execute(ACTOR, task.refreshTaskId);
    expect(codeOf(() => worker.execute(ACTOR, task.refreshTaskId))).toBe(ERROR_CODES.PRECONDITION_FAILED);
    const missingDocTask = makeTask(harness, { docCode: 'DOC-MISSING', kbCode });
    expect(codeOf(() => worker.execute(ACTOR, missingDocTask.refreshTaskId))).toBe(ERROR_CODES.NOT_FOUND);
  });

  it('pendingTasks 只返回待执行任务，按登记顺序', () => {
    const first = makeTask(harness, { docCode, kbCode });
    const done = makeTask(harness, { docCode, kbCode, taskStatus: '成功' });
    const second = makeTask(harness, { docCode, kbCode });
    expect(worker.pendingTasks().map((item) => item.refreshTaskId)).toEqual([
      first.refreshTaskId,
      second.refreshTaskId,
    ]);
    expect(done.taskStatus).toBe('成功');
  });
});

describe('KnowledgeFreshnessAdapter 与 kb_freshness_* 工具', () => {
  it('适配器经默认治理主体委托 KnowledgeApi 五个端口方法', () => {
    const harness = createSlice4Harness();
    const kb = createOntologyKb(harness);
    const doc = parseIndexedDoc(harness, kb.kbCode).document.docCode;
    const adapter = new KnowledgeFreshnessAdapter(harness.api);
    const snapshot = adapter.snapshot({ now: ACTOR.now });
    expect(snapshot.totalAssets).toBeGreaterThanOrEqual(4);
    const listed = adapter.listAssets({ status: '未标注' });
    expect(listed.total).toBe(snapshot.totalAssets);
    const scanned = adapter.scan({ now: ACTOR.now });
    expect(scanned.scannedAt).toBe(ACTOR.now);
    const refreshed = adapter.refresh({ docCode: doc, now: LATER });
    expect(refreshed.task.docCode).toBe(doc);
    const ran = adapter.runRefreshTasks({ now: LATER });
    expect(ran.tasks).toHaveLength(1);
    expect(ran.tasks[0]?.refreshTaskId).toBe(refreshed.task.refreshTaskId);
  });

  it('kb_freshness_status 参数校验、枚举守卫与过滤透传', async () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    uploadDoc(harness, kb.kbCode, { docName: '工具文档.pdf', content: '正文' });
    const tools = new Map(createKnowledgeTools(harness.api, ACTOR).map((tool) => [tool.name, tool]));
    const statusTool = tools.get('kb_freshness_status');
    expect(statusTool?.behaviorRef).toBe('GOV-01');
    const rows = (await statusTool?.handler({ status: '未标注', page: 1, pageSize: 10 })) as { total: number; rows: unknown[] };
    expect(rows.total).toBe(1);
    expect(rows.rows).toHaveLength(1);
    expect(codeOf(() => statusTool?.handler({ assetType: '非法类型' }))).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
    expect(messageOf(() => statusTool?.handler({ assetType: '非法类型' }))).toContain('assetType');
    expect(codeOf(() => statusTool?.handler({ status: '不存在状态' }))).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
    expect(codeOf(() => statusTool?.handler({ page: 'x' }))).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
    expect(codeOf(() => statusTool?.handler({ kbCode: 12 }))).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
  });

  it('kb_freshness_scan / verify / refresh / task_run 主路径与缺参/枚举错误', async () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const doc = uploadDoc(harness, kb.kbCode, { docName: '工具链.pdf', content: '正文内容' }).docCode;
    const tools = new Map(createKnowledgeTools(harness.api, ACTOR).map((tool) => [tool.name, tool]));

    const scan = (await tools.get('kb_freshness_scan')?.handler({ now: ACTOR.now })) as { scannedAt: string };
    expect(scan.scannedAt).toBe(ACTOR.now);

    const verify = tools.get('kb_freshness_verify');
    expect(codeOf(() => verify?.handler({}))).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
    expect(messageOf(() => verify?.handler({}))).toBe('工具参数必须提供 assetId 或 docCode');
    const verified = (await verify?.handler({ docCode: doc, assetType: '文档', now: LATER })) as {
      verifiedAt: string;
      verifiedCount: number;
    };
    expect(verified).toMatchObject({ verifiedAt: LATER, verifiedCount: 1 });

    const refresh = tools.get('kb_freshness_refresh');
    expect(codeOf(() => refresh?.handler({}))).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
    expect(messageOf(() => refresh?.handler({}))).toBe('工具参数必须提供 docCode 或 assetId');
    expect(codeOf(() => refresh?.handler({ docCode: doc, triggerType: '非法触发' }))).toBe(
      ERROR_CODES.REQUIRED_FIELD_MISSING,
    );
    const queued = (await refresh?.handler({ docCode: doc, triggerType: '到期', reason: '工具触发' })) as {
      task: RefreshTaskView;
    };
    expect(queued.task.triggerType).toBe('到期');
    expect(queued.task.refreshScope).toBe('重新解析');

    const run = tools.get('kb_freshness_task_run');
    expect(codeOf(() => run?.handler({ refreshTaskId: 123 }))).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
    const ran = (await run?.handler({ refreshTaskId: queued.task.refreshTaskId, now: LATER })) as {
      tasks: RefreshTaskView[];
    };
    expect(ran.tasks[0]?.taskStatus).toBe('成功');
    const drained = (await run?.handler({})) as { tasks: RefreshTaskView[] };
    expect(drained.tasks).toEqual([]);
  });
});
