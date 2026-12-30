import type {
  AssetExportCommand,
  AssetExportView,
  AssetQueryCommand,
  AssetQueryView,
  ClientActorView,
  CreateModelCommand,
  ExportYamlCommand,
  ExportYamlView,
  ImportYamlCommand,
  ImportYamlView,
  ModelRefCommand,
  OntologyClientGateway,
  OntologyModelView,
  OntologyReleaseView,
  OntologyValidationView,
  PageCommand,
  PublishModelCommand,
  PublishModelView,
  ReleaseQueryCommand,
  ReleaseTransitionCommand,
  ReleaseTransitionView,
  SaveElementsCommand,
  UpdateModelCommand,
  ArchiveModelView,
  DeleteDraftView,
  PagedView,
} from '@ontology-harness/contracts';
import type { ActorContext } from '../dtos/index.js';
import { toModelView, toReleaseView } from '../services/ontology-read-service.js';
import { grantedPermissionsOf } from './permission-guard.js';
import type { OntologyApi } from './ontology-api.js';

/**
 * Client → Host 网关的 in-process 适配器：把界面命令转成 OntologyApi 调用，
 * 把 Host 记录映射为中立视图。真实 DSH Client→Host 传输由宿主接线（本切片未真机验证）。
 * 权限守卫仍在 OntologyApi 内，DomainError 中文提示原样透传给界面。
 */
export function createOntologyClientGateway(
  api: OntologyApi,
  actor: ActorContext,
): OntologyClientGateway {
  const actorView: ClientActorView = {
    actorId: actor.actorId,
    roles: actor.roles,
    permissions: grantedPermissionsOf(actor),
  };

  return {
    actor: actorView,
    listModels: (input: PageCommand = {}): PagedView<OntologyModelView> => api.listModels(actor, input),
    getModelDetail: (input: ModelRefCommand): OntologyModelView => api.getModelDetail(actor, input),
    listReleases: (input: ReleaseQueryCommand = {}): PagedView<OntologyReleaseView> =>
      api.listReleases(actor, input),
    createModel: (input: CreateModelCommand): OntologyModelView =>
      toModelView(api.createModel(actor, input)),
    updateModel: (input: UpdateModelCommand): OntologyModelView =>
      toModelView(api.updateModel(actor, input)),
    saveElements: (input: SaveElementsCommand): OntologyModelView =>
      toModelView(api.saveElements(actor, input)),
    validateModel: (input: ModelRefCommand): OntologyValidationView => api.validateModel(actor, input),
    publishModel: (input: PublishModelCommand): PublishModelView => {
      const result = api.publishModel(actor, input);
      return {
        model: toModelView(result.model),
        release: toReleaseView(result.release, result.model.modelName),
        semanticEntryCount: result.semanticEntryCount,
      };
    },
    archiveModel: (input: ModelRefCommand): ArchiveModelView => {
      const result = api.archiveModel(actor, input);
      return {
        model: toModelView(result.model),
        archivedReleaseCodes: result.archivedReleaseCodes,
        invalidatedEntryCount: result.invalidatedEntryCount,
      };
    },
    transitionRelease: (input: ReleaseTransitionCommand): ReleaseTransitionView =>
      api.transitionRelease(actor, input),
    deleteDraft: (input: ModelRefCommand): DeleteDraftView => api.deleteDraft(actor, input),
    importYaml: (input: ImportYamlCommand): ImportYamlView => api.importYaml(actor, input),
    exportYaml: (input: ExportYamlCommand): ExportYamlView => api.exportYaml(actor, input),
    queryAssetList: (input: AssetQueryCommand = {}): AssetQueryView => api.queryAssetList(actor, input),
    exportAssetList: (input: AssetExportCommand): AssetExportView => api.exportAssetList(actor, input),
  };
}