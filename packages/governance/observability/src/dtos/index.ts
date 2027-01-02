/** Host 应用入参主体：与 client 侧 ClientActorView 的角色/权限口径同构 */
export interface ActorContext {
  readonly actorId: string;
  readonly roles: readonly string[];
  readonly permissions?: readonly string[];
  readonly now?: string;
}

export type {
  SaveCorrectionMemoryCommand as SaveCorrectionMemoryInput,
  CorrectionMemoryQueryCommand as CorrectionMemoryQueryInput,
  VoidCorrectionMemoryCommand as VoidCorrectionMemoryInput,
  ReuseCorrectionCommand as ReuseCorrectionInput,
  GovernanceReportExportCommand as GovernanceReportExportInput,
  GovernanceDashboardCommand as GovernanceDashboardInput,
  FreshnessListCommand as FreshnessListInput,
  FreshnessRefreshCommand as FreshnessRefreshInput,
  FreshnessRunTaskCommand as FreshnessRunTaskInput,
} from '@ontology-harness/contracts';
