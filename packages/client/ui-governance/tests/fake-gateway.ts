import {
  CORRECTION_REUSE_SOURCE_REF,
  DomainError,
  ERROR_CODES,
  REP_SUPP_S9_SOURCE_REF,
  scoreCorrectionOverlap,
  tokenizeCorrectionQuestion,
  type ClientActorView,
  type CorrectionMemoryQueryCommand,
  type CorrectionMemoryView,
  type FreshnessAssetView,
  type FreshnessListCommand,
  type FreshnessRefreshView,
  type FreshnessRunTaskView,
  type FreshnessScanResult,
  type GovernanceClientGatewayPort,
  type GovernanceDashboardView,
  type GovernanceReportExportCommand,
  type GovernanceReportExportView,
  type PagedView,
} from '@ontology-harness/contracts';

export const NOW = '2027-01-02T00:00:00.000Z';

export const ADMIN_ACTOR: ClientActorView = {
  actorId: 'gov-admin',
  roles: ['ROLE-02'],
  permissions: ['PERM-GOV-01', 'PERM-GOV-02', 'PERM-GOV-03', 'PERM-GOV-04'],
};

export const READONLY_ACTOR: ClientActorView = {
  actorId: 'gov-reader',
  roles: ['ROLE-03'],
  permissions: ['PERM-GOV-01', 'PERM-GOV-04'],
};

export const NO_PERMISSION_ACTOR: ClientActorView = {
  actorId: 'guest',
  roles: [],
  permissions: [],
};

export function dashboardView(now: string = NOW): GovernanceDashboardView {
  return {
    generatedAt: now,
    sourceRef: REP_SUPP_S9_SOURCE_REF,
    notes: [],
    metrics: {
      ontologyScale: {
        metricId: 'ontology-scale',
        label: '本体规模',
        value: 2,
        modelCount: 2,
        publishedModelCount: 1,
        archivedModelCount: 0,
        elementCount: 10,
        availableReleaseCount: 1,
        formula: 'modelCount',
        dataPath: 'D1 GovernanceOntologyReadPort',
        implementedInSlice: true,
      },
      confidenceDistribution: {
        metricId: 'confidence-distribution',
        label: '置信度分布',
        value: 4,
        buckets: [],
        totalLabeled: 4,
        unlabeledCount: 1,
        formula: 'buckets',
        dataPath: 'D2 confidenceBuckets',
        implementedInSlice: true,
        degradationReason: 'D2 置信度口径说明',
      },
      freshness: {
        metricId: 'freshness',
        label: '知识保鲜',
        value: 0.25,
        totalAssets: 4,
        labeledAssets: 4,
        freshCount: 3,
        pendingCount: 0,
        expiredCount: 1,
        unlabeledCount: 1,
        staleRatio: 0.25,
        pendingRefreshTaskCount: 0,
        formula: 'staleRatio',
        dataPath: 'D2 snapshot',
        implementedInSlice: true,
      },
      interception: {
        metricId: 'interception',
        label: '拦截统计',
        value: 0,
        refusalCount: 0,
        unauthorizedCount: 0,
        refusalImplemented: false,
        unauthorizedImplemented: true,
        formula: 'unauthorizedCount + refusalCount',
        dataPath: 'guard + D4',
        implementedInSlice: true,
        degradationReason: 'D4 拒答策略尚未在 Slice 9 落地，拒答次数按 0 降级',
      },
      pendingGaps: {
        metricId: 'pending-gaps',
        label: '待处理缺口',
        value: 0,
        pendingCorrectionMemoryCount: 0,
        staleAssetCount: 0,
        validationFailureCount: 0,
        formula: 'pending',
        dataPath: 'store + D1 + D2',
        implementedInSlice: false,
        degradationReason: 'D1 本体只读端口未装配，本体规模与校验缺口按 0 降级',
      },
      versionDrift: {
        metricId: 'version-drift',
        label: '版本漂移与受影响应用',
        value: 0,
        driftedAssetCount: 0,
        basisAssetCount: 0,
        driftRatio: 0,
        affectedAppCount: 0,
        appBindingImplemented: false,
        formula: 'driftRatio',
        dataPath: 'D2 + D4',
        implementedInSlice: false,
        degradationReason: 'D4 应用能力绑定尚未在 Slice 9 落地，受影响应用数按 0 降级',
      },
    },
  };
}

