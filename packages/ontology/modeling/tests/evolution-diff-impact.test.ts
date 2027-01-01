import { beforeEach, describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  ONTOLOGY_IMPACT_AGENT_APP_UNAVAILABLE_REASON,
  ONTOLOGY_IMPACT_KNOWLEDGE_UNAVAILABLE_REASON,
  ONTOLOGY_IMPACT_UNLABELED_RELEASE_ID,
  createBaseRecord,
  isDomainError,
  type AgentAppOntologyBindingQueryPort,
  type ElementType,
  type KnowledgeOntologyImpactQueryPort,
  type OntologyImpactAgentAppItem,
  type OntologyImpactInstanceUsage,
  type OntologyImpactKnowledgeBaseItem,
} from '@ontology-harness/contracts';
import { OntologyApi } from '../src/api/ontology-api.js';
import type { OntologyElementDefinition } from '../src/models/ontology-model.js';
import type { OntologyReleaseRecord } from '../src/models/ontology-release.js';
import { createMemoryStore, type MemoryOntologyStore } from '../src/repository/repository.js';
import {
  changeCountsOf,
  diffElementDefinitions,
  diffSummaryOf,
} from '../src/services/ontology-diff-service.js';
import { ACTOR, VALID_ELEMENTS, actorAt, createDraft } from './helpers.js';

const T1 = '2026-01-05T00:00:00.000Z';
const T2 = '2026-02-05T00:00:00.000Z';

function element(
  elementType: ElementType,
  elementKey: string,
  extra: Partial<OntologyElementDefinition> = {},
): OntologyElementDefinition {
  return {
    ...createBaseRecord({ actorId: 'tester' }, 'elem'),
    definitionCode: `DEF_${elementKey}`,
    modelCode: 'MDL_1',
    elementType,
    elementKey,
    elementName: elementKey,
    definitionContent: '定义内容',
    enabledStatus: '启用',
    ...extra,
  };
}

function codeOf(work: () => unknown): string {
  try {
    work();
  } catch (error) {
    return isDomainError(error) ? error.code : String(error);
  }
  return 'NO_ERROR';
}

class StubKnowledgePort implements KnowledgeOntologyImpactQueryPort {
  constructor(
    readonly available: boolean,
    private readonly knowledgeBases: readonly OntologyImpactKnowledgeBaseItem[],
    private readonly usage: readonly OntologyImpactInstanceUsage[],
  ) {}

  listKnowledgeBasesByModel(): readonly OntologyImpactKnowledgeBaseItem[] {
    return this.knowledgeBases;
  }

  listInstanceReleaseUsage(): readonly OntologyImpactInstanceUsage[] {
    return this.usage;
  }
}

class StubAgentAppPort implements AgentAppOntologyBindingQueryPort {
  constructor(
    readonly available: boolean,
    private readonly bindings: readonly OntologyImpactAgentAppItem[],
  ) {}

  listOntologyBindings(): readonly OntologyImpactAgentAppItem[] {
    return this.bindings;
  }
}

