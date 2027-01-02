import {
  DomainError,
  ERROR_CODES,
  markDeleted,
  normalizeEvolution,
  touchRecord,
} from '@ontology-harness/contracts';
import type {
  ActorContext,
  ArchiveModelInput,
  CreateModelInput,
  DeleteDraftInput,
  ElementInput,
  SaveElementsInput,
  UpdateModelInput,
} from '../dtos/index.js';
import {
  activeElements,
  assertModelMutable,
  assertModelTransition,
  type OntologyElementDefinition,
  type OntologyModelRecord,
} from '../models/ontology-model.js';
import type { OntologyStore } from '../repository/repository.js';
import { checkEvolutionInvariants } from '../rules/evolution-invariants.js';
import { checkOntologyInvariants } from '../rules/ontology-invariants.js';
import { evaluateR06 } from '../rules/r06-publish-admission.js';
import { checkRef01 } from '../rules/ref-rules.js';
import { throwIfViolations } from '../rules/types.js';
import {
  buildElement,
  contextOf,
  modelCodes,
  releasesOfModel,
  requireModel,
  requireNonEmpty,
  uniqueCode,
  withBase,
} from './support.js';

export interface DeleteDraftResult {
  modelCode: string;
  deletedElementCount: number;
  deletedValidationCount: number;
}

/** FUNC-01 维护 / FUNC-03 发布模型侧 / FUNC-04 归档 / FUNC-28 删除草稿：一个行为只改一个聚合（约束 4） */
export class OntologyModelService {
  constructor(private readonly store: OntologyStore) {}

  createModel(actor: ActorContext, input: CreateModelInput): OntologyModelRecord {
    const ctx = contextOf(actor);
    const modelName = requireNonEmpty(input.modelName, '模型名称不能为空', 'modelName');
    const businessDomain = requireNonEmpty(input.businessDomain, '业务域不能为空', 'businessDomain');
    throwIfViolations(checkRef01(modelName));
    this.assertModelNameUnique(modelName);

    const modelCode = uniqueCode('MDL', modelCodes(this.store));
    const takenCodes: string[] = [];
    const elements = (input.elementDefinitions ?? []).map((element) => {
      const built = buildElement(ctx, modelCode, element, takenCodes);
      takenCodes.push(built.definitionCode);
      return built;
    });
    throwIfViolations([...checkOntologyInvariants(elements), ...checkEvolutionInvariants(elements)]);

    const record: OntologyModelRecord = {
      ...withBase(ctx, 'model'),
      modelCode,
      modelName,
      businessDomain,
      modelDescription: input.modelDescription,
      currentStatus: '草稿',
      latestValidationResult: '未校验',
      businessOwner: input.businessOwner,
      elementDefinitions: elements,
    };
    this.store.models.insert(record);
    return record;
  }

  updateModel(actor: ActorContext, input: UpdateModelInput): OntologyModelRecord {
    const ctx = contextOf(actor);
    const model = requireModel(this.store, input.modelCode);
    assertModelMutable(model, 'FUNC-01');

    let next = model;
    if (input.modelName !== undefined) {
      throwIfViolations(checkRef01(input.modelName));
      this.assertModelNameUnique(input.modelName, model.modelCode);
      next = { ...next, modelName: input.modelName };
    }
    if (input.businessDomain !== undefined) {
      next = {
        ...next,
        businessDomain: requireNonEmpty(input.businessDomain, '业务域不能为空', 'businessDomain'),
      };
    }
    if (input.modelDescription !== undefined) next = { ...next, modelDescription: input.modelDescription };
    if (input.businessOwner !== undefined) next = { ...next, businessOwner: input.businessOwner };

    const updated = touchRecord(next, ctx);
    this.store.models.update(updated);
    return updated;
  }

  saveElements(actor: ActorContext, input: SaveElementsInput): OntologyModelRecord {
    const ctx = contextOf(actor);
    const model = requireModel(this.store, input.modelCode);
    assertModelMutable(model, 'FUNC-01');

    const mode = input.mode ?? 'merge';
    const takenCodes = model.elementDefinitions.map((element) => element.definitionCode);
    const working = [...model.elementDefinitions];
    const touchedCodes = new Set<string>();

    for (const elementInput of input.elementDefinitions) {
      const index = this.findElementIndex(working, elementInput);
      if (index >= 0) {
        const existing = working[index] as OntologyElementDefinition;
        const merged = touchRecord(this.applyElementInput(existing, elementInput), ctx);
        working[index] = merged;
        touchedCodes.add(merged.definitionCode);
      } else {
        const built = buildElement(ctx, model.modelCode, elementInput, takenCodes);
        takenCodes.push(built.definitionCode);
        working.push(built);
        touchedCodes.add(built.definitionCode);
      }
    }

    // replace 模式：本次未覆盖的既有有效定义按逻辑删除处理，实现整体覆盖语义
    if (mode === 'replace') {
      for (let index = 0; index < working.length; index += 1) {
        const element = working[index] as OntologyElementDefinition;
        if (element.flag === 0 && !touchedCodes.has(element.definitionCode)) {
          working[index] = markDeleted(element, ctx);
        }
      }
    }

    const activeWorking = working.filter((element) => element.flag === 0);
    throwIfViolations([
      ...checkOntologyInvariants(activeWorking),
      ...checkEvolutionInvariants(activeWorking),
    ]);

    // yaml FUNC-01 未规定编辑元素后重置最近校验结论，此处保持原值（见 README 残留风险）
    const updated = touchRecord({ ...model, elementDefinitions: working }, ctx);
    this.store.models.update(updated);
    return updated;
  }

