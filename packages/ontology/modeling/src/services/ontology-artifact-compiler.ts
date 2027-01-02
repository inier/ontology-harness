import { createHash } from 'node:crypto';
import {
  DomainError,
  ERROR_CODES,
  ONTOLOGY_EVOLUTION_TOOLS,
  ONTOLOGY_RUNTIME_ARTIFACT_SCHEMA_VERSION,
  ONTOLOGY_RUNTIME_RULES,
  runtimeArtifactDigestPayload,
  schemaDigestPayload,
  type OntologyRuntimeArtifact,
  type OntologyRuntimeArtifactContent,
  type OntologyRuntimeArtifactView,
  type RuntimeArtifactElementEvolution,
  type RuntimeArtifactPermissionMapping,
} from '@ontology-harness/contracts';
import type { OntologyElementDefinition } from '../models/ontology-model.js';
import type { OntologyReleaseRecord } from '../models/ontology-release.js';
import type { VersionSnapshot } from './ontology-release-service.js';

/**
 * SUPP-D1-EVO-01 运行时编译制品编译器。
 *
 * 只消费发布版本的冻结快照（VersionSnapshot），不读取草稿元素定义、不重新编译抽取 Schema：
 * 快照是发布时的事实，重复编译同一版本得到同一内容与同一摘要。
 * 摘要作用域与 D2 抽取用 schemaDigest 不同：前者覆盖 O-R-R-A 全要素 + 规则 + 权限 + 血缘，
 * 后者只覆盖参与抽取的实体/关系类型；制品内嵌的 extractionSchema.schemaDigest 与 D2 口径一致。
 */

const MAINTENANCE_BEHAVIOR_REF = 'FUNC-01';
const MAINTENANCE_PERMISSION_IDS = ['PERM-FUNC-01'] as const;
const QUERY_BEHAVIOR_REF = 'Q-01';
const QUERY_PERMISSION_IDS = ['PERM-Q-01'] as const;
const PERMISSION_SOURCE_REF = 'yaml/m2-behavior-model.yaml + yaml/m5-actor-model.yaml';

function evolutionOf(element: OntologyElementDefinition | undefined): RuntimeArtifactElementEvolution {
  const evolution = element?.evolution;
  return {
    deprecated: evolution?.deprecated === true,
    supersededBy: evolution?.supersededBy,
    aliases: [...(evolution?.aliases ?? [])].sort((left, right) => left.localeCompare(right)),
    changeSummary: evolution?.changeSummary,
    effectiveRelease: evolution?.effectiveRelease,
  };
}

function sha256(payload: string): string {
  return createHash('sha256').update(payload, 'utf8').digest('hex');
}

/** 制品内容摘要：规范化序列化后 sha256，不含摘要自身，避免自引用 */
export function artifactDigestOf(content: OntologyRuntimeArtifactContent): string {
  return sha256(runtimeArtifactDigestPayload(content));
}

/** 内容与摘要一致性校验：出口处复算，捕获规范化口径漂移或被篡改的制品 */
export function assertArtifactDigest(artifact: OntologyRuntimeArtifact): void {
  const expected = artifactDigestOf(artifact);
  if (expected !== artifact.artifactDigest) {
    throw new DomainError(
      ERROR_CODES.ARTIFACT_DIGEST_MISMATCH,
      '本体运行时制品内容与内容摘要不一致，请重新从发布版本快照编译',
      {
        releaseCode: artifact.lineage.releaseCode,
        expectedDigest: expected,
        actualDigest: artifact.artifactDigest,
      },
    );
  }
}

