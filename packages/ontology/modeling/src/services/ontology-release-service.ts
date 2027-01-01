import {
  DomainError,
  ERROR_CODES,
  EventOnlyAgentAppBindingPort,
  touchRecord,
  type AgentAppBindingPort,
  type DomainEventSink,
  type OntologyReleaseInvalidatedEvent,
  type ReleaseStatus,
} from '@ontology-harness/contracts';
import type { ActorContext, PublishModelInput, ReleaseTransitionInput } from '../dtos/index.js';
import {
  activeElements,
  type OntologyElementDefinition,
  type OntologyModelRecord,
} from '../models/ontology-model.js';
import {
  assertReleaseNotDeleted,
  assertReleaseTransition,
  type OntologyReleaseRecord,
} from '../models/ontology-release.js';
import { assertEntryTransition, type SemanticEntryRecord } from '../models/semantic-entry.js';
import type { OntologyStore } from '../repository/repository.js';
import { checkEvolutionInvariants } from '../rules/evolution-invariants.js';
import { checkInv04 } from '../rules/release-invariants.js';
import { evaluateR06 } from '../rules/r06-publish-admission.js';
import { checkInv05, checkInv06 } from '../rules/semantic-invariants.js';
import { throwIfViolations } from '../rules/types.js';
import { compileOntologySchema, type CompiledOntologySchema } from './ontology-schema-compiler.js';
import {
  contextOf,
  nowOf,
  releasesOfModel,
  requireModel,
  requireNonEmpty,
  requireRelease,
  uniqueCode,
  withBase,
} from './support.js';

export interface VersionSnapshot {
  modelCode: string;
  modelName: string;
  businessDomain: string;
  modelDescription?: string;
  releaseVersionNo: string;
  elementDefinitions: OntologyElementDefinition[];
  compiledSchema: CompiledOntologySchema;
}

export interface CreateReleaseResult {
  release: OntologyReleaseRecord;
  entries: SemanticEntryRecord[];
}

export interface ReleaseTransitionResult {
  releaseCode: string;
  releaseStatus: ReleaseStatus;
  invalidatedEntryCount: number;
}

export interface ArchiveReleasesResult {
  modelCode: string;
  archivedReleaseCodes: string[];
  invalidatedEntryCount: number;
}

export function buildVersionSnapshot(
  model: OntologyModelRecord,
  releaseVersionNo: string,
): VersionSnapshot {
  return {
    modelCode: model.modelCode,
    modelName: model.modelName,
    businessDomain: model.businessDomain,
    modelDescription: model.modelDescription,
    releaseVersionNo,
    elementDefinitions: activeElements(model),
    compiledSchema: compileOntologySchema(model),
  };
}

export function parseVersionSnapshot(release: OntologyReleaseRecord): VersionSnapshot {
  return JSON.parse(release.versionSnapshot) as VersionSnapshot;
}

/**
 * AGG-ONTOLOGY-RELEASE / AGG-SEMANTIC-ENTRY 侧行为：
 * B-01 创建并生效发布版本 → B-02 登记语义条目；
 * FUNC-27 下线/归档 → B-05 失效语义条目 → B-06 跨域端口（D4 非目标，默认端口只发事件）。
 * B-06 端口在同一事务内每个受影响版本调用一次，端口抛错则整体回滚。
 */
export class OntologyReleaseService {
  private readonly agentAppPort: AgentAppBindingPort;

  constructor(
    private readonly store: OntologyStore,
    eventSink: DomainEventSink,
    agentAppPort?: AgentAppBindingPort,
  ) {
    this.agentAppPort = agentAppPort ?? new EventOnlyAgentAppBindingPort(eventSink);
  }

  /** B-01 创建并生效本体发布版本（appliedRules R-06），同步触发 B-02 */
  createRelease(actor: ActorContext, input: PublishModelInput): CreateReleaseResult {
    const ctx = contextOf(actor);
    const model = requireModel(this.store, input.modelCode);
    throwIfViolations(evaluateR06(model).violations);

    const releaseVersionNo = requireNonEmpty(
      input.releaseVersionNo,
      '发布版本号不能为空',
      'releaseVersionNo',
    );
    throwIfViolations(
      checkInv04(model.modelCode, releaseVersionNo, this.store.releases.listAll()),
    );
    // SUPP-D1-EVO-02：演化标记随快照冻结，发布前必须满足 EVO-01~03
    throwIfViolations(checkEvolutionInvariants(activeElements(model)));

    const releaseCode = uniqueCode(
      'REL',
      this.store.releases.listAll().map((item) => item.releaseCode),
    );
    const release: OntologyReleaseRecord = {
      ...withBase(ctx, 'release'),
      releaseCode,
      modelCode: model.modelCode,
      releaseVersionNo,
      versionSnapshot: JSON.stringify(buildVersionSnapshot(model, releaseVersionNo)),
      releaseNote: input.releaseNote,
      releaseTime: nowOf(actor),
      releaseStatus: '可用',
    };
    this.store.releases.insert(release);

    const entries = this.registerSemanticEntries(actor, release, activeElements(model));
    return { release, entries };
  }

