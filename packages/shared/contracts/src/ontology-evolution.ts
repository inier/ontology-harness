/**
 * SUPP-D1-EVO 本体演化治理与运行时编译制品契约（工单 10010 Slice D1-E）。
 *
 * yaml 七模型与 V9 文档只读不改：本切片新增能力全部登记为 contracts 增补台账
 * SUPP-D1-EVO-01~04，与既有 ABOX_PROVENANCE / REP06_SUPPLEMENT 增补范式一致。
 *
 * 口径裁决：
 * - 制品只从「已发布且可用」版本的冻结快照编译，绝不读取草稿元素定义（C-04 / B-09 同口径）。
 * - artifactDigest 覆盖 O-R-R-A 全要素 + 规则 + 权限映射 + 血缘，与 D2 抽取用 schemaDigest
 *   是两个不同作用域的摘要：后者只覆盖参与抽取的实体/关系类型，二者不可互相替代。
 * - 类型层冻结、实例层自由生长：发布版本不可变，实例只携带 ontologyReleaseId + 摘要。
 * - D4 未装配时应用绑定影响段显式标注不可用，不伪造计数（与 Empty* 端口零计数口径一致）。
 */

import type { ExtractionEntityType, ExtractionRelationType } from './ontology-extraction-port.js';

/** 增补台账：编号 → 能力口径 → 需求来源 */
export const SUPP_D1_EVO_LEDGER = [
  {
    ref: 'SUPP-D1-EVO-01',
    title: '本体运行时编译制品（O-R-R-A）',
    caliber:
      '从已发布且可用版本的冻结快照确定性编译对象/属性/链接类型、接口、操作类型、函数、规则、抽取 Schema、操作与工具规格、权限映射、版本与内容摘要与血缘',
    sourceRef: '工单 10010 目标 1；需求规格说明书-V9 §1.2.4 C-04',
  },
  {
    ref: 'SUPP-D1-EVO-02',
    title: '类型演化元数据（废弃/替代/别名/变更说明/生效版本）',
    caliber:
      '元素定义增补 deprecated、supersededBy、aliases、changeSummary、effectiveRelease 五个可选字段，并落地 EVO-01~03 引用与无环校验',
    sourceRef: '工单 10010 目标 2；需求规格说明书-V9 §2.2.1 FUNC-01',
  },
  {
    ref: 'SUPP-D1-EVO-03',
    title: '版本差异与变更影响分析',
    caliber:
      '两个发布版本按元素标识比对得出新增/修改/废弃/重命名四类变更，并联动知识库、ABox 实例与 Agent 应用绑定给出重建/重新发布建议',
    sourceRef: '工单 10010 目标 2；需求规格说明书-V9 §2.2.1 FUNC-03/FUNC-27',
  },
  {
    ref: 'SUPP-D1-EVO-04',
    title: '运行时制品查询/导出与 ontology_* 工具',
    caliber:
      '按发布版本查询与导出制品，向 D2 抽取与 D4 运行时提供只读端口，并注册 5 个 ontology_* 工具与 5 个 Client 增补行动点',
    sourceRef: '工单 10010 目标 1/目标 4；需求规格说明书-V9 §2.2.1 Q-01',
  },
] as const;

export type SuppD1EvoRef = (typeof SUPP_D1_EVO_LEDGER)[number]['ref'];

/** 变更类型（工单目标 2 逐字口径） */
export const ONTOLOGY_CHANGE_TYPES = ['新增', '修改', '废弃', '重命名'] as const;
export type OntologyChangeType = (typeof ONTOLOGY_CHANGE_TYPES)[number];

/** 元素演化元数据：全部可选，未标记时不写入记录，保证既有数据与快照字节不变 */
export interface OntologyEvolutionMetadata {
  /** 废弃标记；false 与未标记等价，不落库 */
  readonly deprecated?: boolean;
  /** 替代元素的 elementKey（必须同模型、同元素类型、非自身、无环） */
  readonly supersededBy?: string;
  /** 历史别名（含重命名前的 elementKey），升序去重 */
  readonly aliases?: readonly string[];
  /** 变更说明 */
  readonly changeSummary?: string;
  /** 声明式生效版本标记（发布版本号），发布时随快照冻结；不校验其是否已存在 */
  readonly effectiveRelease?: string;
}

