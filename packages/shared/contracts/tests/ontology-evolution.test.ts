import { describe, expect, it } from 'vitest';
import {
  EmptyAgentAppOntologyBindingQueryPort,
  EmptyKnowledgeOntologyImpactQueryPort,
  ERROR_CODES,
  ONTOLOGY_CHANGE_TYPES,
  ONTOLOGY_EVOLUTION_ACTIONS,
  ONTOLOGY_EVOLUTION_RULE_REFS,
  ONTOLOGY_EVOLUTION_TOOLS,
  ONTOLOGY_IMPACT_AGENT_APP_UNAVAILABLE_REASON,
  ONTOLOGY_IMPACT_KNOWLEDGE_UNAVAILABLE_REASON,
  ONTOLOGY_IMPACT_SUGGESTION_KINDS,
  ONTOLOGY_IMPACT_UNLABELED_RELEASE_ID,
  ONTOLOGY_RUNTIME_ARTIFACT_SCHEMA_VERSION,
  ONTOLOGY_RUNTIME_RULES,
  SUPP_D1_EVO_LEDGER,
  UnavailableOntologyRuntimeArtifactPort,
  normalizeEvolution,
  runtimeArtifactDigestPayload,
  type OntologyRuntimeArtifactContent,
  type RuntimeArtifactElementEvolution,
} from '../src/index.js';

const LEDGER_REFS = SUPP_D1_EVO_LEDGER.map((item) => item.ref);

function evolutionFixture(
  overrides: Partial<RuntimeArtifactElementEvolution> = {},
): RuntimeArtifactElementEvolution {
  return { deprecated: false, aliases: [], ...overrides };
}

