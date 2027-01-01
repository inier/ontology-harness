import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ERROR_CODES,
  isDomainError,
  permissionsOfRoles,
  type CordisContextLike,
} from '@ontology-harness/contracts';
import { OntologyRemoteController } from '../src/api/remote.js';
import { OntologyApi } from '../src/api/ontology-api.js';
import { DEFAULT_PLUGIN_ACTOR } from '../src/plugin.js';
import { createMemoryStore } from '../src/repository/repository.js';
import { ACTOR, VALID_ELEMENTS, createDraft, createValidated } from './helpers.js';

/**
 * 官方 typert-protocol 以 vi.mock 替身驱动：记录 @Remote 注册名、
 * 保存 super(ctx,key,options) 绑定、提供与上游同构的 RemoteError。
 * 真实依赖可解析性与生成物由自测步核验（本步不安装、不生成）。
 */
vi.mock('@deepseek-ai/dsh-typert-protocol', () => {
  const remoteMethods: { name: string; method: string }[] = [];
  class TypertRemoteService {
    readonly ctx: unknown;
    readonly key: string;
    readonly options: { namespace?: string };
    constructor(ctx: unknown, key: string, options: { namespace?: string } = {}) {
      this.ctx = ctx;
      this.key = key;
      this.options = options;
    }
  }
  class RemoteError extends Error {
    readonly code: string;
    readonly details: Readonly<Record<string, unknown>>;
    constructor(
      code: string,
      message: string,
      details: Readonly<Record<string, unknown>> = {},
      options: { cause?: unknown } = {},
    ) {
      super(message, options);
      this.name = 'RemoteError';
      this.code = code;
      this.details = details;
    }
  }
  function Remote(name: string) {
    // 上游是标准（TC39）方法装饰器：入参为 (方法本体, ClassMethodDecoratorContext)，
    // 方法名取 context.name，不是 legacy 的 propertyKey 字符串。
    return (_method: unknown, context: { name: string | symbol }): void => {
      remoteMethods.push({ name, method: String(context.name) });
    };
  }
  // 与上游 principal.ts 同语义：owner 与进程内调用返回 undefined，其余返回该 principal
  function principalOf(invocation: { peer?: { principal?: { kind: string } } } | undefined) {
    const principal = invocation?.peer?.principal;
    return principal?.kind === 'owner' ? undefined : principal;
  }
  return { TypertRemoteService, RemoteError, Remote, remoteMethods, principalOf };
});

interface ProtocolMock {
  remoteMethods: { name: string; method: string }[];
  RemoteError: new (code: string, message: string, details?: Readonly<Record<string, unknown>>, options?: { cause?: unknown }) => Error & { code: string; details: Readonly<Record<string, unknown>> };
}

async function protocol(): Promise<ProtocolMock> {
  return (await import('@deepseek-ai/dsh-typert-protocol')) as unknown as ProtocolMock;
}

const GATEWAY_METHODS = [
  'listModels',
  'getModelDetail',
  'listReleases',
  'createModel',
  'updateModel',
  'saveElements',
  'validateModel',
  'publishModel',
  'archiveModel',
  'transitionRelease',
  'deleteDraft',
  'importYaml',
  'exportYaml',
  'queryAssetList',
  'exportAssetList',
] as const;

const MINIMAL_YAML = [
  'model:',
  '  modelName: "门面导入本体"',
  '  businessDomain: "供应链"',
  'elementDefinitions:',
  '  - elementType: "对象类型"',
  '    elementKey: "Supplier"',
  '    elementName: "供应商"',
  '    definitionContent: "供应商对象类型"',
].join('\n');

let api: OntologyApi;
let controller: OntologyRemoteController;
let ctx: CordisContextLike;

beforeEach(() => {
  api = new OntologyApi(createMemoryStore());
  ctx = { provide: () => {} };
  controller = new OntologyRemoteController(ctx, { api, actor: ACTOR });
});

describe('@Remote 注册面（方法名与网关端口逐字一致）', () => {
  it('actor + 15 个网关方法全部以端口名注册，且类方法同名存在', async () => {
    const { remoteMethods } = await protocol();
    const names = remoteMethods.map((entry) => entry.name);
    expect(new Set(names)).toEqual(new Set(['actor', ...GATEWAY_METHODS]));
    for (const entry of remoteMethods) {
      expect(entry.method, entry.name).toBe(entry.name);
      expect(typeof (controller as unknown as Record<string, unknown>)[entry.method]).toBe('function');
    }
  });

  it('super 绑定服务键 ontologyRemote 与 wire 命名空间 ontology', () => {
    const bound = controller as unknown as { key: string; options: { namespace?: string } };
    expect(bound.key).toBe('ontologyRemote');
    expect(bound.options.namespace).toBe('ontology');
  });
});

