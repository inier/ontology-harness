import { beforeEach, describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  ONTOLOGY_EVOLUTION_TOOLS,
  ONTOLOGY_RUNTIME_ARTIFACT_SCHEMA_VERSION,
  ONTOLOGY_RUNTIME_RULES,
  isDomainError,
  type OntologyRuntimeArtifact,
} from '@ontology-harness/contracts';
import { OntologyApi } from '../src/api/ontology-api.js';
import type { OntologyReleaseRecord } from '../src/models/ontology-release.js';
import { createMemoryStore, type MemoryOntologyStore } from '../src/repository/repository.js';
import {
  artifactDigestOf,
  assertArtifactDigest,
  compileRuntimeArtifact,
  runtimeArtifactExportText,
  summarizeRuntimeArtifact,
} from '../src/services/ontology-artifact-compiler.js';
import {
  OntologyArtifactService,
  latestAvailableRelease,
} from '../src/services/ontology-artifact-service.js';
import { PublishedReleaseExtractionSchemaAdapter } from '../src/services/ontology-extraction-schema-adapter.js';
import { PublishedReleaseRuntimeArtifactAdapter } from '../src/services/ontology-runtime-artifact-adapter.js';
import { parseVersionSnapshot } from '../src/services/ontology-release-service.js';
import { ACTOR, VALID_ELEMENTS, actorAt, createDraft } from './helpers.js';

const T1 = '2026-01-05T00:00:00.000Z';
const T2 = '2026-02-05T00:00:00.000Z';

let store: MemoryOntologyStore;
let api: OntologyApi;
let modelCode: string;
let releaseV1: OntologyReleaseRecord;

function publish(versionNo: string, now: string): OntologyReleaseRecord {
  return api.publishModel(actorAt(now), { modelCode, releaseVersionNo: versionNo }).release;
}

function codeOf(work: () => unknown): string {
  try {
    work();
  } catch (error) {
    return isDomainError(error) ? error.code : String(error);
  }
  return 'NO_ERROR';
}

beforeEach(() => {
  store = createMemoryStore();
  api = new OntologyApi(store);
  modelCode = createDraft(api).modelCode;
  api.validateModel(ACTOR, { modelCode });
  releaseV1 = publish('v1.0', T1);
});

