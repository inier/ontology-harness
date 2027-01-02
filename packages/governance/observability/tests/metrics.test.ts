import { describe, expect, it } from 'vitest';
import {
  CONFIDENCE_BUCKETS,
  GOVERNANCE_METRIC_DEFINITIONS,
  GOVERNANCE_SOURCE_REF,
  type GovernanceAppBinding,
  type GovernanceAppBindingReadPort,
  type GovernanceOntologyReadPort,
  type GovernanceOntologySnapshot,
  type GovernanceRefusalReadPort,
  type KnowledgeFreshnessSnapshot,
} from '@ontology-harness/contracts';
import {
  EmptyGovernanceOntologyReadPort,
  UnavailableGovernanceAppBindingReadPort,
  UnavailableGovernanceRefusalReadPort,
} from '../src/ports/unavailable-ports.js';
import { GovernanceMetricsService } from '../src/services/metrics-service.js';
import {
  ROLE_ADMIN,
  createRecordingFreshnessPort,
  emptySnapshot,
  memoryRecord,
  storeWithMemories,
  type RecordingFreshnessPort,
} from './helpers.js';

const NOW = '2027-01-02T00:00:00.000Z';

const ONTOLOGY_SNAPSHOT: GovernanceOntologySnapshot = {
  modelCount: 3,
  publishedModelCount: 2,
  archivedModelCount: 1,
  elementCount: 18,
  availableReleaseCount: 4,
  validationFailureCount: 1,
  models: [
    {
      modelCode: 'M1',
      modelName: '供应链本体',
      currentStatus: '已发布',
      currentVersionNo: 'v2',
      elementCount: 12,
      availableReleaseCount: 3,
      currentReleaseCode: 'R2',
      currentSchemaDigest: 'DIGEST-2',
    },
    {
      modelCode: 'M2',
      modelName: '无发布模型',
      currentStatus: '草稿',
      elementCount: 6,
      availableReleaseCount: 1,
    },
  ],
};

function ontologyPort(snapshot: GovernanceOntologySnapshot = ONTOLOGY_SNAPSHOT): GovernanceOntologyReadPort & {
  calls: number;
} {
  return {
    calls: 0,
    snapshot() {
      this.calls += 1;
      return snapshot;
    },
  };
}

const FRESHNESS_SNAPSHOT: KnowledgeFreshnessSnapshot = emptySnapshot({
  totalAssets: 10,
  labeledAssets: 8,
  freshCount: 6,
  pendingCount: 1,
  expiredCount: 1,
  unlabeledCount: 2,
  staleRatio: 0.25,
  pendingRefreshTaskCount: 2,
  staleAssetCount: 2,
  objectTotal: 4,
  objectDrifted: 1,
  linkTotal: 2,
  linkDrifted: 1,
  basisAssetCount: 5,
  driftedAssetCount: 2,
  driftRatio: 0.4,
  confidenceBuckets: {
    '[0,0.6)': 1,
    '[0.6,0.8)': 0,
    '[0.8,1)': 1,
    '=1': 2,
    未标注: 1,
  },
  confidenceTotalLabeled: 4,
  confidenceUnlabeled: 1,
});

function bindingPort(bindings: readonly GovernanceAppBinding[]): GovernanceAppBindingReadPort & { calls: number } {
  return {
    calls: 0,
    available: () => true,
    listBindings() {
      this.calls += 1;
      return bindings;
    },
    unavailableReason: () => '不应被调用',
  };
}

function refusalPort(count: number): GovernanceRefusalReadPort {
  return {
    available: () => true,
    refusalCount: () => count,
    unavailableReason: () => '不应被调用',
  };
}

