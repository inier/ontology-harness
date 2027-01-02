import {
  InMemoryEventSink,
  type AgentAppBindingPort,
  type AgentAppOntologyBindingQueryPort,
  type AssetExportView,
  type DomainEventSink,
  type KnowledgeOntologyImpactQueryPort,
  type OntologyImpactView,
  type OntologyModelView,
  type OntologyReleaseDiffView,
  type OntologyReleaseView,
  type OntologyRuntimeArtifactView,
  type PagedView,
} from '@ontology-harness/contracts';
import type {
  ActorContext,
  ArchiveModelInput,
  AssetExportInput,
  AssetQueryInput,
  CreateModelInput,
  DeleteDraftInput,
  ExportYamlInput,
  ImportYamlInput,
  ImpactAnalyzeInput,
  ListReleasesInput,
  ModelDetailInput,
  PageInput,
  PublishModelInput,
  ReleaseDiffInput,
  ReleaseTransitionInput,
  RuntimeArtifactInput,
  SaveElementsInput,
  SaveEvolutionInput,
  UpdateModelInput,
  ValidateModelInput,
} from '../dtos/index.js';
import type { OntologyModelRecord } from '../models/ontology-model.js';
import type { OntologyReleaseRecord } from '../models/ontology-release.js';
import type { OntologyStore } from '../repository/repository.js';
import { AssetExportService } from '../services/asset-export-service.js';
import {
  OntologyArtifactService,
  type RuntimeArtifactExportResult,
} from '../services/ontology-artifact-service.js';
import { OntologyDiffService } from '../services/ontology-diff-service.js';
import {
  OntologyEvolutionService,
  type SaveEvolutionResult,
} from '../services/ontology-evolution-service.js';
import { OntologyImpactService } from '../services/ontology-impact-service.js';
import { OntologyModelService, type DeleteDraftResult } from '../services/ontology-model-service.js';
import { OntologyQueryService, type AssetQueryResult } from '../services/ontology-query-service.js';
import { OntologyReadService } from '../services/ontology-read-service.js';
import {
  OntologyReleaseService,
  type ReleaseTransitionResult,
} from '../services/ontology-release-service.js';
import {
  OntologyYamlService,
  type ExportYamlResult,
  type ImportYamlResult,
} from '../services/ontology-yaml-service.js';
import { ValidationService, type ValidationResultView } from '../services/validation-service.js';
import { assertPermission } from './permission-guard.js';

export interface PublishModelResult {
  model: OntologyModelRecord;
  release: OntologyReleaseRecord;
  semanticEntryCount: number;
}

export interface ArchiveModelResult {
  model: OntologyModelRecord;
  archivedReleaseCodes: string[];
  invalidatedEntryCount: number;
}

/** SUPP-D1-EVO-03 影响分析的跨域只读端口，由组合根注入；缺省为空实现（对应段显式标注不可用） */
export interface OntologyImpactPorts {
  knowledge?: KnowledgeOntologyImpactQueryPort;
  agentApp?: AgentAppOntologyBindingQueryPort;
}

/**
 * 应用服务编排层：权限守卫在事务外，跨聚合联动在同一事务内同步执行，
 * 任一联动失败整体回滚（工单架构约束 4）。
 */
export class OntologyApi {
  readonly events: DomainEventSink;
  private readonly agentAppPort: AgentAppBindingPort | undefined;
  private readonly impactPorts: OntologyImpactPorts;

  constructor(
    private readonly store: OntologyStore,
    events: DomainEventSink = new InMemoryEventSink(),
    agentAppPort?: AgentAppBindingPort,
    impactPorts: OntologyImpactPorts = {},
  ) {
    this.events = events;
    this.agentAppPort = agentAppPort;
    this.impactPorts = impactPorts;
  }

  private releaseService(uow: OntologyStore): OntologyReleaseService {
    return new OntologyReleaseService(uow, this.events, this.agentAppPort);
  }

  createModel(actor: ActorContext, input: CreateModelInput): OntologyModelRecord {
    assertPermission(actor, 'FUNC-01');
    return this.store.transaction((uow) => new OntologyModelService(uow).createModel(actor, input));
  }

  updateModel(actor: ActorContext, input: UpdateModelInput): OntologyModelRecord {
    assertPermission(actor, 'FUNC-01');
    return this.store.transaction((uow) => new OntologyModelService(uow).updateModel(actor, input));
  }

  saveElements(actor: ActorContext, input: SaveElementsInput): OntologyModelRecord {
    assertPermission(actor, 'FUNC-01');
    return this.store.transaction((uow) => new OntologyModelService(uow).saveElements(actor, input));
  }

  /** FUNC-02 → B-03 */
  validateModel(actor: ActorContext, input: ValidateModelInput): ValidationResultView {
    assertPermission(actor, 'FUNC-02');
    return this.store.transaction((uow) => new ValidationService(uow).validate(actor, input));
  }

  /** FUNC-03 → B-01 → B-02 */
  publishModel(actor: ActorContext, input: PublishModelInput): PublishModelResult {
    assertPermission(actor, 'FUNC-03');
    return this.store.transaction((uow) => {
      const model = new OntologyModelService(uow).applyPublish(
        actor,
        input.modelCode,
        input.releaseVersionNo,
      );
      const { release, entries } = this.releaseService(uow).createRelease(actor, input);
      return { model, release, semanticEntryCount: entries.length };
    });
  }

