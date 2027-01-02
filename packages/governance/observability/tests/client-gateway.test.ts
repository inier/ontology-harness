import { describe, expect, it } from 'vitest';
import { DomainError, ERROR_CODES } from '@ontology-harness/contracts';
import { createGovernanceClientGateway } from '../src/api/client-gateway.js';
import { GovernanceApi } from '../src/api/governance-api.js';
import {
  NO_ROLE,
  ROLE_ADMIN,
  assetView,
  codeOf,
  createRecordingFreshnessPort,
  messageOf,
  storeWithMemories,
} from './helpers.js';

const NOW = '2027-01-02T00:00:00.000Z';

function gatewayOf(actor = ROLE_ADMIN) {
  const store = storeWithMemories();
  const freshness = createRecordingFreshnessPort();
  freshness.pageResponder = (input) => ({
    rows: [assetView()],
    total: 1,
    page: input.page ?? 1,
    pageSize: input.pageSize ?? 20,
    totalPages: 1,
  });
  freshness.scanValue = {
    scannedAt: NOW,
    scannedCount: 1,
    freshCount: 1,
    pendingCount: 0,
    expiredCount: 0,
    unlabeledCount: 0,
    updatedAssetIds: [],
  };
  freshness.refreshValue = {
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
  };
  freshness.runValue = { tasks: [], refreshedCount: 1, failedCount: 0, skippedCount: 0 };
  const api = new GovernanceApi(store, { freshnessPort: freshness });
  return { gateway: createGovernanceClientGateway(api, actor), freshness, api };
}

describe('createGovernanceClientGateway', () => {
  it('actor 视图透出主体、角色与增补台账权限', () => {
    const { gateway } = gatewayOf();
    expect(gateway.actor.actorId).toBe('gov-admin');
    expect(gateway.actor.roles).toEqual(['ROLE-02']);
    expect(gateway.actor.permissions).toEqual(
      expect.arrayContaining(['PERM-GOV-01', 'PERM-GOV-02', 'PERM-GOV-03', 'PERM-GOV-04']),
    );
    const guest = createGovernanceClientGateway(new GovernanceApi(storeWithMemories()), NO_ROLE);
    expect(guest.actor.permissions).toEqual([]);
  });

  it('10 个方法逐字委托 GovernanceApi 并支持缺省空入参', () => {
    const { gateway, freshness } = gatewayOf();
    expect(gateway.getGovernanceDashboard({}).generatedAt).toBe(NOW);
    expect(gateway.getGovernanceDashboard({ now: '2027-03-03T00:00:00.000Z' }).generatedAt).toBe(
      '2027-03-03T00:00:00.000Z',
    );
    expect(gateway.listFreshnessAssets({ page: 2, pageSize: 5 }).total).toBe(1);
    expect(gateway.listFreshnessAssets({}).rows).toHaveLength(1);
    expect(freshness.calls.listAssets[0]).toEqual({ page: 2, pageSize: 5 });
    expect(gateway.scanFreshness({}).scannedCount).toBe(1);
    expect(gateway.refreshFreshness({ docCode: 'DOC-0001', triggerType: '人工' }).status).toBe('待刷新');
    expect(freshness.calls.refresh[0]).toEqual({ docCode: 'DOC-0001', triggerType: '人工', now: NOW });
    expect(gateway.runRefreshTasks({}).refreshedCount).toBe(1);
    expect(gateway.listCorrectionMemories({}).total).toBe(0);
    const saved = gateway.saveCorrectionMemory({
      question: 'ACME 供应商所在城市',
      wrongAnswer: '北京',
      correction: '上海',
      memoryType: '纠错',
    });
    expect(saved.memoryId).toBe('CM-0001');
    expect(gateway.listCorrectionMemories({ keyword: 'acme' }).total).toBe(1);
    expect(gateway.reuseCorrectionMemory({ question: 'ACME 供应商所在城市' }).action).toBe('采用纠错');
    const voided = gateway.voidCorrectionMemory({ memoryId: saved.memoryId });
    expect(voided.memoryStatus).toBe('停用');
    const exported = gateway.exportGovernanceReport({
      reportId: 'REP-SUPP-S9-03',
      format: 'CSV',
      now: NOW,
    });
    expect(exported.reportId).toBe('REP-SUPP-S9-03');
    expect(exported.generatedAt).toBe(NOW);
  });

  it('DomainError 原样透传，权限拒绝原文与 details 不被包装', () => {
    const api = new GovernanceApi(storeWithMemories());
    const gateway = createGovernanceClientGateway(api, NO_ROLE);
    expect(codeOf(() => gateway.getGovernanceDashboard({}))).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(messageOf(() => gateway.listFreshnessAssets({}))).toContain('缺少执行「');
    expect(codeOf(() => gateway.listFreshnessAssets({}))).toBe(ERROR_CODES.PERMISSION_DENIED);
    let caught: unknown;
    try {
      gateway.scanFreshness({});
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(DomainError);
    expect((caught as DomainError).details).toEqual({
      behaviorRef: 'GOV-02',
      requiredPermissions: ['PERM-GOV-02'],
      missingPermissions: ['PERM-GOV-02'],
      roles: [],
    });
  });
});
