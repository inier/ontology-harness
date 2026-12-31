/**
 * B-09 本体抽取的 D1 侧输入端口契约（LJ-09：B-07 解析成功 → R-05 → B-09）。
 *
 * 抽取必须消费「已发布且可用」版本的编译 Schema（Palantir 对象类型→实体类型、
 * 属性类型→属性、链接类型→关系类型），不得直接读取 D1 草稿元素定义。
 * 本契约只声明形状与默认实现，D1 适配器在 ontology-modeling 包内实现，
 * 由组合根注入，避免 Host 包之间产生直接依赖（C-03）。
 */
export const ONTOLOGY_EXTRACTION_SCHEMA_PORT_KEY = 'ontologyExtractionSchema';

/** 属性类型编译结果（与 D1 CompiledProperty 结构兼容） */
export interface ExtractionProperty {
  readonly propertyKey: string;
  readonly propertyName: string;
  readonly ownerObjectKey?: string;
  readonly definitionContent: string;
  readonly enabledStatus: string;
}

/** 对象类型编译结果（与 D1 CompiledEntityType 结构兼容） */
export interface ExtractionEntityType {
  readonly objectKey: string;
  readonly objectName: string;
  readonly definitionContent: string;
  readonly enabledStatus: string;
  readonly properties: readonly ExtractionProperty[];
  readonly implementedInterfaces: readonly string[];
}

/** 链接类型编译结果（与 D1 CompiledRelationType 结构兼容） */
export interface ExtractionRelationType {
  readonly linkKey: string;
  readonly linkName: string;
  readonly sourceObjectKey: string;
  readonly targetObjectKey: string;
  readonly definitionContent: string;
  readonly enabledStatus: string;
}

/** 可用发布版本的抽取 Schema 快照：只含参与抽取的元素类型（C-04） */
export interface ExtractionSchemaSnapshot {
  readonly modelCode: string;
  readonly modelName: string;
  readonly releaseCode: string;
  readonly releaseVersionNo: string;
  /**
   * 编译 Schema 规范化摘要（sha256 of schemaDigestPayload）。
   * 由 D1 适配器对冻结快照计算，写入侧持久化到实例溯源，用于校验抽取所用 Schema 与发布版本一致。
   */
  readonly schemaDigest: string;
  readonly entityTypes: readonly ExtractionEntityType[];
  readonly relationTypes: readonly ExtractionRelationType[];
}

export interface OntologyExtractionSchemaPort {
  /** 取该模型最新「可用」发布版本的编译 Schema；无可用版本时返回 null（R-05 不通过） */
  resolveAvailableSchema(modelCode: string): ExtractionSchemaSnapshot | null;
}

/**
 * 默认端口：D1 未装配时返回 null，B-09 前置条件不通过并记录跳过原因，
 * 不阻塞解析/索引/启用主链路（需求 §2.2.7 B-09 步骤 4 降级口径）。
 */
export class UnavailableExtractionSchemaPort implements OntologyExtractionSchemaPort {
  resolveAvailableSchema(): ExtractionSchemaSnapshot | null {
    return null;
  }
}
