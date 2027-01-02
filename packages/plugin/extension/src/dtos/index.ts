/** Host 应用服务入参：与 Client 网关命令同构（字段名不变），避免两侧口径漂移 */
export interface ActorContext {
  readonly actorId: string;
  readonly roles: readonly string[];
  readonly permissions?: readonly string[];
  readonly now?: string;
}

export type {
  BundleRefCommand as BundleRefInput,
  InstallBundleCommand as InstallBundleInput,
  PluginListCommand as PluginListInput,
  PluginRefCommand as PluginRefInput,
  PluginStatusExportCommand as PluginStatusExportInput,
  PluginStatusQueryCommand as PluginStatusQueryInput,
  TogglePluginCommand as TogglePluginInput,
} from '@ontology-harness/contracts';
export type { PageCommand as PageInput } from '@ontology-harness/contracts';