describe('GovernanceMetricsService 缺省端口降级口径', () => {
  it('D1/D2/D4 均未装配：六指标诚实记 0，标注 implementedInSlice=false 与 degradationReason/notes', () => {
    const service = new GovernanceMetricsService({ store: storeWithMemories() });
    const dashboard = service.dashboard({ now: NOW });
    expect(dashboard.generatedAt).toBe(NOW);
    expect(dashboard.sourceRef).toBe(GOVERNANCE_SOURCE_REF);
    const { metrics } = dashboard;
    expect(metrics.ontologyScale).toMatchObject({
      metricId: 'ontology-scale',
      label: GOVERNANCE_METRIC_DEFINITIONS.ontologyScale.label,
      value: 0,
      modelCount: 0,
      elementCount: 0,
      implementedInSlice: false,
      degradationReason: 'D1 本体只读端口未装配，本体规模与校验缺口按 0 降级',
      formula: GOVERNANCE_METRIC_DEFINITIONS.ontologyScale.formula,
      dataPath: GOVERNANCE_METRIC_DEFINITIONS.ontologyScale.dataPath,
    });
    expect(metrics.confidenceDistribution).toMatchObject({
      metricId: 'confidence-distribution',
      value: 0,
      totalLabeled: 0,
      unlabeledCount: 0,
      implementedInSlice: false,
      degradationReason: 'D2 知识保鲜端口未装配，保鲜/置信度/漂移指标按 0 降级',
    });
    expect(metrics.confidenceDistribution.buckets.map((bucket) => bucket.bucket)).toEqual([...CONFIDENCE_BUCKETS]);
    expect(metrics.confidenceDistribution.buckets.every((bucket) => bucket.count === 0 && bucket.ratio === 0)).toBe(
      true,
    );
    expect(metrics.freshness).toMatchObject({
      metricId: 'freshness',
      value: 0,
      staleRatio: 0,
      totalAssets: 0,
      labeledAssets: 0,
      implementedInSlice: false,
      degradationReason: 'D2 知识保鲜端口未装配，保鲜/置信度/漂移指标按 0 降级',
    });
    expect(metrics.interception).toMatchObject({
      metricId: 'interception',
      value: 0,
      refusalCount: 0,
      unauthorizedCount: 0,
      refusalImplemented: false,
      unauthorizedImplemented: true,
      implementedInSlice: true,
      degradationReason: 'D4 拒答策略端口未装配，拒答次数按 0 降级',
    });
    expect(metrics.pendingGaps).toMatchObject({
      metricId: 'pending-gaps',
      value: 0,
      pendingCorrectionMemoryCount: 0,
      staleAssetCount: 0,
      validationFailureCount: 0,
      implementedInSlice: false,
      degradationReason:
        'D1 本体只读端口未装配，本体规模与校验缺口按 0 降级；D2 知识保鲜端口未装配，保鲜/置信度/漂移指标按 0 降级',
    });
    expect(metrics.versionDrift).toMatchObject({
      metricId: 'version-drift',
      value: 0,
      driftedAssetCount: 0,
      basisAssetCount: 0,
      driftRatio: 0,
      affectedAppCount: 0,
      appBindingImplemented: false,
      implementedInSlice: false,
      degradationReason:
        'D1 本体只读端口未装配，本体规模与校验缺口按 0 降级；D2 知识保鲜端口未装配，保鲜/置信度/漂移指标按 0 降级；D4 应用能力绑定端口未装配，受影响应用数按 0 降级',
    });
    expect(dashboard.notes).toContain(
      `来源：${GOVERNANCE_SOURCE_REF}；所有指标均为实时重算聚合值，可重复计算且不落库`,
    );
    expect(dashboard.notes).toContain('保鲜失鲜比例分母为有效已标注资产总数，未标注资产单列且不进入分母');
    expect(dashboard.notes).toContain('D1 本体只读端口未装配，本体规模与校验缺口按 0 降级');
    expect(dashboard.notes).toContain('D2 知识保鲜端口未装配，保鲜/置信度/漂移指标按 0 降级');
    expect(dashboard.notes).toContain('拦截指标降级：D4 拒答策略端口未装配，拒答次数按 0 降级');
    expect(dashboard.notes).toContain('版本漂移受影响应用降级：D4 应用能力绑定端口未装配，受影响应用数按 0 降级');
  });

  it('缺省不可用端口实现给出明确的未落地原因', () => {
    const service = new GovernanceMetricsService({
      store: storeWithMemories(),
      ontologyPort: new EmptyGovernanceOntologyReadPort(),
      freshnessPort: createRecordingFreshnessPort(),
      appBindingPort: new UnavailableGovernanceAppBindingReadPort(),
      refusalPort: new UnavailableGovernanceRefusalReadPort(),
    });
    const { metrics } = service.dashboard({ now: NOW });
    expect(metrics.interception.implementedInSlice).toBe(true);
    expect(metrics.interception.degradationReason).toBe('D4 拒答策略尚未在 Slice 9 落地，拒答次数按 0 降级');
    expect(metrics.versionDrift.implementedInSlice).toBe(true);
    expect(metrics.versionDrift.degradationReason).toBe('D4 应用能力绑定尚未在 Slice 9 落地，受影响应用数按 0 降级');
    expect(metrics.versionDrift.appBindingImplemented).toBe(false);
  });
});