export type OntologyEvolutionInput = OntologyEvolutionMetadata;

function trimmed(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const text = value.trim();
  return text.length === 0 ? undefined : text;
}

/**
 * 规范化演化元数据：去空白、别名升序去重、丢弃空值。
 * 无任何有效标记时返回 undefined，调用方据此不写入 evolution 字段。
 */
export function normalizeEvolution(
  input: OntologyEvolutionInput | undefined,
): OntologyEvolutionMetadata | undefined {
  if (!input) return undefined;
  const deprecated = input.deprecated === true ? true : undefined;
  const supersededBy = trimmed(input.supersededBy);
  const changeSummary = trimmed(input.changeSummary);
  const effectiveRelease = trimmed(input.effectiveRelease);
  const aliases = [...new Set((input.aliases ?? []).map((alias) => alias.trim()).filter((alias) => alias.length > 0))].sort(
    (left, right) => left.localeCompare(right),
  );
  const metadata: OntologyEvolutionMetadata = {
    ...(deprecated === undefined ? {} : { deprecated }),
    ...(supersededBy === undefined ? {} : { supersededBy }),
    ...(aliases.length === 0 ? {} : { aliases }),
    ...(changeSummary === undefined ? {} : { changeSummary }),
    ...(effectiveRelease === undefined ? {} : { effectiveRelease }),
  };
  return Object.keys(metadata).length === 0 ? undefined : metadata;
}

/** 演化治理增补规则（yaml/m3 未建模，登记为 SUPP-D1-EVO-02） */
export const ONTOLOGY_EVOLUTION_RULE_REFS = ['EVO-01', 'EVO-02', 'EVO-03'] as const;
export type OntologyEvolutionRuleRef = (typeof ONTOLOGY_EVOLUTION_RULE_REFS)[number];

/** 制品携带的规则台账：yaml 既有规则 + 本切片增补规则，权限取自 behaviors/permissions */
export interface OntologyRuntimeRuleRef {
  readonly ruleId: string;
  readonly name: string;
  readonly origin: 'yaml' | '增补';
  readonly sourceRef: string;
  readonly scope: '类型层' | '发布准入' | '演化治理';
  readonly behaviorRef: string;
  readonly permissionIds: readonly string[];
  readonly supplementRef?: SuppD1EvoRef;
}

export const ONTOLOGY_RUNTIME_RULES: readonly OntologyRuntimeRuleRef[] = [
  {
    ruleId: 'REF-01',
    name: '模型名称长度 2～50 个字符',
    origin: 'yaml',
    sourceRef: 'yaml/m1-object-model.yaml L29~L34',
    scope: '类型层',
    behaviorRef: 'FUNC-01',
    permissionIds: ['PERM-FUNC-01'],
  },
  {
    ruleId: 'INV-01',
    name: '同一模型下同一元素类型的元素标识唯一',
    origin: 'yaml',
    sourceRef: 'yaml/m1-object-model.yaml L135~L138',
    scope: '类型层',
    behaviorRef: 'FUNC-01',
    permissionIds: ['PERM-FUNC-01'],
  },
  {
    ruleId: 'INV-16',
    name: '链接类型源/目标对象类型标识有效',
    origin: 'yaml',
    sourceRef: 'yaml/m1-object-model.yaml L139~L142',
    scope: '类型层',
    behaviorRef: 'FUNC-01',
    permissionIds: ['PERM-FUNC-01'],
  },
  {
    ruleId: 'INV-17',
    name: '属性/操作/函数/接口引用定义有效',
    origin: 'yaml',
    sourceRef: 'yaml/m1-object-model.yaml L143~L146',
    scope: '类型层',
    behaviorRef: 'FUNC-01',
    permissionIds: ['PERM-FUNC-01'],
  },
  {
    ruleId: 'INV-04',
    name: '同一模型下发布版本号唯一',
    origin: 'yaml',
    sourceRef: 'yaml/m1-object-model.yaml L261~L264',
    scope: '发布准入',
    behaviorRef: 'FUNC-03',
    permissionIds: ['PERM-FUNC-03'],
  },
  {
    ruleId: 'R-06',
    name: '发布准入：状态为草稿或已发布且最近校验结论为通过',
    origin: 'yaml',
    sourceRef: 'yaml/m3-rule-model.yaml L128~L145',
    scope: '发布准入',
    behaviorRef: 'FUNC-03',
    permissionIds: ['PERM-FUNC-03'],
  },
  {
    ruleId: 'EVO-01',
    name: 'supersededBy 必须指向同模型同元素类型的既有元素且非自身',
    origin: '增补',
    sourceRef: 'SUPP-D1-EVO-02',
    scope: '演化治理',
    behaviorRef: 'FUNC-01',
    permissionIds: ['PERM-FUNC-01'],
    supplementRef: 'SUPP-D1-EVO-02',
  },
  {
    ruleId: 'EVO-02',
    name: '替代关系不得成环',
    origin: '增补',
    sourceRef: 'SUPP-D1-EVO-02',
    scope: '演化治理',
    behaviorRef: 'FUNC-01',
    permissionIds: ['PERM-FUNC-01'],
    supplementRef: 'SUPP-D1-EVO-02',
  },
  {
    ruleId: 'EVO-03',
    name: '别名非空、不得与自身标识相同、不得与其他元素标识或别名冲突',
    origin: '增补',
    sourceRef: 'SUPP-D1-EVO-02',
    scope: '演化治理',
    behaviorRef: 'FUNC-01',
    permissionIds: ['PERM-FUNC-01'],
    supplementRef: 'SUPP-D1-EVO-02',
  },
];

