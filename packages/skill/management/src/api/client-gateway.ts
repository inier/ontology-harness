import type {
  ClientActorView,
  DeleteSkillView,
  ImportSkillCommand,
  ImportSkillView,
  PagedView,
  RemoveSkillView,
  SaveSkillSourceCommand,
  SetSkillPolicyCommand,
  SkillCatalogExportCommand,
  SkillCatalogExportView,
  SkillCatalogQueryCommand,
  SkillCatalogQueryView,
  SkillClientGateway,
  SkillDetailView,
  SkillListCommand,
  SkillRefCommand,
  SkillSourceListCommand,
  SkillSourceView,
  SkillView,
  ToggleSkillCommand,
  ToggleSkillSourceCommand,
  ToggleSkillView,
} from '@ontology-harness/contracts';
import type { ActorContext } from '../dtos/index.js';
import type { SkillApi } from './skill-api.js';
import { grantedPermissionsOf } from './permission-guard.js';

/**
 * Client → Host 网关的 in-process 适配器：把界面命令转成 SkillApi 调用。
 * 真实 DSH Client→Host 传输由宿主接线（本切片未真机验证）。
 * 权限守卫仍在 SkillApi 内，DomainError 中文提示原样透传给界面。
 */
export function createSkillClientGateway(api: SkillApi, actor: ActorContext): SkillClientGateway {
  const actorView: ClientActorView = {
    actorId: actor.actorId,
    roles: actor.roles,
    permissions: grantedPermissionsOf(actor),
  };

  return {
    actor: actorView,
    listSkillSources: (input: SkillSourceListCommand = {}): PagedView<SkillSourceView> =>
      api.listSkillSources(actor, input),
    saveSkillSource: (input: SaveSkillSourceCommand): SkillSourceView => api.saveSkillSource(actor, input),
    toggleSkillSource: (input: ToggleSkillSourceCommand): SkillSourceView => api.toggleSkillSource(actor, input),
    listSkills: (input: SkillListCommand = {}): PagedView<SkillView> => api.listSkills(actor, input),
    getSkillDetail: (input: SkillRefCommand): SkillDetailView => api.getSkillDetail(actor, input),
    importSkill: (input: ImportSkillCommand): ImportSkillView => api.importSkill(actor, input),
    setSkillPolicy: (input: SetSkillPolicyCommand): SkillView => api.setSkillPolicy(actor, input),
    toggleSkill: (input: ToggleSkillCommand): ToggleSkillView => api.toggleSkill(actor, input),
    removeSkill: (input: SkillRefCommand): RemoveSkillView => api.removeSkill(actor, input),
    deleteSkill: (input: SkillRefCommand): DeleteSkillView => api.deleteSkill(actor, input),
    querySkillCatalog: (input: SkillCatalogQueryCommand = {}): SkillCatalogQueryView =>
      api.querySkillCatalog(actor, input),
    exportSkillCatalog: (input: SkillCatalogExportCommand): SkillCatalogExportView =>
      api.exportSkillCatalog(actor, input),
  };
}