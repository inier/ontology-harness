import { beforeEach, describe, expect, it } from 'vitest';
import {
  DomainError,
  ERROR_CODES,
  isDomainError,
  permissionsOfRoles,
  type CordisContextLike,
} from '@ontology-harness/contracts';
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol';
import { Context } from '@deepseek-ai/cordis';
import {
  OntologyRemoteController,
  type OntologyRemoteControllerOptions,
} from '../src/api/remote.js';
import { OntologyApi } from '../src/api/ontology-api.js';
import { DEFAULT_PLUGIN_ACTOR, ONTOLOGY_SERVICE_KEY } from '../src/plugin.js';
import { createMemoryStore } from '../src/repository/repository.js';
import { ACTOR, VALID_ELEMENTS, createDraft, createValidated } from './helpers.js';

/**
 * Host Remote 门面单测：每个 @Remote 方法委托既有服务且入参透传；
 * DomainError 在边界转 RemoteError，保留 code 与中文原文，cause 挂原异常。
 *
 * 用真实 @deepseek-ai/dsh-typert-protocol 与真实 cordis Context 驱动：
 * TypertRemoteService 继承 cordis Service，构造即 ctx.reflect.provide，替身 ctx 无法满足。
 */

/** 真实 cordis Context；api 缺席时不 provide，门面按前置条件分支失败。 */
function hostContext(api?: OntologyApi): Context {
  const ctx = new Context();
  if (api !== undefined) ctx.provide(ONTOLOGY_SERVICE_KEY, api);
  return ctx;
}