/** 制品内元素共有的演化投影 */
export interface RuntimeArtifactElementEvolution {
  readonly deprecated: boolean;
  readonly supersededBy?: string;
  readonly aliases: readonly string[];
  readonly changeSummary?: string;
  readonly effectiveRelease?: string;
}

export interface RuntimeArtifactObjectType {
  readonly objectKey: string;
  readonly objectName: string;
  readonly definitionContent: string;
  readonly enabledStatus: string;
  readonly implementedInterfaces: readonly string[];
  readonly propertyKeys: readonly string[];
  readonly evolution: RuntimeArtifactElementEvolution;
}

export interface RuntimeArtifactPropertyType {
  readonly propertyKey: string;
  readonly propertyName: string;
  readonly ownerObjectKey?: string;
  readonly definitionContent: string;
  readonly enabledStatus: string;
  readonly evolution: RuntimeArtifactElementEvolution;
}

export interface RuntimeArtifactLinkType {
  readonly linkKey: string;
  readonly linkName: string;
  readonly sourceObjectKey: string;
  readonly targetObjectKey: string;
  readonly definitionContent: string;
  readonly enabledStatus: string;
  readonly evolution: RuntimeArtifactElementEvolution;
}

export interface RuntimeArtifactInterface {
  readonly interfaceKey: string;
  readonly interfaceName: string;
  readonly ownerObjectKey?: string;
  readonly definitionContent: string;
  readonly enabledStatus: string;
  readonly evolution: RuntimeArtifactElementEvolution;
}

export interface RuntimeArtifactActionType {
  readonly actionKey: string;
  readonly actionName: string;
  readonly ownerObjectKey?: string;
  readonly referencedKeys: readonly string[];
  readonly definitionContent: string;
  readonly enabledStatus: string;
  readonly evolution: RuntimeArtifactElementEvolution;
}

export interface RuntimeArtifactFunction {
  readonly functionKey: string;
  readonly functionName: string;
  readonly ownerObjectKey?: string;
  readonly referencedKeys: readonly string[];
  readonly definitionContent: string;
  readonly enabledStatus: string;
  readonly evolution: RuntimeArtifactElementEvolution;
}

/** 抽取 Schema 段：与 D2 ExtractionSchemaSnapshot 同形状同摘要口径 */
export interface RuntimeArtifactExtractionSchema {
  readonly elementTypes: readonly string[];
  readonly schemaDigest: string;
  readonly entityTypes: readonly ExtractionEntityType[];
  readonly relationTypes: readonly ExtractionRelationType[];
}

/** 操作规格：类型层维护权限在此声明，运行时调用权限由 D4 应用绑定裁决 */
export interface RuntimeArtifactActionSpec {
  readonly actionKey: string;
  readonly actionName: string;
  readonly behaviorRef: string;
  readonly permissionIds: readonly string[];
  readonly participatesInExtraction: false;
}

