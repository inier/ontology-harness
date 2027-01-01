import { describe, expect, it } from 'vitest';
import {
  KNOWLEDGE_REMOTE_NAMESPACE,
  ONTOLOGY_REMOTE_NAMESPACE,
  isClientRuntimeContext,
  remoteFailureInfo,
  type AsyncOntologyClientGateway,
  type ClientContextLike,
  type ClientRemoteLike,
  type CordisContextLike,
  type OntologyClientGateway,
  type OntologyClientGatewayPort,
  type RemoteFailureLike,
} from '../src/index.js';

function clientCtx(): ClientContextLike {
  const cleanup = (): void => {};
  return {
    slots: { inject: () => cleanup, register: () => cleanup },
    locale: { register: () => cleanup, bind: () => (key: string) => key },
    layout: { selectPanel: () => {} },
    remote: {
      $mount: async () => async () => {},
      $on: () => cleanup,
    } as unknown as ClientRemoteLike,
    remoteAccess: { whenAccess: () => cleanup },
    effect: () => {},
    inject: () => Object.assign(Promise.resolve(), { dispose: async () => {} }),
  };
}

describe('Slice UI-G 契约：命名空间与 Remote 失败原文', () => {
  it('命名空间与 Host @Remote 门面口径一致', () => {
    expect(ONTOLOGY_REMOTE_NAMESPACE).toBe('ontology');
    expect(KNOWLEDGE_REMOTE_NAMESPACE).toBe('knowledgeBase');
  });

  it('失败原文保留 Host code/message/details，缺 details 时归一为空对象', () => {
    const withDetails: RemoteFailureLike = {
      code: 'ONTOLOGY.PERMISSION_DENIED',
      message: '缺少执行「保存本体模型」所需的权限',
      details: { missingPermissions: ['onto.write'] },
    };
    expect(remoteFailureInfo(withDetails)).toEqual({
      code: 'ONTOLOGY.PERMISSION_DENIED',
      message: '缺少执行「保存本体模型」所需的权限',
      details: { missingPermissions: ['onto.write'] },
    });
    expect(remoteFailureInfo({ code: 'X', message: '网关不可用' })).toEqual({
      code: 'X',
      message: '网关不可用',
      details: {},
    });
  });
});

describe('Slice UI-G 契约：Client seam 齐备判定', () => {
  it('官方 seam 齐备时判为浏览器 Client ctx', () => {
    expect(isClientRuntimeContext(clientCtx())).toBe(true);
  });

  it('Node 台账 ctx 缺 seam 时判否，不做半套界面注册', () => {
    const ledger: CordisContextLike = { provide: () => {} };
    expect(isClientRuntimeContext(ledger)).toBe(false);
  });

  it('缺任一 seam 或 effect/inject 不是函数都判否', () => {
    const keys = ['slots', 'locale', 'layout', 'remote', 'remoteAccess', 'effect', 'inject'] as const;
    for (const key of keys) {
      const partial: Record<string, unknown> = { ...clientCtx() };
      delete partial[key];
      expect(isClientRuntimeContext(partial), `缺 ${key}`).toBe(false);
    }
    expect(isClientRuntimeContext({ ...clientCtx(), effect: 'not-a-function' })).toBe(false);
    expect(isClientRuntimeContext({ ...clientCtx(), inject: 1 })).toBe(false);
  });

  it('非对象与 null 判否', () => {
    expect(isClientRuntimeContext(null)).toBe(false);
    expect(isClientRuntimeContext(undefined)).toBe(false);
    expect(isClientRuntimeContext('ctx')).toBe(false);
  });
});

describe('Slice UI-G 契约：同步与异步网关都可赋值给端口', () => {
  it('既有同步网关直接满足端口，无需改动 Host 适配器与假网关', () => {
    const sync = {
      actor: { actorId: 'u1', roles: ['ROLE-01'], permissions: ['onto.read'] },
      listModels: () => ({ rows: [], total: 0, page: 1, pageSize: 20, totalPages: 0 }),
    } as unknown as OntologyClientGateway;
    const port: OntologyClientGatewayPort = sync;
    expect(port.actor.actorId).toBe('u1');
    expect(port.listModels({})).toMatchObject({ total: 0 });
  });

  it('异步 Remote 适配器也满足同一端口，且返回形状全部 Promise 化', async () => {
    const asyncGateway = {
      actor: { actorId: 'u1', roles: ['ROLE-01'], permissions: [] },
      listModels: async () => ({ rows: [], total: 0, page: 1, pageSize: 20, totalPages: 0 }),
    } as unknown as AsyncOntologyClientGateway;
    const port: OntologyClientGatewayPort = asyncGateway;
    const view = await port.listModels({});
    expect(view).toMatchObject({ page: 1 });
    expect(port.actor.roles).toEqual(['ROLE-01']);
  });
});