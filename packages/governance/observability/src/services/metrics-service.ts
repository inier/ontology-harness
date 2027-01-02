import {
  CONFIDENCE_BUCKETS,
  GOVERNANCE_METRIC_DEFINITIONS,
  GOVERNANCE_SOURCE_REF,
  type ConfidenceBucketCount,
  type ConfidenceDistributionMetric,
  type FreshnessMetric,
  type GovernanceAppBindingReadPort,
  type GovernanceDashboardCommand,
  type GovernanceDashboardMetrics,
  type GovernanceDashboardView,
  type GovernanceOntologyReadPort,
  type GovernanceOntologySnapshot,
  type GovernanceRefusalReadPort,
  type InterceptionMetric,
  type KnowledgeFreshnessReadPort,
  type KnowledgeFreshnessSnapshot,
  type KnowledgeFreshnessSnapshotCommand,
  type OntologyScaleMetric,
  type PendingGapMetric,
  type VersionDriftMetric,
} from '@ontology-harness/contracts';
import { EmptyKnowledgeFreshnessReadPort } from '../ports/unavailable-ports.js';
import type { GovernanceStore } from '../repository/repository.js';
import { round4 } from './support.js';

const D1_MISSING_REASON = 'D1 本体只读端口未装配，本体规模与校验缺口按 0 降级';
const D2_MISSING_REASON = 'D2 知识保鲜端口未装配，保鲜/置信度/漂移指标按 0 降级';
const APP_BINDING_DEFAULT_REASON = 'D4 应用能力绑定端口未装配，受影响应用数按 0 降级';
const REFUSAL_DEFAULT_REASON = 'D4 拒答策略端口未装配，拒答次数按 0 降级';

export interface GovernanceMetricsDeps {
  readonly store: GovernanceStore;
  readonly ontologyPort?: GovernanceOntologyReadPort;
  readonly freshnessPort?: KnowledgeFreshnessReadPort;
  readonly appBindingPort?: GovernanceAppBindingReadPort;
  readonly refusalPort?: GovernanceRefusalReadPort;
  /** 治理权限守卫实际拒绝次数（由 API 注入） */
  readonly unauthorizedCount?: () => number;
}

function currentBasisByModel(
  snapshot: GovernanceOntologySnapshot | undefined,
): Record<string, { readonly releaseCode?: string; readonly schemaDigest?: string }> {
  const basis: Record<string, { readonly releaseCode?: string; readonly schemaDigest?: string }> = {};
  if (!snapshot) return basis;
  for (const model of snapshot.models) {
    if (model.currentReleaseCode === undefined && model.currentSchemaDigest === undefined) continue;
    basis[model.modelCode] = {
      ...(model.currentReleaseCode === undefined ? {} : { releaseCode: model.currentReleaseCode }),
      ...(model.currentSchemaDigest === undefined ? {} : { schemaDigest: model.currentSchemaDigest }),
    };
  }
  return basis;
}

function affectedApps(
  models: GovernanceOntologySnapshot['models'],
  bindings: ReturnType<GovernanceAppBindingReadPort['listBindings']>,
): number {
  let affected = 0;
  for (const binding of bindings) {
    if (binding.modelCode === undefined) continue;
    const model = models.find((item) => item.modelCode === binding.modelCode);
    if (!model) continue;
    if (binding.ontologyReleaseId === undefined || binding.ontologyReleaseId !== model.currentReleaseCode) {
      affected += 1;
    }
  }
  return affected;
}

function uniqueReasons(reasons: readonly (string | undefined)[]): string[] {
  const result: string[] = [];
  for (const reason of reasons) {
    if (reason !== undefined && !result.includes(reason)) result.push(reason);
  }
  return result;
}

/**
 * 治理观测指标聚合服务（GOV-01）：
 * 六项指标全部由端口快照与治理台账实时重算，不落库、不随机；
 * D4 未落地时经端口降级为诚实 0，并给出 degradationReason / notes。
 */
export class GovernanceMetricsService {
  constructor(private readonly deps: GovernanceMetricsDeps) {}