/** 工具规格：可执行入参形状由 D1 api/tools.ts 声明，此处只登记契约标识与权限 */
export interface RuntimeArtifactToolSpec {
  readonly toolName: string;
  readonly description: string;
  readonly behaviorRef: string;
  readonly permissionIds: readonly string[];
  readonly supplementRef: SuppD1EvoRef;
}

export const ARTIFACT_PERMISSION_TARGET_KINDS = [
  '元素维护',
  '规则校验',
  '制品查询',
  '制品导出',
  '工具调用',
] as const;
export type ArtifactPermissionTargetKind = (typeof ARTIFACT_PERMISSION_TARGET_KINDS)[number];

export interface RuntimeArtifactPermissionMapping {
  readonly targetKind: ArtifactPermissionTargetKind;
  readonly targetRef: string;
  readonly behaviorRef: string;
  readonly permissionIds: readonly string[];
  readonly sourceRef: string;
}

/** 血缘：制品从哪个冻结快照编译而来，可回溯到模型与发布版本。
 *  只含发布时冻结的事实，不含 releaseStatus 等生命周期可变字段，
 *  保证版本下线/归档后同一版本的制品摘要不变（类型层冻结口径）。 */
export interface RuntimeArtifactLineage {
  readonly modelCode: string;
  readonly modelName: string;
  readonly businessDomain: string;
  readonly releaseCode: string;
  readonly releaseVersionNo: string;
  readonly releaseTime: string;
  readonly compiledFrom: 'frozen-version-snapshot';
  readonly sourceElementCount: number;
  readonly extractionSchemaDigest: string;
}

export const ONTOLOGY_RUNTIME_ARTIFACT_SCHEMA_VERSION = 'ontology-runtime-artifact/v1';

/** 制品内容（不含摘要）：摘要由本内容的规范化序列化计算，避免自引用 */
export interface OntologyRuntimeArtifactContent {
  readonly objectTypes: readonly RuntimeArtifactObjectType[];
  readonly propertyTypes: readonly RuntimeArtifactPropertyType[];
  readonly linkTypes: readonly RuntimeArtifactLinkType[];
  readonly interfaces: readonly RuntimeArtifactInterface[];
  readonly actionTypes: readonly RuntimeArtifactActionType[];
  readonly functions: readonly RuntimeArtifactFunction[];
  readonly rules: readonly OntologyRuntimeRuleRef[];
  readonly extractionSchema: RuntimeArtifactExtractionSchema;
  readonly actionSpecs: readonly RuntimeArtifactActionSpec[];
  readonly toolSpecs: readonly RuntimeArtifactToolSpec[];
  readonly permissionMappings: readonly RuntimeArtifactPermissionMapping[];
  readonly lineage: RuntimeArtifactLineage;
}

export interface OntologyRuntimeArtifact extends OntologyRuntimeArtifactContent {
  readonly schemaVersion: typeof ONTOLOGY_RUNTIME_ARTIFACT_SCHEMA_VERSION;
  /** sha256(runtimeArtifactDigestPayload(content))，同一冻结快照重复编译恒等 */
  readonly artifactDigest: string;
}

/** 制品查询/导出视图：附带给 Client 与工具消费的元素计数与变更摘要 */
export interface OntologyRuntimeArtifactView {
  readonly artifact: OntologyRuntimeArtifact;
  readonly elementCounts: Readonly<Record<string, number>>;
  readonly deprecatedElementKeys: readonly string[];
}

function sortedByKey<T>(items: readonly T[], keyOf: (item: T) => string): T[] {
  return [...items].sort((left, right) => keyOf(left).localeCompare(keyOf(right)));
}

function evolutionPayload(evolution: RuntimeArtifactElementEvolution): Record<string, unknown> {
  return {
    deprecated: evolution.deprecated,
    supersededBy: evolution.supersededBy ?? null,
    aliases: [...evolution.aliases].sort((left, right) => left.localeCompare(right)),
    changeSummary: evolution.changeSummary ?? null,
    effectiveRelease: evolution.effectiveRelease ?? null,
  };
}

