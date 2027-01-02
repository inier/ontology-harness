import { describe, expect, it } from 'vitest';
import { Context } from '@deepseek-ai/cordis';
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol';
import { DomainError, ERROR_CODES, GOVERNANCE_REMOTE_NAMESPACE } from '@ontology-harness/contracts';
import { GovernanceApi } from '../src/api/governance-api.js';
import {
  GOVERNANCE_REMOTE_SERVICE_KEY,
  GovernanceRemoteController,
  type GovernanceRemoteContext,
} from '../src/api/remote.js';
import { DEFAULT_GOVERNANCE_PLUGIN_ACTOR } from '../src/plugin.js';
import type { ActorContext } from '../src/dtos/index.js';
import {
  NO_ROLE,
  ROLE_ADMIN,
  assetView,
  createRecordingFreshnessPort,
  storeWithMemories,
} from './helpers.js';

const NOW = '2027-01-02T00:00:00.000Z';

function hostContext(api?: GovernanceApi): GovernanceRemoteContext {
  const ctx = new Context();
  if (api !== undefined) ctx.provide('governanceObservability', api);
  return ctx as unknown as GovernanceRemoteContext;
}

function contextWithInvocation(
  ctx: GovernanceRemoteContext,
  invocation: { peer: { principal: { kind: string } } },
): GovernanceRemoteContext {
  return (ctx as unknown as Context).extend({ invocation }) as unknown as GovernanceRemoteContext;
}

interface RemoteDeps {
  readonly actor?: ActorContext;
  readonly freshness?: ReturnType<typeof createRecordingFreshnessPort>;
  readonly api?: GovernanceApi;
}

function setup(deps: RemoteDeps = {}) {
  const freshness = deps.freshness ?? createRecordingFreshnessPort();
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
  const api = deps.api ?? new GovernanceApi(storeWithMemories(), { freshnessPort: freshness });
  const ctx = hostContext(api);
  const controller = new GovernanceRemoteController(
    ctx,
    deps.actor === undefined ? {} : { actor: deps.actor },
  );
  return { api, ctx, controller, freshness };
}

function remoteFailureOf(action: () => unknown): RemoteError {
  try {
    action();
  } catch (error) {
    if (error instanceof RemoteError) return error;
    throw error;
  }
  throw new Error('预期抛出 RemoteError，但调用成功');
}

describe('GovernanceRemoteController 服务键与委托', () => {
  it('服务键与 namespace 常量符合契约', () => {
    expect(GOVERNANCE_REMOTE_SERVICE_KEY).toBe('governanceObservabilityRemote');
    expect(GOVERNANCE_REMOTE_NAMESPACE).toBe('governanceObservability');
  });

  it('actor() 缺省沿用 DEFAULT_GOVERNANCE_PLUGIN_ACTOR，配置主体原样透出', () => {
    const { controller } = setup();
    const view = controller.actor();
    expect(view.actorId).toBe(DEFAULT_GOVERNANCE_PLUGIN_ACTOR.actorId);
    expect(view.roles).toEqual(['ROLE-02']);
    expect(view.permissions).toEqual(
      expect.arrayContaining(['PERM-GOV-01', 'PERM-GOV-02', 'PERM-GOV-03', 'PERM-GOV-04']),
    );
    const custom = setup({ actor: ROLE_ADMIN }).controller;
    expect(custom.actor()).toMatchObject({ actorId: 'gov-admin', roles: ['ROLE-02'] });
  });

  it('11 个方法 + actor 与网关端口逐字同名', () => {
    const { controller } = setup();
    const names = [
      'actor',
      'getGovernanceDashboard',
      'listFreshnessAssets',
      'scanFreshness',
      'refreshFreshness',
      'runRefreshTasks',
      'listCorrectionMemories',
      'saveCorrectionMemory',
      'voidCorrectionMemory',
      'reuseCorrectionMemory',
      'exportGovernanceReport',
    ] as const;
    for (const name of names) {
      expect(typeof controller[name], name).toBe('function');
    }
  });

  it('全部 @Remote 方法委托且入参透传，空对象入参可用', () => {
    const { controller, freshness } = setup({ actor: ROLE_ADMIN });
    expect(controller.getGovernanceDashboard({}).generatedAt).toBe(NOW);
    expect(controller.getGovernanceDashboard({ now: '2027-04-04T00:00:00.000Z' }).generatedAt).toBe(
      '2027-04-04T00:00:00.000Z',
    );
    expect(controller.listFreshnessAssets({ status: '新鲜', page: 2, pageSize: 5 }).total).toBe(1);
    expect(freshness.calls.listAssets).toEqual([{ status: '新鲜', page: 2, pageSize: 5 }]);
    expect(controller.listFreshnessAssets({}).rows).toHaveLength(1);
    expect(controller.scanFreshness({}).scannedCount).toBe(1);
    expect(freshness.calls.scan).toEqual([{ now: NOW }]);
    expect(controller.refreshFreshness({ docCode: 'DOC-0001', triggerType: '到期' }).status).toBe('待刷新');
    expect(freshness.calls.refresh).toEqual([{ docCode: 'DOC-0001', triggerType: '到期', now: NOW }]);
    expect(controller.runRefreshTasks({}).refreshedCount).toBe(1);
    expect(controller.listCorrectionMemories({ memoryStatus: '生效' }).total).toBe(0);
    const saved = controller.saveCorrectionMemory({
      question: 'ACME 供应商所在城市',
      wrongAnswer: '北京',
      correction: '上海',
      memoryType: '纠错',
    });
    expect(saved.memoryId).toBe('CM-0001');
    expect(controller.listCorrectionMemories({}).total).toBe(1);
    expect(controller.reuseCorrectionMemory({ question: 'ACME 供应商所在城市' }).action).toBe('采用纠错');
    expect(controller.voidCorrectionMemory({ memoryId: saved.memoryId }).memoryStatus).toBe('停用');
    const exported = controller.exportGovernanceReport({
      reportId: 'REP-SUPP-S9-03',
      format: 'CSV',
      now: NOW,
    });
    expect(exported.generatedAt).toBe(NOW);
    expect(exported.byteLength).toBeGreaterThan(0);
  });

  it('先构造门面后装载服务仍可用', () => {
    const ctx = new Context();
    const late = new GovernanceRemoteController(ctx as unknown as GovernanceRemoteContext, {
      actor: ROLE_ADMIN,
    });
    ctx.provide(
      'governanceObservability',
      new GovernanceApi(storeWithMemories(), { freshnessPort: createRecordingFreshnessPort() }),
    );
    expect(late.actor().actorId).toBe('gov-admin');
  });
});

