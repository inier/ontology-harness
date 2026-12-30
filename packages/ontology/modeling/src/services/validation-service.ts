import {
  ELEMENT_TYPES,
  ENABLED_STATUSES,
  touchRecord,
  type ValidationConclusion,
} from '@ontology-harness/contracts';
import type { ActorContext, ValidateModelInput } from '../dtos/index.js';
import {
  activeElements,
  assertModelMutable,
  parseRelatedKeys,
  type OntologyElementDefinition,
  type OntologyModelRecord,
} from '../models/ontology-model.js';
import {
  serializeValidationReport,
  type OntologyValidationRecord,
  type ValidationCheckItem,
} from '../models/ontology-validation.js';
import type { OntologyStore } from '../repository/repository.js';
import { checkInv01, checkInv16, checkInv17 } from '../rules/ontology-invariants.js';
import { checkRef02, checkRef03 } from '../rules/ref-rules.js';
import { checkValidationInvariants } from '../rules/validation-invariants.js';
import { messagesOf, throwIfViolations } from '../rules/types.js';
import { contextOf, nowOf, requireModel, uniqueCode, withBase } from './support.js';

/** FUNC-02 校验项固定 6 项，保证 INV-02/INV-03 可判定（需求 2.2.1 操作步骤 2） */
export const VALIDATION_CHECK_ITEMS = [
  '元素结构完整性',
  '元素标识唯一性（INV-01）',
  '链接类型端点有效性（INV-16）',
  '引用定义有效性（INV-17）',
  '接口实现一致性',
  '操作类型写回目标与函数引用有效',
] as const;

export interface ValidationResultView {
  modelCode: string;
  validationCode: string;
  totalCheckItems: number;
  passedCheckItems: number;
  validationConclusion: ValidationConclusion;
  checkItems: ValidationCheckItem[];
}

function checkStructure(elements: readonly OntologyElementDefinition[]): string[] {
  const violations: string[] = [];
  // 子实体基数 ONE_OR_MORE（yaml/m1 OntologyElementDefinition.cardinality）
  if (elements.length === 0) {
    violations.push('本体模型至少需要一个本体元素定义');
  }
  for (const element of elements) {
    if (!ELEMENT_TYPES.includes(element.elementType)) {
      violations.push(`元素「${element.elementKey}」的元素类型不在模型枚举范围内`);
    }
    if (!ENABLED_STATUSES.includes(element.enabledStatus)) {
      violations.push(`元素「${element.elementKey}」的启用状态不在模型枚举范围内`);
    }
    if (element.elementKey.trim().length === 0) {
      violations.push('元素标识不能为空');
    }
    if (element.elementName.trim().length === 0) {
      violations.push(`元素「${element.elementKey}」的元素名称不能为空`);
    }
    if (element.definitionContent.trim().length === 0) {
      violations.push(`元素「${element.elementKey}」的定义内容不能为空`);
    }
  }
  return violations;
}

function checkInterfaceConsistency(elements: readonly OntologyElementDefinition[]): string[] {
  const violations: string[] = [];
  const objectKeys = new Set(
    elements.filter((element) => element.elementType === '对象类型').map((element) => element.elementKey),
  );
  for (const element of elements) {
    if (element.elementType !== '接口') continue;
    if (!element.parentDefKey || !objectKeys.has(element.parentDefKey)) {
      violations.push(`接口「${element.elementKey}」必须挂载在同一模型的对象类型上`);
      continue;
    }
    const ownedProperties = new Set(
      elements
        .filter(
          (item) => item.elementType === '属性类型' && item.parentDefKey === element.parentDefKey,
        )
        .map((item) => item.elementKey),
    );
    for (const required of parseRelatedKeys(element.relatedDefKey)) {
      if (!ownedProperties.has(required)) {
        violations.push(
          `接口「${element.elementKey}」声明的属性「${required}」不属于对象类型「${element.parentDefKey}」`,
        );
      }
    }
  }
  return violations;
}

