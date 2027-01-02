import { describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  findAnyBehavior,
  type GovernanceOntologyReadPort,
  type GovernanceOntologySnapshot,
} from '@ontology-harness/contracts';
import { GovernanceApi } from '../src/api/governance-api.js';
import { MemoryGovernanceStore } from '../src/repository/repository.js';
import type { GovernanceStore } from '../src/repository/repository.js';
import {
  NO_ROLE,
  ROLE_ADMIN,
  ROLE_MEMORY,
  ROLE_OPERATOR,
  ROLE_READER,
  assetView,
  codeOf,
  createRecordingFreshnessPort,
  detailsOf,
  emptySnapshot,
  messageOf,
  storeWithMemories,
} from './helpers.js';

const NOW = '2027-01-02T00:00:00.000Z';
const SAVE_INPUT = {
  question: 'ACME 供应商所在城市',
  wrongAnswer: '北京',
  correction: '上海',
  memoryType: '纠错' as const,
};

function ontologyStub(): GovernanceOntologyReadPort {
  const snapshot: GovernanceOntologySnapshot = {
    modelCount: 1,
    publishedModelCount: 1,
    archivedModelCount: 0,
    elementCount: 5,
    availableReleaseCount: 1,
    validationFailureCount: 0,
    models: [
      {
        modelCode: 'M1',
        modelName: '供应链本体',
        currentStatus: '已发布',
        elementCount: 5,
        availableReleaseCount: 1,
        currentReleaseCode: 'R1',
        currentSchemaDigest: 'DIGEST-1',
      },
    ],
  };
  return { snapshot: () => snapshot };
}

class CountingStore extends MemoryGovernanceStore {
  transactionCalls = 0;
  override transaction<R>(work: (uow: GovernanceStore) => R): R {
    this.transactionCalls += 1;
    return super.transaction(work);
  }
}

describe('GovernanceApi 未装配保鲜端口的前置条件', () => {
  it('查询/扫描/刷新/执行均报 PRECONDITION_FAILED 并带 behaviorRef', () => {
    const api = new GovernanceApi(storeWithMemories());
    expect(codeOf(() => api.listFreshnessAssets(ROLE_ADMIN))).toBe(ERROR_CODES.PRECONDITION_FAILED);
    expect(messageOf(() => api.listFreshnessAssets(ROLE_ADMIN))).toBe('D2 知识保鲜端口未装配');
    expect(detailsOf(() => api.listFreshnessAssets(ROLE_ADMIN))).toEqual({ behaviorRef: 'GOV-01' });
    expect(codeOf(() => api.scanFreshness(ROLE_ADMIN))).toBe(ERROR_CODES.PRECONDITION_FAILED);
    expect(detailsOf(() => api.scanFreshness(ROLE_ADMIN))).toEqual({ behaviorRef: 'GOV-02' });
    expect(codeOf(() => api.refreshFreshness(ROLE_ADMIN, { docCode: 'DOC-1' }))).toBe(
      ERROR_CODES.PRECONDITION_FAILED,
    );
    expect(codeOf(() => api.runRefreshTasks(ROLE_ADMIN))).toBe(ERROR_CODES.PRECONDITION_FAILED);
    expect(detailsOf(() => api.runRefreshTasks(ROLE_ADMIN))).toEqual({ behaviorRef: 'GOV-02' });
    expect(api.unauthorizedCount()).toBe(0);
  });

  it('D2 缺省时治理总览仍可查询，按降级口径返回', () => {
    const api = new GovernanceApi(storeWithMemories());
    const dashboard = api.getGovernanceDashboard(ROLE_ADMIN, { now: NOW });
    expect(dashboard.generatedAt).toBe(NOW);
    expect(dashboard.metrics.freshness.implementedInSlice).toBe(false);
    expect(dashboard.metrics.freshness.value).toBe(0);
  });
});