describe('GovernanceRemoteController 失败边界', () => {
  it('治理观测服务缺席时按前置条件失败并挂 DomainError cause', () => {
    const controller = new GovernanceRemoteController(hostContext());
    for (const call of [() => controller.actor(), () => controller.getGovernanceDashboard({})]) {
      const error = remoteFailureOf(call);
      expect(error.code).toBe(ERROR_CODES.PRECONDITION_FAILED);
      expect(error.message).toBe('治理观测服务尚未装载，无法执行远端调用');
      expect(error.details).toEqual({});
      expect(error.cause).toBeInstanceOf(DomainError);
    }
  });

  it('DomainError → RemoteError：权限拒绝保留 code/中文原文/details/cause', () => {
    const { controller } = setup({ actor: NO_ROLE });
    const error = remoteFailureOf(() =>
      controller.saveCorrectionMemory({
        question: 'ACME 供应商所在城市',
        wrongAnswer: '北京',
        correction: '上海',
        memoryType: '纠错',
      }),
    );
    expect(error.code).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(error.message).toContain('缺少执行「');
    expect(error.details).toEqual({
      behaviorRef: 'GOV-03',
      requiredPermissions: ['PERM-GOV-03'],
      missingPermissions: ['PERM-GOV-03'],
      roles: [],
    });
    expect(error.cause).toBeInstanceOf(DomainError);
    expect((error.cause as DomainError).code).toBe(ERROR_CODES.PERMISSION_DENIED);
  });

  it('Host 业务前置条件与校验错误原样过线', () => {
    const api = new GovernanceApi(storeWithMemories());
    const { controller } = setup({ api, actor: ROLE_ADMIN });
    const noD2 = remoteFailureOf(() => controller.listFreshnessAssets({}));
    expect(noD2.code).toBe(ERROR_CODES.PRECONDITION_FAILED);
    expect(noD2.message).toBe('D2 知识保鲜端口未装配');
    expect(noD2.details).toEqual({ behaviorRef: 'GOV-01' });
    const invalid = remoteFailureOf(() => controller.saveCorrectionMemory({} as never));
    expect(invalid.code).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
    expect(invalid.message).toBe('字段「question」必须是非空字符串');
    expect(invalid.details).toEqual({ attribute: 'question' });
  });

  it('非 DomainError 原样上抛，不包装成 RemoteError', () => {
    const freshness = createRecordingFreshnessPort();
    freshness.snapshotError = new Error('快照端口异常');
    const { controller } = setup({ freshness, actor: ROLE_ADMIN });
    let caught: unknown;
    try {
      controller.getGovernanceDashboard({});
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    expect(caught).not.toBeInstanceOf(RemoteError);
    expect((caught as Error).message).toBe('快照端口异常');
  });

  it('非 owner 远端主体拒绝执行，不沿用 ROLE-02 配置主体提权', () => {
    const ctx = hostContext(
      new GovernanceApi(storeWithMemories(), { freshnessPort: createRecordingFreshnessPort() }),
    );
    const controller = new GovernanceRemoteController(
      contextWithInvocation(ctx, { peer: { principal: { kind: 'agent' } } }),
      { actor: ROLE_ADMIN },
    );
    for (const call of [() => controller.actor(), () => controller.getGovernanceDashboard({})]) {
      const error = remoteFailureOf(call);
      expect(error.code).toBe(ERROR_CODES.PERMISSION_DENIED);
      expect(error.message).toBe('当前调用主体未映射到治理观测角色，拒绝执行治理观测操作');
      expect(error.details).toEqual({ principalKind: 'agent' });
      expect(error.cause).toBeInstanceOf(DomainError);
    }
  });

  it('owner 远端主体与无 invocation 调用沿用配置主体', () => {
    const ctx = hostContext(
      new GovernanceApi(storeWithMemories(), { freshnessPort: createRecordingFreshnessPort() }),
    );
    const controller = new GovernanceRemoteController(
      contextWithInvocation(ctx, { peer: { principal: { kind: 'owner' } } }),
      { actor: ROLE_ADMIN },
    );
    expect(controller.actor().actorId).toBe('gov-admin');
  });
});