describe('compileRuntimeArtifact 确定性编译', () => {
  it('只消费冻结快照：重复编译同一版本内容与摘要一致，草稿改动不影响制品', () => {
    const snapshot = parseVersionSnapshot(releaseV1);
    const first = compileRuntimeArtifact(releaseV1, snapshot);
    const second = compileRuntimeArtifact(releaseV1, parseVersionSnapshot(releaseV1));
    expect(second.artifactDigest).toBe(first.artifactDigest);
    expect(runtimeArtifactExportText(second)).toBe(runtimeArtifactExportText(first));

    api.saveElements(ACTOR, {
      modelCode,
      elementDefinitions: [
        ...VALID_ELEMENTS,
        { elementType: '属性类型', elementKey: 'materialSpec', elementName: '物料规格', parentDefKey: 'Material', definitionContent: '草稿新增属性' },
      ],
    });
    const afterDraftChange = compileRuntimeArtifact(releaseV1, parseVersionSnapshot(releaseV1));
    expect(afterDraftChange.artifactDigest).toBe(first.artifactDigest);
    expect(afterDraftChange.propertyTypes.map((item) => item.propertyKey)).not.toContain('materialSpec');
  });

  it('制品结构版本、血缘与 O-R-R-A 全要素齐备', () => {
    const artifact = compileRuntimeArtifact(releaseV1, parseVersionSnapshot(releaseV1));
    expect(artifact.schemaVersion).toBe(ONTOLOGY_RUNTIME_ARTIFACT_SCHEMA_VERSION);
    expect(artifact.lineage).toEqual({
      modelCode,
      modelName: '供应链本体',
      businessDomain: '供应链',
      releaseCode: releaseV1.releaseCode,
      releaseVersionNo: 'v1.0',
      releaseTime: T1,
      compiledFrom: 'frozen-version-snapshot',
      sourceElementCount: VALID_ELEMENTS.length,
      extractionSchemaDigest: artifact.extractionSchema.schemaDigest,
    });
    expect(artifact.objectTypes.map((item) => item.objectKey)).toEqual(['Supplier', 'Material']);
    expect(artifact.propertyTypes.map((item) => item.propertyKey)).toEqual(['supplierName', 'materialCode']);
    expect(artifact.linkTypes.map((item) => item.linkKey)).toEqual(['supplies']);
    expect(artifact.interfaces.map((item) => item.interfaceKey)).toEqual(['ISupplier']);
    expect(artifact.actionTypes.map((item) => item.actionKey)).toEqual(['renameSupplier']);
    expect(artifact.functions.map((item) => item.functionKey)).toEqual(['supplierLabel']);
    expect(artifact.rules).toEqual([...ONTOLOGY_RUNTIME_RULES]);
    expect(artifact.toolSpecs).toEqual([...ONTOLOGY_EVOLUTION_TOOLS]);
    expect(artifact.actionSpecs.every((item) => item.participatesInExtraction === false)).toBe(true);
    expect(artifact.permissionMappings.map((item) => item.targetKind)).toContain('制品查询');
    expect(artifact.permissionMappings.map((item) => item.targetKind)).toContain('工具调用');
    expect(artifact.objectTypes[0]?.evolution).toEqual({ deprecated: false, aliases: [] });
  });

  it('内嵌抽取 Schema 摘要与 D2 抽取端口口径一致', () => {
    const artifact = compileRuntimeArtifact(releaseV1, parseVersionSnapshot(releaseV1));
    const extraction = new PublishedReleaseExtractionSchemaAdapter(store).resolveAvailableSchema(modelCode);
    expect(extraction).not.toBeNull();
    expect(artifact.extractionSchema.schemaDigest).toBe(extraction?.schemaDigest);
    expect(artifact.extractionSchema.entityTypes).toEqual(extraction?.entityTypes);
    expect(artifact.extractionSchema.relationTypes).toEqual(extraction?.relationTypes);
  });

  it('发布状态变化不改变摘要：血缘只冻结版本标识，不含可变的发布状态', () => {
    const snapshot = parseVersionSnapshot(releaseV1);
    const available = compileRuntimeArtifact(releaseV1, snapshot);
    const disabled = compileRuntimeArtifact({ ...releaseV1, releaseStatus: '已停用' }, snapshot);
    const archived = compileRuntimeArtifact({ ...releaseV1, releaseStatus: '已归档' }, snapshot);
    expect(disabled.artifactDigest).toBe(available.artifactDigest);
    expect(archived.artifactDigest).toBe(available.artifactDigest);
    expect('releaseStatus' in available.lineage).toBe(false);
  });

  it('演化标记投影进制品：废弃、替代、别名升序与变更说明', () => {
    api.saveEvolution(ACTOR, {
      modelCode,
      elementType: '接口',
      elementKey: 'ISupplier',
      evolution: { deprecated: true, changeSummary: '接口废弃', effectiveRelease: 'v2.0' },
    });
    api.saveEvolution(ACTOR, {
      modelCode,
      elementType: '属性类型',
      elementKey: 'supplierName',
      evolution: { aliases: ['vendorName', 'providerName'], supersededBy: 'materialCode' },
    });
    const releaseV2 = publish('v2.0', T2);
    const artifact = compileRuntimeArtifact(releaseV2, parseVersionSnapshot(releaseV2));
    expect(artifact.interfaces[0]?.evolution).toEqual({
      deprecated: true,
      aliases: [],
      changeSummary: '接口废弃',
      effectiveRelease: 'v2.0',
    });
    const property = artifact.propertyTypes.find((item) => item.propertyKey === 'supplierName');
    expect(property?.evolution.aliases).toEqual(['providerName', 'vendorName']);
    expect(property?.evolution.supersededBy).toBe('materialCode');
    const view = summarizeRuntimeArtifact(artifact);
    expect(view.deprecatedElementKeys).toEqual(['接口::ISupplier']);
    expect(view.elementCounts).toEqual({
      objectTypes: 2,
      propertyTypes: 2,
      linkTypes: 1,
      interfaces: 1,
      actionTypes: 1,
      functions: 1,
      rules: ONTOLOGY_RUNTIME_RULES.length,
      actionSpecs: 1,
      toolSpecs: ONTOLOGY_EVOLUTION_TOOLS.length,
      permissionMappings: artifact.permissionMappings.length,
    });
  });

  it('内容被篡改时出口校验报 ARTIFACT_DIGEST_MISMATCH，原样制品通过', () => {
    const artifact = compileRuntimeArtifact(releaseV1, parseVersionSnapshot(releaseV1));
    expect(() => assertArtifactDigest(artifact)).not.toThrow();
    const tampered: OntologyRuntimeArtifact = {
      ...artifact,
      objectTypes: artifact.objectTypes.map((item) => ({ ...item, objectName: '被篡改的名称' })),
    };
    expect(codeOf(() => assertArtifactDigest(tampered))).toBe(ERROR_CODES.ARTIFACT_DIGEST_MISMATCH);
    expect(() => assertArtifactDigest(tampered)).toThrowError(
      '本体运行时制品内容与内容摘要不一致，请重新从发布版本快照编译',
    );
    expect(artifactDigestOf(artifact)).toBe(artifact.artifactDigest);
  });
});