describe('GovernanceMetricsService 真实端口聚合', () => {
  function setup() {
    const store = storeWithMemories(
      memoryRecord({ memoryId: 'CM-0001', id: 'a', memoryStatus: '待复核' }),
      memoryRecord({ memoryId: 'CM-0002', id: 'b', memoryStatus: '生效' }),
      memoryRecord({ memoryId: 'CM-0003', id: 'c', memoryStatus: '待复核' }),
    );
    const ontology = ontologyPort();
    const freshness = createRecordingFreshnessPort(FRESHNESS_SNAPSHOT);
    const bindings = bindingPort([
      { appCode: 'APP-1', modelCode: 'M1', ontologyReleaseId: 'R2' },
      { appCode: 'APP-2', modelCode: 'M1', ontologyReleaseId: 'R1' },
      { appCode: 'APP-3', modelCode: 'M1' },
      { appCode: 'APP-4' },
      { appCode: 'APP-5', modelCode: 'M-UNKNOWN', ontologyReleaseId: 'R1' },
    ]);
    const service = new GovernanceMetricsService({
      store,
      ontologyPort: ontology,
      freshnessPort: freshness,
      appBindingPort: bindings,
      refusalPort: refusalPort(5),
      unauthorizedCount: () => 3,
    });
    return { service, ontology, freshness, bindings };
  }

  it('六项指标按端口快照与台账实时重算，透传 now 与模型当前基线', () => {
    const { service, ontology, freshness, bindings } = setup();
    const dashboard = service.dashboard({ now: NOW });
    expect(ontology.calls).toBe(1);
    expect(bindings.calls).toBe(1);
    expect(freshness.calls.snapshot).toEqual([
      { now: NOW, currentBasisByModel: { M1: { releaseCode: 'R2', schemaDigest: 'DIGEST-2' } } },
    ]);
    const { metrics } = dashboard;
    expect(metrics.ontologyScale).toMatchObject({
      value: 3,
      modelCount: 3,
      publishedModelCount: 2,
      archivedModelCount: 1,
      elementCount: 18,
      availableReleaseCount: 4,
      implementedInSlice: true,
    });
    expect(metrics.ontologyScale.degradationReason).toBeUndefined();
    expect(metrics.confidenceDistribution).toMatchObject({
      value: 4,
      totalLabeled: 4,
      unlabeledCount: 1,
      implementedInSlice: true,
    });
    expect(metrics.confidenceDistribution.degradationReason).toBeUndefined();
    expect(metrics.confidenceDistribution.buckets).toEqual([
      { bucket: '[0,0.6)', count: 1, ratio: 0.2 },
      { bucket: '[0.6,0.8)', count: 0, ratio: 0 },
      { bucket: '[0.8,1)', count: 1, ratio: 0.2 },
      { bucket: '=1', count: 2, ratio: 0.4 },
      { bucket: '未标注', count: 1, ratio: 0.2 },
    ]);
    expect(metrics.freshness).toMatchObject({
      value: 0.25,
      staleRatio: 0.25,
      totalAssets: 10,
      labeledAssets: 8,
      freshCount: 6,
      pendingCount: 1,
      expiredCount: 1,
      unlabeledCount: 2,
      pendingRefreshTaskCount: 2,
      implementedInSlice: true,
    });
    expect(metrics.freshness.degradationReason).toBeUndefined();
    expect(metrics.interception).toMatchObject({
      value: 8,
      refusalCount: 5,
      unauthorizedCount: 3,
      refusalImplemented: true,
      implementedInSlice: true,
    });
    expect(metrics.interception.degradationReason).toBeUndefined();
    expect(metrics.pendingGaps).toMatchObject({
      value: 5,
      pendingCorrectionMemoryCount: 2,
      staleAssetCount: 2,
      validationFailureCount: 1,
      implementedInSlice: true,
    });
    expect(metrics.pendingGaps.degradationReason).toBeUndefined();
    expect(metrics.versionDrift).toMatchObject({
      value: 0.4,
      driftRatio: 0.4,
      driftedAssetCount: 2,
      basisAssetCount: 5,
      affectedAppCount: 2,
      appBindingImplemented: true,
      implementedInSlice: true,
    });
    expect(metrics.versionDrift.degradationReason).toBeUndefined();
    expect(dashboard.notes).toHaveLength(2);
  });

  it('未传 now 时取当前时间；未装配 unauthorizedCount 时按 0 计入拦截', () => {
    const freshness = createRecordingFreshnessPort();
    const service = new GovernanceMetricsService({
      store: storeWithMemories(),
      ontologyPort: ontologyPort({ ...ONTOLOGY_SNAPSHOT, models: [] }),
      freshnessPort: freshness,
      refusalPort: refusalPort(4),
    });
    const dashboard = service.dashboard();
    expect(Date.parse(dashboard.generatedAt)).not.toBeNaN();
    expect(freshness.calls.snapshot).toHaveLength(1);
    expect(freshness.calls.snapshot[0]?.now).toBe(dashboard.generatedAt);
    expect(freshness.calls.snapshot[0]?.currentBasisByModel).toEqual({});
    expect(dashboard.metrics.interception.value).toBe(4);
    expect(dashboard.metrics.interception.unauthorizedCount).toBe(0);
  });

  it('D1/D2 就绪但 D4 绑定未装配：versionDrift 仍实现但标注应用绑定降级原因', () => {
    const service = new GovernanceMetricsService({
      store: storeWithMemories(),
      ontologyPort: ontologyPort(ONTOLOGY_SNAPSHOT),
      freshnessPort: createRecordingFreshnessPort(FRESHNESS_SNAPSHOT),
      appBindingPort: new UnavailableGovernanceAppBindingReadPort(),
      refusalPort: refusalPort(2),
    });
    const { metrics, notes } = service.dashboard({ now: NOW });
    expect(metrics.versionDrift).toMatchObject({
      implementedInSlice: true,
      appBindingImplemented: false,
      affectedAppCount: 0,
      degradationReason: 'D4 应用能力绑定尚未在 Slice 9 落地，受影响应用数按 0 降级',
    });
    expect(metrics.pendingGaps.implementedInSlice).toBe(true);
    expect(notes.some((note) => note.includes('版本漂移受影响应用降级：D4 应用能力绑定尚未在 Slice 9 落地'))).toBe(
      true,
    );
  });

  it('D2 快照透传异常直接抛出，不吞错伪造指标', () => {
    const freshness = createRecordingFreshnessPort();
    freshness.snapshotError = new Error('D2 端口故障');
    const service = new GovernanceMetricsService({
      store: storeWithMemories(),
      ontologyPort: ontologyPort(),
      freshnessPort: freshness,
    });
    expect(() => service.dashboard({ now: NOW })).toThrow('D2 端口故障');
  });

  it('D1 缺失但 D2 装配：pendingGaps 降级原因仅含 D1，versionDrift 含 D1 与 appBinding', () => {
    const service = new GovernanceMetricsService({
      store: storeWithMemories(),
      freshnessPort: createRecordingFreshnessPort(FRESHNESS_SNAPSHOT),
    });
    const { metrics } = service.dashboard({ now: NOW });
    expect(metrics.pendingGaps.implementedInSlice).toBe(false);
    expect(metrics.pendingGaps.degradationReason).toBe('D1 本体只读端口未装配，本体规模与校验缺口按 0 降级');
    expect(metrics.versionDrift.implementedInSlice).toBe(false);
    expect(metrics.versionDrift.degradationReason).toContain('D1 本体只读端口未装配');
    expect(metrics.versionDrift.degradationReason).toContain('D4 应用能力绑定端口未装配');
    expect(metrics.freshness.implementedInSlice).toBe(true);
    expect(metrics.confidenceDistribution.implementedInSlice).toBe(true);
  });

  it('freshness 快照置信度分母为 0 时桶比例全 0', () => {
    const freshness: RecordingFreshnessPort = createRecordingFreshnessPort(emptySnapshot());
    const service = new GovernanceMetricsService({ store: storeWithMemories(), freshnessPort: freshness });
    const { metrics } = service.dashboard({ now: NOW });
    expect(metrics.confidenceDistribution.buckets.every((bucket) => bucket.ratio === 0)).toBe(true);
    expect(metrics.freshness.value).toBe(0);
    expect(metrics.versionDrift.value).toBe(0);
  });
});