export function freshnessAsset(overrides: Partial<FreshnessAssetView> = {}): FreshnessAssetView {
  return {
    assetType: '文档',
    assetId: 'DOC-0001',
    assetName: '供应商说明.pdf',
    kbCode: 'KB-0001',
    docCode: 'DOC-0001',
    status: '新鲜',
    lastVerifiedAt: NOW,
    effectiveVerifiedAt: NOW,
    verifiedAtCaliber: 'lastVerifiedAt',
    freshnessTtlDays: 90,
    missingData: false,
    ...overrides,
  };
}

export function correctionMemory(
  overrides: Partial<CorrectionMemoryView> & Pick<CorrectionMemoryView, 'memoryId'>,
): CorrectionMemoryView {
  return {
    memoryId: overrides.memoryId,
    question: 'ACME 供应商所在城市',
    wrongAnswer: '北京',
    correction: '上海',
    memoryType: '纠错',
    memoryStatus: '生效',
    submitterId: 'gov-admin',
    submitterRole: 'ROLE-02',
    reuseCount: 0,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

export function scanResult(overrides: Partial<FreshnessScanResult> = {}): FreshnessScanResult {
  return {
    scannedAt: NOW,
    scannedCount: 3,
    freshCount: 2,
    pendingCount: 1,
    expiredCount: 0,
    unlabeledCount: 0,
    updatedAssetIds: ['DOC-0001'],
    ...overrides,
  };
}

export function refreshView(overrides: Partial<FreshnessRefreshView> = {}): FreshnessRefreshView {
  return {
    task: {
      refreshTaskId: 'RFT-0001',
      docCode: 'DOC-0001',
      kbCode: 'KB-0001',
      triggerType: '人工',
      refreshScope: '重新解析',
      taskStatus: '待执行',
      attemptCount: 0,
      assetIds: ['DOC-0001'],
    },
    affectedAssetCount: 1,
    assetIds: ['DOC-0001'],
    status: '待刷新',
    ...overrides,
  };
}

export function runTasksView(overrides: Partial<FreshnessRunTaskView> = {}): FreshnessRunTaskView {
  return { tasks: [], refreshedCount: 1, failedCount: 0, skippedCount: 2, ...overrides };
}

function paged<T>(rows: readonly T[], input: { page?: number; pageSize?: number }): PagedView<T> {
  const page = input.page ?? 1;
  const pageSize = input.pageSize ?? 20;
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = (page - 1) * pageSize;
  return { rows: rows.slice(start, start + pageSize), total, page, pageSize, totalPages };
}

export interface FakeGovernanceGatewayOptions {
  readonly actor?: ClientActorView;
  readonly now?: string;
  readonly assets?: FreshnessAssetView[];
  readonly memories?: CorrectionMemoryView[];
  readonly dashboard?: GovernanceDashboardView;
  readonly scan?: FreshnessScanResult;
  readonly refresh?: FreshnessRefreshView;
  readonly run?: FreshnessRunTaskView;
}

export interface RecordedCall {
  readonly method: string;
  readonly input: unknown;
}

export function createFakeGovernanceGateway(options: FakeGovernanceGatewayOptions = {}) {
  const actor = options.actor ?? ADMIN_ACTOR;
  const now = options.now ?? NOW;
  const state = {
    dashboard: options.dashboard ?? dashboardView(now),
    assets: [...(options.assets ?? [])],
    memories: [...(options.memories ?? [])],
    scan: options.scan ?? scanResult(),
    refresh: options.refresh ?? refreshView(),
    run: options.run ?? runTasksView(),
  };
  const calls: RecordedCall[] = [];
  const failures = new Map<string, unknown>();
  let sequence = state.memories.reduce((max, memory) => {
    const matched = /^CM-(\d+)$/.exec(memory.memoryId);
    return matched ? Math.max(max, Number(matched[1])) : max;
  }, 0);
  const record = (method: string, input: unknown): void => {
    calls.push({ method, input });
    if (failures.has(method)) {
      const error = failures.get(method);
      failures.delete(method);
      throw error;
    }
  };

  const gateway: GovernanceClientGatewayPort = {
    actor,
    async getGovernanceDashboard(input) {
      record('getGovernanceDashboard', input);
      return state.dashboard;
    },
    async listFreshnessAssets(input: FreshnessListCommand) {
      record('listFreshnessAssets', input);
      const keyword = input.keyword?.trim().toLowerCase();
      const rows = state.assets
        .filter((asset) => input.assetType === undefined || asset.assetType === input.assetType)
        .filter((asset) => input.status === undefined || asset.status === input.status)
        .filter((asset) => input.kbCode === undefined || asset.kbCode === input.kbCode)
        .filter((asset) => {
          if (keyword === undefined || keyword.length === 0) return true;
          return [asset.assetId, asset.assetName, asset.kbCode, asset.docCode ?? '']
            .join('\n')
            .toLowerCase()
            .includes(keyword);
        });
      return paged(rows, input);
    },
    async scanFreshness(input) {
      record('scanFreshness', input);
      return state.scan;
    },
    async refreshFreshness(input) {
      record('refreshFreshness', input);
      return state.refresh;
    },
    async runRefreshTasks(input) {
      record('runRefreshTasks', input);
      return state.run;
    },
    async listCorrectionMemories(input: CorrectionMemoryQueryCommand) {
      record('listCorrectionMemories', input);
      const keyword = input.keyword?.trim().toLowerCase();
      const rows = state.memories
        .filter((memory) => input.memoryType === undefined || memory.memoryType === input.memoryType)
        .filter((memory) => input.memoryStatus === undefined || memory.memoryStatus === input.memoryStatus)
        .filter((memory) => {
          if (keyword === undefined || keyword.length === 0) return true;
          return [memory.memoryId, memory.question, memory.wrongAnswer, memory.correction]
            .join('\n')
            .toLowerCase()
            .includes(keyword);
        })
        .sort((left, right) => left.memoryId.localeCompare(right.memoryId));
      return paged(rows, input);
    },
    async saveCorrectionMemory(input) {
      record('saveCorrectionMemory', input);
      const memoryStatus = input.memoryStatus ?? '生效';
      if (input.memoryId !== undefined && input.memoryId.trim().length > 0) {
        const index = state.memories.findIndex((memory) => memory.memoryId === input.memoryId);
        if (index < 0) {
          throw new DomainError(ERROR_CODES.NOT_FOUND, '纠错记忆不存在或已删除', {
            memoryId: input.memoryId,
          });
        }
        const existing = state.memories[index] as CorrectionMemoryView;
        const updated: CorrectionMemoryView = {
          ...existing,
          question: input.question.trim(),
          wrongAnswer: input.wrongAnswer.trim(),
          correction: input.correction.trim(),
          memoryType: input.memoryType,
          memoryStatus: input.memoryStatus ?? existing.memoryStatus,
          updatedAt: now,
        };
        state.memories[index] = updated;
        return updated;
      }
      sequence += 1;
      const memoryId = `CM-${String(sequence).padStart(4, '0')}`;
      const created: CorrectionMemoryView = {
        memoryId,
        question: input.question.trim(),
        wrongAnswer: input.wrongAnswer.trim(),
        correction: input.correction.trim(),
        memoryType: input.memoryType,
        memoryStatus,
        submitterId: actor.actorId,
        submitterRole: actor.roles[0] ?? '',
        reuseCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      state.memories.push(created);
      return created;
    },
    async voidCorrectionMemory(input) {
      record('voidCorrectionMemory', input);
      const index = state.memories.findIndex((memory) => memory.memoryId === input.memoryId);
      if (index < 0) {
        throw new DomainError(ERROR_CODES.NOT_FOUND, '纠错记忆不存在或已删除', {
          memoryId: input.memoryId,
        });
      }
      const existing = state.memories[index] as CorrectionMemoryView;
      if (existing.memoryStatus === '停用') {
        throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '纠错记忆已停用', {
          behaviorRef: 'GOV-03',
          memoryId: existing.memoryId,
        });
      }
      const voided: CorrectionMemoryView = {
        ...existing,
        memoryStatus: '停用',
        updatedAt: input.now ?? now,
      };
      state.memories[index] = voided;
      return voided;
    },
    async reuseCorrectionMemory(input) {
      record('reuseCorrectionMemory', input);
      const tokens = tokenizeCorrectionQuestion(input.question);
      if (tokens.length === 0) {
        return {
          question: input.question,
          action: '无命中',
          reason: '问题为空或无可分词项，未命中纠错记忆',
          sourceRef: CORRECTION_REUSE_SOURCE_REF,
        };
      }
      const hits = state.memories
        .filter((memory) => memory.memoryStatus === '生效')
        .map((memory) => {
          const overlap = scoreCorrectionOverlap(tokens, tokenizeCorrectionQuestion(memory.question));
          return { memory, score: overlap.score, matchedTokens: overlap.matchedTokens };
        })
        .filter((hit) => hit.score > 0)
        .sort((left, right) => {
          const diff = right.score - left.score;
          return diff !== 0 ? diff : left.memory.memoryId.localeCompare(right.memory.memoryId);
        });
      const top = hits[0];
      if (top === undefined) {
        return {
          question: input.question,
          action: '无命中',
          reason: '未命中生效纠错记忆，按默认策略处理',
          sourceRef: CORRECTION_REUSE_SOURCE_REF,
        };
      }
      const index = state.memories.findIndex((memory) => memory.memoryId === top.memory.memoryId);
      const existing = state.memories[index] as CorrectionMemoryView;
      const updated: CorrectionMemoryView = {
        ...existing,
        reuseCount: existing.reuseCount + 1,
        lastReusedAt: now,
        updatedAt: now,
      };
      state.memories[index] = updated;
      if (updated.memoryType === '拒答') {
        return {
          question: input.question,
          action: '触发拒答',
          hit: { ...top, memory: updated },
          answerHint: updated.correction,
          reason: `命中拒答记忆 ${updated.memoryId}（重叠分 ${top.score}），触发拒答`,
          sourceRef: CORRECTION_REUSE_SOURCE_REF,
        };
      }
      return {
        question: input.question,
        action: '采用纠错',
        hit: { ...top, memory: updated },
        answerHint: updated.correction,
        reason: `命中${updated.memoryType}记忆 ${updated.memoryId}（重叠分 ${top.score}），采用纠正结果`,
        sourceRef: CORRECTION_REUSE_SOURCE_REF,
      };
    },
    async exportGovernanceReport(input: GovernanceReportExportCommand) {
      record('exportGovernanceReport', input);
      const reportNames: Record<string, string> = {
        'REP-SUPP-S9-01': '治理观测总览',
        'REP-SUPP-S9-02': '知识保鲜清单',
        'REP-SUPP-S9-03': '纠错记忆台账',
      };
      const rowCount =
        input.reportId === 'REP-SUPP-S9-01'
          ? 6
          : input.reportId === 'REP-SUPP-S9-02'
            ? state.assets.length
            : state.memories.length;
      const view: GovernanceReportExportView = {
        reportId: input.reportId,
        reportName: reportNames[input.reportId] ?? input.reportId,
        format: input.format,
        fileName: `${input.reportId}.${input.format === 'CSV' ? 'csv' : 'xlsx'}`,
        mimeType:
          input.format === 'CSV'
            ? 'text/csv'
            : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        rowCount,
        contentBase64: '',
        byteLength: 0,
        sourceRef: REP_SUPP_S9_SOURCE_REF,
        generatedAt: input.now ?? now,
      };
      return view;
    },
  };

  return {
    gateway,
    calls,
    state,
    failOn(method: string, error: unknown) {
      failures.set(method, error);
    },
  };
}
