/** Host 应用服务入参：与 Client 网关命令同构（字段名不变），避免两侧口径漂移 */
export interface ActorContext {
  readonly actorId: string;
  readonly roles: readonly string[];
  readonly permissions?: readonly string[];
  readonly now?: string;
}

export type {
  ImportSkillCommand as ImportSkillInput,
  SaveSkillSourceCommand as SaveSkillSourceInput,
  SetSkillPolicyCommand as SetSkillPolicyInput,
  SkillCatalogExportCommand as SkillCatalogExportInput,
  SkillCatalogQueryCommand as SkillCatalogQueryInput,
  SkillListCommand as SkillListInput,
  SkillRefCommand as SkillRefInput,
  SkillSourceListCommand as SkillSourceListInput,
  ToggleSkillCommand as ToggleSkillInput,
  ToggleSkillSourceCommand as ToggleSkillSourceInput,
} from '@ontology-harness/contracts';
export type { PageCommand as PageInput } from '@ontology-harness/contracts';