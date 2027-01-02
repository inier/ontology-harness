import {
  DomainError,
  ERROR_CODES,
  createBaseRecord,
  evaluateFreshness,
  freshMetadata,
  resolveFreshnessTtlDays,
  touchRecord,
  type ConfidenceBucket,
  type FreshnessAssetType,
  type FreshnessAssetView,
  type FreshnessListCommand,
  type FreshnessRefreshCommand,
  type FreshnessRefreshScope,
  type FreshnessRefreshView,
  type FreshnessScanResult,
  type FreshnessVerifyCommand,
  type FreshnessVerifyView,
  type KnowledgeFreshness,
  type KnowledgeFreshnessSnapshot,
  type KnowledgeFreshnessSnapshotCommand,
  type PagedView,
  type RecordContext,
  type RefreshTaskView,
} from '@ontology-harness/contracts';
import type { ActorContext } from '../dtos/index.js';
import type { DocumentChunkRecord } from '../models/document-chunk.js';
import type { KnowledgeDocumentRecord } from '../models/knowledge-document.js';
import type { OntologyLinkInstanceRecord } from '../models/ontology-link-instance.js';
import type { OntologyObjectInstanceRecord } from '../models/ontology-object-instance.js';
import type { RefreshTaskRecord } from '../models/refresh-task.js';
import type { KnowledgeStore } from '../repository/repository.js';
import {
  contextOf,
  normalizePage,
  nowOf,
  paginate,
  requireDocument,
  requireKb,
  uniqueCode,
} from './support.js';

const ASSET_TYPE_ORDER: readonly FreshnessAssetType[] = ['文档', '分块', '对象实例', '链接实例'];

export function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

/** 置信度分桶：非法/缺失值归入「未标注」，不伪造为高置信度 */
export function confidenceBucketOf(confidence: number | undefined): ConfidenceBucket {
  if (confidence === undefined || !Number.isFinite(confidence) || confidence < 0 || confidence > 1) {
    return '未标注';
  }
  if (confidence === 1) return '=1';
  if (confidence < 0.6) return '[0,0.6)';
  if (confidence < 0.8) return '[0.6,0.8)';
  return '[0.8,1)';
}

type AssetRef =
  | { readonly kind: '文档'; readonly record: KnowledgeDocumentRecord }
  | { readonly kind: '分块'; readonly record: DocumentChunkRecord }
  | { readonly kind: '对象实例'; readonly record: OntologyObjectInstanceRecord }
  | { readonly kind: '链接实例'; readonly record: OntologyLinkInstanceRecord };

interface AssetEntry {
  readonly ref: AssetRef;
  readonly assetType: FreshnessAssetType;
  readonly assetId: string;
  readonly assetName: string;
  readonly kbCode: string;
  readonly docCode?: string;
  readonly freshness?: KnowledgeFreshness;
  readonly fallback: { readonly lastIndexTime?: string; readonly updatedAt?: string };
}

export interface OntologyAffectedInput {
  readonly modelCode: string;
  readonly releaseCode?: string;
  readonly schemaDigest?: string;
  readonly reason?: string;
  readonly now?: string;
}

export interface OntologyAffectedResult {
  readonly markedCount: number;
  readonly assetIds: readonly string[];
  readonly staleReason: string;
}

export function toRefreshTaskView(record: RefreshTaskRecord): RefreshTaskView {
  return {
    refreshTaskId: record.refreshTaskId,
    docCode: record.docCode,
    kbCode: record.kbCode,
    triggerType: record.triggerType,
    refreshScope: record.refreshScope,
    taskStatus: record.taskStatus,
    attemptCount: record.attemptCount,
    ...(record.failureReason === undefined ? {} : { failureReason: record.failureReason }),
    ...(record.skipReason === undefined ? {} : { skipReason: record.skipReason }),
    ...(record.startedAt === undefined ? {} : { startedAt: record.startedAt }),
    ...(record.finishedAt === undefined ? {} : { finishedAt: record.finishedAt }),
    assetIds: [...record.assetIds],
  };
}