describe('diffElementDefinitions 四类变更口径', () => {
  it('同一标识的定义字段变化判为修改，字段名升序给出', () => {
    const from = [element('对象类型', 'Supplier')];
    const to = [element('对象类型', 'Supplier', { elementName: '供应商（新）', definitionContent: '新定义' })];
    const changes = diffElementDefinitions(from, to);
    expect(changes).toHaveLength(1);
    expect(changes[0]?.changeType).toBe('修改');
    expect(changes[0]?.changedFields).toEqual(['definitionContent', 'elementName']);
    expect(changes[0]?.summary).toBe('元素「Supplier」变更字段：definitionContent、elementName');
  });

  it('仅演化标记变化也判为修改，别名顺序不影响判定', () => {
    const from = [element('函数', 'label', { evolution: { aliases: ['b', 'a'] } })];
    const sameMeaning = [element('函数', 'label', { evolution: { aliases: ['a', 'b'] } })];
    expect(diffElementDefinitions(from, sameMeaning)).toEqual([]);
    const changed = [element('函数', 'label', { evolution: { aliases: ['a', 'b'], changeSummary: '补充说明' } })];
    const changes = diffElementDefinitions(from, changed);
    expect(changes[0]?.changeType).toBe('修改');
    expect(changes[0]?.changedFields).toEqual(['evolution.changeSummary']);
  });

  it('同一标识在目标版本被标记 deprecated 判为废弃', () => {
    const from = [element('接口', 'ISupplier')];
    const to = [element('接口', 'ISupplier', { evolution: { deprecated: true, changeSummary: '接口废弃' } })];
    const changes = diffElementDefinitions(from, to);
    expect(changes[0]?.changeType).toBe('废弃');
    expect(changes[0]?.summary).toBe('元素「ISupplier」在目标版本被标记废弃');
    const alreadyDeprecated = [element('接口', 'ISupplier', { evolution: { deprecated: true } })];
    expect(
      diffElementDefinitions(alreadyDeprecated, [
        element('接口', 'ISupplier', { evolution: { deprecated: true, changeSummary: '补充' } }),
      ])[0]?.changeType,
    ).toBe('修改');
  });

  it('被移除元素由新增元素通过别名或 supersededBy 承接时判为重命名', () => {
    const byAlias = diffElementDefinitions(
      [element('函数', 'supplierLabel')],
      [element('函数', 'vendorLabel', { evolution: { aliases: ['supplierLabel'] } })],
    );
    expect(byAlias).toEqual([
      {
        changeType: '重命名',
        elementType: '函数',
        elementKey: 'vendorLabel',
        previousElementKey: 'supplierLabel',
        elementName: 'vendorLabel',
        changedFields: ['elementKey'],
        summary: '元素「supplierLabel」重命名为「vendorLabel」',
      },
    ]);

    const bySupersededBy = diffElementDefinitions(
      [element('函数', 'supplierLabel', { evolution: { supersededBy: 'vendorLabel' } })],
      [element('函数', 'vendorLabel')],
    );
    expect(bySupersededBy[0]?.changeType).toBe('重命名');
    expect(bySupersededBy[0]?.previousElementKey).toBe('supplierLabel');
  });

  it('旧标识仍在目标版本时不算重命名，跨元素类型也不承接', () => {
    const kept = diffElementDefinitions(
      [element('函数', 'supplierLabel')],
      [element('函数', 'supplierLabel'), element('函数', 'vendorLabel', { evolution: { aliases: ['supplierLabel'] } })],
    );
    expect(kept.map((item) => item.changeType)).toEqual(['新增']);

    const crossType = diffElementDefinitions(
      [element('对象类型', 'Supplier')],
      [element('函数', 'Vendor', { evolution: { aliases: ['Supplier'] } })],
    );
    expect(crossType.map((item) => item.changeType).sort()).toEqual(['废弃', '新增']);
  });

  it('一个被移除元素只被承接一次，其余新增仍为新增', () => {
    const changes = diffElementDefinitions(
      [element('函数', 'oldLabel')],
      [
        element('函数', 'newA', { evolution: { aliases: ['oldLabel'] } }),
        element('函数', 'newB', { evolution: { aliases: ['oldLabel'] } }),
      ],
    );
    expect(changes.map((item) => `${item.changeType}:${item.elementKey}`)).toEqual(['重命名:newA', '新增:newB']);
  });

  it('无变更时为空，输出按元素类型分组且同类型内标识升序，插入顺序不影响结果', () => {
    const same = [element('对象类型', 'Supplier'), element('函数', 'label')];
    expect(diffElementDefinitions(same, [...same].reverse())).toEqual([]);
    const added = [element('对象类型', 'Supplier'), element('函数', 'label'), element('对象类型', 'Material')];
    const changes = diffElementDefinitions([], added);
    expect(changes.every((item) => item.changeType === '新增')).toBe(true);
    expect(changes.filter((item) => item.elementType === '对象类型').map((item) => item.elementKey)).toEqual([
      'Material',
      'Supplier',
    ]);
    expect(new Set(changes.map((item) => item.elementType)).size).toBe(2);
    expect(diffElementDefinitions([], [...added].reverse())).toEqual(changes);
  });

  it('计数与摘要覆盖四类变更且格式固定', () => {
    const changes = diffElementDefinitions(
      [
        element('函数', 'oldLabel'),
        element('接口', 'ISupplier'),
        element('对象类型', 'Supplier'),
      ],
      [
        element('函数', 'newLabel', { evolution: { aliases: ['oldLabel'] } }),
        element('接口', 'ISupplier', { evolution: { deprecated: true } }),
        element('对象类型', 'Vendor'),
        element('对象类型', 'Supplier', { elementName: '改名' }),
      ],
    );
    expect(changeCountsOf(changes)).toEqual({ 新增: 1, 修改: 1, 废弃: 1, 重命名: 1 });
    expect(diffSummaryOf(changes)).toBe('共 4 项变更：新增 1、修改 1、废弃 1、重命名 1');
    expect(diffSummaryOf([])).toBe('共 0 项变更：新增 0、修改 0、废弃 0、重命名 0');
    expect(changeCountsOf([])).toEqual({ 新增: 0, 修改: 0, 废弃: 0, 重命名: 0 });
  });
});