/** 覆盖制品全部要素类别的最小内容，用于摘要规范化口径验证 */
function contentFixture(): OntologyRuntimeArtifactContent {
  const entityType = {
    objectKey: 'Supplier',
    objectName: '供应商',
    definitionContent: '供应商对象类型',
    enabledStatus: '启用',
    implementedInterfaces: ['ISupplier', 'IAuditable'],
    properties: [
      {
        propertyKey: 'supplierName',
        propertyName: '供应商名称',
        definitionContent: '名称',
        enabledStatus: '启用',
      },
      {
        propertyKey: 'supplierCode',
        propertyName: '供应商编码',
        definitionContent: '编码',
        enabledStatus: '启用',
      },
    ],
  };
  const relationType = {
    linkKey: 'supplies',
    linkName: '供应关系',
    sourceObjectKey: 'Supplier',
    targetObjectKey: 'Material',
    definitionContent: '供应物料',
    enabledStatus: '启用',
  };
  return {
    objectTypes: [
      {
        objectKey: 'Supplier',
        objectName: '供应商',
        definitionContent: '供应商对象类型',
        enabledStatus: '启用',
        implementedInterfaces: ['ISupplier', 'IAuditable'],
        propertyKeys: ['supplierName', 'supplierCode'],
        evolution: evolutionFixture({ aliases: ['Vendor', 'Provider'] }),
      },
      {
        objectKey: 'Material',
        objectName: '物料',
        definitionContent: '物料对象类型',
        enabledStatus: '启用',
        implementedInterfaces: [],
        propertyKeys: ['materialCode'],
        evolution: evolutionFixture(),
      },
    ],
    propertyTypes: [
      {
        propertyKey: 'supplierName',
        propertyName: '供应商名称',
        ownerObjectKey: 'Supplier',
        definitionContent: '名称',
        enabledStatus: '启用',
        evolution: evolutionFixture(),
      },
    ],
    linkTypes: [
      {
        linkKey: 'supplies',
        linkName: '供应关系',
        sourceObjectKey: 'Supplier',
        targetObjectKey: 'Material',
        definitionContent: '供应物料',
        enabledStatus: '启用',
        evolution: evolutionFixture({ deprecated: true, supersededBy: 'provides' }),
      },
    ],
    interfaces: [
      {
        interfaceKey: 'ISupplier',
        interfaceName: '供应商接口',
        ownerObjectKey: 'Supplier',
        definitionContent: '接口契约',
        enabledStatus: '启用',
        evolution: evolutionFixture(),
      },
    ],
    actionTypes: [
      {
        actionKey: 'renameSupplier',
        actionName: '重命名供应商',
        ownerObjectKey: 'Supplier',
        referencedKeys: ['supplierName', 'supplierCode'],
        definitionContent: '写回名称',
        enabledStatus: '启用',
        evolution: evolutionFixture(),
      },
    ],
    functions: [
      {
        functionKey: 'supplierLabel',
        functionName: '供应商标签',
        referencedKeys: ['supplierName'],
        definitionContent: '拼接标签',
        enabledStatus: '启用',
        evolution: evolutionFixture({ changeSummary: '待重命名' }),
      },
    ],
    rules: [...ONTOLOGY_RUNTIME_RULES],
    extractionSchema: {
      elementTypes: ['对象类型', '属性类型', '链接类型'],
      schemaDigest: 'digest-of-extraction',
      entityTypes: [entityType],
      relationTypes: [relationType],
    },
    actionSpecs: [
      {
        actionKey: 'renameSupplier',
        actionName: '重命名供应商',
        behaviorRef: 'FUNC-01',
        permissionIds: ['PERM-FUNC-01'],
        participatesInExtraction: false,
      },
    ],
    toolSpecs: [...ONTOLOGY_EVOLUTION_TOOLS],
    permissionMappings: [
      {
        targetKind: '元素维护',
        targetRef: 'renameSupplier',
        behaviorRef: 'FUNC-01',
        permissionIds: ['PERM-FUNC-01'],
        sourceRef: 'yaml/m2-behavior-model.yaml',
      },
      {
        targetKind: '制品查询',
        targetRef: '运行时制品查询',
        behaviorRef: 'Q-01',
        permissionIds: ['PERM-Q-01'],
        sourceRef: 'SUPP-D1-EVO-04',
      },
    ],
    lineage: {
      modelCode: 'ONT-0001',
      modelName: '供应链本体',
      businessDomain: '供应链',
      releaseCode: 'REL-0001',
      releaseVersionNo: 'v1.0',
      releaseTime: '2026-01-05T00:00:00.000Z',
      compiledFrom: 'frozen-version-snapshot',
      sourceElementCount: 8,
      extractionSchemaDigest: 'digest-of-extraction',
    },
  };
}