/**
 * 知识保鲜领域服务（工单 10012 §4.1）：
 * - 判定口径：优先 lastVerifiedAt，缺失回退 lastIndexTime / updatedAt 并标注；
 * - 旧数据缺失 freshness 保持「未标注」，不回填不伪造，不计入 staleRatio 分母；
 * - 失鲜标记/刷新入队与本体发布基线变化联动，刷新任务复用 FUNC-08 重解析与 B-09 重抽取。
 */
export class KnowledgeFreshnessService {
  constructor(private readonly store: KnowledgeStore) {}

  private assetEntries(): AssetEntry[] {
    const entries: AssetEntry[] = [];
    for (const record of this.store.documents.list()) {
      entries.push({
        ref: { kind: '文档', record },
        assetType: '文档',
        assetId: record.docCode,
        assetName: record.docName,
        kbCode: record.kbCode,
        docCode: record.docCode,
        freshness: record.freshness,
        fallback: { lastIndexTime: record.lastIndexTime, updatedAt: record.updatedAt },
      });
    }
    for (const record of this.store.chunks.list()) {
      entries.push({
        ref: { kind: '分块', record },
        assetType: '分块',
        assetId: record.chunkCode,
        assetName: `${record.docCode}#${record.chunkSeq}`,
        kbCode: record.kbCode,
        docCode: record.docCode,
        freshness: record.freshness,
        fallback: { updatedAt: record.updatedAt },
      });
    }
    for (const record of this.store.objectInstances.list()) {
      entries.push({
        ref: { kind: '对象实例', record },
        assetType: '对象实例',
        assetId: record.objectInstanceCode,
        assetName: record.canonicalName,
        kbCode: record.kbCode,
        ...(record.sourceDocCode === undefined ? {} : { docCode: record.sourceDocCode }),
        freshness: record.freshness,
        fallback: { updatedAt: record.updatedAt },
      });
    }
    for (const record of this.store.linkInstances.list()) {
      entries.push({
        ref: { kind: '链接实例', record },
        assetType: '链接实例',
        assetId: record.linkInstanceCode,
        assetName: `${record.linkTypeKey}(${record.srcObjectInstanceCode}->${record.tgtObjectInstanceCode})`,
        kbCode: record.kbCode,
        ...(record.sourceDocCode === undefined ? {} : { docCode: record.sourceDocCode }),
        freshness: record.freshness,
        fallback: { updatedAt: record.updatedAt },
      });
    }
    return entries;
  }

  private writeFreshness(entry: AssetEntry, freshness: KnowledgeFreshness, ctx: RecordContext): void {
    switch (entry.ref.kind) {
      case '文档':
        this.store.documents.update(touchRecord({ ...entry.ref.record, freshness }, ctx));
        break;
      case '分块':
        this.store.chunks.update(touchRecord({ ...entry.ref.record, freshness }, ctx));
        break;
      case '对象实例':
        this.store.objectInstances.update(touchRecord({ ...entry.ref.record, freshness }, ctx));
        break;
      case '链接实例':
        this.store.linkInstances.update(touchRecord({ ...entry.ref.record, freshness }, ctx));
        break;
    }
  }

  toAssetView(entry: AssetEntry, now: string): FreshnessAssetView {
    const evaluation = evaluateFreshness(entry.freshness, entry.fallback, now);
    return {
      assetType: entry.assetType,
      assetId: entry.assetId,
      assetName: entry.assetName,
      kbCode: entry.kbCode,
      ...(entry.docCode === undefined ? {} : { docCode: entry.docCode }),
      status: evaluation.status,
      ...(entry.freshness?.lastVerifiedAt === undefined
        ? {}
        : { lastVerifiedAt: entry.freshness.lastVerifiedAt }),
      ...(evaluation.effectiveVerifiedAt === undefined
        ? {}
        : { effectiveVerifiedAt: evaluation.effectiveVerifiedAt }),
      verifiedAtCaliber: evaluation.verifiedAtCaliber,
      freshnessTtlDays: evaluation.ttlDays,
      ...(entry.freshness?.staleReason === undefined ? {} : { staleReason: entry.freshness.staleReason }),
      ...(entry.freshness?.refreshTaskId === undefined
        ? {}
        : { refreshTaskId: entry.freshness.refreshTaskId }),
      ...(entry.freshness?.ontologyReleaseId === undefined
        ? {}
        : { ontologyReleaseId: entry.freshness.ontologyReleaseId }),
      ...(entry.freshness?.schemaDigest === undefined
        ? {}
        : { schemaDigest: entry.freshness.schemaDigest }),
      missingData: evaluation.missingData,
    };
  }

