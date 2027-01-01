/**
 * 知识库域 Host Remote 门面：把既有 KnowledgeClientGateway 的 23 个方法 + actor
 * 以官方 Typert Remote 协议暴露给浏览器 Client（`ctx.remote.knowledgeBase.<method>`）。
 *
 * 形状按 DSH 0.4.0-rc.2 上游 cookbook（docs/cookbook/adding-a-remote-api.md）：
 * - 继承 `TypertRemoteService`，构造时绑定 Cordis 服务键与 wire namespace；
 * - `@Remote` 方法名与网关端口逐字一致，入参一律必填单对象，`actor()` 无入参；
 * - 委托既有 `createKnowledgeClientGateway(api, actor)`，既有服务签名不动；
 * - `DomainError` 只在门面边界转成 `RemoteError`，保留 code 与中文原文，cause 挂原异常。
 *
 * 主体（actor）口径：沿用 Host 侧既有约定（plugin.ts 的 `options.actor ?? DEFAULT_KNOWLEDGE_PLUGIN_ACTOR`）。
 * 远端调用主体经 `principalOf(ctx.invocation)` 读取：owner（或进程内无 invocation）沿用配置主体；
 * 非 owner 主体未映射到知识库角色，按既有权限守卫口径以 PERMISSION_DENIED 拒绝（见 README）。
 *
 * 前置条件：`lib/typert.host.js` / `lib/typert.remote-client.js` 由自测步的 typert 生成管线产出，
 * 本文件不手写生成物；`@deepseek-ai/dsh-typert-protocol` 以 optional peer + devDep 声明，真实可解析性自测核验。
 */
import {
  DomainError,
  ERROR_CODES,
  KNOWLEDGE_REMOTE_NAMESPACE,
  type ClientActorView,
  type DataSourceListCommand,
  type DataSourceRefCommand,
  type DocExportCommand,
  type DocExportView,
  type DocQueryCommand,
  type DocQueryView,
  type DocumentDetailView,
  type DocumentListCommand,
  type DocumentRefCommand,
  type DomainErrorDetails,
  type ErrorCode,
  type ExtractionResultView,
  type GraphExportCommand,
  type GraphExportView,
  type GraphQueryCommand,
  type GraphQueryView,
  type KbListCommand,
  type KbRefCommand,
  type KbSearchCommand,
  type KbSearchView,
  type KnowledgeBaseView,
  type KnowledgeClientGateway,
  type KnowledgeDataSourceView,
  type KnowledgeDocumentView,
  type PagedView,
  type ParseDocumentView,
  type PushDocumentCommand,
  type PushDocumentView,
  type RunExtractionTaskCommand,
  type RunParseTaskCommand,
  type RunVoidTaskCommand,
  type SaveDataSourceCommand,
  type SaveKnowledgeBaseCommand,
  type SyncDataSourceView,
  type ToggleDataSourceCommand,
  type ToggleKnowledgeBaseCommand,
  type ToggleKnowledgeBaseView,
  type TriggerParseView,
  type UploadDocumentCommand,
  type UploadDocumentView,
  type VoidDocumentResultView,
  type VoidDocumentView,
  type VoidKnowledgeBaseView,
} from '@ontology-harness/contracts';
import {
  Remote,
  RemoteError,
  TypertRemoteService,
  principalOf,
} from '@deepseek-ai/dsh-typert-protocol';
import type { Context } from '@deepseek-ai/cordis';
import type { ActorContext } from '../dtos/index.js';
import { DEFAULT_KNOWLEDGE_PLUGIN_ACTOR } from '../plugin.js';
import { createKnowledgeClientGateway } from './client-gateway.js';
import type { KnowledgeApi } from './knowledge-api.js';

/**
 * 把知识库域全部错误码并入上游 RemoteErrorDetailsMap：details 统一为 DomainErrorDetails，
 * 与 DomainError.details 同形，保证失败分支 code/中文 message/details 原样过线。
 */
type KnowledgeRemoteErrorDetails = { [K in ErrorCode]: DomainErrorDetails };

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface RemoteErrorDetailsMap extends KnowledgeRemoteErrorDetails {}
}