describe('actor 口径', () => {
  it('显式 actor 时按角色映射给出权限视图', () => {
    expect(controller.actor()).toEqual({
      actorId: ACTOR.actorId,
      roles: ['ROLE-01'],
      permissions: permissionsOfRoles(['ROLE-01']),
    });
  });

  it('缺省沿用 Host 插件既有口径 DEFAULT_PLUGIN_ACTOR（ROLE-01）', () => {
    const fallback = new OntologyRemoteController(ctx, { api });
    expect(fallback.actor().actorId).toBe(DEFAULT_PLUGIN_ACTOR.actorId);
    expect(fallback.actor().roles).toEqual(['ROLE-01']);
  });
});

describe('委托既有服务且入参透传（读路径）', () => {
  it('listModels/getModelDetail/listReleases/queryAssetList/exportAssetList 与 in-process 网关同值', () => {
    const model = createValidated(api);
    api.publishModel(ACTOR, { modelCode: model.modelCode, releaseVersionNo: 'v1.0' });
    expect(controller.listModels({ page: 1, pageSize: 20 }).total).toBe(1);
    expect(controller.getModelDetail({ modelCode: model.modelCode }).modelName).toBe('供应链本体');
    expect(controller.getModelDetail({ modelCode: model.modelCode }).elementDefinitions).toHaveLength(VALID_ELEMENTS.length);
    expect(controller.listReleases({ page: 1, pageSize: 20 }).rows[0]?.releaseVersionNo).toBe('v1.0');
    const query = controller.queryAssetList({ page: 1, pageSize: 20 });
    expect(query.summary.totalModels).toBe(1);
    expect(query.summary.publishedModels).toBe(1);
    const exported = controller.exportAssetList({ format: 'CSV' });
    expect(exported.format).toBe('CSV');
    expect(exported.rowCount).toBe(1);
  });
});

describe('委托既有服务且入参透传（写路径）', () => {
  it('createModel/updateModel/saveElements/validateModel/publishModel 全链路语义不变', () => {
    const created = controller.createModel({ modelName: '客户本体', businessDomain: '销售域' });
    expect(created.modelName).toBe('客户本体');
    expect(api.getModelDetail(ACTOR, { modelCode: created.modelCode }).businessDomain).toBe('销售域');
    const updated = controller.updateModel({ modelCode: created.modelCode, modelName: '客户本体V2' });
    expect(updated.modelName).toBe('客户本体V2');
    const saved = controller.saveElements({
      modelCode: created.modelCode,
      mode: 'replace',
      elementDefinitions: VALID_ELEMENTS.map((element) => ({ ...element, enabledStatus: '启用' as const })),
    });
    expect(saved.elementDefinitions).toHaveLength(VALID_ELEMENTS.length);
    const validation = controller.validateModel({ modelCode: created.modelCode });
    expect(validation.validationConclusion).toBe('通过');
    const published = controller.publishModel({ modelCode: created.modelCode, releaseVersionNo: 'v2.0', releaseNote: '门面发布' });
    expect(published.release.releaseVersionNo).toBe('v2.0');
    expect(published.release.releaseNote).toBe('门面发布');
  });

  it('transitionRelease/archiveModel/deleteDraft/importYaml/exportYaml 委托不变', () => {
    const model = createValidated(api);
    const published = controller.publishModel({ modelCode: model.modelCode, releaseVersionNo: 'v1.0' });
    const offline = controller.transitionRelease({ releaseCode: published.release.releaseCode, action: '下线' });
    expect(offline.releaseStatus).toBe('已停用');
    const exported = controller.exportYaml({ modelCode: model.modelCode, source: '草稿定义' });
    expect(exported.yamlText).toContain('供应链本体');
    const archived = controller.archiveModel({ modelCode: model.modelCode });
    expect(archived.model.currentStatus).toBe('已归档');
    const draft = createDraft(api, '临时草稿');
    const deleted = controller.deleteDraft({ modelCode: draft.modelCode });
    expect(deleted.modelCode).toBe(draft.modelCode);
    const imported = controller.importYaml({ yamlText: MINIMAL_YAML });
    expect(imported.mode).toBe('新建草稿');
    expect(imported.elementCount).toBe(1);
  });
});