function checkActionAndFunctionReferences(elements: readonly OntologyElementDefinition[]): string[] {
  const violations: string[] = [];
  const objectKeys = new Set(
    elements.filter((element) => element.elementType === '对象类型').map((element) => element.elementKey),
  );
  const allKeys = new Set(elements.map((element) => element.elementKey));
  for (const element of elements) {
    if (element.elementType === '操作类型') {
      if (!element.parentDefKey || !objectKeys.has(element.parentDefKey)) {
        violations.push(`操作类型「${element.elementKey}」必须挂载在同一模型的对象类型上`);
        continue;
      }
      const ownedProperties = new Set(
        elements
          .filter(
            (item) => item.elementType === '属性类型' && item.parentDefKey === element.parentDefKey,
          )
          .map((item) => item.elementKey),
      );
      for (const writeBack of parseRelatedKeys(element.relatedDefKey)) {
        if (!ownedProperties.has(writeBack)) {
          violations.push(
            `操作类型「${element.elementKey}」的写回目标属性「${writeBack}」不属于对象类型「${element.parentDefKey}」`,
          );
        }
      }
    }
    if (element.elementType === '函数') {
      for (const referenced of parseRelatedKeys(element.relatedDefKey)) {
        if (!allKeys.has(referenced)) {
          violations.push(`函数「${element.elementKey}」引用的定义「${referenced}」不存在于同一模型`);
        }
      }
    }
  }
  return violations;
}

export function runValidationChecks(model: OntologyModelRecord): ValidationCheckItem[] {
  const elements = activeElements(model);
  const results: string[][] = [
    checkStructure(elements),
    messagesOf(checkInv01(elements)),
    messagesOf(checkInv16(elements)),
    messagesOf(checkInv17(elements)),
    checkInterfaceConsistency(elements),
    checkActionAndFunctionReferences(elements),
  ];
  return VALIDATION_CHECK_ITEMS.map((checkItem, index) => {
    const violations = results[index] ?? [];
    return { checkItem, passed: violations.length === 0, violations };
  });
}

/** FUNC-02 触发本体校验（owner AGG-ONTOLOGY-MODEL），同步联动 B-03 记录校验结果 */
export class ValidationService {
  constructor(private readonly store: OntologyStore) {}

  validate(actor: ActorContext, input: ValidateModelInput): ValidationResultView {
    const ctx = contextOf(actor);
    const model = requireModel(this.store, input.modelCode);
    assertModelMutable(model, 'FUNC-02');

    const checkItems = runValidationChecks(model);
    const totalCheckItems = checkItems.length;
    const passedCheckItems = checkItems.filter((item) => item.passed).length;
    const validationConclusion: ValidationConclusion =
      passedCheckItems === totalCheckItems ? '通过' : '不通过';

    const record = this.recordValidation(actor, {
      modelCode: model.modelCode,
      totalCheckItems,
      passedCheckItems,
      validationConclusion,
      checkItems,
    });

    const updated = touchRecord({ ...model, latestValidationResult: validationConclusion }, ctx);
    this.store.models.update(updated);

    return {
      modelCode: model.modelCode,
      validationCode: record.validationCode,
      totalCheckItems,
      passedCheckItems,
      validationConclusion,
      checkItems,
    };
  }

  /** B-03 记录本体校验结果（owner AGG-ONTOLOGY-VALIDATION，只增不改） */
  recordValidation(
    actor: ActorContext,
    input: {
      modelCode: string;
      totalCheckItems: number;
      passedCheckItems: number;
      validationConclusion: ValidationConclusion;
      checkItems: readonly ValidationCheckItem[];
    },
  ): OntologyValidationRecord {
    const ctx = contextOf(actor);
    const counts = {
      modelCode: input.modelCode,
      totalCheckItems: input.totalCheckItems,
      passedCheckItems: input.passedCheckItems,
      validationConclusion: input.validationConclusion,
    };
    throwIfViolations([
      ...checkRef02(input.totalCheckItems),
      ...checkRef03(input.passedCheckItems),
      ...checkValidationInvariants(counts),
    ]);

    const validationCode = uniqueCode(
      'VAL',
      this.store.validations.listAll().map((item) => item.validationCode),
    );
    const record: OntologyValidationRecord = {
      ...withBase(ctx, 'validation'),
      validationCode,
      modelCode: input.modelCode,
      validationTime: nowOf(actor),
      totalCheckItems: input.totalCheckItems,
      passedCheckItems: input.passedCheckItems,
      validationConclusion: input.validationConclusion,
      validationReport: serializeValidationReport(input.checkItems),
    };
    this.store.validations.insert(record);
    return record;
  }
}