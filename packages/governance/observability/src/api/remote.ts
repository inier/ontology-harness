/**
 * 治理观测域 Host Remote 门面：把 GovernanceClientGateway 的 10 个方法 + actor
 * 以官方 Typert Remote 协议暴露给浏览器 Client（`ctx.remote.governanceObservability.<method>`）。
 *
 * 形状按 DSH 0.4.0-rc.2 上游 cookbook：
 * - 继承 TypertRemoteService，构造时绑定 Cordis 服务键与 wire namespace；
 * - @Remote 方法名与网关端口逐字一致，入参一律必填单对象（或空对象占位），actor() 无入参；
 * - 委托 createGovernanceClientGateway(api, actor)，权限守卫仍在 GovernanceApi 内；
 * - DomainError 只在门面边界转成 RemoteError，保留 code 与中文原文，cause 挂原异常。
 *
 * 前置条件：lib/typert.host.js / lib/typert.remote-client.js 由自测步 typert 生成管线产出，
 * 本文件不手写生成物；@deepseek-ai/dsh-typert-protocol 以 optional peer + devDep 声明。
 */
import {
  DomainError,
  ERROR_CODES,
  GOVERNANCE_REMOTE_NAMESPACE,
} from '@ontology-harness/contracts';
import type {
  ClientActorView,
  CorrectionMemoryQueryCommand,
  CorrectionMemoryReuseDecisionView,
  CorrectionMemoryView,
  DomainErrorDetails,
  ErrorCode,
  FreshnessAssetView,
  FreshnessListCommand,
  FreshnessRefreshCommand,
  FreshnessRefreshView,
  FreshnessRunTaskCommand,
  FreshnessRunTaskView,
  FreshnessScanResult,
  GovernanceClientGateway,
  GovernanceDashboardCommand,
  GovernanceDashboardView,
  GovernanceReportExportCommand,
  GovernanceReportExportView,
  PagedView,
  ReuseCorrectionCommand,
  SaveCorrectionMemoryCommand,
  VoidCorrectionMemoryCommand,
} from '@ontology-harness/contracts/types';
import {
  Remote,
  RemoteError,
  TypertRemoteService,
  principalOf,
} from '@deepseek-ai/dsh-typert-protocol';
import type { Context } from '@deepseek-ai/cordis';
import type { ActorContext } from '../dtos/index.js';
import { DEFAULT_GOVERNANCE_PLUGIN_ACTOR } from '../plugin.js';
import { createGovernanceClientGateway } from './client-gateway.js';
import type { GovernanceApi } from './governance-api.js';

type GovernanceRemoteErrorDetails = { [K in ErrorCode]: DomainErrorDetails };

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface RemoteErrorDetailsMap extends GovernanceRemoteErrorDetails {}
}

/** Cordis 服务键：与既有应用服务键 governanceObservability 区分，namespace 为 governanceObservability。 */
export const GOVERNANCE_REMOTE_SERVICE_KEY = 'governanceObservabilityRemote';

export interface GovernanceRemoteContext {
  readonly governanceObservability?: GovernanceApi;
  readonly invocation?: unknown;
}

export interface GovernanceRemoteConfig {
  readonly actor?: ActorContext;
}

type TypertServiceContext = Context;
type TypertInvocation = Parameters<typeof principalOf>[0];

export class GovernanceRemoteController extends TypertRemoteService {
  private readonly hostCtx: GovernanceRemoteContext;
  private readonly configuredActor: ActorContext | undefined;

  constructor(ctx: GovernanceRemoteContext, config: GovernanceRemoteConfig = {}) {
    super(ctx as unknown as TypertServiceContext, GOVERNANCE_REMOTE_SERVICE_KEY, {
      namespace: GOVERNANCE_REMOTE_NAMESPACE,
    });
    this.hostCtx = ctx;
    this.configuredActor = config.actor;
  }

  private actorOf(): ActorContext {
    const principal = principalOf(this.hostCtx.invocation as TypertInvocation);
    if (principal !== undefined && principal.kind !== 'owner') {
      throw new DomainError(
        ERROR_CODES.PERMISSION_DENIED,
        '当前调用主体未映射到治理观测角色，拒绝执行治理观测操作',
        { principalKind: principal.kind },
      );
    }
    return this.configuredActor ?? DEFAULT_GOVERNANCE_PLUGIN_ACTOR;
  }

  private gatewayOf(): GovernanceClientGateway {
    const api = this.hostCtx.governanceObservability;
    if (!api) {
      throw new DomainError(
        ERROR_CODES.PRECONDITION_FAILED,
        '治理观测服务尚未装载，无法执行远端调用',
        {},
      );
    }
    return createGovernanceClientGateway(api, this.actorOf());
  }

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

  @Remote('getGovernanceDashboard')
  getGovernanceDashboard(input: GovernanceDashboardCommand = {}): GovernanceDashboardView {
    return this.boundary(() => this.gatewayOf().getGovernanceDashboard(input));
  }

  @Remote('listFreshnessAssets')
  listFreshnessAssets(input: FreshnessListCommand = {}): PagedView<FreshnessAssetView> {
    return this.boundary(() => this.gatewayOf().listFreshnessAssets(input));
  }

  @Remote('scanFreshness')
  scanFreshness(input: GovernanceDashboardCommand = {}): FreshnessScanResult {
    return this.boundary(() => this.gatewayOf().scanFreshness(input));
  }

  @Remote('refreshFreshness')
  refreshFreshness(input: FreshnessRefreshCommand): FreshnessRefreshView {
    return this.boundary(() => this.gatewayOf().refreshFreshness(input));
  }

  @Remote('runRefreshTasks')
  runRefreshTasks(input: FreshnessRunTaskCommand = {}): FreshnessRunTaskView {
    return this.boundary(() => this.gatewayOf().runRefreshTasks(input));
  }

  @Remote('listCorrectionMemories')
  listCorrectionMemories(input: CorrectionMemoryQueryCommand = {}): PagedView<CorrectionMemoryView> {
    return this.boundary(() => this.gatewayOf().listCorrectionMemories(input));
  }

  @Remote('saveCorrectionMemory')
  saveCorrectionMemory(input: SaveCorrectionMemoryCommand): CorrectionMemoryView {
    return this.boundary(() => this.gatewayOf().saveCorrectionMemory(input));
  }

  @Remote('voidCorrectionMemory')
  voidCorrectionMemory(input: VoidCorrectionMemoryCommand): CorrectionMemoryView {
    return this.boundary(() => this.gatewayOf().voidCorrectionMemory(input));
  }

  @Remote('reuseCorrectionMemory')
  reuseCorrectionMemory(input: ReuseCorrectionCommand): CorrectionMemoryReuseDecisionView {
    return this.boundary(() => this.gatewayOf().reuseCorrectionMemory(input));
  }

  @Remote('exportGovernanceReport')
  exportGovernanceReport(input: GovernanceReportExportCommand): GovernanceReportExportView {
    return this.boundary(() => this.gatewayOf().exportGovernanceReport(input));
  }
}