/**
 * 制品摘要的规范化输入：各要素按键升序、字段固定顺序、可选值统一为 null，
 * 保证同一冻结快照在不同进程/不同插入顺序下摘要与导出字节一致。
 */
export function runtimeArtifactDigestPayload(content: OntologyRuntimeArtifactContent): string {
  const entityTypes = sortedByKey(content.extractionSchema.entityTypes, (item) => item.objectKey).map(
    (entity) => ({
      objectKey: entity.objectKey,
      enabledStatus: entity.enabledStatus,
      definitionContent: entity.definitionContent,
      implementedInterfaces: [...entity.implementedInterfaces].sort((left, right) =>
        left.localeCompare(right),
      ),
      properties: sortedByKey(entity.properties, (item) => item.propertyKey).map((property) => ({
        propertyKey: property.propertyKey,
        enabledStatus: property.enabledStatus,
        definitionContent: property.definitionContent,
      })),
    }),
  );
  const relationTypes = sortedByKey(content.extractionSchema.relationTypes, (item) => item.linkKey).map(
    (relation) => ({
      linkKey: relation.linkKey,
      sourceObjectKey: relation.sourceObjectKey,
      targetObjectKey: relation.targetObjectKey,
      enabledStatus: relation.enabledStatus,
      definitionContent: relation.definitionContent,
    }),
  );
  return JSON.stringify({
    schemaVersion: ONTOLOGY_RUNTIME_ARTIFACT_SCHEMA_VERSION,
    objectTypes: sortedByKey(content.objectTypes, (item) => item.objectKey).map((item) => ({
      objectKey: item.objectKey,
      objectName: item.objectName,
      definitionContent: item.definitionContent,
      enabledStatus: item.enabledStatus,
      implementedInterfaces: [...item.implementedInterfaces].sort((left, right) =>
        left.localeCompare(right),
      ),
      propertyKeys: [...item.propertyKeys].sort((left, right) => left.localeCompare(right)),
      evolution: evolutionPayload(item.evolution),
    })),
    propertyTypes: sortedByKey(content.propertyTypes, (item) => item.propertyKey).map((item) => ({
      propertyKey: item.propertyKey,
      propertyName: item.propertyName,
      ownerObjectKey: item.ownerObjectKey ?? null,
      definitionContent: item.definitionContent,
      enabledStatus: item.enabledStatus,
      evolution: evolutionPayload(item.evolution),
    })),
    linkTypes: sortedByKey(content.linkTypes, (item) => item.linkKey).map((item) => ({
      linkKey: item.linkKey,
      linkName: item.linkName,
      sourceObjectKey: item.sourceObjectKey,
      targetObjectKey: item.targetObjectKey,
      definitionContent: item.definitionContent,
      enabledStatus: item.enabledStatus,
      evolution: evolutionPayload(item.evolution),
    })),
    interfaces: sortedByKey(content.interfaces, (item) => item.interfaceKey).map((item) => ({
      interfaceKey: item.interfaceKey,
      interfaceName: item.interfaceName,
      ownerObjectKey: item.ownerObjectKey ?? null,
      definitionContent: item.definitionContent,
      enabledStatus: item.enabledStatus,
      evolution: evolutionPayload(item.evolution),
    })),
    actionTypes: sortedByKey(content.actionTypes, (item) => item.actionKey).map((item) => ({
      actionKey: item.actionKey,
      actionName: item.actionName,
      ownerObjectKey: item.ownerObjectKey ?? null,
      referencedKeys: [...item.referencedKeys].sort((left, right) => left.localeCompare(right)),
      definitionContent: item.definitionContent,
      enabledStatus: item.enabledStatus,
      evolution: evolutionPayload(item.evolution),
    })),
    functions: sortedByKey(content.functions, (item) => item.functionKey).map((item) => ({
      functionKey: item.functionKey,
      functionName: item.functionName,
      ownerObjectKey: item.ownerObjectKey ?? null,
      referencedKeys: [...item.referencedKeys].sort((left, right) => left.localeCompare(right)),
      definitionContent: item.definitionContent,
      enabledStatus: item.enabledStatus,
      evolution: evolutionPayload(item.evolution),
    })),
    rules: sortedByKey(content.rules, (item) => item.ruleId).map((item) => ({
      ruleId: item.ruleId,
      name: item.name,
      origin: item.origin,
      sourceRef: item.sourceRef,
      scope: item.scope,
      behaviorRef: item.behaviorRef,
      permissionIds: [...item.permissionIds].sort((left, right) => left.localeCompare(right)),
      supplementRef: item.supplementRef ?? null,
    })),
    extractionSchema: {
      elementTypes: [...content.extractionSchema.elementTypes],
      schemaDigest: content.extractionSchema.schemaDigest,
      entityTypes,
      relationTypes,
    },
    actionSpecs: sortedByKey(content.actionSpecs, (item) => item.actionKey).map((item) => ({
      actionKey: item.actionKey,
      actionName: item.actionName,
      behaviorRef: item.behaviorRef,
      permissionIds: [...item.permissionIds].sort((left, right) => left.localeCompare(right)),
      participatesInExtraction: item.participatesInExtraction,
    })),
    toolSpecs: sortedByKey(content.toolSpecs, (item) => item.toolName).map((item) => ({
      toolName: item.toolName,
      description: item.description,
      behaviorRef: item.behaviorRef,
      permissionIds: [...item.permissionIds].sort((left, right) => left.localeCompare(right)),
      supplementRef: item.supplementRef,
    })),
    permissionMappings: sortedByKey(
      content.permissionMappings,
      (item) => `${item.targetKind}::${item.targetRef}`,
    ).map((item) => ({
      targetKind: item.targetKind,
      targetRef: item.targetRef,
      behaviorRef: item.behaviorRef,
      permissionIds: [...item.permissionIds].sort((left, right) => left.localeCompare(right)),
      sourceRef: item.sourceRef,
    })),
    lineage: {
      modelCode: content.lineage.modelCode,
      modelName: content.lineage.modelName,
      businessDomain: content.lineage.businessDomain,
      releaseCode: content.lineage.releaseCode,
      releaseVersionNo: content.lineage.releaseVersionNo,
      releaseTime: content.lineage.releaseTime,
      compiledFrom: content.lineage.compiledFrom,
      sourceElementCount: content.lineage.sourceElementCount,
      extractionSchemaDigest: content.lineage.extractionSchemaDigest,
    },
  });
}