  private entriesOfDoc(docCode: string): AssetEntry[] {
    return this.assetEntries().filter((entry) => entry.docCode === docCode);
  }

  listAssets(input: FreshnessListCommand = {}): PagedView<FreshnessAssetView> {
    const { page, pageSize } = normalizePage(input, { behaviorRef: 'GOV-01' });
    const now = new Date().toISOString();
    const keyword = input.keyword?.trim().toLowerCase();
    const rows = this.assetEntries()
      .map((entry) => ({ entry, view: this.toAssetView(entry, now) }))
      .filter(({ entry, view }) => input.assetType === undefined || entry.assetType === input.assetType)
      .filter(({ view }) => input.status === undefined || view.status === input.status)
      .filter(({ entry }) => input.kbCode === undefined || entry.kbCode === input.kbCode)
      .filter(({ entry, view }) => {
        if (keyword === undefined || keyword.length === 0) return true;
        const haystack = [entry.assetId, entry.assetName, entry.docCode ?? '', entry.kbCode].join(' ').toLowerCase();
        return haystack.includes(keyword);
      })
      .sort((left, right) => {
        const typeOrder =
          ASSET_TYPE_ORDER.indexOf(left.entry.assetType) - ASSET_TYPE_ORDER.indexOf(right.entry.assetType);
        return typeOrder !== 0 ? typeOrder : left.entry.assetId.localeCompare(right.entry.assetId);
      })
      .map(({ view }) => view);
    return paginate(rows, page, pageSize);
  }

  /** GOV-02 扫描：对已标注资产按 TTL 判定到期并置「已过期」；未标注旧数据保持原样 */
  scan(actor: ActorContext, input: { readonly now?: string } = {}): FreshnessScanResult {
    const now = input.now ?? nowOf(actor);
    const ctx: RecordContext = { ...contextOf(actor), now };
    let freshCount = 0;
    let pendingCount = 0;
    let expiredCount = 0;
    let unlabeledCount = 0;
    const updatedAssetIds: string[] = [];
    const entries = this.assetEntries();
    for (const entry of entries) {
      const view = this.toAssetView(entry, now);
      if (view.status === '新鲜') freshCount += 1;
      else if (view.status === '待刷新') pendingCount += 1;
      else if (view.status === '已过期') expiredCount += 1;
      else unlabeledCount += 1;
      if (entry.freshness !== undefined && view.status === '已过期' && entry.freshness.freshnessStatus !== '已过期') {
        const ttlDays = resolveFreshnessTtlDays(entry.freshness);
        this.writeFreshness(
          entry,
          {
            ...entry.freshness,
            freshnessStatus: '已过期',
            freshnessTtlDays: ttlDays,
            staleReason: entry.freshness.staleReason ?? `超过保鲜有效期 ${ttlDays} 天未刷新`,
          },
          ctx,
        );
        updatedAssetIds.push(entry.assetId);
      }
    }
    return {
      scannedAt: now,
      scannedCount: entries.length,
      freshCount,
      pendingCount,
      expiredCount,
      unlabeledCount,
      updatedAssetIds,
    };
  }

