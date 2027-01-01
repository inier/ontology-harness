import { describe, expect, it } from 'vitest';
import {
  DomainError,
  ERROR_CODES,
  type ClientActorView,
  type ClientRemoteLike,
  type KnowledgeRemoteNamespace,
  type RemoteResultLike,
} from '@ontology-harness/contracts';
import { createKnowledgeRemoteGateway } from '../src/remote/gateway.js';

/**
 * Remote 适配器单测：官方 Remote 调用不 reject，一律按 result.ok 分支；
 * 失败折成 DomainError 时 code / 中文 message / details 必须原样保留。
 */

const ACTOR: ClientActorView = {
  actorId: 'dsh-host',
  roles: ['ROLE-02', 'ROLE-AUTO-02'],
  permissions: ['PERM-FUNC-06', 'PERM-FUNC-07'],
};

const METHOD_NAMES = [
  'listKnowledgeBases',
  'getKnowledgeBase',
  'saveKnowledgeBase',
  'toggleKnowledgeBase',
  'voidKnowledgeBase',
  'listDataSources',
  'saveDataSource',
  'toggleDataSource',
  'syncDataSource',
  'listDocuments',
  'getDocumentDetail',
  'uploadDocument',
  'triggerParse',
  'runParseTask',
  'voidKnowledgeDocument',
  'runVoidTask',
  'runExtractionTask',
  'pushDocument',
  'queryDocuments',
  'exportDocuments',
  'queryOntologyGraph',
  'exportOntologyGraph',
  'searchKnowledge',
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
    knowledgeBase: ns as unknown as KnowledgeRemoteNamespace,
    $mount: async () => async () => {},
    $on: () => () => {},
  };
  return { remote, calls };
}

describe('createKnowledgeRemoteGateway 成功分支', () => {
  it('激活即取 actor 并缓存，23 个方法逐字转发且取 ok 分支 value', async () => {
    const { remote, calls } = fakeRemote();
    const gateway = await createKnowledgeRemoteGateway(remote);
    expect(gateway.actor).toEqual(ACTOR);
    expect(calls[0]).toEqual({ method: 'actor', input: undefined });

    for (const method of METHOD_NAMES) {
      const input = { marker: method };
      const value = await gateway[method](input as never);
      expect(value).toEqual({ echo: method });
      expect(calls[calls.length - 1]).toEqual({ method, input });
    }
    // actor 只在激活期取一次，方法调用不再重复取主体
    expect(calls.filter((call) => call.method === 'actor')).toHaveLength(1);
  });

  it('进程内可选的五个列表/查询入参缺省时显式补 {}（严格 Remote 必填简参）', async () => {
    const { remote, calls } = fakeRemote();
    const gateway = await createKnowledgeRemoteGateway(remote);
    await gateway.listKnowledgeBases();
    await gateway.listDataSources();
    await gateway.listDocuments();
    await gateway.queryDocuments();
    await gateway.queryOntologyGraph();
    const optionalCalls = calls.filter((call) => call.method !== 'actor');
    expect(optionalCalls).toHaveLength(5);
    for (const call of optionalCalls) {
      expect(call.input).toEqual({});
    }
  });
});

describe('createKnowledgeRemoteGateway 失败分支', () => {
  it('Host DomainError 的 code / 中文 message / details 原样保留', async () => {
    const { remote } = fakeRemote({
      saveKnowledgeBase: async () =>
        fail(ERROR_CODES.DUPLICATE_CODE, '知识库名称已存在', { kbName: '供应商知识库' }),
    });
    const gateway = await createKnowledgeRemoteGateway(remote);
    const error = await gateway
      .saveKnowledgeBase({ kbName: '供应商知识库', ontologyEnabled: '启用' })
      .then(() => undefined)
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).code).toBe(ERROR_CODES.DUPLICATE_CODE);
    expect((error as DomainError).message).toBe('知识库名称已存在');
    expect((error as DomainError).details).toEqual({ kbName: '供应商知识库' });
  });

  it('失败未带 details 时折成空对象，message 仍是 Host 中文原文', async () => {
    const { remote } = fakeRemote({
      syncDataSource: async () => fail(ERROR_CODES.CREDENTIAL_INVALID, '数据源凭据校验失败'),
    });
    const gateway = await createKnowledgeRemoteGateway(remote);
    await expect(gateway.syncDataSource({ dataSourceCode: 'DS-1' })).rejects.toMatchObject({
      code: ERROR_CODES.CREDENTIAL_INVALID,
      message: '数据源凭据校验失败',
      details: {},
    });
  });

  it('权限守卫失败同样保留 code 与中文文案', async () => {
    const { remote } = fakeRemote({
      listKnowledgeBases: async () =>
        fail(ERROR_CODES.PERMISSION_DENIED, '缺少执行「新建/维护知识库」所需的权限'),
    });
    const gateway = await createKnowledgeRemoteGateway(remote);
    await expect(gateway.listKnowledgeBases()).rejects.toMatchObject({
      code: ERROR_CODES.PERMISSION_DENIED,
      message: '缺少执行「新建/维护知识库」所需的权限',
    });
  });

  it('actor() 失败时激活失败，不产出半套网关', async () => {
    const { remote } = fakeRemote({
      actor: async () => fail(ERROR_CODES.PERMISSION_DENIED, '当前调用主体未映射到知识库角色，拒绝执行知识库操作'),
    });
    await expect(createKnowledgeRemoteGateway(remote)).rejects.toMatchObject({
      code: ERROR_CODES.PERMISSION_DENIED,
      message: '当前调用主体未映射到知识库角色，拒绝执行知识库操作',
    });
  });
});