describe('GovernanceApi 权限守卫与拦截计数', () => {
  it('ROLE-02 拥有 GOV-01..04 全部权限', () => {
    const store = storeWithMemories();
    const api = new GovernanceApi(store, { freshnessPort: createRecordingFreshnessPort() });
    expect(api.getGovernanceDashboard(ROLE_ADMIN, { now: NOW }).sourceRef).toBe('工单 10012 Slice 9 后续增强');
    expect(api.listFreshnessAssets(ROLE_ADMIN).total).toBe(0);
    expect(api.listCorrectionMemories(ROLE_ADMIN).total).toBe(0);
    expect(api.saveCorrectionMemory(ROLE_ADMIN, SAVE_INPUT).memoryId).toBe('CM-0001');
    const exported = api.exportGovernanceReport(ROLE_ADMIN, { reportId: 'REP-SUPP-S9-03', format: 'CSV', now: NOW });
    expect(exported.rowCount).toBe(1);
  });

  it('ROLE-03 仅可 GOV-01/GOV-04，ROLE-01 缺 GOV-03，ROLE-04 缺 GOV-02', () => {
    const api = new GovernanceApi(storeWithMemories(), { freshnessPort: createRecordingFreshnessPort() });
    expect(api.getGovernanceDashboard(ROLE_READER, { now: NOW }).generatedAt).toBe(NOW);
    expect(codeOf(() => api.scanFreshness(ROLE_READER))).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(codeOf(() => api.saveCorrectionMemory(ROLE_READER, SAVE_INPUT))).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(api.exportGovernanceReport(ROLE_READER, { reportId: 'REP-SUPP-S9-01', format: 'CSV' }).reportId).toBe(
      'REP-SUPP-S9-01',
    );
    expect(api.scanFreshness(ROLE_OPERATOR, { now: NOW }).scannedAt).toBe(NOW);
    expect(codeOf(() => api.saveCorrectionMemory(ROLE_OPERATOR, SAVE_INPUT))).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(codeOf(() => api.voidCorrectionMemory(ROLE_OPERATOR, { memoryId: 'CM-0001' }))).toBe(
      ERROR_CODES.PERMISSION_DENIED,
    );
    expect(codeOf(() => api.reuseCorrectionMemory(ROLE_OPERATOR, { question: 'ACME' }))).toBe(
      ERROR_CODES.PERMISSION_DENIED,
    );
    expect(api.saveCorrectionMemory(ROLE_MEMORY, SAVE_INPUT).memoryId).toBe('CM-0001');
    expect(codeOf(() => api.scanFreshness(ROLE_MEMORY))).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(codeOf(() => api.refreshFreshness(ROLE_MEMORY, { docCode: 'DOC-1' }))).toBe(
      ERROR_CODES.PERMISSION_DENIED,
    );
  });

  it('无角色主体所有治理入口被拒，拒绝次数累加并进入拦截指标；显式权限位可放行', () => {
    const api = new GovernanceApi(storeWithMemories(), { freshnessPort: createRecordingFreshnessPort() });
    expect(codeOf(() => api.getGovernanceDashboard(NO_ROLE))).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(codeOf(() => api.listFreshnessAssets(NO_ROLE))).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(codeOf(() => api.scanFreshness(NO_ROLE))).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(codeOf(() => api.refreshFreshness(NO_ROLE, { docCode: 'DOC-1' }))).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(codeOf(() => api.runRefreshTasks(NO_ROLE))).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(codeOf(() => api.listCorrectionMemories(NO_ROLE))).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(codeOf(() => api.saveCorrectionMemory(NO_ROLE, SAVE_INPUT))).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(codeOf(() => api.voidCorrectionMemory(NO_ROLE, { memoryId: 'CM-0001' }))).toBe(
      ERROR_CODES.PERMISSION_DENIED,
    );
    expect(codeOf(() => api.reuseCorrectionMemory(NO_ROLE, { question: 'ACME' }))).toBe(
      ERROR_CODES.PERMISSION_DENIED,
    );
    expect(codeOf(() => api.exportGovernanceReport(NO_ROLE, { reportId: 'REP-SUPP-S9-01', format: 'CSV' }))).toBe(
      ERROR_CODES.PERMISSION_DENIED,
    );
    expect(api.unauthorizedCount()).toBe(10);
    const behavior = findAnyBehavior('GOV-01');
    const expectedMessage = `缺少执行「${behavior?.name}」所需的权限`;
    let denial: unknown;
    try {
      api.getGovernanceDashboard(NO_ROLE);
    } catch (error) {
      denial = error;
    }
    expect(denial).toBeInstanceOf(Error);
    expect((denial as Error).message).toBe(expectedMessage);
    expect((denial as { details?: unknown }).details).toEqual({
      behaviorRef: 'GOV-01',
      requiredPermissions: ['PERM-GOV-01'],
      missingPermissions: ['PERM-GOV-01'],
      roles: [],
    });
    expect(api.unauthorizedCount()).toBe(11);
    const adminDashboard = api.getGovernanceDashboard(ROLE_ADMIN, { now: NOW });
    expect(adminDashboard.metrics.interception.unauthorizedCount).toBe(11);
    expect(adminDashboard.metrics.interception.value).toBe(11);

    const explicit = { actorId: 'explicit', roles: [], permissions: ['PERM-GOV-03'], now: NOW };
    expect(api.saveCorrectionMemory(explicit, SAVE_INPUT).submitterId).toBe('explicit');
  });
});