describe('OntologyArtifactService 查询与导出', () => {
  it('省略版本时取最新「可用」版本，显式版本可回溯历史', () => {
    const releaseV2 = publish('v2.0', T2);
    const service = new OntologyArtifactService(store);
    expect(service.getArtifact({ modelCode }).artifact.lineage.releaseCode).toBe(releaseV2.releaseCode);
    expect(service.getArtifact({ modelCode, releaseCode: releaseV1.releaseCode }).artifact.lineage.releaseVersionNo).toBe('v1.0');
    expect(latestAvailableRelease(store, modelCode)?.releaseCode).toBe(releaseV2.releaseCode);
  });

  it('导出为规范化 JSON 文本，重复导出字节一致且可解析回同一制品', () => {
    const service = new OntologyArtifactService(store);
    const first = service.exportArtifact({ modelCode });
    const second = service.exportArtifact({ modelCode });
    expect(first.content).toBe(second.content);
    expect(first.fileName).toBe(`ontology-artifact-${releaseV1.releaseCode}.json`);
    expect(first.mimeType).toBe('application/json');
    expect(first.content.endsWith('\n')).toBe(true);
    expect(first.content).toContain('\n  "schemaVersion"');
    const parsed = JSON.parse(first.content) as OntologyRuntimeArtifact;
    expect(parsed.artifactDigest).toBe(first.artifactDigest);
    expect(parsed).toEqual(service.getArtifact({ modelCode }).artifact);
  });

  it('草稿模型无可用版本时拒绝编译，提示为中文', () => {
    const draftCode = createDraft(api, '物料清单').modelCode;
    const service = new OntologyArtifactService(store);
    expect(codeOf(() => service.getArtifact({ modelCode: draftCode }))).toBe(
      ERROR_CODES.ARTIFACT_RELEASE_UNAVAILABLE,
    );
    expect(() => service.getArtifact({ modelCode: draftCode })).toThrowError(
      '本体模型暂无可用的发布版本，无法编译运行时制品',
    );
    expect(codeOf(() => service.exportArtifact({ modelCode: draftCode }))).toBe(
      ERROR_CODES.ARTIFACT_RELEASE_UNAVAILABLE,
    );
    expect(latestAvailableRelease(store, draftCode)).toBeUndefined();
  });

  it('已停用与已归档版本不可编译，跨模型版本与不存在的编码按既有码位拒绝', () => {
    const service = new OntologyArtifactService(store);
    api.transitionRelease(ACTOR, { releaseCode: releaseV1.releaseCode, action: '下线' });
    expect(codeOf(() => service.getArtifact({ modelCode, releaseCode: releaseV1.releaseCode }))).toBe(
      ERROR_CODES.ARTIFACT_RELEASE_UNAVAILABLE,
    );
    expect(() => service.getArtifact({ modelCode, releaseCode: releaseV1.releaseCode })).toThrowError(
      '只能从已发布且可用的本体版本编译运行时制品',
    );
    expect(codeOf(() => service.getArtifact({ modelCode }))).toBe(ERROR_CODES.ARTIFACT_RELEASE_UNAVAILABLE);

    const releaseV2 = publish('v2.0', T2);
    api.transitionRelease(ACTOR, { releaseCode: releaseV2.releaseCode, action: '归档' });
    expect(codeOf(() => service.getArtifact({ modelCode, releaseCode: releaseV2.releaseCode }))).toBe(
      ERROR_CODES.ARTIFACT_RELEASE_UNAVAILABLE,
    );

    const otherModel = createDraft(api, '物料清单').modelCode;
    api.validateModel(ACTOR, { modelCode: otherModel });
    const otherRelease = api.publishModel(actorAt(T2), { modelCode: otherModel, releaseVersionNo: 'v1.0' }).release;
    expect(codeOf(() => service.getArtifact({ modelCode, releaseCode: otherRelease.releaseCode }))).toBe(
      ERROR_CODES.PRECONDITION_FAILED,
    );
    expect(() => service.getArtifact({ modelCode, releaseCode: otherRelease.releaseCode })).toThrowError(
      '发布版本不属于该本体模型',
    );
    expect(codeOf(() => service.getArtifact({ modelCode, releaseCode: 'REL_GHOST' }))).toBe(ERROR_CODES.NOT_FOUND);
    expect(codeOf(() => service.getArtifact({ modelCode: 'MDL_GHOST' }))).toBe(ERROR_CODES.NOT_FOUND);
  });

  it('权限守卫在 API 层：无 Q-01 权限的主体查询与导出均被拒绝', () => {
    const other = actorAt(T2, ['ROLE-02']);
    expect(codeOf(() => api.getRuntimeArtifact(other, { modelCode }))).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(codeOf(() => api.exportRuntimeArtifact(other, { modelCode }))).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(api.getRuntimeArtifact(ACTOR, { modelCode }).artifact.lineage.releaseCode).toBe(releaseV1.releaseCode);
  });
});