/** Cordis 服务键：与既有应用服务键 knowledgeBase 区分，namespace 仍为 knowledgeBase。 */
export const KNOWLEDGE_REMOTE_SERVICE_KEY = 'knowledgeBaseRemote';

/** 门面所需的最小 Host Context 形状：knowledgeBase 应用服务 + 当前调用上下文。 */
export interface KnowledgeRemoteContext {
  readonly knowledgeBase?: KnowledgeApi;
  readonly invocation?: unknown;
}

export interface KnowledgeRemoteConfig {
  /** 操作主体：缺省沿用 plugin.ts 的 DEFAULT_KNOWLEDGE_PLUGIN_ACTOR（ROLE-02 + ROLE-AUTO-02） */
  readonly actor?: ActorContext;
}

/**
 * TypertRemoteService 构造首参的本地别名：上游首参是 cordis Context。
 * 其构造函数为 protected，ConstructorParameters 取不到首参类型，故直接引上游类型。
 */
type TypertServiceContext = Context;

/** principalOf 入参的本地别名：invocation 以 unknown 透传，形状由上游协议包定义。 */
type TypertInvocation = Parameters<typeof principalOf>[0];

/**
 * 知识库 Remote 门面。每个 @Remote 方法委托既有 in-process 网关，
 * 权限守卫仍在 KnowledgeApi 内，DomainError 中文提示在边界转 RemoteError 原样透传。
 */
export class KnowledgeRemoteController extends TypertRemoteService {
  private readonly hostCtx: KnowledgeRemoteContext;
  private readonly configuredActor: ActorContext | undefined;

  constructor(ctx: KnowledgeRemoteContext, config: KnowledgeRemoteConfig = {}) {
    super(ctx as unknown as TypertServiceContext, KNOWLEDGE_REMOTE_SERVICE_KEY, {
      namespace: KNOWLEDGE_REMOTE_NAMESPACE,
    });
    this.hostCtx = ctx;
    this.configuredActor = config.actor;
  }

  /** 当前操作主体：owner/进程内沿用配置主体；非 owner 主体未映射角色即拒绝。 */
  private actorOf(): ActorContext {
    const principal = principalOf(this.hostCtx.invocation as TypertInvocation);
    if (principal !== undefined && principal.kind !== 'owner') {
      throw new DomainError(
        ERROR_CODES.PERMISSION_DENIED,
        '当前调用主体未映射到知识库角色，拒绝执行知识库操作',
        { principalKind: principal.kind },
      );
    }
    return this.configuredActor ?? DEFAULT_KNOWLEDGE_PLUGIN_ACTOR;
  }

  /** 每次调用读取 knowledgeBase 服务并装配既有网关；服务缺席按前置条件失败。 */
  private gatewayOf(): KnowledgeClientGateway {
    const api = this.hostCtx.knowledgeBase;
    if (!api) {
      throw new DomainError(
        ERROR_CODES.PRECONDITION_FAILED,
        '知识库服务尚未装载，无法执行远端调用',
        {},
      );
    }
    return createKnowledgeClientGateway(api, this.actorOf());
  }

  /** 唯一的边界 catch：DomainError → RemoteError（保 code 保中文文案），其余异常原样上抛。 */
  private boundary<T>(work: () => T): T {
    try {
      return work();
    } catch (error) {
      if (error instanceof DomainError) {
        throw new RemoteError(error.code as ErrorCode, error.message, error.details, {
          cause: error,
        });
      }
      throw error;
    }
  }

  @Remote('actor')
  actor(): ClientActorView {
    return this.boundary(() => this.gatewayOf().actor);
  }

  @Remote('listKnowledgeBases')
  listKnowledgeBases(input: KbListCommand): PagedView<KnowledgeBaseView> {
    return this.boundary(() => this.gatewayOf().listKnowledgeBases(input));
  }

  @Remote('getKnowledgeBase')
  getKnowledgeBase(input: KbRefCommand): KnowledgeBaseView {
    return this.boundary(() => this.gatewayOf().getKnowledgeBase(input));
  }

  @Remote('saveKnowledgeBase')
  saveKnowledgeBase(input: SaveKnowledgeBaseCommand): KnowledgeBaseView {
    return this.boundary(() => this.gatewayOf().saveKnowledgeBase(input));
  }