/** 单条元素变更 */
export interface OntologyElementChange {
  readonly changeType: OntologyChangeType;
  readonly elementType: string;
  readonly elementKey: string;
  /** 重命名时的原标识 */
  readonly previousElementKey?: string;
  readonly elementName: string;
  /** 修改类变更涉及的字段名（升序） */
  readonly changedFields: readonly string[];
  readonly summary: string;
}

export type OntologyChangeCounts = Readonly<Record<OntologyChangeType, number>>;

export interface OntologyReleaseDiffView {
  readonly modelCode: string;
  readonly fromReleaseCode: string;
  readonly fromReleaseVersionNo: string;
  readonly toReleaseCode: string;
  readonly toReleaseVersionNo: string;
  readonly changes: readonly OntologyElementChange[];
  readonly counts: OntologyChangeCounts;
  readonly summary: string;
}

/** 影响分析：知识库段（D2 只读端口取数） */
export interface OntologyImpactKnowledgeBaseItem {
  readonly kbCode: string;
  readonly kbName: string;
  readonly kbStatus: string;
  readonly ontologyEnabled: boolean;
  readonly objectInstanceCount: number;
  readonly linkInstanceCount: number;
}

/** 影响分析：ABox 实例按发布版本的占用（类型层冻结、实例层自由生长的核对口径） */
export interface OntologyImpactInstanceUsage {
  readonly ontologyReleaseId: string;
  readonly schemaDigest?: string;
  readonly objectInstanceCount: number;
  readonly linkInstanceCount: number;
}

/** 影响分析：Agent 应用绑定段（D4 只读端口取数） */
export interface OntologyImpactAgentAppItem {
  readonly appCode: string;
  readonly bindingType: string;
  readonly bindingTargetKey: string;
  readonly bindingStatus: string;
  readonly appStatus: string;
  readonly refHealthStatus: string;
}