  /** GOV-02 人工校验：把命中的资产标记为「新鲜」并刷新校验时间 */
  verify(actor: ActorContext, input: FreshnessVerifyCommand): FreshnessVerifyView {
    if (input.assetId === undefined && input.docCode === undefined) {
      throw new DomainError(ERROR_CODES.REQUIRED_FIELD_MISSING, '必须指定 assetId 或 docCode', {
        behaviorRef: 'GOV-02',
        attribute: 'assetId',
      });
    }
    const candidates = this.assetEntries().filter((entry) => {
      if (input.assetType !== undefined && entry.assetType !== input.assetType) return false;
      if (input.assetId !== undefined) return entry.assetId === input.assetId;
      return entry.docCode === input.docCode;
    });
    if (candidates.length === 0) {
      throw new DomainError(ERROR_CODES.NOT_FOUND, '未找到需要校验的保鲜资产', {
        behaviorRef: 'GOV-02',
        assetId: input.assetId,
        docCode: input.docCode,
      });
    }
    const now = input.now ?? nowOf(actor);
    const ctx: RecordContext = { ...contextOf(actor), now };
    const assets: FreshnessAssetView[] = [];
    for (const entry of candidates) {
      const freshness = freshMetadata({
        now,
        ttlDays: entry.freshness?.freshnessTtlDays,
        ontologyReleaseId: entry.freshness?.ontologyReleaseId,
        schemaDigest: entry.freshness?.schemaDigest,
      });
      this.writeFreshness(entry, freshness, ctx);
      assets.push({
        ...this.toAssetView({ ...entry, freshness }, now),
        status: '新鲜',
        missingData: false,
      });
    }
    return {
      verifiedAt: now,
      verifiedCount: assets.length,
      assetIds: assets.map((asset) => asset.assetId),
      assets,
    };
  }