describe('PublishedReleaseRuntimeArtifactAdapter 跨域只读端口', () => {
  it('可用版本返回制品，摘要与查询服务一致', () => {
    const adapter = new PublishedReleaseRuntimeArtifactAdapter(store);
    const artifact = adapter.resolveArtifact(modelCode);
    expect(artifact).not.toBeNull();
    expect(artifact?.artifactDigest).toBe(new OntologyArtifactService(store).getArtifact({ modelCode }).artifact.artifactDigest);
    expect(adapter.resolveArtifact(modelCode, releaseV1.releaseCode)?.artifactDigest).toBe(artifact?.artifactDigest);
  });

  it('无可用版本、跨模型版本与已停用版本按降级约定返回 null', () => {
    const adapter = new PublishedReleaseRuntimeArtifactAdapter(store);
    const draftCode = createDraft(api, '物料清单').modelCode;
    expect(adapter.resolveArtifact(draftCode)).toBeNull();
    expect(adapter.resolveArtifact('MDL_GHOST')).toBeNull();
    expect(adapter.resolveArtifact(draftCode, releaseV1.releaseCode)).toBeNull();
    api.transitionRelease(ACTOR, { releaseCode: releaseV1.releaseCode, action: '下线' });
    expect(adapter.resolveArtifact(modelCode)).toBeNull();
    expect(adapter.resolveArtifact(modelCode, releaseV1.releaseCode)).toBeNull();
  });
});
