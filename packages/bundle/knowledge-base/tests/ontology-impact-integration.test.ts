import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ONTOLOGY_IMPACT_AGENT_APP_UNAVAILABLE_REASON,
  ONTOLOGY_IMPACT_UNLABELED_RELEASE_ID,
  createBaseRecord,
  type OntologyImpactInstanceUsage,
} from '@ontology-harness/contracts';
import {
  KnowledgeOntologyImpactQueryAdapter,
  createMemoryKnowledgeStore,
  type KnowledgeBaseRecord,
  type KnowledgeStore,
  type OntologyLinkInstanceRecord,
  type OntologyObjectInstanceRecord,
} from '@ontology-harness/knowledge-base';
import {
  OntologyApi,
  createMemoryStore,
  type ElementInput,
} from '@ontology-harness/ontology-modeling';

const ACTOR = { actorId: 'impact-it', roles: ['ROLE-01'] };
const T1 = '2026-01-05T00:00:00.000Z';
const T2 = '2026-02-05T00:00:00.000Z';
const OTHER_MODEL_CODE = 'MDL_OTHER';
const DIGEST_V1 = 'digest-v1';

const ELEMENTS: readonly ElementInput[] = [
  { elementType: '对象类型', elementKey: 'Supplier', elementName: '供应商', definitionContent: '供应商对象类型', enabledStatus: '启用' },
  { elementType: '对象类型', elementKey: 'Material', elementName: '物料', definitionContent: '物料对象类型', enabledStatus: '启用' },
  { elementType: '属性类型', elementKey: 'supplierName', elementName: '供应商名称', parentDefKey: 'Supplier', definitionContent: '供应商名称属性', enabledStatus: '启用' },
  { elementType: '属性类型', elementKey: 'materialCode', elementName: '物料编码', parentDefKey: 'Material', definitionContent: '物料编码属性', enabledStatus: '启用' },
  { elementType: '链接类型', elementKey: 'supplies', elementName: '供应关系', relatedDefKey: 'Supplier->Material', definitionContent: '供应商供应物料', enabledStatus: '启用' },
  { elementType: '接口', elementKey: 'ISupplier', elementName: '供应商接口', parentDefKey: 'Supplier', relatedDefKey: 'supplierName', definitionContent: '供应商接口契约', enabledStatus: '启用' },
  { elementType: '操作类型', elementKey: 'renameSupplier', elementName: '重命名供应商', parentDefKey: 'Supplier', relatedDefKey: 'supplierName', definitionContent: '写回供应商名称', enabledStatus: '启用' },
  { elementType: '函数', elementKey: 'supplierLabel', elementName: '供应商标签', relatedDefKey: 'supplierName', definitionContent: '拼接供应商标签', enabledStatus: '启用' },
];

function kb(
  kbCode: string,
  kbName: string,
  extra: Partial<KnowledgeBaseRecord> = {},
): KnowledgeBaseRecord {
  return {
    ...createBaseRecord({ actorId: ACTOR.actorId, now: T1 }, 'kb'),
    kbCode,
    kbName,
    ontologyModelCode: 'MDL_PLACEHOLDER',
    ontologyEnabled: '启用',
    documentCount: 1,
    indexedDocumentCount: 1,
    kbStatus: '已启用',
    ...extra,
  };
}

function objectInstance(
  code: string,
  kbCode: string,
  extra: Partial<OntologyObjectInstanceRecord> = {},
): OntologyObjectInstanceRecord {
  return {
    ...createBaseRecord({ actorId: ACTOR.actorId, now: T1 }, 'obj'),
    objectInstanceCode: code,
    kbCode,
    modelCode: 'MDL_PLACEHOLDER',
    objectTypeKey: 'Supplier',
    canonicalName: `供应商-${code}`,
    objectStatus: '有效',
    ...extra,
  };
}

function linkInstance(
  code: string,
  kbCode: string,
  extra: Partial<OntologyLinkInstanceRecord> = {},
): OntologyLinkInstanceRecord {
  return {
    ...createBaseRecord({ actorId: ACTOR.actorId, now: T1 }, 'lnk'),
    linkInstanceCode: code,
    kbCode,
    linkTypeKey: 'supplies',
    srcObjectInstanceCode: 'OBJ_1',
    tgtObjectInstanceCode: 'OBJ_2',
    linkStatus: '有效',
    ...extra,
  };
}

let knowledgeStore: KnowledgeStore;
let api: OntologyApi;
let modelCode: string;
let releaseV1Code: string;
let releaseV2Code: string;

