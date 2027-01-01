import { Remote, RemoteError, TypertRemoteService, principalOf } from '@deepseek-ai/dsh-typert-protocol';
import type { Context } from '@deepseek-ai/cordis';
import {
  DomainError,
  ERROR_CODES,
  isDomainError,
  ONTOLOGY_REMOTE_NAMESPACE,
  type ArchiveModelView,
  type AssetExportCommand,
  type AssetExportView,
  type AssetQueryCommand,
  type AssetQueryView,
  type ClientActorView,
  type CordisContextLike,
  type CreateModelCommand,
  type DeleteDraftView,
  type ExportYamlCommand,
  type ExportYamlView,
  type ImportYamlCommand,
  type ImportYamlView,
  type ModelRefCommand,
  type OntologyClientGateway,
  type OntologyModelView,
  type OntologyReleaseView,
  type OntologyValidationView,
  type PageCommand,
  type PagedView,
  type PublishModelCommand,
  type PublishModelView,
  type ReleaseQueryCommand,
  type ReleaseTransitionCommand,
  type ReleaseTransitionView,
  type SaveElementsCommand,
  type UpdateModelCommand,
} from '@ontology-harness/contracts';
import type { ActorContext } from '../dtos/index.js';
import { DEFAULT_PLUGIN_ACTOR, ONTOLOGY_SERVICE_KEY } from '../plugin.js';
import { createOntologyClientGateway } from './client-gateway.js';
import type { OntologyApi } from './ontology-api.js';

/**
 * Host Typert Remote 门面：把既有 in-process 网关按官方 @Remote 约定暴露到
 * ctx.remote.ontology（形状见上游 docs/cookbook/adding-a-remote-api.md §1）。
 * 方法名与网关端口逐字一致；严格 Remote 要求具名必填单对象，故可选入参在此必填。
 * 业务语义零变更：全部委托 createOntologyClientGateway(api, actor)，
 * 权限守卫仍在 OntologyApi 内，本门面只在边界把 DomainError 折成 RemoteError。
 *
 * 本文件不进 api/index.ts barrel：静态 import 官方 typert-protocol，
 * Node 侧既有测试与工具链不因门面而拉入该依赖。
 * lib/typert.host.js 与 lib/typert.remote-client.js 由官方生成器在自测步产出，不手写。
 */

/** 上游 RemoteError 的 code/details 按 RemoteErrorDetailsMap 声明合并收窄；本域保留 DomainError 原 code（见 README 披露） */
type RemoteErrorCodeArg = ConstructorParameters<typeof RemoteError>[0];
type RemoteErrorDetailsArg = ConstructorParameters<typeof RemoteError>[2];

export interface OntologyRemoteControllerOptions {
  /** 直接注入应用服务（测试/组合包用）；缺省读 ctx 上的 ontology 服务 */
  readonly api?: OntologyApi;
  /** 操作主体；缺省沿用 Host 插件既有口径 DEFAULT_PLUGIN_ACTOR（ROLE-01，见 README 披露） */
  readonly actor?: ActorContext;
}

export class OntologyRemoteController extends TypertRemoteService {
  private readonly hostCtx: CordisContextLike;
  private readonly configuredActor: ActorContext | undefined;
  private readonly injectedApi: OntologyApi | undefined;

  constructor(ctx: CordisContextLike, options: OntologyRemoteControllerOptions = {}) {
    // TypertRemoteService 的构造函数是 protected，ConstructorParameters 取不到首参类型；
    // 上游首参是 cordis Context，本仓按结构化 CordisContextLike 传参，只在此边界断言。
    super(ctx as unknown as Context, 'ontologyRemote', {
      namespace: ONTOLOGY_REMOTE_NAMESPACE,
    });
    // 构造期不解析服务：门面可能先于 ontology Host 插件装载，服务解析推迟到逐调用。
    this.hostCtx = ctx;
    this.configuredActor = options.actor;
    this.injectedApi = options.api;
  }

  /** 当前操作主体：沿用 Host 插件既有口径，缺省 DEFAULT_PLUGIN_ACTOR（ROLE-01）。 */
  private actorOf(): ActorContext {
    return this.configuredActor ?? DEFAULT_PLUGIN_ACTOR;
  }