export const ONTOLOGY_IMPACT_SUGGESTION_KINDS = [
  '重建知识库抽取',
  '重新发布Agent应用',
  '无需处理',
] as const;
export type OntologyImpactSuggestionKind = (typeof ONTOLOGY_IMPACT_SUGGESTION_KINDS)[number];

export interface OntologyImpactSuggestion {
  readonly kind: OntologyImpactSuggestionKind;
  readonly targetRef: string;
  readonly reason: string;
}

export interface OntologyImpactView {
  readonly modelCode: string;
  readonly fromReleaseCode: string;
  readonly toReleaseCode: string;
  readonly changes: readonly OntologyElementChange[];
  readonly knowledgeBases: readonly OntologyImpactKnowledgeBaseItem[];
  readonly instanceUsage: readonly OntologyImpactInstanceUsage[];
  readonly agentApps: readonly OntologyImpactAgentAppItem[];
  /** D2/D4 端口是否已装配：未装配时对应段为空且显式标注，不伪造 */
  readonly knowledgeSectionAvailable: boolean;
  readonly agentAppSectionAvailable: boolean;
  readonly unavailableReasons: readonly string[];
  readonly suggestions: readonly OntologyImpactSuggestion[];
  readonly summary: string;
}

/** D2 侧只读影响查询端口：知识库与实例占用，不触碰抽取/检索/状态机 */
export const KNOWLEDGE_ONTOLOGY_IMPACT_QUERY_PORT_KEY = 'knowledgeOntologyImpactQuery';

export interface KnowledgeOntologyImpactQueryPort {
  /** 端口是否已由组合根装配真实实现 */
  readonly available: boolean;
  listKnowledgeBasesByModel(modelCode: string): readonly OntologyImpactKnowledgeBaseItem[];
  listInstanceReleaseUsage(modelCode: string): readonly OntologyImpactInstanceUsage[];
}

/** 默认端口：D2 未装配时影响分析的知识库段为空并显式标注不可用 */
export class EmptyKnowledgeOntologyImpactQueryPort implements KnowledgeOntologyImpactQueryPort {
  readonly available = false;
  listKnowledgeBasesByModel(): readonly OntologyImpactKnowledgeBaseItem[] {
    return [];
  }
  listInstanceReleaseUsage(): readonly OntologyImpactInstanceUsage[] {
    return [];
  }
}

/** D4 侧只读影响查询端口：本体版本绑定与能力快照健康度 */
export const AGENT_APP_ONTOLOGY_BINDING_QUERY_PORT_KEY = 'agentAppOntologyBindingQuery';

export interface AgentAppOntologyBindingQueryPort {
  readonly available: boolean;
  listOntologyBindings(modelCode: string): readonly OntologyImpactAgentAppItem[];
}

/** 默认端口：D4（Slice 6）未落地时无绑定可查，影响分析显式标注该段不可用 */
export class EmptyAgentAppOntologyBindingQueryPort implements AgentAppOntologyBindingQueryPort {
  readonly available = false;
  listOntologyBindings(): readonly OntologyImpactAgentAppItem[] {
    return [];
  }
}

/** D1 侧运行时制品只读端口：供 D2 抽取与 D4 运行时按发布版本消费制品 */
export const ONTOLOGY_RUNTIME_ARTIFACT_PORT_KEY = 'ontologyRuntimeArtifact';

export interface OntologyRuntimeArtifactPort {
  /** 取指定发布版本的制品；releaseCode 省略时取最新「可用」版本；无可用版本返回 null */
  resolveArtifact(modelCode: string, releaseCode?: string): OntologyRuntimeArtifact | null;
}

/** 默认端口：D1 未装配时返回 null，调用方按前置条件不通过降级，不阻塞主链路 */
export class UnavailableOntologyRuntimeArtifactPort implements OntologyRuntimeArtifactPort {
  resolveArtifact(): OntologyRuntimeArtifact | null {
    return null;
  }
}