describe('DomainError → RemoteError 边界（唯一 catch）', () => {
  it('code/中文原文/details 原样保留，cause 挂原 DomainError', async () => {
    const { RemoteError } = await protocol();
    try {
      controller.getModelDetail({ modelCode: 'MDL-404' });
      expect.unreachable('应当抛出 RemoteError');
    } catch (error) {
      expect(error).toBeInstanceOf(RemoteError);
      const remoteError = error as InstanceType<typeof RemoteError>;
      expect(remoteError.code).toBe(ERROR_CODES.NOT_FOUND);
      expect(remoteError.message).toBe('本体模型不存在或已删除');
      expect(remoteError.details).toEqual({ modelCode: 'MDL-404' });
      expect(isDomainError(remoteError.cause)).toBe(true);
    }
  });

  it('权限拒绝保留行为名中文文案与 missingPermissions', async () => {
    const { RemoteError } = await protocol();
    const denied = new OntologyRemoteController(ctx, { api, actor: { actorId: 'guest', roles: [] } });
    try {
      denied.createModel({ modelName: '客户本体', businessDomain: '销售域' });
      expect.unreachable('应当抛出 RemoteError');
    } catch (error) {
      expect(error).toBeInstanceOf(RemoteError);
      const remoteError = error as InstanceType<typeof RemoteError>;
      expect(remoteError.code).toBe(ERROR_CODES.PERMISSION_DENIED);
      expect(remoteError.message).toBe('缺少执行「新建/维护本体模型」所需的权限');
      expect(remoteError.details['missingPermissions']).toContain('PERM-FUNC-01');
    }
  });

  it('非 DomainError 异常原样抛出，不预分类', () => {
    const broken = new OntologyRemoteController(ctx, {
      api: { listModels: () => { throw new Error('仓储不可用'); } } as unknown as OntologyApi,
      actor: ACTOR,
    });
    expect(() => broken.listModels({})).toThrowError('仓储不可用');
  });
});

describe('服务与主体来源', () => {
  it('缺省从 ctx 上的 ontology 服务取 OntologyApi', () => {
    const hostCtx = { provide: () => {}, ontology: api } as unknown as CordisContextLike;
    const fromCtx = new OntologyRemoteController(hostCtx, { actor: ACTOR });
    createDraft(api);
    expect(fromCtx.listModels({}).total).toBe(1);
  });

  it('宿主未提供 ontology 服务时显式报错，不静默降级', () => {
    expect(() => new OntologyRemoteController(ctx)).toThrowError(
      'ontologyRemote: 宿主未提供 ontology 服务，请先装载 ontology-modeling Host 插件',
    );
  });

  it('非 owner 远端主体拒绝执行，不沿用 ROLE-01 配置主体提权', async () => {
    const { RemoteError } = await protocol();
    const hostCtx = {
      provide: () => {},
      ontology: api,
      invocation: { peer: { principal: { kind: 'agent' } } },
    } as unknown as CordisContextLike;
    const remote = new OntologyRemoteController(hostCtx, { actor: ACTOR });
    for (const call of [() => remote.actor(), () => remote.listModels({})]) {
      try {
        call();
        expect.unreachable('应当抛出 RemoteError');
      } catch (error) {
        expect(error).toBeInstanceOf(RemoteError);
        const remoteError = error as InstanceType<typeof RemoteError>;
        expect(remoteError.code).toBe(ERROR_CODES.PERMISSION_DENIED);
        expect(remoteError.message).toBe('当前调用主体未映射到本体建模角色，拒绝执行本体建模操作');
        expect(remoteError.details).toEqual({ principalKind: 'agent' });
        expect(isDomainError(remoteError.cause)).toBe(true);
      }
    }
  });

  it('owner 主体与进程内调用（无 invocation）沿用配置主体', () => {
    const ownerCtx = {
      provide: () => {},
      ontology: api,
      invocation: { peer: { principal: { kind: 'owner' } } },
    } as unknown as CordisContextLike;
    expect(new OntologyRemoteController(ownerCtx, { actor: ACTOR }).actor().actorId).toBe(ACTOR.actorId);
    expect(new OntologyRemoteController(ctx, { api, actor: ACTOR }).actor().actorId).toBe(ACTOR.actorId);
  });
});