function remoteOf(ctx: Context, options?: OntologyRemoteControllerOptions): OntologyRemoteController {
  return new OntologyRemoteController(ctx as unknown as CordisContextLike, options);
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
let ctx: Context;
let controller: OntologyRemoteController;

beforeEach(() => {
  api = new OntologyApi(createMemoryStore());
  // 每个用例独立 Context：真实 Service 构造即注册服务键，共用 Context 会重复注册。
  ctx = hostContext();
  controller = remoteOf(ctx, { api, actor: ACTOR });
});

describe('@Remote 注册面（方法名与网关端口逐字一致）', () => {
  it('actor + 15 个网关方法全部与端口逐字同名存在', () => {
    // 未验证：@Remote 装饰器注册名需 Typert 生成物才可观测，此处以类方法名与端口逐字对位。
    const names = ['actor', ...GATEWAY_METHODS] as const;
    for (const name of names) {
      expect(typeof controller[name], name).toBe('function');
    }
  });

  it('构造即以 ontologyRemote 服务键注册到宿主 Context', () => {
    // 未验证：wire namespace（ontology）绑定需 Typert 生成物/运行时才可观测。
    // cordis 按服务键返回访问追踪代理，`ctx.ontologyRemote === controller` 恒为 false（实测），
    // 故以「解析得到同名服务 + 逐方法委托结果一致」证明注册生效，不断言对象同一性。
    const resolved = (ctx as unknown as Record<string, unknown>)['ontologyRemote'] as OntologyRemoteController;
    expect(resolved).toBeDefined();
    expect(resolved.constructor.name).toBe('OntologyRemoteController');
    for (const name of ['actor', ...GATEWAY_METHODS] as const) {
      expect(typeof resolved[name], name).toBe('function');
    }
    expect(resolved.actor()).toEqual(controller.actor());
    expect(resolved.listModels({})).toEqual(controller.listModels({}));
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
    const fallback = remoteOf(hostContext(api));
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
  it('code/中文原文/details 原样保留，cause 挂原 DomainError', () => {
    const error = remoteFailureOf(() => controller.getModelDetail({ modelCode: 'MDL-404' }));
    expect(error.code).toBe(ERROR_CODES.NOT_FOUND);
    expect(error.message).toBe('本体模型不存在或已删除');
    expect(error.details).toEqual({ modelCode: 'MDL-404' });
    expect(isDomainError(error.cause)).toBe(true);
    expect((error.cause as DomainError).code).toBe(ERROR_CODES.NOT_FOUND);
  });

  it('权限拒绝保留行为名中文文案与 missingPermissions', () => {
    const denied = remoteOf(hostContext(), { api, actor: { actorId: 'guest', roles: [] } });
    const error = remoteFailureOf(() => denied.createModel({ modelName: '客户本体', businessDomain: '销售域' }));
    expect(error.code).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(error.message).toBe('缺少执行「新建/维护本体模型」所需的权限');
    expect(error.details).toEqual({
      behaviorRef: 'FUNC-01',
      requiredPermissions: ['PERM-FUNC-01'],
      missingPermissions: ['PERM-FUNC-01'],
      roles: [],
    });
  });

  it('非 DomainError 异常原样抛出，不预分类', () => {
    const broken = remoteOf(hostContext(), {
      api: { listModels: () => { throw new Error('仓储不可用'); } } as unknown as OntologyApi,
      actor: ACTOR,
    });
    expect(() => broken.listModels({})).toThrowError('仓储不可用');
  });
});

describe('服务与主体来源', () => {
  it('缺省从 ctx 上的 ontology 服务取 OntologyApi', () => {
    const fromCtx = remoteOf(hostContext(api), { actor: ACTOR });
    createDraft(api);
    expect(fromCtx.listModels({}).total).toBe(1);
  });

  it('先构造门面后装载服务仍可用（装载顺序不敏感，构造期不解析不抛错）', () => {
    const lateCtx = new Context();
    const late = remoteOf(lateCtx, { actor: ACTOR });
    lateCtx.provide(ONTOLOGY_SERVICE_KEY, api);
    createDraft(api);
    expect(late.listModels({}).total).toBe(1);
  });

  it('宿主未提供 ontology 服务时按前置条件失败（RemoteError），不静默降级、不抛裸 Error', () => {
    const absent = remoteOf(hostContext());
    for (const call of [() => absent.actor(), () => absent.listModels({})]) {
      const error = remoteFailureOf(call);
      expect(error.code).toBe(ERROR_CODES.PRECONDITION_FAILED);
      expect(error.message).toBe('本体建模服务尚未装载，无法执行远端调用');
      expect(isDomainError(error.cause)).toBe(true);
    }
  });

  // 未验证：principalOf 对 owner/进程内返回 undefined、对非 owner 返回 principal 的语义
  // 取自上游 principal.ts 的既有记载；本工作区 node_modules 未安装，编码步未执行，自测步须实跑确认。
  it('非 owner 远端主体拒绝执行，不沿用 ROLE-01 配置主体提权', () => {
    const hostCtx = hostContext(api);
    // 真实 principalOf 判定，不 mock：invocation 经真实 Context 的 provide 挂载（上游 principal.ts 形状）。
    hostCtx.provide('invocation', { peer: { principal: { kind: 'agent' } } });
    const remote = remoteOf(hostCtx, { actor: ACTOR });
    for (const call of [() => remote.actor(), () => remote.listModels({})]) {
      const error = remoteFailureOf(call);
      expect(error.code).toBe(ERROR_CODES.PERMISSION_DENIED);
      expect(error.message).toBe('当前调用主体未映射到本体建模角色，拒绝执行本体建模操作');
      expect(error.details).toEqual({ principalKind: 'agent' });
      expect(isDomainError(error.cause)).toBe(true);
    }
  });

  it('owner 主体与进程内调用（无 invocation）沿用配置主体', () => {
    const ownerCtx = hostContext(api);
    ownerCtx.provide('invocation', { peer: { principal: { kind: 'owner' } } });
    expect(remoteOf(ownerCtx, { actor: ACTOR }).actor().actorId).toBe(ACTOR.actorId);
    expect(remoteOf(hostContext(), { api, actor: ACTOR }).actor().actorId).toBe(ACTOR.actorId);
  });
});