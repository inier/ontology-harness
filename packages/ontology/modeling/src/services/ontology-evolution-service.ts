import {
  DomainError,
  ELEMENT_TYPES,
  ERROR_CODES,
  normalizeEvolution,
  touchRecord,
  type ElementType,
  type OntologyEvolutionMetadata,
} from '@ontology-harness/contracts';
import type { ActorContext, SaveEvolutionInput } from '../dtos/index.js';
import { assertModelMutable, type OntologyElementDefinition } from '../models/ontology-model.js';
import type { OntologyStore } from '../repository/repository.js';
import { checkEvolutionInvariants } from '../rules/evolution-invariants.js';
import { throwIfViolations } from '../rules/types.js';
import { contextOf, requireModel, requireNonEmpty } from './support.js';

export interface SaveEvolutionResult {
  modelCode: string;
  elementType: ElementType;
  elementKey: string;
  evolution?: OntologyEvolutionMetadata;
  element: OntologyElementDefinition;
}

/**
 * SUPP-D1-EVO-02 演化标记维护（FUNC-01 增补入口）。
 *
 * 只改元素演化标记，不改定义内容、不改模型状态、不重置最近校验结论（与 saveElements 同口径）。
 * 已归档模型只读；标记必须通过 EVO-01~03 校验后才落库，违反时整体不写入。
 */
export class OntologyEvolutionService {
  constructor(private readonly store: OntologyStore) {}

  saveEvolution(actor: ActorContext, input: SaveEvolutionInput): SaveEvolutionResult {
    const ctx = contextOf(actor);
    const model = requireModel(this.store, input.modelCode);
    assertModelMutable(model, 'FUNC-01');

    if (!ELEMENT_TYPES.includes(input.elementType)) {
      throw new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, '元素类型取值不在模型枚举范围内', {
        attribute: 'elementType',
        value: input.elementType,
      });
    }
    const elementKey = requireNonEmpty(input.elementKey, '元素标识不能为空', 'elementKey');
    const index = model.elementDefinitions.findIndex(
      (element) =>
        element.flag === 0 && element.elementType === input.elementType && element.elementKey === elementKey,
    );
    if (index < 0) {
      throw new DomainError(ERROR_CODES.NOT_FOUND, '本体元素定义不存在或已删除', {
        modelCode: model.modelCode,
        elementType: input.elementType,
        elementKey,
      });
    }

    const nextElement: OntologyElementDefinition = { ...(model.elementDefinitions[index] as OntologyElementDefinition) };
    // 省略 evolution 表示保留既有标记（与 saveElements 同口径）；给空对象表示清除全部标记
    if (input.evolution !== undefined) {
      const evolution = normalizeEvolution(input.evolution);
      if (evolution === undefined) {
        delete nextElement.evolution;
      } else {
        nextElement.evolution = evolution;
      }
    }

    const working = [...model.elementDefinitions];
    working[index] = touchRecord(nextElement, ctx);
    throwIfViolations(checkEvolutionInvariants(working.filter((element) => element.flag === 0)));

    const updated = touchRecord({ ...model, elementDefinitions: working }, ctx);
    this.store.models.update(updated);
    const stored = updated.elementDefinitions[index] as OntologyElementDefinition;
    return {
      modelCode: model.modelCode,
      elementType: stored.elementType,
      elementKey: stored.elementKey,
      ...(stored.evolution === undefined ? {} : { evolution: stored.evolution }),
      element: stored,
    };
  }
}
