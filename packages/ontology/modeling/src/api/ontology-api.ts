import { InMemoryEventSink, type DomainEventSink } from '@ontology-harness/contracts';
import type {
  ActorContext,
  ArchiveModelInput,
  AssetQueryInput,
  CreateModelInput,
  DeleteDraftInput,
  ExportYamlInput,
  ImportYamlInput,
  PublishModelInput,
  ReleaseTransitionInput,
  SaveElementsInput,
  UpdateModelInput,
  ValidateModelInput,
} from '../dtos/index.js';
import type { OntologyModelRecord } from '../models/ontology-model.js';
import type { OntologyReleaseRecord } from '../models/ontology-release.js';
import type { OntologyStore } from '../repository/repository.js';
import { OntologyModelService, type DeleteDraftResult } from '../services/ontology-model-service.js';
import { OntologyQueryService, type AssetQueryResult } from '../services/ontology-query-service.js';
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

/**
 * 应用服务编排层：权限守卫在事务外，跨聚合联动在同一事务内同步执行，
 * 任一联动失败整体回滚（工单架构约束 4）。
 */
export class OntologyApi {
  readonly events: DomainEventSink;

  constructor(
    private readonly store: OntologyStore,
    events: DomainEventSink = new InMemoryEventSink(),
  ) {
    this.events = events;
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
      const { release, entries } = new OntologyReleaseService(uow, this.events).createRelease(actor, input);
      return { model, release, semanticEntryCount: entries.length };
    });
  }

  /** FUNC-04 → B-04 → B-05 → B-06（事件） */
  archiveModel(actor: ActorContext, input: ArchiveModelInput): ArchiveModelResult {
    assertPermission(actor, 'FUNC-04');
    return this.store.transaction((uow) => {
      const model = new OntologyModelService(uow).archiveModel(actor, input);
      const linkage = new OntologyReleaseService(uow, this.events).archiveReleasesOfModel(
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
      new OntologyReleaseService(uow, this.events).transitionRelease(actor, input),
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
  queryAssetList(actor: ActorContext, input: AssetQueryInput): AssetQueryResult {
    assertPermission(actor, 'Q-01');
    return new OntologyQueryService(this.store).queryAssetList(input);
  }
}