  /** 每次调用解析服务并装配既有网关：装载顺序不敏感；缺席按前置条件失败而非裸 Error。 */
  private gatewayOf(): OntologyClientGateway {
    const api =
      this.injectedApi ?? (this.hostCtx as unknown as Record<string, unknown>)[ONTOLOGY_SERVICE_KEY];
    if (!(api instanceof Object) || typeof (api as OntologyApi).listModels !== 'function') {
      throw new DomainError(
        ERROR_CODES.PRECONDITION_FAILED,
        '本体建模服务尚未装载，无法执行远端调用',
        {},
      );
    }
    return createOntologyClientGateway(api as OntologyApi, this.actorOf());
  }

  /**
   * 远端主体门禁：配置主体是 Host 进程内的 ROLE-01 口径，只有 owner / 进程内调用可以沿用它。
   * 非 owner 主体未映射到本体建模角色，按既有权限守卫口径拒绝，避免远端调用提权。
   * principalOf 对 owner 与进程内调用返回 undefined（上游 principal.ts）。
   */
  private assertOwnerPrincipal(): void {
    const principal = principalOf(
      (this.hostCtx as unknown as { invocation?: Parameters<typeof principalOf>[0] }).invocation,
    );
    if (principal !== undefined) {
      throw new DomainError(
        ERROR_CODES.PERMISSION_DENIED,
        '当前调用主体未映射到本体建模角色，拒绝执行本体建模操作',
        { principalKind: principal.kind },
      );
    }
  }

  /** 唯一边界 catch：DomainError → RemoteError，code/中文原文/details 原样保留，cause 挂原异常 */
  private guard<T>(work: () => T): T {
    try {
      this.assertOwnerPrincipal();
      return work();
    } catch (error) {
      if (isDomainError(error)) {
        throw new RemoteError(
          error.code as RemoteErrorCodeArg,
          error.message,
          error.details as RemoteErrorDetailsArg,
          { cause: error },
        );
      }
      throw error;
    }
  }

  @Remote('actor')
  actor(): ClientActorView {
    return this.guard(() => this.gatewayOf().actor);
  }

  @Remote('listModels')
  listModels(input: PageCommand): PagedView<OntologyModelView> {
    return this.guard(() => this.gatewayOf().listModels(input));
  }

  @Remote('getModelDetail')
  getModelDetail(input: ModelRefCommand): OntologyModelView {
    return this.guard(() => this.gatewayOf().getModelDetail(input));
  }

  @Remote('listReleases')
  listReleases(input: ReleaseQueryCommand): PagedView<OntologyReleaseView> {
    return this.guard(() => this.gatewayOf().listReleases(input));
  }

  @Remote('createModel')
  createModel(input: CreateModelCommand): OntologyModelView {
    return this.guard(() => this.gatewayOf().createModel(input));
  }

  @Remote('updateModel')
  updateModel(input: UpdateModelCommand): OntologyModelView {
    return this.guard(() => this.gatewayOf().updateModel(input));
  }

  @Remote('saveElements')
  saveElements(input: SaveElementsCommand): OntologyModelView {
    return this.guard(() => this.gatewayOf().saveElements(input));
  }

  @Remote('validateModel')
  validateModel(input: ModelRefCommand): OntologyValidationView {
    return this.guard(() => this.gatewayOf().validateModel(input));
  }

  @Remote('publishModel')
  publishModel(input: PublishModelCommand): PublishModelView {
    return this.guard(() => this.gatewayOf().publishModel(input));
  }

  @Remote('archiveModel')
  archiveModel(input: ModelRefCommand): ArchiveModelView {
    return this.guard(() => this.gatewayOf().archiveModel(input));
  }

  @Remote('transitionRelease')
  transitionRelease(input: ReleaseTransitionCommand): ReleaseTransitionView {
    return this.guard(() => this.gatewayOf().transitionRelease(input));
  }

  @Remote('deleteDraft')
  deleteDraft(input: ModelRefCommand): DeleteDraftView {
    return this.guard(() => this.gatewayOf().deleteDraft(input));
  }

  @Remote('importYaml')
  importYaml(input: ImportYamlCommand): ImportYamlView {
    return this.guard(() => this.gatewayOf().importYaml(input));
  }

  @Remote('exportYaml')
  exportYaml(input: ExportYamlCommand): ExportYamlView {
    return this.guard(() => this.gatewayOf().exportYaml(input));
  }

  @Remote('queryAssetList')
  queryAssetList(input: AssetQueryCommand): AssetQueryView {
    return this.guard(() => this.gatewayOf().queryAssetList(input));
  }

  @Remote('exportAssetList')
  exportAssetList(input: AssetExportCommand): AssetExportView {
    return this.guard(() => this.gatewayOf().exportAssetList(input));
  }
}