  @Remote('toggleKnowledgeBase')
  toggleKnowledgeBase(input: ToggleKnowledgeBaseCommand): ToggleKnowledgeBaseView {
    return this.boundary(() => this.gatewayOf().toggleKnowledgeBase(input));
  }

  @Remote('voidKnowledgeBase')
  voidKnowledgeBase(input: KbRefCommand): VoidKnowledgeBaseView {
    return this.boundary(() => this.gatewayOf().voidKnowledgeBase(input));
  }

  @Remote('listDataSources')
  listDataSources(input: DataSourceListCommand): PagedView<KnowledgeDataSourceView> {
    return this.boundary(() => this.gatewayOf().listDataSources(input));
  }

  @Remote('saveDataSource')
  saveDataSource(input: SaveDataSourceCommand): KnowledgeDataSourceView {
    return this.boundary(() => this.gatewayOf().saveDataSource(input));
  }

  @Remote('toggleDataSource')
  toggleDataSource(input: ToggleDataSourceCommand): KnowledgeDataSourceView {
    return this.boundary(() => this.gatewayOf().toggleDataSource(input));
  }

  @Remote('syncDataSource')
  syncDataSource(input: DataSourceRefCommand): SyncDataSourceView {
    return this.boundary(() => this.gatewayOf().syncDataSource(input));
  }

  @Remote('listDocuments')
  listDocuments(input: DocumentListCommand): PagedView<KnowledgeDocumentView> {
    return this.boundary(() => this.gatewayOf().listDocuments(input));
  }

  @Remote('getDocumentDetail')
  getDocumentDetail(input: DocumentRefCommand): DocumentDetailView {
    return this.boundary(() => this.gatewayOf().getDocumentDetail(input));
  }

  @Remote('uploadDocument')
  uploadDocument(input: UploadDocumentCommand): UploadDocumentView {
    return this.boundary(() => this.gatewayOf().uploadDocument(input));
  }

  @Remote('triggerParse')
  triggerParse(input: DocumentRefCommand): TriggerParseView {
    return this.boundary(() => this.gatewayOf().triggerParse(input));
  }

  @Remote('runParseTask')
  runParseTask(input: RunParseTaskCommand): ParseDocumentView {
    return this.boundary(() => this.gatewayOf().runParseTask(input));
  }

  @Remote('voidKnowledgeDocument')
  voidKnowledgeDocument(input: DocumentRefCommand): VoidDocumentView {
    return this.boundary(() => this.gatewayOf().voidKnowledgeDocument(input));
  }

  @Remote('runVoidTask')
  runVoidTask(input: RunVoidTaskCommand): VoidDocumentResultView {
    return this.boundary(() => this.gatewayOf().runVoidTask(input));
  }

  @Remote('runExtractionTask')
  runExtractionTask(input: RunExtractionTaskCommand): ExtractionResultView {
    return this.boundary(() => this.gatewayOf().runExtractionTask(input));
  }

  @Remote('pushDocument')
  pushDocument(input: PushDocumentCommand): PushDocumentView {
    return this.boundary(() => this.gatewayOf().pushDocument(input));
  }

  @Remote('queryDocuments')
  queryDocuments(input: DocQueryCommand): DocQueryView {
    return this.boundary(() => this.gatewayOf().queryDocuments(input));
  }

  @Remote('exportDocuments')
  exportDocuments(input: DocExportCommand): DocExportView {
    return this.boundary(() => this.gatewayOf().exportDocuments(input));
  }

  @Remote('queryOntologyGraph')
  queryOntologyGraph(input: GraphQueryCommand): GraphQueryView {
    return this.boundary(() => this.gatewayOf().queryOntologyGraph(input));
  }

  @Remote('exportOntologyGraph')
  exportOntologyGraph(input: GraphExportCommand): GraphExportView {
    return this.boundary(() => this.gatewayOf().exportOntologyGraph(input));
  }

  @Remote('searchKnowledge')
  searchKnowledge(input: KbSearchCommand): KbSearchView {
    return this.boundary(() => this.gatewayOf().searchKnowledge(input));
  }
}