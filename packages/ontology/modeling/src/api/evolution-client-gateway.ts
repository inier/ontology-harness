import type {
  ImpactAnalyzeCommand,
  OntologyEvolutionClientGateway,
  OntologyImpactView,
  OntologyReleaseDiffView,
  OntologyRuntimeArtifactView,
  ReleaseDiffCommand,
  RuntimeArtifactExportView,
  RuntimeArtifactQueryCommand,
  SaveEvolutionCommand,
  SaveEvolutionView,
} from '@ontology-harness/contracts';
import type { ActorContext } from '../dtos/index.js';
import { toElementView } from '../services/ontology-read-service.js';
import type { OntologyApi } from './ontology-api.js';
import { grantedPermissionsOf } from './permission-guard.js';

/**
 * SUPP-D1-EVO-04 演化治理网关的 in-process 适配器。
 *
 * 与既有 createOntologyClientGateway 分开返回对象：既有网关暴露面（actor + 15 个方法）不变，
 * 增补控制器只依赖本契约。权限守卫仍在 OntologyApi 内，中文 DomainError 原样透传。
 */
export function createOntologyEvolutionClientGateway(
  api: OntologyApi,
  actor: ActorContext,
): OntologyEvolutionClientGateway {
  return {
    actor: { actorId: actor.actorId, roles: actor.roles, permissions: grantedPermissionsOf(actor) },
    saveEvolution: (input: SaveEvolutionCommand): SaveEvolutionView => {
      const result = api.saveEvolution(actor, input);
      return {
        modelCode: result.modelCode,
        elementType: result.elementType,
        elementKey: result.elementKey,
        ...(result.evolution === undefined ? {} : { evolution: result.evolution }),
        element: toElementView(result.element),
      };
    },
    getRuntimeArtifact: (input: RuntimeArtifactQueryCommand): OntologyRuntimeArtifactView =>
      api.getRuntimeArtifact(actor, input),
    exportRuntimeArtifact: (input: RuntimeArtifactQueryCommand): RuntimeArtifactExportView =>
      api.exportRuntimeArtifact(actor, input),
    diffReleases: (input: ReleaseDiffCommand): OntologyReleaseDiffView => api.diffReleases(actor, input),
    analyzeImpact: (input: ImpactAnalyzeCommand): OntologyImpactView => api.analyzeImpact(actor, input),
  };
}
