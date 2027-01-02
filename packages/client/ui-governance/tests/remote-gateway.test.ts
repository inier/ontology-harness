import { describe, expect, it } from 'vitest';
import {
  DomainError,
  ERROR_CODES,
  GOVERNANCE_REMOTE_NAMESPACE,
  type ClientActorView,
  type ClientRemoteLike,
  type GovernanceRemoteNamespace,
  type RemoteResultLike,
} from '@ontology-harness/contracts';
import { createGovernanceRemoteGateway } from '../src/remote/gateway.js';
import { loadGovernanceRemoteContribution } from '../src/remote/contribution.js';

/**
 * 治理观测 Remote 适配器单测：官方 Remote 调用不 reject，一律按 result.ok 分支；
 * 失败折成 DomainError 时 code / 中文 message / details 必须原样保留。
 */

const ACTOR: ClientActorView = {
  actorId: 'gov-admin',
  roles: ['ROLE-02'],
  permissions: ['PERM-GOV-01', 'PERM-GOV-02', 'PERM-GOV-03', 'PERM-GOV-04'],
};

const OPTIONAL_INPUT_METHODS = [
  'getGovernanceDashboard',
  'listFreshnessAssets',
  'scanFreshness',
  'runRefreshTasks',
  'listCorrectionMemories',
] as const;

const REQUIRED_INPUT_METHODS = [
  'refreshFreshness',
  'saveCorrectionMemory',
  'voidCorrectionMemory',
  'reuseCorrectionMemory',
  'exportGovernanceReport',
] as const;