function usageOf(usage: readonly OntologyImpactInstanceUsage[], releaseId: string): OntologyImpactInstanceUsage {
  const found = usage.find((item) => item.ontologyReleaseId === releaseId);
  if (!found) throw new Error(`实例占用分组不存在：${releaseId}`);
  return found;
}

beforeEach(() => {
  const ontologyStore = createMemoryStore();
  const baseApi = new OntologyApi(ontologyStore);
  modelCode = baseApi.createModel(ACTOR, {
    modelName: '供应链本体',
    businessDomain: '供应链',
    elementDefinitions: ELEMENTS,
  }).modelCode;
  baseApi.validateModel(ACTOR, { modelCode });
  releaseV1Code = baseApi.publishModel({ ...ACTOR, now: T1 }, { modelCode, releaseVersionNo: 'v1.0' }).release.releaseCode;

  baseApi.saveElements(ACTOR, {
    modelCode,
    elementDefinitions: [
      ...ELEMENTS.filter((item) => item.elementKey !== 'supplierLabel'),
      { elementType: '函数', elementKey: 'vendorLabel', elementName: '供应商标签（新标识）', relatedDefKey: 'supplierName', definitionContent: '承接旧标识', enabledStatus: '启用' },
      { elementType: '属性类型', elementKey: 'materialSpec', elementName: '物料规格', parentDefKey: 'Material', definitionContent: '新增属性', enabledStatus: '启用' },
    ],
    mode: 'replace',
  });
  baseApi.saveEvolution(ACTOR, {
    modelCode,
    elementType: '函数',
    elementKey: 'vendorLabel',
    evolution: { aliases: ['supplierLabel'], changeSummary: '标识重命名' },
  });
  baseApi.saveEvolution(ACTOR, {
    modelCode,
    elementType: '接口',
    elementKey: 'ISupplier',
    evolution: { deprecated: true },
  });
  baseApi.validateModel(ACTOR, { modelCode });
  releaseV2Code = baseApi.publishModel({ ...ACTOR, now: T2 }, { modelCode, releaseVersionNo: 'v2.0' }).release.releaseCode;

  knowledgeStore = createMemoryKnowledgeStore();
  knowledgeStore.knowledgeBases.insert(kb('KB_1', '供应链知识库', { ontologyModelCode: modelCode }));
  knowledgeStore.knowledgeBases.insert(
    kb('KB_2', '未启用本体知识库', { ontologyModelCode: modelCode, ontologyEnabled: '停用', kbStatus: '草稿' }),
  );
  knowledgeStore.knowledgeBases.insert(kb('KB_OTHER', '其他本体知识库', { ontologyModelCode: OTHER_MODEL_CODE }));
  knowledgeStore.knowledgeBases.insert(kb('KB_VOID', '已删除知识库', { ontologyModelCode: modelCode, flag: 1 }));

  knowledgeStore.objectInstances.insert(
    objectInstance('OBJ_1', 'KB_1', { modelCode, ontologyReleaseId: releaseV1Code, schemaDigest: DIGEST_V1 }),
  );
  knowledgeStore.objectInstances.insert(
    objectInstance('OBJ_2', 'KB_1', { modelCode, ontologyReleaseId: releaseV1Code, schemaDigest: DIGEST_V1 }),
  );
  knowledgeStore.objectInstances.insert(
    objectInstance('OBJ_3', 'KB_1', { modelCode, ontologyReleaseId: releaseV2Code }),
  );
  knowledgeStore.objectInstances.insert(
    objectInstance('OBJ_4', 'KB_1', { modelCode, ontologyReleaseId: releaseV1Code, objectStatus: '失效' }),
  );
  knowledgeStore.objectInstances.insert(objectInstance('OBJ_5', 'KB_2', { modelCode }));
  knowledgeStore.objectInstances.insert(
    objectInstance('OBJ_6', 'KB_OTHER', { modelCode: OTHER_MODEL_CODE, ontologyReleaseId: releaseV1Code }),
  );
  knowledgeStore.objectInstances.insert(
    objectInstance('OBJ_7', 'KB_1', { modelCode, ontologyReleaseId: releaseV1Code, flag: 1 }),
  );
  knowledgeStore.linkInstances.insert(
    linkInstance('LNK_1', 'KB_1', { ontologyReleaseId: releaseV1Code, schemaDigest: DIGEST_V1 }),
  );
  knowledgeStore.linkInstances.insert(
    linkInstance('LNK_2', 'KB_1', { ontologyReleaseId: releaseV1Code, linkStatus: '失效' }),
  );
  knowledgeStore.linkInstances.insert(linkInstance('LNK_3', 'KB_OTHER', { ontologyReleaseId: releaseV1Code }));

  api = new OntologyApi(ontologyStore, undefined, undefined, {
    knowledge: new KnowledgeOntologyImpactQueryAdapter(knowledgeStore),
  });
});

