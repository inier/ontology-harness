import {
  DomainError,
  ERROR_CODES,
  FRESHNESS_MISSING_CALIBER,
  type FreshnessAssetView,
  type FreshnessListCommand,
  type FreshnessRefreshCommand,
  type FreshnessRefreshView,
  type FreshnessRunTaskCommand,
  type FreshnessRunTaskView,
  type FreshnessScanResult,
  type GovernanceAppBinding,
  type GovernanceAppBindingReadPort,
  type GovernanceOntologyReadPort,
  type GovernanceOntologySnapshot,
  type GovernanceRefusalReadPort,
  type KnowledgeFreshnessReadPort,
  type KnowledgeFreshnessSnapshot,
  type KnowledgeFreshnessSnapshotCommand,
  type PagedView,
} from '@ontology-harness/contracts';

const D4_APP_BINDING_REASON = 'D4 应用能力绑定尚未在 Slice 9 落地，受影响应用数按 0 降级';
const D4_REFUSAL_REASON = 'D4 拒答策略尚未在 Slice 9 落地，拒答次数按 0 降级';
const D2_PORT_REASON = 'D2 知识保鲜端口未装配，保鲜/置信度/漂移指标按 0 降级';

/** 缺省 D1 只读端口：未装配时返回全 0 空快照，由指标服务标注降级 */
export class EmptyGovernanceOntologyReadPort implements GovernanceOntologyReadPort {
  snapshot(): GovernanceOntologySnapshot {
    return {
      modelCount: 0,
      publishedModelCount: 0,
      archivedModelCount: 0,
      elementCount: 0,
      availableReleaseCount: 0,
      validationFailureCount: 0,
      models: [],
    };
  }
}

/** D4 应用绑定缺省端口：显式声明未落地，指标记 0 并标注降级原因 */
export class UnavailableGovernanceAppBindingReadPort implements GovernanceAppBindingReadPort {
  available(): boolean {
    return false;
  }

  listBindings(): readonly GovernanceAppBinding[] {
    return [];
  }

  unavailableReason(): string {
    return D4_APP_BINDING_REASON;
  }
}

/** D4/D5 拒答策略缺省端口：显式声明未落地，拦截指标拒答次数记 0 并标注降级原因 */
export class UnavailableGovernanceRefusalReadPort implements GovernanceRefusalReadPort {
  available(): boolean {
    return false;
  }

  refusalCount(): number {
    return 0;
  }

  unavailableReason(): string {
    return D4_REFUSAL_REASON;
  }
}

function emptySnapshot(): KnowledgeFreshnessSnapshot {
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
  };
}

function missingFreshnessPort(): DomainError {
  return new DomainError(ERROR_CODES.PRECONDITION_FAILED, D2_PORT_REASON, { behaviorRef: 'GOV-02' });
}

/** D2 知识保鲜只读端口缺省实现：快照全 0，读列表为空，写操作前置条件失败 */
export class EmptyKnowledgeFreshnessReadPort implements KnowledgeFreshnessReadPort {
  snapshot(input: KnowledgeFreshnessSnapshotCommand = {}): KnowledgeFreshnessSnapshot {
    void input;
    return emptySnapshot();
  }

  listAssets(input: FreshnessListCommand): PagedView<FreshnessAssetView> {
    const page = input.page ?? 1;
    const pageSize = input.pageSize ?? 20;
    return { rows: [], total: 0, page, pageSize, totalPages: 1 };
  }

  scan(input: { readonly now?: string }): FreshnessScanResult {
    return {
      scannedAt: input.now ?? new Date().toISOString(),
      scannedCount: 0,
      freshCount: 0,
      pendingCount: 0,
      expiredCount: 0,
      unlabeledCount: 0,
      updatedAssetIds: [],
    };
  }

  refresh(input: FreshnessRefreshCommand): FreshnessRefreshView {
    void input;
    throw missingFreshnessPort();
  }

  runRefreshTasks(input: FreshnessRunTaskCommand): FreshnessRunTaskView {
    void input;
    throw missingFreshnessPort();
  }
}

export const EMPTY_FRESHNESS_SNAPSHOT_CALIBER = FRESHNESS_MISSING_CALIBER;