describe('SUPP-D1-EVO 增补台账', () => {
  it('四条增补编号连续且不改 V9 文档编号体系', () => {
    expect(LEDGER_REFS).toEqual([
      'SUPP-D1-EVO-01',
      'SUPP-D1-EVO-02',
      'SUPP-D1-EVO-03',
      'SUPP-D1-EVO-04',
    ]);
    for (const item of SUPP_D1_EVO_LEDGER) {
      expect(item.title.length).toBeGreaterThan(0);
      expect(item.caliber.length).toBeGreaterThan(0);
      expect(item.sourceRef).toContain('工单 10010');
    }
  });

  it('制品结构版本与变更类型枚举逐字固定', () => {
    expect(ONTOLOGY_RUNTIME_ARTIFACT_SCHEMA_VERSION).toBe('ontology-runtime-artifact/v1');
    expect(ONTOLOGY_CHANGE_TYPES).toEqual(['新增', '修改', '废弃', '重命名']);
    expect(ONTOLOGY_IMPACT_SUGGESTION_KINDS).toEqual([
      '重建知识库抽取',
      '重新发布Agent应用',
      '无需处理',
    ]);
    expect(ONTOLOGY_IMPACT_UNLABELED_RELEASE_ID).toBe('未标注发布版本');
  });

  it('规则台账区分 yaml 既有规则与 EVO 增补规则', () => {
    const evoRules = ONTOLOGY_RUNTIME_RULES.filter((rule) => rule.origin === '增补');
    expect(evoRules.map((rule) => rule.ruleId)).toEqual([...ONTOLOGY_EVOLUTION_RULE_REFS]);
    for (const rule of evoRules) {
      expect(rule.supplementRef).toBe('SUPP-D1-EVO-02');
      expect(rule.scope).toBe('演化治理');
    }
    const yamlRules = ONTOLOGY_RUNTIME_RULES.filter((rule) => rule.origin === 'yaml');
    expect(yamlRules.length).toBeGreaterThan(0);
    for (const rule of yamlRules) {
      expect(rule.sourceRef).toContain('yaml/');
      expect(rule.supplementRef).toBeUndefined();
    }
    expect(new Set(ONTOLOGY_RUNTIME_RULES.map((rule) => rule.ruleId)).size).toBe(
      ONTOLOGY_RUNTIME_RULES.length,
    );
  });

  it('5 个工具与 5 个增补行动点均挂在增补编号下，且不与既有命名冲突', () => {
    expect(ONTOLOGY_EVOLUTION_TOOLS.map((tool) => tool.toolName)).toEqual([
      'ontology_evolution_save',
      'ontology_runtime_artifact_get',
      'ontology_runtime_artifact_export',
      'ontology_release_diff',
      'ontology_impact_analyze',
    ]);
    for (const tool of ONTOLOGY_EVOLUTION_TOOLS) {
      expect(LEDGER_REFS).toContain(tool.supplementRef);
      expect(tool.permissionIds.length).toBeGreaterThan(0);
      expect(['FUNC-01', 'Q-01']).toContain(tool.behaviorRef);
    }
    expect(ONTOLOGY_EVOLUTION_ACTIONS.map((action) => action.actionId)).toEqual([
      'actOntoEvolutionSave',
      'actOntoArtifactView',
      'actOntoArtifactExport',
      'actOntoReleaseDiff',
      'actOntoImpactAnalyze',
    ]);
    for (const action of ONTOLOGY_EVOLUTION_ACTIONS) {
      expect(LEDGER_REFS).toContain(action.supplementRef);
      expect(['frmOntologyModelList', 'frmOntologyElementEdit', 'frmOntologyReleaseList']).toContain(
        action.hostScreenId,
      );
      expect(action.permissionRef).toEqual([
        action.behaviorRef === 'FUNC-01' ? 'PERM-FUNC-01' : 'PERM-Q-01',
      ]);
    }
  });

  it('演化相关错误码为新增码，不复用既有码位', () => {
    for (const code of [
      'EVOLUTION_REF_INVALID',
      'EVOLUTION_CYCLE',
      'EVOLUTION_ALIAS_INVALID',
      'ARTIFACT_RELEASE_UNAVAILABLE',
      'ARTIFACT_DIGEST_MISMATCH',
    ] as const) {
      expect(ERROR_CODES[code]).toBe(code);
    }
  });
});

describe('normalizeEvolution 规范化口径', () => {
  it('无有效标记时返回 undefined，不落库空对象', () => {
    expect(normalizeEvolution(undefined)).toBeUndefined();
    expect(normalizeEvolution({})).toBeUndefined();
    expect(normalizeEvolution({ deprecated: false })).toBeUndefined();
    expect(normalizeEvolution({ supersededBy: '   ', changeSummary: '', aliases: [' ', ''] })).toBeUndefined();
  });

  it('去空白、别名去重升序，deprecated 仅在 true 时保留', () => {
    expect(
      normalizeEvolution({
        deprecated: true,
        supersededBy: '  Vendor  ',
        aliases: ['Provider', ' vendor ', 'Provider', ''],
        changeSummary: '  重命名  ',
        effectiveRelease: ' v2.0 ',
      }),
    ).toEqual({
      deprecated: true,
      supersededBy: 'Vendor',
      aliases: ['Provider', 'vendor'],
      changeSummary: '重命名',
      effectiveRelease: 'v2.0',
    });
  });

  it('只给单个字段时其余字段不写入，保证既有快照字节不变', () => {
    expect(normalizeEvolution({ changeSummary: '补充说明' })).toEqual({ changeSummary: '补充说明' });
    expect(normalizeEvolution({ aliases: ['oldKey'] })).toEqual({ aliases: ['oldKey'] });
    expect(Object.keys(normalizeEvolution({ deprecated: true }) ?? {})).toEqual(['deprecated']);
  });
});