describe('OntologyApi.diffReleases 版本差异', () => {
  let store: MemoryOntologyStore;
  let api: OntologyApi;
  let modelCode: string;
  let releaseV1: OntologyReleaseRecord;
  let releaseV2: OntologyReleaseRecord;

  beforeEach(() => {
    store = createMemoryStore();
    api = new OntologyApi(store);
    modelCode = createDraft(api).modelCode;
    api.validateModel(ACTOR, { modelCode });
    releaseV1 = api.publishModel(actorAt(T1), { modelCode, releaseVersionNo: 'v1.0' }).release;

    const rows = VALID_ELEMENTS.filter((item) => item.elementKey !== 'supplierLabel');
    api.saveElements(ACTOR, {
      modelCode,
      elementDefinitions: [
        ...rows,
        { elementType: '函数', elementKey: 'vendorLabel', elementName: '供应商标签（新标识）', relatedDefKey: 'supplierName', definitionContent: '承接旧标识' },
        { elementType: '属性类型', elementKey: 'materialSpec', elementName: '物料规格', parentDefKey: 'Material', definitionContent: '新增属性' },
      ],
      mode: 'replace',
    });
    api.saveEvolution(ACTOR, {
      modelCode,
      elementType: '函数',
      elementKey: 'vendorLabel',
      evolution: { aliases: ['supplierLabel'], changeSummary: '标识重命名' },
    });
    api.saveEvolution(ACTOR, {
      modelCode,
      elementType: '接口',
      elementKey: 'ISupplier',
      evolution: { deprecated: true },
    });
    api.validateModel(ACTOR, { modelCode });
    releaseV2 = api.publishModel(actorAt(T2), { modelCode, releaseVersionNo: 'v2.0' }).release;
  });

  it('主路径：只比对冻结快照，四类变更齐备且摘要与计数一致', () => {
    const diff = api.diffReleases(ACTOR, {
      modelCode,
      fromReleaseCode: releaseV1.releaseCode,
      toReleaseCode: releaseV2.releaseCode,
    });
    expect(diff.fromReleaseVersionNo).toBe('v1.0');
    expect(diff.toReleaseVersionNo).toBe('v2.0');
    expect(diff.counts['新增']).toBeGreaterThanOrEqual(1);
    expect(diff.counts['废弃']).toBeGreaterThanOrEqual(1);
    expect(diff.counts['重命名']).toBe(1);
    expect(diff.changes.find((item) => item.changeType === '重命名')).toMatchObject({
      elementKey: 'vendorLabel',
      previousElementKey: 'supplierLabel',
    });
    expect(diff.changes.find((item) => item.elementKey === 'ISupplier')?.changeType).toBe('废弃');
    expect(diff.summary).toBe(diffSummaryOf(diff.changes));
    expect(diff.counts).toEqual(changeCountsOf(diff.changes));
  });

  it('草稿后续改动不影响已发布版本之间的差异', () => {
    const before = api.diffReleases(ACTOR, {
      modelCode,
      fromReleaseCode: releaseV1.releaseCode,
      toReleaseCode: releaseV2.releaseCode,
    });
    api.saveEvolution(ACTOR, {
      modelCode,
      elementType: '对象类型',
      elementKey: 'Supplier',
      evolution: { deprecated: true },
    });
    const after = api.diffReleases(ACTOR, {
      modelCode,
      fromReleaseCode: releaseV1.releaseCode,
      toReleaseCode: releaseV2.releaseCode,
    });
    expect(after).toEqual(before);
  });

  it('已停用与已归档版本仍可比对（历史分析口径）', () => {
    api.transitionRelease(ACTOR, { releaseCode: releaseV1.releaseCode, action: '下线' });
    api.transitionRelease(ACTOR, { releaseCode: releaseV2.releaseCode, action: '归档' });
    const diff = api.diffReleases(ACTOR, {
      modelCode,
      fromReleaseCode: releaseV1.releaseCode,
      toReleaseCode: releaseV2.releaseCode,
    });
    expect(diff.changes.length).toBeGreaterThan(0);
  });

  it('同一版本、空编码、跨模型与不存在编码按既有码位拒绝', () => {
    expect(
      codeOf(() => api.diffReleases(ACTOR, { modelCode, fromReleaseCode: releaseV1.releaseCode, toReleaseCode: releaseV1.releaseCode })),
    ).toBe(ERROR_CODES.INVALID_QUERY_PARAM);
    expect(() =>
      api.diffReleases(ACTOR, { modelCode, fromReleaseCode: releaseV1.releaseCode, toReleaseCode: releaseV1.releaseCode }),
    ).toThrowError('差异比对的两个发布版本不能相同');
    expect(
      codeOf(() => api.diffReleases(ACTOR, { modelCode, fromReleaseCode: '  ', toReleaseCode: releaseV2.releaseCode })),
    ).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
    expect(
      codeOf(() => api.diffReleases(ACTOR, { modelCode, fromReleaseCode: releaseV1.releaseCode, toReleaseCode: '' })),
    ).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);

    const otherModel = createDraft(api, '物料清单').modelCode;
    api.validateModel(ACTOR, { modelCode: otherModel });
    const otherRelease = api.publishModel(actorAt(T2), { modelCode: otherModel, releaseVersionNo: 'v1.0' }).release;
    expect(
      codeOf(() => api.diffReleases(ACTOR, { modelCode, fromReleaseCode: releaseV1.releaseCode, toReleaseCode: otherRelease.releaseCode })),
    ).toBe(ERROR_CODES.PRECONDITION_FAILED);
    expect(() =>
      api.diffReleases(ACTOR, { modelCode, fromReleaseCode: releaseV1.releaseCode, toReleaseCode: otherRelease.releaseCode }),
    ).toThrowError('差异比对的两个发布版本必须属于同一本体模型');
    expect(
      codeOf(() => api.diffReleases(ACTOR, { modelCode, fromReleaseCode: 'REL_GHOST', toReleaseCode: releaseV2.releaseCode })),
    ).toBe(ERROR_CODES.NOT_FOUND);
    expect(
      codeOf(() => api.diffReleases(ACTOR, { modelCode: 'MDL_GHOST', fromReleaseCode: releaseV1.releaseCode, toReleaseCode: releaseV2.releaseCode })),
    ).toBe(ERROR_CODES.NOT_FOUND);
    expect(
      codeOf(() => api.diffReleases(actorAt(T2, ['ROLE-02']), { modelCode, fromReleaseCode: releaseV1.releaseCode, toReleaseCode: releaseV2.releaseCode })),
    ).toBe(ERROR_CODES.PERMISSION_DENIED);
  });

  it('无类型层变更时影响分析给出「无需处理」建议', () => {
    const sameElementsRelease = api.publishModel(actorAt('2026-03-05T00:00:00.000Z'), {
      modelCode,
      releaseVersionNo: 'v2.1',
    }).release;
    const impact = api.analyzeImpact(ACTOR, {
      modelCode,
      fromReleaseCode: releaseV2.releaseCode,
      toReleaseCode: sameElementsRelease.releaseCode,
    });
    expect(impact.changes).toEqual([]);
    expect(impact.suggestions).toEqual([
      {
        kind: '无需处理',
        targetRef: modelCode,
        reason: '两个发布版本之间无类型层变更，实例层与应用绑定无需处理',
      },
    ]);
  });

  it('端口未装配时两段显式标注不可用，不伪造计数', () => {
    const impact = api.analyzeImpact(ACTOR, {
      modelCode,
      fromReleaseCode: releaseV1.releaseCode,
      toReleaseCode: releaseV2.releaseCode,
    });
    expect(impact.knowledgeSectionAvailable).toBe(false);
    expect(impact.agentAppSectionAvailable).toBe(false);
    expect(impact.knowledgeBases).toEqual([]);
    expect(impact.instanceUsage).toEqual([]);
    expect(impact.agentApps).toEqual([]);
    expect(impact.unavailableReasons).toEqual([
      ONTOLOGY_IMPACT_KNOWLEDGE_UNAVAILABLE_REASON,
      ONTOLOGY_IMPACT_AGENT_APP_UNAVAILABLE_REASON,
    ]);
    expect(impact.suggestions).toEqual([
      {
        kind: '无需处理',
        targetRef: modelCode,
        reason: '存在类型层变更，但未识别到已启用本体的知识库、旧版本实例或有效应用绑定',
      },
    ]);
    expect(impact.summary).toContain('受影响知识库 0 个');
    expect(impact.summary).toContain('非目标版本实例 0 个');
  });

  it('装配知识库端口后给出重建建议：只针对已启用本体的知识库与非目标版本实例', () => {
    const knowledge = new StubKnowledgePort(
      true,
      [
        { kbCode: 'KB_1', kbName: '供应链知识库', kbStatus: '已启用', ontologyEnabled: true, objectInstanceCount: 3, linkInstanceCount: 1 },
        { kbCode: 'KB_2', kbName: '未启用本体', kbStatus: '草稿', ontologyEnabled: false, objectInstanceCount: 0, linkInstanceCount: 0 },
      ],
      [
        { ontologyReleaseId: releaseV1.releaseCode, schemaDigest: 'digest-v1', objectInstanceCount: 2, linkInstanceCount: 1 },
        { ontologyReleaseId: releaseV2.releaseCode, objectInstanceCount: 4, linkInstanceCount: 0 },
        { ontologyReleaseId: ONTOLOGY_IMPACT_UNLABELED_RELEASE_ID, objectInstanceCount: 0, linkInstanceCount: 0 },
      ],
    );
    const wired = new OntologyApi(store, undefined, undefined, { knowledge });
    const impact = wired.analyzeImpact(ACTOR, {
      modelCode,
      fromReleaseCode: releaseV1.releaseCode,
      toReleaseCode: releaseV2.releaseCode,
    });
    expect(impact.knowledgeSectionAvailable).toBe(true);
    expect(impact.agentAppSectionAvailable).toBe(false);
    expect(impact.unavailableReasons).toEqual([ONTOLOGY_IMPACT_AGENT_APP_UNAVAILABLE_REASON]);
    expect(impact.knowledgeBases.map((item) => item.kbCode)).toEqual(['KB_1', 'KB_2']);
    expect(impact.suggestions.map((item) => `${item.kind}:${item.targetRef}`)).toEqual([
      '重建知识库抽取:KB_1',
      `重建知识库抽取:${releaseV1.releaseCode}`,
    ]);
    expect(impact.suggestions[0]?.reason).toContain('v1.0 → v2.0');
    expect(impact.suggestions[1]?.reason).toContain('2 个对象实例与 1 个链接实例');
    expect(impact.summary).toContain('非目标版本实例 3 个');
  });

  it('装配应用绑定端口后只对有效绑定建议重新发布', () => {
    const agentApp = new StubAgentAppPort(true, [
      { appCode: 'APP_1', bindingType: '本体版本', bindingTargetKey: releaseV1.releaseCode, bindingStatus: '有效', appStatus: '已发布', refHealthStatus: '失效引用' },
      { appCode: 'APP_2', bindingType: '本体版本', bindingTargetKey: releaseV2.releaseCode, bindingStatus: '失效', appStatus: '已发布', refHealthStatus: '健康' },
    ]);
    const wired = new OntologyApi(store, undefined, undefined, { agentApp });
    const impact = wired.analyzeImpact(ACTOR, {
      modelCode,
      fromReleaseCode: releaseV1.releaseCode,
      toReleaseCode: releaseV2.releaseCode,
    });
    expect(impact.agentAppSectionAvailable).toBe(true);
    expect(impact.unavailableReasons).toEqual([ONTOLOGY_IMPACT_KNOWLEDGE_UNAVAILABLE_REASON]);
    expect(impact.suggestions).toHaveLength(1);
    expect(impact.suggestions[0]).toMatchObject({ kind: '重新发布Agent应用', targetRef: 'APP_1' });
    expect(impact.suggestions[0]?.reason).toContain('失效引用');
    expect(impact.summary).toContain('应用绑定 2 条');
    expect(impact.summary).toContain('建议 1 条');
  });
});