const METHOD_NAMES = [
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

type MethodName = (typeof METHOD_NAMES)[number];

function ok<T>(value: T): RemoteResultLike<T> {
  return { ok: true, value };
}

function fail(
  code: string,
  message: string,
  details?: Readonly<Record<string, unknown>>,
): RemoteResultLike<never> {
  return { ok: false, error: { code, message, details } };
}

interface RecordedCall {
  readonly method: string;
  readonly input: unknown;
}

function fakeRemote(overrides: Partial<Record<MethodName | 'actor', unknown>> = {}): {
  remote: ClientRemoteLike;
  calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  const ns: Record<string, unknown> = {
    actor: async () => {
      calls.push({ method: 'actor', input: undefined });
      return ok(ACTOR);
    },
  };
  for (const method of METHOD_NAMES) {
    ns[method] = async (input: unknown) => {
      calls.push({ method, input });
      return ok({ echo: method });
    };
  }
  for (const [name, implementation] of Object.entries(overrides)) {
    ns[name] = implementation;
  }
  const remote: ClientRemoteLike = {
    ontology: {} as never,
    knowledgeBase: {} as never,
    governanceObservability: ns as unknown as GovernanceRemoteNamespace,
    $mount: async () => async () => {},
    $on: () => () => {},
  };
  return { remote, calls };
}

describe('createGovernanceRemoteGateway 成功分支', () => {
  it('激活即取 actor 并缓存，10 个方法逐字转发且取 ok 分支 value', async () => {
    const { remote, calls } = fakeRemote();
    const gateway = await createGovernanceRemoteGateway(remote);
    expect(gateway.actor).toEqual(ACTOR);
    expect(calls[0]).toEqual({ method: 'actor', input: undefined });

    for (const method of METHOD_NAMES) {
      const input = { marker: method };
      const value = await (gateway[method] as (arg: unknown) => Promise<unknown>)(input);
      expect(value).toEqual({ echo: method });
      expect(calls[calls.length - 1]).toEqual({ method, input });
    }
    expect(calls.filter((call) => call.method === 'actor')).toHaveLength(1);
  });

  it('进程内可选的五个查询/扫描/任务入参缺省时显式补 {}', async () => {
    const { remote, calls } = fakeRemote();
    const gateway = await createGovernanceRemoteGateway(remote);
    for (const method of OPTIONAL_INPUT_METHODS) {
      await (gateway[method] as (arg?: unknown) => Promise<unknown>)();
    }
    const optionalCalls = calls.filter((call) => call.method !== 'actor');
    expect(optionalCalls.map((call) => call.method)).toEqual([...OPTIONAL_INPUT_METHODS]);
    for (const call of optionalCalls) {
      expect(call.input).toEqual({});
    }
  });

  it('五个必填入参方法原样透传入参不补默认对象', async () => {
    const { remote, calls } = fakeRemote();
    const gateway = await createGovernanceRemoteGateway(remote);
    for (const method of REQUIRED_INPUT_METHODS) {
      const input = { marker: method };
      await (gateway[method] as (arg: unknown) => Promise<unknown>)(input);
    }
    const requiredCalls = calls.filter((call) => call.method !== 'actor');
    expect(requiredCalls.map((call) => call.method)).toEqual([...REQUIRED_INPUT_METHODS]);
    for (const call of requiredCalls) {
      expect(call.input).toEqual({ marker: call.method });
    }
  });

  it('输入包含 now / 完整命令字段时逐字透传，不被裁剪或重写', async () => {
    const { remote, calls } = fakeRemote();
    const gateway = await createGovernanceRemoteGateway(remote);
    const exportInput = {
      reportId: 'REP-SUPP-S9-03',
      format: 'CSV',
      now: '2027-01-02T00:00:00.000Z',
    } as const;
    await gateway.exportGovernanceReport(exportInput);
    expect(calls[calls.length - 1]).toEqual({
      method: 'exportGovernanceReport',
      input: exportInput,
    });
  });
});

describe('createGovernanceRemoteGateway 失败分支', () => {
  it('Host DomainError 的 code / 中文 message / details 原样保留', async () => {
    const { remote } = fakeRemote({
      refreshFreshness: async () =>
        fail(ERROR_CODES.PRECONDITION_FAILED, 'D2 知识保鲜端口未装配', { behaviorRef: 'GOV-02' }),
    });
    const gateway = await createGovernanceRemoteGateway(remote);
    const error = await gateway
      .refreshFreshness({ assetId: 'DOC-0001' })
      .then(() => undefined)
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).code).toBe(ERROR_CODES.PRECONDITION_FAILED);
    expect((error as DomainError).message).toBe('D2 知识保鲜端口未装配');
    expect((error as DomainError).details).toEqual({ behaviorRef: 'GOV-02' });
  });

  it('失败未带 details 时折成空对象，message 仍是 Host 中文原文', async () => {
    const { remote } = fakeRemote({
      reuseCorrectionMemory: async () =>
        fail(ERROR_CODES.INVALID_QUERY_PARAM, '问题不能为空'),
    });
    const gateway = await createGovernanceRemoteGateway(remote);
    await expect(gateway.reuseCorrectionMemory({ question: '' })).rejects.toMatchObject({
      code: ERROR_CODES.INVALID_QUERY_PARAM,
      message: '问题不能为空',
      details: {},
    });
  });

  it('权限守卫失败同样保留 code 与中文文案', async () => {
    const { remote } = fakeRemote({
      saveCorrectionMemory: async () =>
        fail(ERROR_CODES.PERMISSION_DENIED, '缺少执行「纠错记忆维护与复用」所需的权限'),
    });
    const gateway = await createGovernanceRemoteGateway(remote);
    await expect(
      gateway.saveCorrectionMemory({
        question: 'Q',
        wrongAnswer: 'W',
        correction: 'C',
        memoryType: '纠错',
      }),
    ).rejects.toMatchObject({
      code: ERROR_CODES.PERMISSION_DENIED,
      message: '缺少执行「纠错记忆维护与复用」所需的权限',
    });
  });

  it('actor() 失败时激活失败，不产出半套网关', async () => {
    const { remote } = fakeRemote({
      actor: async () =>
        fail(ERROR_CODES.PERMISSION_DENIED, '当前调用主体未映射到治理观测角色，拒绝执行治理观测操作'),
    });
    await expect(createGovernanceRemoteGateway(remote)).rejects.toMatchObject({
      code: ERROR_CODES.PERMISSION_DENIED,
      message: '当前调用主体未映射到治理观测角色，拒绝执行治理观测操作',
    });
  });

  it('命名空间缺失时报 PRECONDITION_FAILED 并带命名空间明细', async () => {
    const remote: ClientRemoteLike = {
      ontology: {} as never,
      knowledgeBase: {} as never,
      $mount: async () => async () => {},
      $on: () => () => {},
    };
    expect(remote.governanceObservability).toBeUndefined();
    await expect(createGovernanceRemoteGateway(remote)).rejects.toMatchObject({
      code: ERROR_CODES.PRECONDITION_FAILED,
      message: `治理观测 Remote 命名空间尚未就绪：remote:${GOVERNANCE_REMOTE_NAMESPACE}`,
      details: { namespace: GOVERNANCE_REMOTE_NAMESPACE },
    });
  });
});

describe('loadGovernanceRemoteContribution', () => {
  it('取 loader 的 default 导出作为贡献对象', async () => {
    const contribution = await loadGovernanceRemoteContribution(async () => ({
      default: { mockedContribution: true },
    }));
    expect(contribution).toEqual({ mockedContribution: true });
  });
});