  /** B-02 登记语义注册表条目（前置：发布版本状态=可用） */
  registerSemanticEntries(
    actor: ActorContext,
    release: OntologyReleaseRecord,
    elements: readonly OntologyElementDefinition[],
  ): SemanticEntryRecord[] {
    const ctx = contextOf(actor);
    if (release.releaseStatus !== '可用') {
      throw new DomainError(
        ERROR_CODES.PRECONDITION_FAILED,
        '仅可用的本体发布版本允许登记语义注册表条目',
        { behaviorRef: 'B-02', releaseCode: release.releaseCode, releaseStatus: release.releaseStatus },
      );
    }

    const takenCodes = this.store.entries.listAll().map((item) => item.entryCode);
    const entries: SemanticEntryRecord[] = elements.map((element) => {
      const entryCode = uniqueCode('ENT', takenCodes);
      takenCodes.push(entryCode);
      return {
        ...withBase(ctx, 'entry'),
        entryCode,
        releaseCode: release.releaseCode,
        modelCode: release.modelCode,
        elementType: element.elementType,
        semanticName: element.elementName,
        semanticKey: element.elementKey,
        semanticDescription: element.definitionContent,
        entryStatus: '有效',
      };
    });

    const existing = this.store.entries.list().filter((item) => item.releaseCode === release.releaseCode);
    throwIfViolations([
      ...entries.flatMap((entry) => checkInv05(entry, release)),
      ...checkInv06([...existing, ...entries]),
    ]);

    for (const entry of entries) {
      this.store.entries.insert(entry);
    }
    return entries;
  }

  /** FUNC-27 下线/归档发布版本，同步触发 B-05 与 B-06 */
  transitionRelease(actor: ActorContext, input: ReleaseTransitionInput): ReleaseTransitionResult {
    const ctx = contextOf(actor);
    const release = requireRelease(this.store, input.releaseCode);
    assertReleaseNotDeleted(release);

    const target: ReleaseStatus = input.action === '下线' ? '已停用' : '已归档';
    assertReleaseTransition(release.releaseStatus, target, 'FUNC-27');

    const updated = touchRecord({ ...release, releaseStatus: target }, ctx);
    this.store.releases.update(updated);

    const invalidatedEntryCount = this.invalidateEntries(actor, updated, 'B-05');
    this.emitInvalidated(updated, 'FUNC-27', nowOf(actor));

    return {
      releaseCode: updated.releaseCode,
      releaseStatus: updated.releaseStatus,
      invalidatedEntryCount,
    };
  }

  /** B-04 归档本体模型发布版本（前置：所属模型状态=已归档），同步触发 B-05 与 B-06 */
  archiveReleasesOfModel(actor: ActorContext, modelCode: string): ArchiveReleasesResult {
    const ctx = contextOf(actor);
    const model = requireModel(this.store, modelCode);
    if (model.currentStatus !== '已归档') {
      throw new DomainError(
        ERROR_CODES.PRECONDITION_FAILED,
        '仅已归档的本体模型允许联动归档其发布版本',
        { behaviorRef: 'B-04', modelCode, currentStatus: model.currentStatus },
      );
    }

    const archivedReleaseCodes: string[] = [];
    let invalidatedEntryCount = 0;
    for (const release of releasesOfModel(this.store, modelCode)) {
      if (release.releaseStatus === '已归档') continue;
      assertReleaseTransition(release.releaseStatus, '已归档', 'B-04');
      const updated = touchRecord({ ...release, releaseStatus: '已归档' as ReleaseStatus }, ctx);
      this.store.releases.update(updated);
      archivedReleaseCodes.push(updated.releaseCode);
      invalidatedEntryCount += this.invalidateEntries(actor, updated, 'B-05');
      this.emitInvalidated(updated, 'B-04', nowOf(actor));
    }

    return { modelCode, archivedReleaseCodes, invalidatedEntryCount };
  }

  /** B-05 失效语义注册表条目（前置：所属版本状态∈{已停用,已归档}） */
  invalidateEntries(
    actor: ActorContext,
    release: OntologyReleaseRecord,
    behaviorRef: string,
  ): number {
    const ctx = contextOf(actor);
    if (release.releaseStatus !== '已停用' && release.releaseStatus !== '已归档') {
      throw new DomainError(
        ERROR_CODES.PRECONDITION_FAILED,
        '仅已停用或已归档的发布版本允许失效语义注册表条目',
        { behaviorRef, releaseCode: release.releaseCode, releaseStatus: release.releaseStatus },
      );
    }
    const entries = this.store.entries
      .list()
      .filter((entry) => entry.releaseCode === release.releaseCode && entry.entryStatus === '有效');
    for (const entry of entries) {
      assertEntryTransition(entry.entryStatus, '失效', behaviorRef);
      this.store.entries.update(touchRecord({ ...entry, entryStatus: '失效' as const }, ctx));
    }
    return entries.length;
  }

  private emitInvalidated(
    release: OntologyReleaseRecord,
    triggeredBy: OntologyReleaseInvalidatedEvent['triggeredBy'],
    occurredAt: string,
  ): void {
    this.agentAppPort.invalidateBindings({
      behaviorRef: 'B-06',
      triggeredBy,
      releaseCode: release.releaseCode,
      modelCode: release.modelCode,
      releaseStatus: release.releaseStatus,
      occurredAt,
    });
  }
}