/** 本切片注册的 ontology_* 工具台账（可执行形状见 D1 api/tools.ts） */
export const ONTOLOGY_EVOLUTION_TOOLS: readonly RuntimeArtifactToolSpec[] = [
  {
    toolName: 'ontology_evolution_save',
    description: '维护元素演化标记（废弃/替代/别名/变更说明/生效版本），执行 EVO-01~03 校验',
    behaviorRef: 'FUNC-01',
    permissionIds: ['PERM-FUNC-01'],
    supplementRef: 'SUPP-D1-EVO-02',
  },
  {
    toolName: 'ontology_runtime_artifact_get',
    description: '按发布版本查询本体运行时编译制品（O-R-R-A 全要素 + 规则 + 权限映射 + 血缘）',
    behaviorRef: 'Q-01',
    permissionIds: ['PERM-Q-01'],
    supplementRef: 'SUPP-D1-EVO-01',
  },
  {
    toolName: 'ontology_runtime_artifact_export',
    description: '导出本体运行时编译制品的规范化 JSON 文本与内容摘要',
    behaviorRef: 'Q-01',
    permissionIds: ['PERM-Q-01'],
    supplementRef: 'SUPP-D1-EVO-04',
  },
  {
    toolName: 'ontology_release_diff',
    description: '比对两个发布版本，输出新增/修改/废弃/重命名四类变更与计数摘要',
    behaviorRef: 'Q-01',
    permissionIds: ['PERM-Q-01'],
    supplementRef: 'SUPP-D1-EVO-03',
  },
  {
    toolName: 'ontology_impact_analyze',
    description: '分析版本变更对知识库、ABox 实例与 Agent 应用绑定的影响并给出重建/重新发布建议',
    behaviorRef: 'Q-01',
    permissionIds: ['PERM-Q-01'],
    supplementRef: 'SUPP-D1-EVO-03',
  },
];

/** 本切片注册的 Client 增补行动点台账（既有 21 个 yaml 行动点不回归） */
export const ONTOLOGY_EVOLUTION_ACTIONS = [
  {
    actionId: 'actOntoEvolutionSave',
    name: '维护演化标记',
    actionType: 'SUBMIT',
    behaviorRef: 'FUNC-01',
    permissionRef: ['PERM-FUNC-01'],
    hostScreenId: 'frmOntologyElementEdit',
    supplementRef: 'SUPP-D1-EVO-02',
  },
  {
    actionId: 'actOntoArtifactView',
    name: '查看运行时制品',
    actionType: 'BUTTON',
    behaviorRef: 'Q-01',
    permissionRef: ['PERM-Q-01'],
    hostScreenId: 'frmOntologyReleaseList',
    supplementRef: 'SUPP-D1-EVO-01',
  },
  {
    actionId: 'actOntoArtifactExport',
    name: '导出运行时制品',
    actionType: 'BUTTON',
    behaviorRef: 'Q-01',
    permissionRef: ['PERM-Q-01'],
    hostScreenId: 'frmOntologyReleaseList',
    supplementRef: 'SUPP-D1-EVO-04',
  },
  {
    actionId: 'actOntoReleaseDiff',
    name: '版本差异比对',
    actionType: 'BUTTON',
    behaviorRef: 'Q-01',
    permissionRef: ['PERM-Q-01'],
    hostScreenId: 'frmOntologyReleaseList',
    supplementRef: 'SUPP-D1-EVO-03',
  },
  {
    actionId: 'actOntoImpactAnalyze',
    name: '变更影响分析',
    actionType: 'BUTTON',
    behaviorRef: 'Q-01',
    permissionRef: ['PERM-Q-01'],
    hostScreenId: 'frmOntologyModelList',
    supplementRef: 'SUPP-D1-EVO-03',
  },
] as const;

export type OntologyEvolutionActionId = (typeof ONTOLOGY_EVOLUTION_ACTIONS)[number]['actionId'];

/** 影响分析端口未装配时的显式说明（不伪造计数） */
export const ONTOLOGY_IMPACT_KNOWLEDGE_UNAVAILABLE_REASON =
  '知识库域只读影响端口未装配，知识库与实例影响段为空';
export const ONTOLOGY_IMPACT_AGENT_APP_UNAVAILABLE_REASON =
  'Agent 应用域（D4）尚未落地，应用绑定影响段为空';

/** 增补前落库、未携带 ontologyReleaseId 的实例在影响分析中的分组标识（显式标注，不回填） */
export const ONTOLOGY_IMPACT_UNLABELED_RELEASE_ID = '未标注发布版本';