  dashboard(input: GovernanceDashboardCommand = {}): GovernanceDashboardView {
    const now = input.now ?? new Date().toISOString();
    const defs = GOVERNANCE_METRIC_DEFINITIONS;
    const ontology = this.deps.ontologyPort;
    const freshnessPort = this.deps.freshnessPort;
    const ontologySnapshot = ontology?.snapshot();
    const freshnessSnapshot: KnowledgeFreshnessSnapshot =
      freshnessPort?.snapshot({
        now,
        currentBasisByModel: currentBasisByModel(ontologySnapshot),
      } satisfies KnowledgeFreshnessSnapshotCommand) ??
      new EmptyKnowledgeFreshnessReadPort().snapshot({ now });
    const emptyOntology: GovernanceOntologySnapshot = {
      modelCount: 0,
      publishedModelCount: 0,
      archivedModelCount: 0,
      elementCount: 0,
      availableReleaseCount: 0,
      validationFailureCount: 0,
      models: [],
    };
    const o = ontologySnapshot ?? emptyOntology;

    const ontologyScale: OntologyScaleMetric = {
      metricId: 'ontology-scale',
      label: defs.ontologyScale.label,
      value: o.modelCount,
      modelCount: o.modelCount,
      publishedModelCount: o.publishedModelCount,
      archivedModelCount: o.archivedModelCount,
      elementCount: o.elementCount,
      availableReleaseCount: o.availableReleaseCount,
      formula: defs.ontologyScale.formula,
      dataPath: defs.ontologyScale.dataPath,
      implementedInSlice: ontology !== undefined,
      ...(ontology === undefined ? { degradationReason: D1_MISSING_REASON } : {}),
    };

    const confidenceTotal =
      freshnessSnapshot.confidenceTotalLabeled + freshnessSnapshot.confidenceUnlabeled;
    const buckets: ConfidenceBucketCount[] = CONFIDENCE_BUCKETS.map((bucket) => {
      const count = freshnessSnapshot.confidenceBuckets[bucket];
      return {
        bucket,
        count,
        ratio: confidenceTotal > 0 ? round4(count / confidenceTotal) : 0,
      };
    });
    const confidenceDistribution: ConfidenceDistributionMetric = {
      metricId: 'confidence-distribution',
      label: defs.confidenceDistribution.label,
      value: freshnessSnapshot.confidenceTotalLabeled,
      buckets,
      totalLabeled: freshnessSnapshot.confidenceTotalLabeled,
      unlabeledCount: freshnessSnapshot.confidenceUnlabeled,
      formula: defs.confidenceDistribution.formula,
      dataPath: defs.confidenceDistribution.dataPath,
      implementedInSlice: freshnessPort !== undefined,
      ...(freshnessPort === undefined ? { degradationReason: D2_MISSING_REASON } : {}),
    };

    const freshness: FreshnessMetric = {
      metricId: 'freshness',
      label: defs.freshness.label,
      value: freshnessSnapshot.staleRatio,
      totalAssets: freshnessSnapshot.totalAssets,
      labeledAssets: freshnessSnapshot.labeledAssets,
      freshCount: freshnessSnapshot.freshCount,
      pendingCount: freshnessSnapshot.pendingCount,
      expiredCount: freshnessSnapshot.expiredCount,
      unlabeledCount: freshnessSnapshot.unlabeledCount,
      staleRatio: freshnessSnapshot.staleRatio,
      pendingRefreshTaskCount: freshnessSnapshot.pendingRefreshTaskCount,
      formula: defs.freshness.formula,
      dataPath: defs.freshness.dataPath,
      implementedInSlice: freshnessPort !== undefined,
      ...(freshnessPort === undefined ? { degradationReason: D2_MISSING_REASON } : {}),
    };

    const refusalPort = this.deps.refusalPort;
    const refusalAvailable = refusalPort?.available() === true;
    const refusalCount = refusalAvailable ? refusalPort.refusalCount() : 0;
    const unauthorizedCount = this.deps.unauthorizedCount?.() ?? 0;
    const refusalReason = refusalAvailable
      ? undefined
      : refusalPort?.unavailableReason() ?? REFUSAL_DEFAULT_REASON;
    const interception: InterceptionMetric = {
      metricId: 'interception',
      label: defs.interception.label,
      value: refusalCount + unauthorizedCount,
      refusalCount,
      unauthorizedCount,
      refusalImplemented: refusalAvailable,
      unauthorizedImplemented: true,
      formula: defs.interception.formula,
      dataPath: defs.interception.dataPath,
      implementedInSlice: true,
      ...(refusalReason === undefined ? {} : { degradationReason: refusalReason }),
    };

    const pendingCorrectionMemoryCount = this.deps.store.correctionMemories
      .list()
      .filter((record) => record.memoryStatus === '待复核').length;
    const staleAssetCount = freshnessSnapshot.staleAssetCount;
    const validationFailureCount = o.validationFailureCount;
    const pendingGapReasons = uniqueReasons([
      ontology === undefined ? D1_MISSING_REASON : undefined,
      freshnessPort === undefined ? D2_MISSING_REASON : undefined,
    ]);
    const pendingGaps: PendingGapMetric = {
      metricId: 'pending-gaps',
      label: defs.pendingGaps.label,
      value: pendingCorrectionMemoryCount + staleAssetCount + validationFailureCount,
      pendingCorrectionMemoryCount,
      staleAssetCount,
      validationFailureCount,
      formula: defs.pendingGaps.formula,
      dataPath: defs.pendingGaps.dataPath,
      implementedInSlice: pendingGapReasons.length === 0,
      ...(pendingGapReasons.length === 0 ? {} : { degradationReason: pendingGapReasons.join('；') }),
    };

    const appBindingPort = this.deps.appBindingPort;
    const appBindingAvailable = appBindingPort?.available() === true;
    const affectedAppCount = appBindingAvailable
      ? affectedApps(o.models, appBindingPort.listBindings())
      : 0;
    const appBindingReason = appBindingAvailable
      ? undefined
      : appBindingPort?.unavailableReason() ?? APP_BINDING_DEFAULT_REASON;
    const driftReasons = uniqueReasons([
      ontology === undefined ? D1_MISSING_REASON : undefined,
      freshnessPort === undefined ? D2_MISSING_REASON : undefined,
      appBindingReason,
    ]);
    const versionDrift: VersionDriftMetric = {
      metricId: 'version-drift',
      label: defs.versionDrift.label,
      value: freshnessSnapshot.driftRatio,
      driftedAssetCount: freshnessSnapshot.driftedAssetCount,
      basisAssetCount: freshnessSnapshot.basisAssetCount,
      driftRatio: freshnessSnapshot.driftRatio,
      affectedAppCount,
      appBindingImplemented: appBindingAvailable,
      formula: defs.versionDrift.formula,
      dataPath: defs.versionDrift.dataPath,
      implementedInSlice: ontology !== undefined && freshnessPort !== undefined,
      ...(driftReasons.length === 0 ? {} : { degradationReason: driftReasons.join('；') }),
    };

    const metrics: GovernanceDashboardMetrics = {
      ontologyScale,
      confidenceDistribution,
      freshness,
      interception,
      pendingGaps,
      versionDrift,
    };

    const notes: string[] = [
      `来源：${GOVERNANCE_SOURCE_REF}；所有指标均为实时重算聚合值，可重复计算且不落库`,
      '保鲜失鲜比例分母为有效已标注资产总数，未标注资产单列且不进入分母',
    ];
    if (ontology === undefined) notes.push(D1_MISSING_REASON);
    if (freshnessPort === undefined) notes.push(D2_MISSING_REASON);
    if (refusalReason !== undefined) notes.push(`拦截指标降级：${refusalReason}`);
    if (appBindingReason !== undefined) notes.push(`版本漂移受影响应用降级：${appBindingReason}`);

    return {
      generatedAt: now,
      metrics,
      notes,
      sourceRef: GOVERNANCE_SOURCE_REF,
    };
  }
}