describe('runtimeArtifactDigestPayload 确定性', () => {
  it('要素与嵌套数组的插入顺序不影响摘要输入', () => {
    const base = contentFixture();
    const shuffled: OntologyRuntimeArtifactContent = {
      ...base,
      rules: [...base.rules].reverse(),
      toolSpecs: [...base.toolSpecs].reverse(),
      permissionMappings: [...base.permissionMappings].reverse(),
      objectTypes: [...base.objectTypes].reverse().map((item) => ({
        ...item,
        implementedInterfaces: [...item.implementedInterfaces].reverse(),
        propertyKeys: [...item.propertyKeys].reverse(),
        evolution: { ...item.evolution, aliases: [...item.evolution.aliases].reverse() },
      })),
      actionTypes: base.actionTypes.map((item) => ({
        ...item,
        referencedKeys: [...item.referencedKeys].reverse(),
      })),
      extractionSchema: {
        ...base.extractionSchema,
        entityTypes: base.extractionSchema.entityTypes.map((entity) => ({
          ...entity,
          implementedInterfaces: [...entity.implementedInterfaces].reverse(),
          properties: [...entity.properties].reverse(),
        })),
      },
    };
    expect(runtimeArtifactDigestPayload(shuffled)).toBe(runtimeArtifactDigestPayload(base));
  });

  it('可选字段缺省与显式 undefined 归一为 null，摘要输入不含发布状态', () => {
    const base = contentFixture();
    const payload = runtimeArtifactDigestPayload(base);
    expect(payload).toContain('"supersededBy":null');
    expect(payload).not.toContain('releaseStatus');
    const explicit: OntologyRuntimeArtifactContent = {
      ...base,
      propertyTypes: base.propertyTypes.map((item) => ({
        ...item,
        evolution: { ...item.evolution, supersededBy: undefined, changeSummary: undefined, effectiveRelease: undefined },
      })),
    };
    expect(runtimeArtifactDigestPayload(explicit)).toBe(payload);
  });

  it('内容变化必然改变摘要输入，血缘版本变化亦计入', () => {
    const base = contentFixture();
    const renamed: OntologyRuntimeArtifactContent = {
      ...base,
      objectTypes: base.objectTypes.map((item) =>
        item.objectKey === 'Supplier' ? { ...item, objectName: '供应商（新名称）' } : item,
      ),
    };
    expect(runtimeArtifactDigestPayload(renamed)).not.toBe(runtimeArtifactDigestPayload(base));
    const otherRelease: OntologyRuntimeArtifactContent = {
      ...base,
      lineage: { ...base.lineage, releaseVersionNo: 'v2.0' },
    };
    expect(runtimeArtifactDigestPayload(otherRelease)).not.toBe(runtimeArtifactDigestPayload(base));
  });
});

describe('跨域端口默认实现按降级约定返回空值', () => {
  it('知识库与应用绑定端口未装配时 available=false 且返回空数组', () => {
    const knowledge = new EmptyKnowledgeOntologyImpactQueryPort();
    const agentApp = new EmptyAgentAppOntologyBindingQueryPort();
    expect(knowledge.available).toBe(false);
    expect(knowledge.listKnowledgeBasesByModel()).toEqual([]);
    expect(knowledge.listInstanceReleaseUsage()).toEqual([]);
    expect(agentApp.available).toBe(false);
    expect(agentApp.listOntologyBindings()).toEqual([]);
    expect(ONTOLOGY_IMPACT_KNOWLEDGE_UNAVAILABLE_REASON).toContain('未装配');
    expect(ONTOLOGY_IMPACT_AGENT_APP_UNAVAILABLE_REASON).toContain('D4');
  });

  it('运行时制品端口未装配时返回 null，不抛错', () => {
    expect(new UnavailableOntologyRuntimeArtifactPort().resolveArtifact()).toBeNull();
  });
});
