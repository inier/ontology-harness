import type {
  ClientActorView,
  CorrectionMemoryQueryCommand,
  CorrectionMemoryReuseDecisionView,
  CorrectionMemoryView,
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
} from '@ontology-harness/contracts';
import type { ActorContext } from '../dtos/index.js';
import type { GovernanceApi } from './governance-api.js';
import { grantedGovernancePermissionsOf } from './permission-guard.js';

/**
 * Client → Host 网关的 in-process 适配器：界面命令转 GovernanceApi 调用。
 * 权限守卫仍在 GovernanceApi 内，DomainError 中文提示原样透传给界面。
 */
export function createGovernanceClientGateway(
  api: GovernanceApi,
  actor: ActorContext,
): GovernanceClientGateway {
  const actorView: ClientActorView = {
    actorId: actor.actorId,
    roles: actor.roles,
    permissions: grantedGovernancePermissionsOf(actor),
  };

  return {
    actor: actorView,
    getGovernanceDashboard: (input: GovernanceDashboardCommand = {}): GovernanceDashboardView =>
      api.getGovernanceDashboard(actor, input),
    listFreshnessAssets: (input: FreshnessListCommand = {}): PagedView<FreshnessAssetView> =>
      api.listFreshnessAssets(actor, input),
    scanFreshness: (input: GovernanceDashboardCommand = {}): FreshnessScanResult =>
      api.scanFreshness(actor, input),
    refreshFreshness: (input: FreshnessRefreshCommand): FreshnessRefreshView =>
      api.refreshFreshness(actor, input),
    runRefreshTasks: (input: FreshnessRunTaskCommand = {}): FreshnessRunTaskView =>
      api.runRefreshTasks(actor, input),
    listCorrectionMemories: (
      input: CorrectionMemoryQueryCommand = {},
    ): PagedView<CorrectionMemoryView> => api.listCorrectionMemories(actor, input),
    saveCorrectionMemory: (input: SaveCorrectionMemoryCommand): CorrectionMemoryView =>
      api.saveCorrectionMemory(actor, input),
    voidCorrectionMemory: (input: VoidCorrectionMemoryCommand): CorrectionMemoryView =>
      api.voidCorrectionMemory(actor, input),
    reuseCorrectionMemory: (input: ReuseCorrectionCommand): CorrectionMemoryReuseDecisionView =>
      api.reuseCorrectionMemory(actor, input),
    exportGovernanceReport: (
      input: GovernanceReportExportCommand,
    ): GovernanceReportExportView => api.exportGovernanceReport(actor, input),
  };
}
