import {
  DomainError,
  ERROR_CODES,
  LINK_ENDPOINT_SEPARATOR,
  RELATED_KEY_SEPARATOR,
  type BaseRecord,
  type ElementType,
  type EnabledStatus,
  type ModelStatus,
  type OntologyEvolutionMetadata,
  type ValidationResult,
} from '@ontology-harness/contracts';

/** AGG-ONTOLOGY-MODEL 的子实体 OntologyElementDefinition（yaml/m1 L73~L133） */
export interface OntologyElementDefinition extends BaseRecord {
  definitionCode: string;
  modelCode: string;
  elementType: ElementType;
  elementKey: string;
  elementName: string;
  parentDefKey?: string;
  relatedDefKey?: string;
  definitionContent: string;
  enabledStatus: EnabledStatus;
  sortOrder?: number;
  /** SUPP-D1-EVO-02 演化标记（yaml/m1 未建模，contracts 增补）；未标记时不写入 */
  evolution?: OntologyEvolutionMetadata;
}

/** AGG-ONTOLOGY-MODEL 聚合根（yaml/m1 L5~L71） */
export interface OntologyModelRecord extends BaseRecord {
  modelCode: string;
  modelName: string;
  businessDomain: string;
  modelDescription?: string;
  currentStatus: ModelStatus;
  currentVersionNo?: string;
  latestValidationResult: ValidationResult;
  businessOwner?: string;
  elementDefinitions: OntologyElementDefinition[];
}

/** 状态机 3.1.1：草稿→已发布→已归档；已发布可再发布；已归档为终态 */
export const MODEL_TRANSITIONS: Readonly<Record<ModelStatus, readonly ModelStatus[]>> = {
  草稿: ['已发布', '已归档'],
  已发布: ['已发布', '已归档'],
  已归档: [],
};

export function assertModelTransition(
  from: ModelStatus,
  to: ModelStatus,
  behaviorRef: string,
): void {
  if (!MODEL_TRANSITIONS[from].includes(to)) {
    throw new DomainError(
      ERROR_CODES.INVALID_STATE_TRANSITION,
      `本体模型不允许从「${from}」迁移到「${to}」`,
      { aggregate: 'AGG-ONTOLOGY-MODEL', behaviorRef, from, to },
    );
  }
}

/** 已归档模型只读：FUNC-01 维护、FUNC-02 校验、FUNC-03 发布均要求草稿或已发布 */
export function assertModelMutable(model: OntologyModelRecord, behaviorRef: string): void {
  if (model.currentStatus === '已归档') {
    throw new DomainError(
      ERROR_CODES.PRECONDITION_FAILED,
      '本体模型已归档，不可编辑、不可校验、不可发布',
      { aggregate: 'AGG-ONTOLOGY-MODEL', behaviorRef, modelCode: model.modelCode, currentStatus: model.currentStatus },
    );
  }
}

/** 链接类型 relatedDefKey 约定为「源对象类型标识->目标对象类型标识」 */
export function parseLinkEndpoints(relatedDefKey: string | undefined): [string, string] | undefined {
  if (!relatedDefKey) return undefined;
  const parts = relatedDefKey.split(LINK_ENDPOINT_SEPARATOR).map((part) => part.trim());
  if (parts.length !== 2) return undefined;
  const [source, target] = parts;
  if (!source || !target) return undefined;
  return [source, target];
}

/** 非链接类型 relatedDefKey 约定为逗号分隔的被引用定义标识 */
export function parseRelatedKeys(relatedDefKey: string | undefined): string[] {
  if (!relatedDefKey) return [];
  return relatedDefKey
    .split(RELATED_KEY_SEPARATOR)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

export function activeElements(model: OntologyModelRecord): OntologyElementDefinition[] {
  return model.elementDefinitions.filter((element) => element.flag === 0);
}