  /** GOV-02 入队刷新：标记受影响资产「待刷新」并登记刷新任务（待执行） */
  refresh(actor: ActorContext, input: FreshnessRefreshCommand): FreshnessRefreshView {
    if (input.assetId === undefined && input.docCode === undefined) {
      throw new DomainError(ERROR_CODES.REQUIRED_FIELD_MISSING, '必须指定 docCode 或 assetId', {
        behaviorRef: 'GOV-02',
        attribute: 'docCode',
      });
    }
    let docCode = input.docCode;
    if (docCode === undefined && input.assetId !== undefined) {
      const target = this.assetEntries().find(
        (entry) =>
          entry.assetId === input.assetId &&
          (input.assetType === undefined || entry.assetType === input.assetType),
      );
      if (target === undefined) {
        throw new DomainError(ERROR_CODES.NOT_FOUND, '未找到待刷新的保鲜资产', {
          behaviorRef: 'GOV-02',
          assetId: input.assetId,
        });
      }
      docCode = target.docCode;
      if (docCode === undefined) {
        throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '资产未关联来源文档，无法刷新', {
          behaviorRef: 'GOV-02',
          assetId: input.assetId,
        });
      }
    }
    if (docCode === undefined) {
      throw new DomainError(ERROR_CODES.REQUIRED_FIELD_MISSING, '必须指定 docCode 或 assetId', {
        behaviorRef: 'GOV-02',
        attribute: 'docCode',
      });
    }
    const document = requireDocument(this.store, docCode);
    const kb = requireKb(this.store, document.kbCode);
    if (kb.kbStatus === '已作废' || document.docStatus === '已作废' || document.docStatus === '作废中') {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '文档或所属知识库已作废，无法刷新', {
        behaviorRef: 'GOV-02',
        docCode: document.docCode,
        docStatus: document.docStatus,
        kbStatus: kb.kbStatus,
      });
    }
    if (document.docStatus === '解析中') {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '文档正在解析中，无法入队刷新', {
        behaviorRef: 'GOV-02',
        docCode: document.docCode,
        docStatus: document.docStatus,
      });
    }
    const ontologyReady =
      kb.ontologyEnabled === '启用' && (kb.ontologyModelCode ?? '').trim().length > 0;
    const refreshScope: FreshnessRefreshScope =
      document.docStatus === '已索引' && ontologyReady ? '重新抽取' : '重新解析';
    const triggerType = input.triggerType ?? '人工';
    const staleReason =
      input.reason ??
      (triggerType === '本体变更'
        ? '本体发布或 Schema 变化，待重新抽取'
        : triggerType === '到期'
          ? '超过保鲜有效期，待刷新'
          : '人工触发刷新');
    const now = input.now ?? nowOf(actor);
    const ctx: RecordContext = { ...contextOf(actor), now };
    const affected = this.entriesOfDoc(document.docCode);
    const refreshTaskId = uniqueCode(
      'RFT',
      this.store.refreshTasks.listAll().map((task) => task.refreshTaskId),
    );
    const previousAttempts = this.store.refreshTasks
      .listAll()
      .filter((task) => task.docCode === document.docCode).length;
    const task = this.store.refreshTasks.insert({
      ...createBaseRecord(ctx, 'rftask'),
      refreshTaskId,
      docCode: document.docCode,
      kbCode: document.kbCode,
      triggerType,
      refreshScope,
      taskStatus: '待执行',
      attemptCount: previousAttempts,
      assetIds: affected.map((entry) => entry.assetId),
    });
    for (const entry of affected) {
      const previous = entry.freshness;
      const ttlDays = resolveFreshnessTtlDays(previous);
      this.writeFreshness(
        entry,
        {
          ...(previous ?? {}),
          freshnessStatus: '待刷新',
          staleReason,
          freshnessTtlDays: ttlDays,
          refreshTaskId,
        },
        ctx,
      );
    }
    return {
      task: toRefreshTaskView(task),
      affectedAssetCount: affected.length,
      assetIds: [...task.assetIds],
      status: '待刷新',
    };
  }

  /** 刷新成功后把文档及其分块/对象/链接统一置为「新鲜」并续写本体基线 */
  markDocumentFresh(
    actor: ActorContext,
    docCode: string,
    now: string,
    basis?: { readonly releaseCode?: string; readonly schemaDigest?: string },
  ): FreshnessAssetView[] {
    const ctx: RecordContext = { ...contextOf(actor), now };
    const updated: AssetEntry[] = [];
    for (const entry of this.entriesOfDoc(docCode)) {
      const previous = entry.freshness;
      const ontologyReleaseId = basis?.releaseCode ?? previous?.ontologyReleaseId;
      const schemaDigest = basis?.schemaDigest ?? previous?.schemaDigest;
      const freshness = freshMetadata({
        now,
        ttlDays: previous?.freshnessTtlDays,
        ...(ontologyReleaseId === undefined ? {} : { ontologyReleaseId }),
        ...(schemaDigest === undefined ? {} : { schemaDigest }),
      });
      this.writeFreshness(entry, freshness, ctx);
      updated.push({ ...entry, freshness });
    }
    return updated.map((entry) => ({ ...this.toAssetView(entry, now), status: '新鲜', missingData: false }));
  }

  /** 本体发布变化：仅把已标注基线且不一致的资产置「待刷新」（旧数据未标注不回填） */
  markAffectedByOntology(actor: ActorContext, input: OntologyAffectedInput): OntologyAffectedResult {
    const now = input.now ?? nowOf(actor);
    const ctx: RecordContext = { ...contextOf(actor), now };
    const staleReason =
      input.reason ??
      `本体发布变更：${input.releaseCode ?? '未知发布'}${
        input.schemaDigest === undefined ? '' : `（Schema ${input.schemaDigest.slice(0, 8)}）`
      }`;
    const kbCodes = new Set(
      this.store.knowledgeBases
        .list()
        .filter((kb) => kb.ontologyModelCode === input.modelCode)
        .map((kb) => kb.kbCode),
    );
    const assetIds: string[] = [];
    for (const entry of this.assetEntries()) {
      if (entry.freshness === undefined) continue;
      const belongsByModel = entry.ref.kind === '对象实例' && entry.ref.record.modelCode === input.modelCode;
      if (!belongsByModel && !kbCodes.has(entry.kbCode)) continue;
      const basisChanged =
        (input.releaseCode !== undefined && entry.freshness.ontologyReleaseId !== input.releaseCode) ||
        (input.schemaDigest !== undefined && entry.freshness.schemaDigest !== input.schemaDigest);
      if (!basisChanged) continue;
      if (
        entry.freshness.freshnessStatus === '待刷新' &&
        entry.freshness.staleReason === staleReason
      ) {
        continue;
      }
      this.writeFreshness(
        entry,
        {
          ...entry.freshness,
          freshnessStatus: '待刷新',
          staleReason,
          freshnessTtlDays: resolveFreshnessTtlDays(entry.freshness),
        },
        ctx,
      );
      assetIds.push(entry.assetId);
    }
    return { markedCount: assetIds.length, assetIds, staleReason };
  }

  /** 六项治理指标中的 D2 快照：保鲜/置信度/版本漂移，全部按真实台账重算 */
  snapshot(input: KnowledgeFreshnessSnapshotCommand = {}): KnowledgeFreshnessSnapshot {
    const now = input.now ?? new Date().toISOString();
    const entries = this.assetEntries();
    let freshCount = 0;
    let pendingCount = 0;
    let expiredCount = 0;
    let unlabeledCount = 0;
    for (const entry of entries) {
      const status = this.toAssetView(entry, now).status;
      if (status === '新鲜') freshCount += 1;
      else if (status === '待刷新') pendingCount += 1;
      else if (status === '已过期') expiredCount += 1;
      else unlabeledCount += 1;
    }
    const labeledAssets = freshCount + pendingCount + expiredCount;
    const staleAssetCount = pendingCount + expiredCount;
    const staleRatio = labeledAssets === 0 ? 0 : round4(staleAssetCount / labeledAssets);

    const confidenceBuckets: Record<ConfidenceBucket, number> = {
      '[0,0.6)': 0,
      '[0.6,0.8)': 0,
      '[0.8,1)': 0,
      '=1': 0,
      未标注: 0,
    };
    const objects = this.store.objectInstances.list();
    const links = this.store.linkInstances.list();
    let confidenceTotalLabeled = 0;
    let confidenceUnlabeled = 0;
    for (const record of [...objects, ...links]) {
      const bucket = confidenceBucketOf(record.confidence);
      confidenceBuckets[bucket] += 1;
      if (bucket === '未标注') confidenceUnlabeled += 1;
      else confidenceTotalLabeled += 1;
    }

    const kbModel = new Map(
      this.store.knowledgeBases.list().map((kb) => [kb.kbCode, kb.ontologyModelCode ?? '']),
    );
    const basisMap = input.currentBasisByModel ?? {};
    const driftOf = (
      modelCode: string,
      ontologyReleaseId: string | undefined,
      schemaDigest: string | undefined,
    ): { hasBasis: boolean; drifted: boolean } => {
      const hasBasis = ontologyReleaseId !== undefined || schemaDigest !== undefined;
      if (!hasBasis) return { hasBasis: false, drifted: false };
      const basis = basisMap[modelCode];
      if (basis === undefined) return { hasBasis: true, drifted: false };
      const releaseChanged =
        basis.releaseCode !== undefined &&
        ontologyReleaseId !== undefined &&
        ontologyReleaseId !== basis.releaseCode;
      const digestChanged =
        basis.schemaDigest !== undefined &&
        schemaDigest !== undefined &&
        schemaDigest !== basis.schemaDigest;
      return { hasBasis: true, drifted: releaseChanged || digestChanged };
    };
    let objectDrifted = 0;
    let linkDrifted = 0;
    let basisAssetCount = 0;
    let driftedAssetCount = 0;
    for (const record of objects) {
      const model = record.modelCode.length > 0 ? record.modelCode : (kbModel.get(record.kbCode) ?? '');
      const drift = driftOf(model, record.ontologyReleaseId, record.schemaDigest);
      if (!drift.hasBasis) continue;
      basisAssetCount += 1;
      if (drift.drifted) {
        objectDrifted += 1;
        driftedAssetCount += 1;
      }
    }
    for (const record of links) {
      const model = kbModel.get(record.kbCode) ?? '';
      const drift = driftOf(model, record.ontologyReleaseId, record.schemaDigest);
      if (!drift.hasBasis) continue;
      basisAssetCount += 1;
      if (drift.drifted) {
        linkDrifted += 1;
        driftedAssetCount += 1;
      }
    }
    return {
      totalAssets: entries.length,
      labeledAssets,
      freshCount,
      pendingCount,
      expiredCount,
      unlabeledCount,
      staleRatio,
      pendingRefreshTaskCount: this.store.refreshTasks
        .list()
        .filter((task) => task.taskStatus === '待执行').length,
      staleAssetCount,
      objectTotal: objects.length,
      objectDrifted,
      linkTotal: links.length,
      linkDrifted,
      basisAssetCount,
      driftedAssetCount,
      driftRatio: basisAssetCount > 0 ? round4(driftedAssetCount / basisAssetCount) : 0,
      confidenceBuckets,
      confidenceTotalLabeled,
      confidenceUnlabeled,
    };
  }
}
