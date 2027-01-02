import {
  DomainError,
  ERROR_CODES,
  type CorrectionMemoryQueryCommand,
  type CorrectionMemoryReuseDecision,
  type CorrectionMemoryReusePort,
  type CorrectionMemoryView,
  type FreshnessAssetView,
  type FreshnessListCommand,
  type FreshnessRefreshCommand,
  type FreshnessRefreshView,
  type FreshnessRunTaskCommand,
  type FreshnessRunTaskView,
  type FreshnessScanResult,
  type GovernanceAppBindingReadPort,
  type GovernanceDashboardCommand,
  type GovernanceDashboardView,
  type GovernanceOntologyReadPort,
  type GovernanceRefusalReadPort,
  type GovernanceReportExportCommand,
  type GovernanceReportExportView,
  type KnowledgeFreshnessReadPort,
  type PagedView,
  type ReuseCorrectionCommand,
  type SaveCorrectionMemoryCommand,
  type VoidCorrectionMemoryCommand,
} from '@ontology-harness/contracts';
import type { ActorContext } from '../dtos/index.js';
import type { GovernanceStore } from '../repository/repository.js';
import { CorrectionMemoryService } from '../services/correction-memory-service.js';
import { GovernanceMetricsService } from '../services/metrics-service.js';
import { GovernanceReportService } from '../services/report-export-service.js';
import { GovernancePermissionGuard } from './permission-guard.js';

export interface GovernanceApiDeps {
  readonly ontologyPort?: GovernanceOntologyReadPort;
  readonly freshnessPort?: KnowledgeFreshnessReadPort;
  readonly appBindingPort?: GovernanceAppBindingReadPort;
  readonly refusalPort?: GovernanceRefusalReadPort;
}

/**
 * 治理观测应用服务（GOV-01..GOV-04）：
 * 所有入口先过治理权限守卫（越权拒绝次数计入拦截指标），写操作在 store.transaction 内执行。
 */
export class GovernanceApi {
  private readonly guard = new GovernancePermissionGuard();
  private readonly corrections: CorrectionMemoryService;
  private readonly metrics: GovernanceMetricsService;
  private readonly reports: GovernanceReportService;

  constructor(
    private readonly store: GovernanceStore,
    private readonly deps: GovernanceApiDeps = {},
  ) {
    this.corrections = new CorrectionMemoryService(store);
    this.metrics = new GovernanceMetricsService({
      store,
      ...(deps.ontologyPort === undefined ? {} : { ontologyPort: deps.ontologyPort }),
      ...(deps.freshnessPort === undefined ? {} : { freshnessPort: deps.freshnessPort }),
      ...(deps.appBindingPort === undefined ? {} : { appBindingPort: deps.appBindingPort }),
      ...(deps.refusalPort === undefined ? {} : { refusalPort: deps.refusalPort }),
      unauthorizedCount: () => this.guard.unauthorizedCount(),
    });
    this.reports = new GovernanceReportService({
      store,
      metrics: this.metrics,
      ...(deps.freshnessPort === undefined ? {} : { freshnessPort: deps.freshnessPort }),
    });
  }

  unauthorizedCount(): number {
    return this.guard.unauthorizedCount();
  }

  /** D2 检索/拒答策略消费的纠错复用端口（只读检索与评估，不修改台账） */
  correctionReusePort(): CorrectionMemoryReusePort {
    return this.corrections;
  }

  private actorAt(actor: ActorContext, now?: string): ActorContext {
    const effectiveNow = now ?? actor.now;
    return effectiveNow === undefined ? actor : { ...actor, now: effectiveNow };
  }

  private nowAt(actor: ActorContext): string {
    return actor.now ?? new Date().toISOString();
  }

  private requireFreshnessPort(behaviorRef: string): KnowledgeFreshnessReadPort {
    const port = this.deps.freshnessPort;
    if (!port) {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, 'D2 知识保鲜端口未装配', {
        behaviorRef,
      });
    }
    return port;
  }

  getGovernanceDashboard(
    actor: ActorContext,
    input: GovernanceDashboardCommand = {},
  ): GovernanceDashboardView {
    this.guard.assert(actor, 'GOV-01');
    const effective = this.actorAt(actor, input.now);
    return this.metrics.dashboard({ now: this.nowAt(effective) });
  }

  listFreshnessAssets(
    actor: ActorContext,
    input: FreshnessListCommand = {},
  ): PagedView<FreshnessAssetView> {
    this.guard.assert(actor, 'GOV-01');
    return this.requireFreshnessPort('GOV-01').listAssets(input);
  }

  scanFreshness(
    actor: ActorContext,
    input: { readonly now?: string } = {},
  ): FreshnessScanResult {
    this.guard.assert(actor, 'GOV-02');
    const effective = this.actorAt(actor, input.now);
    return this.requireFreshnessPort('GOV-02').scan({ now: this.nowAt(effective) });
  }

  refreshFreshness(actor: ActorContext, input: FreshnessRefreshCommand): FreshnessRefreshView {
    this.guard.assert(actor, 'GOV-02');
    const effective = this.actorAt(actor, input.now);
    return this.requireFreshnessPort('GOV-02').refresh({
      ...input,
      now: this.nowAt(effective),
    });
  }

  runRefreshTasks(
    actor: ActorContext,
    input: FreshnessRunTaskCommand = {},
  ): FreshnessRunTaskView {
    this.guard.assert(actor, 'GOV-02');
    const effective = this.actorAt(actor, input.now);
    return this.requireFreshnessPort('GOV-02').runRefreshTasks({
      ...input,
      now: this.nowAt(effective),
    });
  }

  listCorrectionMemories(
    actor: ActorContext,
    input: CorrectionMemoryQueryCommand = {},
  ): PagedView<CorrectionMemoryView> {
    this.guard.assert(actor, 'GOV-01');
    return this.corrections.list(actor, input);
  }

  saveCorrectionMemory(
    actor: ActorContext,
    input: SaveCorrectionMemoryCommand,
  ): CorrectionMemoryView {
    this.guard.assert(actor, 'GOV-03');
    const effective = this.actorAt(actor);
    return this.store.transaction(() => this.corrections.save(effective, input));
  }

  voidCorrectionMemory(
    actor: ActorContext,
    input: VoidCorrectionMemoryCommand,
  ): CorrectionMemoryView {
    this.guard.assert(actor, 'GOV-03');
    const effective = this.actorAt(actor, input.now);
    return this.store.transaction(() => this.corrections.void(effective, input));
  }

  reuseCorrectionMemory(
    actor: ActorContext,
    input: ReuseCorrectionCommand,
  ): CorrectionMemoryReuseDecision {
    this.guard.assert(actor, 'GOV-03');
    const effective = this.actorAt(actor);
    return this.store.transaction(() => this.corrections.reuse(effective, input));
  }

  exportGovernanceReport(
    actor: ActorContext,
    input: GovernanceReportExportCommand,
  ): GovernanceReportExportView {
    this.guard.assert(actor, 'GOV-04');
    const effective = this.actorAt(actor, input.now);
    return this.reports.exportReport({
      ...input,
      now: input.now ?? this.nowAt(effective),
    });
  }
}