  /** FUNC-03 模型侧后置条件：R-06 准入 + 状态迁移 + 回填当前版本号（B-01/B-02 由应用层编排） */
  applyPublish(actor: ActorContext, modelCode: string, releaseVersionNo: string): OntologyModelRecord {
    const ctx = contextOf(actor);
    const model = requireModel(this.store, modelCode);
    throwIfViolations(evaluateR06(model).violations);
    if (activeElements(model).length === 0) {
      throw new DomainError(
        ERROR_CODES.PRECONDITION_FAILED,
        '本体模型至少需要一个本体元素定义',
        { behaviorRef: 'FUNC-03', modelCode },
      );
    }
    assertModelTransition(model.currentStatus, '已发布', 'FUNC-03');
    const updated = touchRecord(
      { ...model, currentStatus: '已发布' as const, currentVersionNo: releaseVersionNo },
      ctx,
    );
    this.store.models.update(updated);
    return updated;
  }

  /** FUNC-04 归档模型（B-04/B-05/B-06 联动由应用层编排） */
  archiveModel(actor: ActorContext, input: ArchiveModelInput): OntologyModelRecord {
    const ctx = contextOf(actor);
    const model = requireModel(this.store, input.modelCode);
    assertModelTransition(model.currentStatus, '已归档', 'FUNC-04');
    const updated = touchRecord({ ...model, currentStatus: '已归档' as const }, ctx);
    this.store.models.update(updated);
    return updated;
  }

  /** FUNC-05 导入后置条件：最近校验结论重置为未校验 */
  resetValidationAfterImport(actor: ActorContext, modelCode: string): OntologyModelRecord {
    const ctx = contextOf(actor);
    const model = requireModel(this.store, modelCode);
    const updated = touchRecord({ ...model, latestValidationResult: '未校验' as const }, ctx);
    this.store.models.update(updated);
    return updated;
  }

  deleteDraft(actor: ActorContext, input: DeleteDraftInput): DeleteDraftResult {
    const ctx = contextOf(actor);
    const model = requireModel(this.store, input.modelCode);
    if (model.currentStatus !== '草稿') {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '仅草稿状态的本体模型允许删除', {
        behaviorRef: 'FUNC-28',
        modelCode: model.modelCode,
        currentStatus: model.currentStatus,
      });
    }
    if (releasesOfModel(this.store, model.modelCode).length > 0) {
      throw new DomainError(
        ERROR_CODES.PRECONDITION_FAILED,
        '存在发布版本的本体模型不得删除，只能归档',
        { behaviorRef: 'FUNC-28', modelCode: model.modelCode },
      );
    }

    const elements = activeElements(model);
    const deletedModel = markDeleted(
      { ...model, elementDefinitions: model.elementDefinitions.map((element) => markDeleted(element, ctx)) },
      ctx,
    );
    this.store.models.update(deletedModel);

    const validations = this.store.validations.list().filter((item) => item.modelCode === model.modelCode);
    for (const validation of validations) {
      this.store.validations.update(markDeleted(validation, ctx));
    }

    return {
      modelCode: model.modelCode,
      deletedElementCount: elements.length,
      deletedValidationCount: validations.length,
    };
  }

  private assertModelNameUnique(modelName: string, excludeModelCode?: string): void {
    const duplicated = this.store.models
      .list()
      .some((model) => model.modelName === modelName && model.modelCode !== excludeModelCode);
    if (duplicated) {
      throw new DomainError(ERROR_CODES.DUPLICATE_CODE, '本体模型名称不可重复', {
        attribute: 'modelName',
        modelName,
      });
    }
  }

  private findElementIndex(
    working: readonly OntologyElementDefinition[],
    input: ElementInput,
  ): number {
    if (input.definitionCode !== undefined) {
      const byCode = working.findIndex(
        (element) => element.definitionCode === input.definitionCode && element.flag === 0,
      );
      if (byCode >= 0) return byCode;
    }
    return working.findIndex(
      (element) =>
        element.flag === 0 &&
        element.elementType === input.elementType &&
        element.elementKey === input.elementKey,
    );
  }

  private applyElementInput(
    existing: OntologyElementDefinition,
    input: ElementInput,
  ): OntologyElementDefinition {
    const merged: OntologyElementDefinition = {
      ...existing,
      elementType: input.elementType,
      elementKey: requireNonEmpty(input.elementKey, '元素标识不能为空', 'elementKey'),
      elementName: requireNonEmpty(input.elementName, '元素名称不能为空', 'elementName'),
      parentDefKey: input.parentDefKey,
      relatedDefKey: input.relatedDefKey,
      definitionContent: requireNonEmpty(input.definitionContent, '定义内容不能为空', 'definitionContent'),
      enabledStatus: input.enabledStatus ?? existing.enabledStatus,
      sortOrder: input.sortOrder,
    };
    // 未给 evolution 表示保持原标记；给空对象表示清除全部标记
    const evolution =
      input.evolution === undefined ? existing.evolution : normalizeEvolution(input.evolution);
    if (evolution === undefined) {
      delete merged.evolution;
    } else {
      merged.evolution = evolution;
    }
    return merged;
  }
}