describe('组合根装配真实知识库只读端口', () => {
  it('两个 Host 包互不依赖，只经组合包相遇（C-03）', () => {
    const depsOf = (relativePath: string): string[] => {
      const json = JSON.parse(
        readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8'),
      ) as { dependencies?: Record<string, string> };
      return Object.keys(json.dependencies ?? {});
    };
    const internalDepsOf = (relativePath: string): string[] =>
      depsOf(relativePath).filter((dep) => dep.startsWith('@ontology-harness/'));
    expect(internalDepsOf('../../../knowledge/knowledge-base/package.json')).toEqual(['@ontology-harness/contracts']);
    expect(internalDepsOf('../../../ontology/modeling/package.json')).toEqual(['@ontology-harness/contracts']);
    const bundleDeps = depsOf('../package.json');
    expect(bundleDeps).toContain('@ontology-harness/knowledge-base');
    expect(bundleDeps).toContain('@ontology-harness/ontology-modeling');
  });

  it('适配器只读可用：按模型过滤知识库，计数只算有效实例并按 kbCode 升序', () => {
    const adapter = new KnowledgeOntologyImpactQueryAdapter(knowledgeStore);
    expect(adapter.available).toBe(true);
    const rows = adapter.listKnowledgeBasesByModel(modelCode);
    expect(rows).toEqual([
      { kbCode: 'KB_1', kbName: '供应链知识库', kbStatus: '已启用', ontologyEnabled: true, objectInstanceCount: 3, linkInstanceCount: 1 },
      { kbCode: 'KB_2', kbName: '未启用本体知识库', kbStatus: '草稿', ontologyEnabled: false, objectInstanceCount: 1, linkInstanceCount: 0 },
    ]);
    expect(adapter.listKnowledgeBasesByModel(OTHER_MODEL_CODE).map((item) => item.kbCode)).toEqual(['KB_OTHER']);
    expect(adapter.listKnowledgeBasesByModel('MDL_GHOST')).toEqual([]);
    expect(adapter.listInstanceReleaseUsage('MDL_GHOST')).toEqual([]);
  });

  it('实例占用按发布版本分组：未标注归入固定标识，摘要取首个非空值', () => {
    const usage = new KnowledgeOntologyImpactQueryAdapter(knowledgeStore).listInstanceReleaseUsage(modelCode);
    expect(usage).toHaveLength(3);
    expect(new Set(usage.map((item) => item.ontologyReleaseId))).toEqual(
      new Set([releaseV1Code, releaseV2Code, ONTOLOGY_IMPACT_UNLABELED_RELEASE_ID]),
    );
    expect(usageOf(usage, releaseV1Code)).toEqual({
      ontologyReleaseId: releaseV1Code,
      schemaDigest: DIGEST_V1,
      objectInstanceCount: 2,
      linkInstanceCount: 1,
    });
    expect(usageOf(usage, releaseV2Code)).toEqual({
      ontologyReleaseId: releaseV2Code,
      objectInstanceCount: 1,
      linkInstanceCount: 0,
    });
    expect(usageOf(usage, ONTOLOGY_IMPACT_UNLABELED_RELEASE_ID)).toEqual({
      ontologyReleaseId: ONTOLOGY_IMPACT_UNLABELED_RELEASE_ID,
      objectInstanceCount: 1,
      linkInstanceCount: 0,
    });
  });

  it('影响分析主路径：知识库段可用、应用段显式不可用，建议覆盖旧版本与未标注实例', () => {
    const impact = api.analyzeImpact(ACTOR, {
      modelCode,
      fromReleaseCode: releaseV1Code,
      toReleaseCode: releaseV2Code,
    });
    expect(impact.knowledgeSectionAvailable).toBe(true);
    expect(impact.agentAppSectionAvailable).toBe(false);
    expect(impact.unavailableReasons).toEqual([ONTOLOGY_IMPACT_AGENT_APP_UNAVAILABLE_REASON]);
    expect(impact.agentApps).toEqual([]);
    expect(impact.knowledgeBases.map((item) => item.kbCode)).toEqual(['KB_1', 'KB_2']);
    expect(impact.changes.length).toBeGreaterThan(0);

    expect(impact.suggestions).toHaveLength(3);
    expect(new Set(impact.suggestions.map((item) => `${item.kind}:${item.targetRef}`))).toEqual(
      new Set([
        '重建知识库抽取:KB_1',
        `重建知识库抽取:${releaseV1Code}`,
        `重建知识库抽取:${ONTOLOGY_IMPACT_UNLABELED_RELEASE_ID}`,
      ]),
    );
    const kbSuggestion = impact.suggestions.find((item) => item.targetRef === 'KB_1');
    expect(kbSuggestion?.reason).toContain('v1.0 → v2.0');
    expect(kbSuggestion?.reason).toContain('供应链知识库');
    const staleSuggestion = impact.suggestions.find((item) => item.targetRef === releaseV1Code);
    expect(staleSuggestion?.reason).toContain('2 个对象实例与 1 个链接实例');
    expect(impact.summary).toContain('受影响知识库 2 个');
    expect(impact.summary).toContain('非目标版本实例 4 个');
    expect(impact.summary).toContain('应用绑定 0 条');
    expect(impact.summary).toContain('建议 3 条');
  });

  it('失效实例与已删除记录不计入，跨模型实例不串味', () => {
    const impact = api.analyzeImpact(ACTOR, {
      modelCode,
      fromReleaseCode: releaseV1Code,
      toReleaseCode: releaseV2Code,
    });
    expect(usageOf(impact.instanceUsage, releaseV1Code).objectInstanceCount).toBe(2);
    expect(impact.knowledgeBases.some((item) => item.kbCode === 'KB_OTHER' || item.kbCode === 'KB_VOID')).toBe(false);
    expect(impact.instanceUsage.every((item) => item.objectInstanceCount + item.linkInstanceCount > 0)).toBe(true);
  });

  it('无类型层变更时仍列出知识库，但只给「无需处理」建议', () => {
    const sameRelease = api.publishModel({ ...ACTOR, now: '2026-03-05T00:00:00.000Z' }, {
      modelCode,
      releaseVersionNo: 'v2.1',
    }).release;
    const impact = api.analyzeImpact(ACTOR, {
      modelCode,
      fromReleaseCode: releaseV2Code,
      toReleaseCode: sameRelease.releaseCode,
    });
    expect(impact.changes).toEqual([]);
    expect(impact.knowledgeBases).toHaveLength(2);
    expect(impact.suggestions).toEqual([
      {
        kind: '无需处理',
        targetRef: modelCode,
        reason: '两个发布版本之间无类型层变更，实例层与应用绑定无需处理',
      },
    ]);
  });

  it('对象实例未带摘要时回退取链接实例的首个非空摘要', () => {
    const isolated = createMemoryKnowledgeStore();
    isolated.knowledgeBases.insert(kb('KB_L', '仅链接带摘要知识库', { ontologyModelCode: modelCode }));
    isolated.objectInstances.insert(
      objectInstance('OBJ_L', 'KB_L', { modelCode, ontologyReleaseId: releaseV1Code }),
    );
    isolated.linkInstances.insert(
      linkInstance('LNK_L', 'KB_L', { ontologyReleaseId: releaseV1Code, schemaDigest: 'digest-link' }),
    );
    expect(new KnowledgeOntologyImpactQueryAdapter(isolated).listInstanceReleaseUsage(modelCode)).toEqual([
      {
        ontologyReleaseId: releaseV1Code,
        schemaDigest: 'digest-link',
        objectInstanceCount: 1,
        linkInstanceCount: 1,
      },
    ]);
  });

  it('未装配端口时退回空实现：两段不可用且不伪造计数', () => {
    const isolatedStore = createMemoryStore();
    const isolatedApi = new OntologyApi(isolatedStore);
    const isolatedModel = isolatedApi.createModel(ACTOR, {
      modelName: '孤立本体',
      businessDomain: '供应链',
      elementDefinitions: ELEMENTS,
    }).modelCode;
    isolatedApi.validateModel(ACTOR, { modelCode: isolatedModel });
    const from = isolatedApi.publishModel({ ...ACTOR, now: T1 }, { modelCode: isolatedModel, releaseVersionNo: 'v1.0' }).release;
    isolatedApi.saveEvolution(ACTOR, {
      modelCode: isolatedModel,
      elementType: '接口',
      elementKey: 'ISupplier',
      evolution: { deprecated: true },
    });
    const to = isolatedApi.publishModel({ ...ACTOR, now: T2 }, { modelCode: isolatedModel, releaseVersionNo: 'v2.0' }).release;
    const impact = isolatedApi.analyzeImpact(ACTOR, {
      modelCode: isolatedModel,
      fromReleaseCode: from.releaseCode,
      toReleaseCode: to.releaseCode,
    });
    expect(impact.knowledgeSectionAvailable).toBe(false);
    expect(impact.knowledgeBases).toEqual([]);
    expect(impact.instanceUsage).toEqual([]);
    expect(impact.unavailableReasons).toHaveLength(2);
  });
});