/** 从冻结快照编译运行时制品（O-R-R-A 全要素 + 规则 + 抽取 Schema + 操作/工具规格 + 权限映射 + 血缘） */
export function compileRuntimeArtifact(
  release: OntologyReleaseRecord,
  snapshot: VersionSnapshot,
): OntologyRuntimeArtifact {
  const elements = snapshot.elementDefinitions;
  const byKey = new Map<string, OntologyElementDefinition>();
  for (const element of elements) {
    byKey.set(`${element.elementType}::${element.elementKey}`, element);
  }
  const elementOf = (elementType: string, elementKey: string): OntologyElementDefinition | undefined =>
    byKey.get(`${elementType}::${elementKey}`);

  const schema = snapshot.compiledSchema;
  const extractionBase = {
    modelCode: snapshot.modelCode,
    releaseCode: release.releaseCode,
    releaseVersionNo: release.releaseVersionNo,
    entityTypes: schema.entityTypes,
    relationTypes: schema.relationTypes,
  };
  const extractionSchemaDigest = sha256(schemaDigestPayload(extractionBase));

  const objectTypes = schema.entityTypes.map((entity) => ({
    objectKey: entity.objectKey,
    objectName: entity.objectName,
    definitionContent: entity.definitionContent,
    enabledStatus: entity.enabledStatus,
    implementedInterfaces: [...entity.implementedInterfaces],
    propertyKeys: entity.properties.map((property) => property.propertyKey),
    evolution: evolutionOf(elementOf('对象类型', entity.objectKey)),
  }));

  const propertyTypes = elements
    .filter((element) => element.elementType === '属性类型')
    .map((element) => ({
      propertyKey: element.elementKey,
      propertyName: element.elementName,
      ownerObjectKey: element.parentDefKey,
      definitionContent: element.definitionContent,
      enabledStatus: element.enabledStatus,
      evolution: evolutionOf(element),
    }));

  const linkTypes = schema.relationTypes.map((relation) => ({
    linkKey: relation.linkKey,
    linkName: relation.linkName,
    sourceObjectKey: relation.sourceObjectKey,
    targetObjectKey: relation.targetObjectKey,
    definitionContent: relation.definitionContent,
    enabledStatus: relation.enabledStatus,
    evolution: evolutionOf(elementOf('链接类型', relation.linkKey)),
  }));

  const interfaces = schema.interfaces.map((item) => ({
    interfaceKey: item.interfaceKey,
    interfaceName: item.interfaceName,
    ownerObjectKey: item.ownerObjectKey,
    definitionContent: item.definitionContent,
    enabledStatus: item.enabledStatus,
    evolution: evolutionOf(elementOf('接口', item.interfaceKey)),
  }));

  const actionTypes = schema.actionTypes.map((item) => ({
    actionKey: item.elementKey,
    actionName: item.elementName,
    ownerObjectKey: item.ownerObjectKey,
    referencedKeys: [...item.referencedKeys],
    definitionContent: item.definitionContent,
    enabledStatus: item.enabledStatus,
    evolution: evolutionOf(elementOf('操作类型', item.elementKey)),
  }));

  const functions = schema.functions.map((item) => ({
    functionKey: item.elementKey,
    functionName: item.elementName,
    ownerObjectKey: item.ownerObjectKey,
    referencedKeys: [...item.referencedKeys],
    definitionContent: item.definitionContent,
    enabledStatus: item.enabledStatus,
    evolution: evolutionOf(elementOf('函数', item.elementKey)),
  }));

  const actionSpecs = schema.actionTypes.map((item) => ({
    actionKey: item.elementKey,
    actionName: item.elementName,
    behaviorRef: MAINTENANCE_BEHAVIOR_REF,
    permissionIds: [...MAINTENANCE_PERMISSION_IDS],
    participatesInExtraction: false as const,
  }));

  const permissionMappings: RuntimeArtifactPermissionMapping[] = [
    ...[...schema.actionTypes, ...schema.functions].map((item) => ({
      targetKind: '元素维护' as const,
      targetRef: item.elementKey,
      behaviorRef: MAINTENANCE_BEHAVIOR_REF,
      permissionIds: [...MAINTENANCE_PERMISSION_IDS],
      sourceRef: PERMISSION_SOURCE_REF,
    })),
    ...ONTOLOGY_RUNTIME_RULES.map((rule) => ({
      targetKind: '规则校验' as const,
      targetRef: rule.ruleId,
      behaviorRef: rule.behaviorRef,
      permissionIds: [...rule.permissionIds],
      sourceRef: rule.sourceRef,
    })),
    {
      targetKind: '制品查询',
      targetRef: '运行时制品查询',
      behaviorRef: QUERY_BEHAVIOR_REF,
      permissionIds: [...QUERY_PERMISSION_IDS],
      sourceRef: 'SUPP-D1-EVO-04',
    },
    {
      targetKind: '制品导出',
      targetRef: '运行时制品导出',
      behaviorRef: QUERY_BEHAVIOR_REF,
      permissionIds: [...QUERY_PERMISSION_IDS],
      sourceRef: 'SUPP-D1-EVO-04',
    },
    ...ONTOLOGY_EVOLUTION_TOOLS.map((tool) => ({
      targetKind: '工具调用' as const,
      targetRef: tool.toolName,
      behaviorRef: tool.behaviorRef,
      permissionIds: [...tool.permissionIds],
      sourceRef: tool.supplementRef,
    })),
  ];

  const content: OntologyRuntimeArtifactContent = {
    objectTypes,
    propertyTypes,
    linkTypes,
    interfaces,
    actionTypes,
    functions,
    rules: [...ONTOLOGY_RUNTIME_RULES],
    extractionSchema: {
      elementTypes: [...schema.extractionElementTypes],
      schemaDigest: extractionSchemaDigest,
      entityTypes: schema.entityTypes,
      relationTypes: schema.relationTypes,
    },
    actionSpecs,
    toolSpecs: [...ONTOLOGY_EVOLUTION_TOOLS],
    permissionMappings,
    lineage: {
      modelCode: snapshot.modelCode,
      modelName: snapshot.modelName,
      businessDomain: snapshot.businessDomain,
      releaseCode: release.releaseCode,
      releaseVersionNo: release.releaseVersionNo,
      releaseTime: release.releaseTime,
      compiledFrom: 'frozen-version-snapshot',
      sourceElementCount: elements.length,
      extractionSchemaDigest,
    },
  };

  return {
    schemaVersion: ONTOLOGY_RUNTIME_ARTIFACT_SCHEMA_VERSION,
    ...content,
    artifactDigest: artifactDigestOf(content),
  };
}