describe('GovernanceApi 端口委托与时间口径', () => {
  function setup() {
    const store = storeWithMemories();
    const freshness = createRecordingFreshnessPort(
      emptySnapshot({ staleRatio: 0.5, staleAssetCount: 1, labeledAssets: 2 }),
    );
    freshness.refreshValue = {
      task: {
        refreshTaskId: 'RFT-0001',
        docCode: 'DOC-1',
        kbCode: 'KB-1',
        triggerType: '人工',
        refreshScope: '重新解析',
        taskStatus: '待执行',
        attemptCount: 0,
        assetIds: ['DOC-1'],
      },
      affectedAssetCount: 1,
      assetIds: ['DOC-1'],
      status: '待刷新',
    };
    freshness.runValue = { tasks: [], refreshedCount: 1, failedCount: 0, skippedCount: 0 };
    freshness.scanValue = {
      scannedAt: NOW,
      scannedCount: 3,
      freshCount: 2,
      pendingCount: 0,
      expiredCount: 1,
      unlabeledCount: 0,
      updatedAssetIds: ['DOC-1'],
    };
    freshness.pageResponder = (input) => ({
      rows: [assetView()],
      total: 1,
      page: input.page ?? 1,
      pageSize: input.pageSize ?? 20,
      totalPages: 1,
    });
    const api = new GovernanceApi(store, {
      ontologyPort: ontologyStub(),
      freshnessPort: freshness,
      appBindingPort: {
        available: () => true,
        listBindings: () => [{ appCode: 'APP-1', modelCode: 'M1', ontologyReleaseId: 'R0' }],
        unavailableReason: () => '',
      },
      refusalPort: { available: () => true, refusalCount: () => 2, unavailableReason: () => '' },
    });
    return { api, freshness, store };
  }

  it('扫描/刷新/排空使用 input.now 覆盖主体时间，并透传过滤参数', () => {
    const { api, freshness } = setup();
    const actor = { actorId: 'a', roles: ['ROLE-02'], now: '2027-01-01T00:00:00.000Z' };
    const list = api.listFreshnessAssets(actor, { assetType: '文档', status: '新鲜', page: 2, pageSize: 5 });
    expect(list.rows).toHaveLength(1);
    expect(freshness.calls.listAssets).toEqual([
      { assetType: '文档', status: '新鲜', page: 2, pageSize: 5 },
    ]);
    expect(api.scanFreshness(actor, { now: NOW }).expiredCount).toBe(1);
    expect(freshness.calls.scan).toEqual([{ now: NOW }]);
    const refreshed = api.refreshFreshness(actor, { docCode: 'DOC-1', triggerType: '到期', now: NOW });
    expect(refreshed.status).toBe('待刷新');
    expect(freshness.calls.refresh).toEqual([{ docCode: 'DOC-1', triggerType: '到期', now: NOW }]);
    const ran = api.runRefreshTasks(actor, { refreshTaskId: 'RFT-0001', now: NOW });
    expect(ran.refreshedCount).toBe(1);
    expect(freshness.calls.runRefreshTasks).toEqual([{ refreshTaskId: 'RFT-0001', now: NOW }]);
    const scannedDefault = api.scanFreshness(actor);
    expect(freshness.calls.scan[1]).toEqual({ now: actor.now });
    expect(scannedDefault.scannedAt).toBe(NOW);
  });

  it('总览指标读取真实端口、appBinding 与 refusal，并带 input.now', () => {
    const { api, freshness } = setup();
    const dashboard = api.getGovernanceDashboard(ROLE_ADMIN, { now: NOW });
    expect(dashboard.generatedAt).toBe(NOW);
    expect(freshness.calls.snapshot).toEqual([
      { now: NOW, currentBasisByModel: { M1: { releaseCode: 'R1', schemaDigest: 'DIGEST-1' } } },
    ]);
    expect(dashboard.metrics.ontologyScale.value).toBe(1);
    expect(dashboard.metrics.freshness.value).toBe(0.5);
    expect(dashboard.metrics.interception.value).toBe(2);
    expect(dashboard.metrics.versionDrift.affectedAppCount).toBe(1);
    expect(dashboard.metrics.pendingGaps.implementedInSlice).toBe(true);
  });

  it('纠错记忆写入/停用/复用走事务并使用 input.now 覆盖', () => {
    const store = new CountingStore();
    const freshness = createRecordingFreshnessPort();
    const api = new GovernanceApi(store, { freshnessPort: freshness });
    const saved = api.saveCorrectionMemory(ROLE_ADMIN, SAVE_INPUT);
    expect(store.transactionCalls).toBe(1);
    expect(saved.createdAt).toBe(ROLE_ADMIN.now);
    const decision = api.reuseCorrectionMemory(ROLE_ADMIN, { question: SAVE_INPUT.question });
    expect(decision.action).toBe('采用纠错');
    expect(store.transactionCalls).toBe(2);
    expect(api.listCorrectionMemories(ROLE_ADMIN).rows[0]?.reuseCount).toBe(1);
    expect(api.listCorrectionMemories(ROLE_ADMIN).rows[0]?.lastReusedAt).toBe(ROLE_ADMIN.now);
    const voided = api.voidCorrectionMemory(ROLE_ADMIN, { memoryId: saved.memoryId, now: NOW });
    expect(store.transactionCalls).toBe(3);
    expect(voided.memoryStatus).toBe('停用');
    expect(voided.updatedAt).toBe(NOW);
    expect(codeOf(() => api.voidCorrectionMemory(ROLE_ADMIN, { memoryId: 'CM-404' }))).toBe(ERROR_CODES.NOT_FOUND);
    expect(store.transactionCalls).toBe(4);
    expect(api.listCorrectionMemories(ROLE_ADMIN).rows[0]?.memoryStatus).toBe('停用');
  });

  it('correctionReusePort 与 API 查询/复用共用同一台账与计数', () => {
    const api = new GovernanceApi(storeWithMemories());
    const port = api.correctionReusePort();
    api.saveCorrectionMemory(ROLE_ADMIN, SAVE_INPUT);
    const hits = port.retrieve(SAVE_INPUT.question);
    expect(hits).toHaveLength(1);
    expect(hits[0]?.memory.memoryId).toBe('CM-0001');
    const decision = port.evaluateReuse(SAVE_INPUT.question);
    expect(decision.action).toBe('采用纠错');
    expect(api.listCorrectionMemories(ROLE_ADMIN).rows[0]?.reuseCount).toBe(0);
    const reused = api.reuseCorrectionMemory(ROLE_ADMIN, { question: SAVE_INPUT.question });
    expect(reused.action).toBe('采用纠错');
    expect(api.listCorrectionMemories(ROLE_ADMIN).rows[0]?.reuseCount).toBe(1);
  });

  it('报表导出透传 input.now 且使用 GOV-04 权限', () => {
    const { api } = setup();
    api.saveCorrectionMemory(ROLE_ADMIN, SAVE_INPUT);
    const exported = api.exportGovernanceReport(ROLE_ADMIN, {
      reportId: 'REP-SUPP-S9-03',
      format: 'CSV',
      now: NOW,
    });
    expect(exported.generatedAt).toBe(NOW);
    expect(exported.rowCount).toBe(1);
  });
});