  /** FUNC-04 → B-04 → B-05 → B-06（事件） */
  archiveModel(actor: ActorContext, input: ArchiveModelInput): ArchiveModelResult {
    assertPermission(actor, 'FUNC-04');
    return this.store.transaction((uow) => {
      const model = new OntologyModelService(uow).archiveModel(actor, input);
      const linkage = this.releaseService(uow).archiveReleasesOfModel(
        actor,
        input.modelCode,
      );
      return {
        model,
        archivedReleaseCodes: linkage.archivedReleaseCodes,
        invalidatedEntryCount: linkage.invalidatedEntryCount,
      };
    });
  }

  /** FUNC-27 → B-05 → B-06（事件） */
  transitionRelease(actor: ActorContext, input: ReleaseTransitionInput): ReleaseTransitionResult {
    assertPermission(actor, 'FUNC-27');
    return this.store.transaction((uow) =>
      this.releaseService(uow).transitionRelease(actor, input),
    );
  }

  deleteDraft(actor: ActorContext, input: DeleteDraftInput): DeleteDraftResult {
    assertPermission(actor, 'FUNC-28');
    return this.store.transaction((uow) => new OntologyModelService(uow).deleteDraft(actor, input));
  }

  importYaml(actor: ActorContext, input: ImportYamlInput): ImportYamlResult {
    assertPermission(actor, 'FUNC-05');
    return this.store.transaction((uow) => new OntologyYamlService(uow).importYaml(actor, input));
  }

  exportYaml(actor: ActorContext, input: ExportYamlInput): ExportYamlResult {
    assertPermission(actor, 'FUNC-05');
    return this.store.transaction((uow) => new OntologyYamlService(uow).exportYaml(actor, input));
  }

  /** Q-01 / REP-01 只读查询 */
  queryAssetList(actor: ActorContext, input: AssetQueryInput = {}): AssetQueryResult {
    assertPermission(actor, 'Q-01');
    return new OntologyQueryService(this.store).queryAssetList(input);
  }

  /** Q-01 资产清单导出（OPEN-04）：过滤后全量结果集，CSV/XLSX 真实字节 */
  exportAssetList(actor: ActorContext, input: AssetExportInput): AssetExportView {
    assertPermission(actor, 'Q-01');
    return new AssetExportService(this.store).exportAssetList(input);
  }

  /** UI 支撑读接口：MU S01 grdList / S03 pslModel 候选（PERM-FUNC-01） */
  listModels(actor: ActorContext, input: PageInput = {}): PagedView<OntologyModelView> {
    assertPermission(actor, 'FUNC-01');
    return new OntologyReadService(this.store).listModels(input);
  }

  /** UI 支撑读接口：MU S02 主表 + grdElements 从表（PERM-FUNC-01） */
  getModelDetail(actor: ActorContext, input: ModelDetailInput): OntologyModelView {
    assertPermission(actor, 'FUNC-01');
    return new OntologyReadService(this.store).getModelDetail(input);
  }

  /** UI 支撑读接口：MU S03 grdList（PERM-FUNC-03） */
  listReleases(actor: ActorContext, input: ListReleasesInput = {}): PagedView<OntologyReleaseView> {
    assertPermission(actor, 'FUNC-03');
    return new OntologyReadService(this.store).listReleases(input);
  }

  /** SUPP-D1-EVO-02 维护元素演化标记（FUNC-01 增补入口，EVO-01~03 校验后才落库） */
  saveEvolution(actor: ActorContext, input: SaveEvolutionInput): SaveEvolutionResult {
    assertPermission(actor, 'FUNC-01');
    return this.store.transaction((uow) => new OntologyEvolutionService(uow).saveEvolution(actor, input));
  }

  /** SUPP-D1-EVO-01/04 按发布版本查询运行时制品（Q-01） */
  getRuntimeArtifact(actor: ActorContext, input: RuntimeArtifactInput): OntologyRuntimeArtifactView {
    assertPermission(actor, 'Q-01');
    return new OntologyArtifactService(this.store).getArtifact(input);
  }

  /** SUPP-D1-EVO-04 导出运行时制品规范化 JSON 文本（Q-01） */
  exportRuntimeArtifact(actor: ActorContext, input: RuntimeArtifactInput): RuntimeArtifactExportResult {
    assertPermission(actor, 'Q-01');
    return new OntologyArtifactService(this.store).exportArtifact(input);
  }

  /** SUPP-D1-EVO-03 两个发布版本的差异比对（Q-01） */
  diffReleases(actor: ActorContext, input: ReleaseDiffInput): OntologyReleaseDiffView {
    assertPermission(actor, 'Q-01');
    return new OntologyDiffService(this.store).diffReleases(input);
  }

  /** SUPP-D1-EVO-03 变更影响分析（Q-01）：跨域只读端口未装配时对应段显式标注为空 */
  analyzeImpact(actor: ActorContext, input: ImpactAnalyzeInput): OntologyImpactView {
    assertPermission(actor, 'Q-01');
    return new OntologyImpactService(
      new OntologyDiffService(this.store),
      this.impactPorts.knowledge,
      this.impactPorts.agentApp,
    ).analyzeImpact(input);
  }
}