/** 制品导出文本：固定字段顺序 + 两空格缩进，同一版本重复导出字节一致 */
export function runtimeArtifactExportText(artifact: OntologyRuntimeArtifact): string {
  return `${JSON.stringify(artifact, null, 2)}\n`;
}

/** 制品查询视图：附元素计数与废弃元素清单，供 Client 增补区与工具直接展示 */
export function summarizeRuntimeArtifact(artifact: OntologyRuntimeArtifact): OntologyRuntimeArtifactView {
  const deprecatedElementKeys = [
    ...artifact.objectTypes.filter((item) => item.evolution.deprecated).map((item) => `对象类型::${item.objectKey}`),
    ...artifact.propertyTypes.filter((item) => item.evolution.deprecated).map((item) => `属性类型::${item.propertyKey}`),
    ...artifact.linkTypes.filter((item) => item.evolution.deprecated).map((item) => `链接类型::${item.linkKey}`),
    ...artifact.interfaces.filter((item) => item.evolution.deprecated).map((item) => `接口::${item.interfaceKey}`),
    ...artifact.actionTypes.filter((item) => item.evolution.deprecated).map((item) => `操作类型::${item.actionKey}`),
    ...artifact.functions.filter((item) => item.evolution.deprecated).map((item) => `函数::${item.functionKey}`),
  ].sort((left, right) => left.localeCompare(right));

  return {
    artifact,
    elementCounts: {
      objectTypes: artifact.objectTypes.length,
      propertyTypes: artifact.propertyTypes.length,
      linkTypes: artifact.linkTypes.length,
      interfaces: artifact.interfaces.length,
      actionTypes: artifact.actionTypes.length,
      functions: artifact.functions.length,
      rules: artifact.rules.length,
      actionSpecs: artifact.actionSpecs.length,
      toolSpecs: artifact.toolSpecs.length,
      permissionMappings: artifact.permissionMappings.length,
    },
    deprecatedElementKeys,
  };
}
