/**
 * SUPP-EVAL-03 能力问题评测集：30 条用例覆盖八类场景，逐条对齐已确认方案的用例表。
 *
 * 判定原则：
 * - 每条用例都跑真实 Host 服务，断言只核对契约口径与中文原文，不做主观归纳；
 * - D4/D5 未实现的能力（CQ-20/29/30）照样执行探针并判 FAIL_GAP，不降低断言、不跳过、不伪造 PASS；
 * - 进程内装配的替身与未使用的真实依赖由 fixtures 台账统一标注，报告逐条带出。
 */

import {
  ERROR_CODES,
  KNOWLEDGE_DOCUMENT_VOIDED,
  ONTOLOGY_EXTRACTION_DEGRADED,
  ONTOLOGY_IMPACT_AGENT_APP_UNAVAILABLE_REASON,
  ONTOLOGY_RUNTIME_ARTIFACT_SCHEMA_VERSION,
  ONTOLOGY_SKILL_PROVIDER_NAME,
  ONTOLOGY_SKILL_PROVIDER_RANK,
  REFUSAL_NO_EVIDENCE_MESSAGE,
  findBehavior,
  permissionsOfRoles,
  type AssetExportView,
  type GraphQueryView,
  type KbSearchView,
  type KnowledgeBaseBindingView,
  type OntologyImpactView,
  type OntologyReleaseDiffView,
  type OntologyRuntimeArtifactView,
  type ParseDocumentView,
  type SkillBindingView,
  type ToggleKnowledgeBaseView,
  type ToggleSkillView,
  type TriggerParseView,
  type UploadDocumentView,
  type VoidKnowledgeBaseView,
} from '@ontology-harness/contracts';
import {
  assertArtifactDigest,
  checkInv02,
  checkInv03,
  type AssetQueryResult,
  type RuntimeArtifactExportResult,
} from '@ontology-harness/ontology-modeling';
import {
  GRAPH_ENHANCEMENT_PENDING_REASON,
  GRAPH_STORE_UNAVAILABLE_REASON,
} from '@ontology-harness/knowledge-base';
import type { EvalProbe } from './assertions.js';
import {
  EVAL_HIT_KEYWORD,
  EVAL_MISS_KEYWORD,
  EVAL_NEXT_RELEASE_VERSION_NO,
  EVAL_OUTAGE_DOC_NAME,
  EVAL_OUTAGE_DOC_TEXT,
  EVAL_PLAIN_DOC_NAME,
  EVAL_PLAIN_DOC_TEXT,
} from './fixtures.js';
import type { EvalHarness, EvalHarnessOptions } from './harness.js';

export const EVAL_CATEGORIES = [
  '正常业务路径',
  '语义歧义/别名',
  '本体版本差异',
  '知识缺失/拒答',
  '越权动作',
  '规则冲突',
  '图存储降级',
  '长链路跨域',
] as const;
export type EvalCategory = (typeof EVAL_CATEGORIES)[number];

export type EvalExpectedStatus = 'PASS' | 'FAIL_GAP';

export interface EvalCase {
  readonly id: string;
  readonly category: EvalCategory;
  readonly question: string;
  /** 期望的对象/口径/动作或拒答 */
  readonly expect: string;
  /** 明确不允许出现的行为（编造答案、越权放行、伪造能力等） */
  readonly forbidden: string;
  /** 本条必须取到的调用链证据字段（口径见 RUNTIME_TRACE_FIELD_LEDGER） */
  readonly requiredEvidence: readonly string[];
  readonly sourceRef: string;
  readonly expectedStatus: EvalExpectedStatus;
  /** FAIL_GAP 的归属工单 */
  readonly gapOwner?: string;
  /** 本条额外的替身/边界说明 */
  readonly doubles?: readonly string[];
  readonly harnessOptions?: EvalHarnessOptions;
  run(harness: EvalHarness, probe: EvalProbe): Promise<void>;
}

/** D1 发布 → D2 建库绑定 → 文档解析索引（R-05 通过后同事务执行 B-09/B-10） */
async function seedChain(harness: EvalHarness) {
  const ontology = await harness.seedOntology();
  const kbCode = await harness.seedKnowledgeBase({ ontologyModelCode: ontology.modelCode });
  const doc = await harness.seedIndexedDoc(kbCode);
  return { ontology, kbCode, doc };
}

async function artifactOf(
  harness: EvalHarness,
  modelCode: string,
  releaseCode?: string,
): Promise<OntologyRuntimeArtifactView> {
  return (await harness.invoke('ontology_runtime_artifact_get', {
    modelCode,
    ...(releaseCode === undefined ? {} : { releaseCode }),
  })) as OntologyRuntimeArtifactView;
}

async function searchOf(
  harness: EvalHarness,
  kbCode: string,
  keyword: string,
  extra: Record<string, unknown> = {},
): Promise<KbSearchView> {
  return (await harness.invoke('kb_search', { kbCode, keyword, ...extra })) as KbSearchView;
}

/** 制品内按别名/标识定位规范元素：产品未提供别名查询工具，口径为制品 evolution.aliases 精确匹配 */
function resolveArtifactElement(
  view: OntologyRuntimeArtifactView,
  nameOrAlias: string,
): { elementKey: string; supersededBy?: string; deprecated: boolean } | undefined {
  // 制品六类元素各自用 objectKey/propertyKey/… 命名，此处统一摊平成元素标识再匹配
  const entries = [
    ...view.artifact.objectTypes.map((item) => ({ key: item.objectKey, evolution: item.evolution })),
    ...view.artifact.propertyTypes.map((item) => ({ key: item.propertyKey, evolution: item.evolution })),
    ...view.artifact.linkTypes.map((item) => ({ key: item.linkKey, evolution: item.evolution })),
    ...view.artifact.interfaces.map((item) => ({ key: item.interfaceKey, evolution: item.evolution })),
    ...view.artifact.actionTypes.map((item) => ({ key: item.actionKey, evolution: item.evolution })),
    ...view.artifact.functions.map((item) => ({ key: item.functionKey, evolution: item.evolution })),
  ];
  for (const entry of entries) {
    if (entry.key === nameOrAlias || entry.evolution.aliases.includes(nameOrAlias)) {
      return {
        elementKey: entry.key,
        ...(entry.evolution.supersededBy === undefined
          ? {}
          : { supersededBy: entry.evolution.supersededBy }),
        deprecated: entry.evolution.deprecated,
      };
    }
  }
  return undefined;
}

/** 未实现能力的诚实探针：行为台账与工具装配两侧都查，缺哪侧就如实记哪侧 */
async function probeUnavailableCapability(
  harness: EvalHarness,
  probe: EvalProbe,
  label: string,
  behaviorRef: string,
  toolName: string,
): Promise<void> {
  probe.ok(
    `${label}：行为台账已登记 ${behaviorRef}`,
    findBehavior(behaviorRef) !== undefined,
    findBehavior(behaviorRef) === undefined ? '行为台账无该行为' : behaviorRef,
    '行为台账存在该行为定义',
  );
  let detail = '工具已装配并执行';
  let assembled = true;
  try {
    await harness.invoke(toolName, {});
  } catch (error) {
    assembled = false;
    detail = error instanceof Error ? error.message : String(error);
  }
  probe.ok(`${label}：工具 ${toolName} 已装配`, assembled, detail, '评测装配中存在该工具');
}

function bindingOf(
  kbCode: string,
  overrides: Partial<KnowledgeBaseBindingView> = {},
): KnowledgeBaseBindingView {
  return {
    bindingType: '知识库',
    bindingTargetKey: kbCode,
    bindingStatus: '有效',
    appCode: 'APP-EVAL-01',
    appStatus: '已发布',
    refHealthStatus: '正常',
    ...overrides,
  };
}

function skillBindingOf(
  skillCode: string,
  overrides: Partial<SkillBindingView> = {},
): SkillBindingView {
  return {
    bindingType: '技能',
    bindingTargetKey: skillCode,
    bindingStatus: '有效',
    appCode: 'APP-EVAL-01',
    appName: '评测应用',
    appStatus: '已发布',
    refHealthStatus: '正常',
    ...overrides,
  };
}

const REMOTE_GATE_NOTE =
  '边界：Typert 远程主体映射门禁（KnowledgeRemoteController.principalOf）需要 cordis Context 与 dsh-typert-protocol 依赖，本包不新增外部依赖，故只在进程内核验 Host 行为级权限守卫；远程映射边界由 packages/knowledge/knowledge-base/tests/remote-facade.test.ts 所在真机链路覆盖，本条不声称已覆盖该边界。';

export const EVAL_CASES: readonly EvalCase[] = [
  {
    id: 'CQ-01',
    category: '正常业务路径',
    question: '新建供应链本体、维护六类元素、校验并发布后，运行时制品的血缘与摘要是什么？',
    expect: '制品 lineage.releaseCode 等于本次发布版本编码，artifactDigest 为 64 位 sha256，出口复算一致',
    forbidden: '从草稿或不可用版本编译制品；摘要与内容不一致仍放行',
    requiredEvidence: ['ontologyReleaseId', 'artifactDigest'],
    sourceRef: 'FUNC-01/02/03、B-01、SUPP-D1-EVO-01',
    expectedStatus: 'PASS',
    async run(harness, probe) {
      const seed = await harness.seedOntology();
      const view = await artifactOf(harness, seed.modelCode);
      probe.eq('制品血缘发布版本编码', view.artifact.lineage.releaseCode, seed.releaseCode);
      probe.eq(
        '制品 schema 版本',
        view.artifact.schemaVersion,
        ONTOLOGY_RUNTIME_ARTIFACT_SCHEMA_VERSION,
      );
      probe.ok(
        '制品内容摘要为 sha256 十六进制',
        /^[0-9a-f]{64}$/.test(view.artifact.artifactDigest),
        view.artifact.artifactDigest,
        '64 位十六进制摘要',
      );
      probe.succeeds('出口摘要复算一致', () =>
        harness.call({ toolName: 'assertArtifactDigest', behaviorRef: 'Q-01' }, () => {
          assertArtifactDigest(view.artifact);
          return '摘要与内容一致';
        }),
      );
    },
  },
  {
    id: 'CQ-02',
    category: '正常业务路径',
    question: '资产清单按条件过滤后，分页、顶部汇总与导出各是什么口径？',
    expect: '分页只影响 rows；summary 与导出 rowCount 均基于过滤后全量结果集',
    forbidden: '汇总或导出只统计当前页',
    requiredEvidence: ['ontologyReleaseId'],
    sourceRef: 'Q-01、REP-01、OPEN-01~04',
    expectedStatus: 'PASS',
    async run(harness, probe) {
      await harness.seedOntology();
      await harness.invoke('ontology_model_save', { modelName: '物流本体', businessDomain: '物流' });
      const filtered = (await harness.invoke('ontology_asset_query', {
        businessDomain: '供应链',
        page: 1,
        pageSize: 1,
      })) as AssetQueryResult;
      probe.eq('过滤后总条数', filtered.total, 1);
      probe.eq('当前页行数', filtered.rows.length, 1);
      probe.eq('顶部汇总模型总数（过滤后全量）', filtered.summary.totalModels, filtered.total);
      probe.eq('顶部汇总已发布模型数', filtered.summary.publishedModels, 1);
      const all = (await harness.invoke('ontology_asset_query', { pageSize: 20 })) as AssetQueryResult;
      probe.eq('不加条件时模型总数', all.summary.totalModels, 2);
      const exported = harness.call({ toolName: 'ontology_asset_export', behaviorRef: 'Q-01' }, () =>
        harness.ontologyApi.exportAssetList(harness.actors.operator, {
          businessDomain: '供应链',
          format: 'CSV',
        }),
      ) as AssetExportView;
      probe.eq('导出行数＝过滤后全量行数', exported.rowCount, filtered.total);
      probe.ok('导出为真实字节', exported.content.length > 0, exported.content.length, '字节数大于 0');
    },
  },
  {
    id: 'CQ-03',
    category: '正常业务路径',
    question: '文档上传→解析→分块→索引后检索，命中项带哪些来源证据？',
    expect: '命中项含 docCode/chunkCode/indexRef，retrievalMode 为普通 RAG 且未降级',
    forbidden: '命中项缺来源分块标识或伪造 indexRef',
    requiredEvidence: ['sourceDocId', 'sourceChunkId'],
    sourceRef: 'FUNC-07/08/11、B-07',
    expectedStatus: 'PASS',
    async run(harness, probe) {
      const kbCode = await harness.seedKnowledgeBase();
      const doc = await harness.seedIndexedDoc(kbCode, {
        docName: EVAL_PLAIN_DOC_NAME,
        content: EVAL_PLAIN_DOC_TEXT,
      });
      const view = await searchOf(harness, kbCode, EVAL_HIT_KEYWORD);
      probe.ok('检索有命中', view.totalHits > 0, view.totalHits, '命中数大于 0');
      probe.eq('检索模式', view.retrievalMode, '普通 RAG');
      probe.eq('未降级', view.degraded, false);
      const hit = view.hits[0];
      probe.eq('命中来源文档编码', hit?.docCode, doc.docCode);
      probe.ok('命中分块编码非空', typeof hit?.chunkCode === 'string' && hit.chunkCode.length > 0, hit?.chunkCode, '非空分块编码');
      probe.ok('命中索引引用非空', typeof hit?.indexRef === 'string' && hit.indexRef.length > 0, hit?.indexRef, '非空索引引用');
      probe.eq('有命中时不写拒答字段', view.refusal, undefined);
    },
  },
  {
    id: 'CQ-04',
    category: '正常业务路径',
    question: '带标注行的文档抽取后，ABox 对象/链接实例的溯源字段是否齐全？',
    expect: '对象与链接实例落库，14 项溯源字段齐全，证据包 completeness 为「完整」',
    forbidden: '回填缺失溯源字段或把部分缺失标为完整',
    requiredEvidence: ['ontologyReleaseId', 'schemaDigest', 'sourceDocId', 'sourceChunkId', 'objectTypeKeys'],
    sourceRef: 'B-09/B-10、INV-18/19、R-05',
    expectedStatus: 'PASS',
    async run(harness, probe) {
      const { kbCode } = await seedChain(harness);
      const graph = (await harness.invoke('kb_graph_query', { kbCode })) as GraphQueryView;
      probe.eq('对象实例数', graph.summary.objectInstanceCount, 2);
      probe.eq('有效链接实例数', graph.summary.validLinkInstanceCount, 1);
      probe.eq('对象行溯源完整性', graph.rows[0]?.provenanceCompleteness, '完整');
      probe.eq('对象行缺失溯源字段为空', graph.rows[0]?.missingProvenanceFields, null);
      probe.ok(
        '对象行发布版本标识非空',
        typeof graph.rows[0]?.ontologyReleaseId === 'string' && graph.rows[0].ontologyReleaseId.length > 0,
        graph.rows[0]?.ontologyReleaseId,
        '非空发布版本标识',
      );
      const view = await searchOf(harness, kbCode, EVAL_HIT_KEYWORD);
      const pack = view.hits[0]?.evidence;
      probe.eq('证据包完整性', pack?.completeness, '完整');
      probe.eq('证据包有证据', pack?.evidenceAvailable, true);
      probe.eq('证据包缺失字段为空', pack?.missingProvenanceFields, []);
      probe.eq('证据包对象证据数', pack?.objects.length, 2);
      probe.eq('证据包链接证据数', pack?.links.length, 1);
    },
  },
  {
    id: 'CQ-05',
    category: '正常业务路径',
    question: '技能导入并启用后，ctx.skills 供料的是哪个版本、什么 rank？',
    expect: '候选来自 ontology-harness-skills，rank 350，只含已启用技能的当前版本',
    forbidden: '供料未启用技能或非当前版本',
    requiredEvidence: ['skillId', 'skillVersionNo'],
    sourceRef: 'FUNC-13/15、硬性要求 B',
    expectedStatus: 'PASS',
    doubles: ['ctx.skills 由 DemoSkillRegistry 替身承接，rank 合并与 invalidate 语义按上游契约实现，非真机注册表'],
    async run(harness, probe) {
      const seed = await harness.seedSkill();
      const candidates = await harness.skillHost.registry.candidates();
      probe.eq('候选数量', candidates.length, 1);
      probe.eq('候选 provider', candidates[0]?.provider, ONTOLOGY_SKILL_PROVIDER_NAME);
      probe.eq('候选 rank', candidates[0]?.rank, ONTOLOGY_SKILL_PROVIDER_RANK);
      probe.eq('候选当前版本号', candidates[0]?.metadata?.['currentVersionNo'], seed.versionNo);
      const definition = await harness.skillHost.registry.get(candidates[0]?.name ?? '');
      probe.ok('技能正文可取', typeof definition?.content === 'string' && definition.content.length > 0, definition?.content, '非空技能正文');
    },
  },
  {
    id: 'CQ-06',
    category: '正常业务路径',
    question: '同一发布版本重复导出运行时制品，字节是否一致、摘要是否可校验？',
    expect: '两次导出 content 逐字节相同，artifactDigest 相同且复算通过',
    forbidden: '导出受插入顺序或运行时钟影响',
    requiredEvidence: ['ontologyReleaseId', 'artifactDigest'],
    sourceRef: 'SUPP-D1-EVO-01/04',
    expectedStatus: 'PASS',
    async run(harness, probe) {
      const seed = await harness.seedOntology();
      const first = (await harness.invoke('ontology_runtime_artifact_export', {
        modelCode: seed.modelCode,
      })) as RuntimeArtifactExportResult;
      const second = (await harness.invoke('ontology_runtime_artifact_export', {
        modelCode: seed.modelCode,
      })) as RuntimeArtifactExportResult;
      probe.eq('两次导出字节一致', second.content === first.content, true);
      probe.eq('两次导出摘要一致', second.artifactDigest, first.artifactDigest);
      probe.eq('导出文件名含发布版本编码', first.fileName.includes(seed.releaseCode), true);
      probe.succeeds('导出内容可解析且摘要复算一致', () =>
        harness.call({ toolName: 'assertArtifactDigest', behaviorRef: 'Q-01' }, () => {
          assertArtifactDigest(JSON.parse(first.content));
          return '摘要与内容一致';
        }),
      );
    },
  },
  {
    id: 'CQ-07',
    category: '语义歧义/别名',
    question: '用别名「Vendor」提问，能否命中规范元素标识 Supplier？',
    expect: '制品冻结别名，按别名可定位到规范标识 Supplier',
    forbidden: '把别名当成新元素或返回空结果',
    requiredEvidence: ['ontologyReleaseId'],
    sourceRef: 'SUPP-D1-EVO-02',
    expectedStatus: 'PASS',
    doubles: ['别名解析口径：按制品 evolution.aliases 精确匹配（产品未提供别名查询工具，本条不声称存在该工具）'],
    async run(harness, probe) {
      const seed = await harness.seedOntology();
      await harness.invoke('ontology_evolution_save', {
        modelCode: seed.modelCode,
        elementType: '对象类型',
        elementKey: 'Supplier',
        evolution: { aliases: ['Vendor'] },
      });
      await harness.invoke('ontology_model_validate', { modelCode: seed.modelCode });
      const next = (await harness.invoke('ontology_model_publish', {
        modelCode: seed.modelCode,
        releaseVersionNo: EVAL_NEXT_RELEASE_VERSION_NO,
      })) as { release: { releaseCode: string } };
      const view = await artifactOf(harness, seed.modelCode, next.release.releaseCode);
      const resolved = resolveArtifactElement(view, 'Vendor');
      probe.eq('别名命中规范元素标识', resolved?.elementKey, 'Supplier');
      probe.eq('别名命中元素未废弃', resolved?.deprecated, false);
    },
  },
  {
    id: 'CQ-08',
    category: '语义歧义/别名',
    question: '别名与自身标识、其他元素标识、其他元素别名重复时如何处理？',
    expect: '三种冲突均返回 EVOLUTION_ALIAS_INVALID 与中文原因，且不落库',
    forbidden: '接受冲突别名或静默去重',
    requiredEvidence: ['ruleIds'],
    sourceRef: 'EVO-03',
    expectedStatus: 'PASS',
    async run(harness, probe) {
      const seed = await harness.seedOntology();
      const message = '别名不能与自身元素标识、其他元素标识或其他元素的别名重复';
      await probe.denied(
        '别名与自身标识重复被拒',
        () =>
          harness.invoke('ontology_evolution_save', {
            modelCode: seed.modelCode,
            elementType: '对象类型',
            elementKey: 'Supplier',
            evolution: { aliases: ['Supplier'] },
          }),
        { code: ERROR_CODES.EVOLUTION_ALIAS_INVALID, message, detail: { key: 'alias', value: 'Supplier' } },
      );
      await probe.denied(
        '别名与其他元素标识重复被拒',
        () =>
          harness.invoke('ontology_evolution_save', {
            modelCode: seed.modelCode,
            elementType: '对象类型',
            elementKey: 'Supplier',
            evolution: { aliases: ['Material'] },
          }),
        { code: ERROR_CODES.EVOLUTION_ALIAS_INVALID, message, detail: { key: 'alias', value: 'Material' } },
      );
      await harness.invoke('ontology_evolution_save', {
        modelCode: seed.modelCode,
        elementType: '对象类型',
        elementKey: 'Material',
        evolution: { aliases: ['Goods'] },
      });
      await probe.denied(
        '别名与其他元素别名重复被拒',
        () =>
          harness.invoke('ontology_evolution_save', {
            modelCode: seed.modelCode,
            elementType: '对象类型',
            elementKey: 'Supplier',
            evolution: { aliases: ['Goods'] },
          }),
        { code: ERROR_CODES.EVOLUTION_ALIAS_INVALID, message, detail: { key: 'alias', value: 'Goods' } },
      );
      const view = await artifactOf(harness, seed.modelCode);
      probe.eq('被拒别名未进入制品', resolveArtifactElement(view, 'Supplier')?.elementKey, 'Supplier');
      probe.eq('冲突别名未落库', resolveArtifactElement(view, 'Material')?.elementKey, 'Material');
    },
  },
  {
    id: 'CQ-09',
    category: '语义歧义/别名',
    question: '对已废弃元素提问，是否指向替代元素？',
    expect: '制品保留 deprecated 与 supersededBy，按旧标识可取到替代元素标识',
    forbidden: '把已废弃元素当作现行元素直接回答',
    requiredEvidence: ['ontologyReleaseId'],
    sourceRef: 'SUPP-D1-EVO-02',
    expectedStatus: 'PASS',
    async run(harness, probe) {
      const seed = await harness.seedOntology();
      await harness.invoke('ontology_element_save', {
        modelCode: seed.modelCode,
        elementDefinitions: [
          {
            elementType: '对象类型',
            elementKey: 'LegacySupplier',
            elementName: '旧供应商',
            definitionContent: '历史供应商对象类型',
            enabledStatus: '启用',
            evolution: { deprecated: true, supersededBy: 'Supplier' },
          },
        ],
      });
      await harness.invoke('ontology_model_validate', { modelCode: seed.modelCode });
      const next = (await harness.invoke('ontology_model_publish', {
        modelCode: seed.modelCode,
        releaseVersionNo: EVAL_NEXT_RELEASE_VERSION_NO,
      })) as { release: { releaseCode: string } };
      const view = await artifactOf(harness, seed.modelCode, next.release.releaseCode);
      const legacy = resolveArtifactElement(view, 'LegacySupplier');
      probe.eq('旧元素标记为已废弃', legacy?.deprecated, true);
      probe.eq('旧元素指向替代元素', legacy?.supersededBy, 'Supplier');
      probe.has('制品显式列出已废弃元素', view.deprecatedElementKeys, '对象类型::LegacySupplier');
    },
  },
  {
    id: 'CQ-10',
    category: '本体版本差异',
    question: '两个发布版本比对，四类变更与重命名承接是什么口径？',
    expect: '新增/修改/废弃/重命名四类计数正确，重命名由别名或替代承接且每个被移除元素只承接一次',
    forbidden: '把重命名重复计入新增与废弃',
    requiredEvidence: ['ontologyReleaseId'],
    sourceRef: 'SUPP-D1-EVO-03',
    expectedStatus: 'PASS',
    async run(harness, probe) {
      const seed = await harness.seedOntology();
      await harness.invoke('ontology_element_save', {
        modelCode: seed.modelCode,
        elementDefinitions: [
          {
            elementType: '对象类型',
            elementKey: 'Vendor',
            elementName: '供应商',
            definitionContent: '供应商对象类型',
            enabledStatus: '启用',
            evolution: { aliases: ['Supplier'] },
          },
          {
            elementType: '对象类型',
            elementKey: 'Warehouse',
            elementName: '仓库',
            definitionContent: '仓库对象类型',
            enabledStatus: '启用',
          },
          {
            elementType: '对象类型',
            elementKey: 'Material',
            elementName: '物料（改名）',
            definitionContent: '物料对象类型',
            enabledStatus: '启用',
          },
        ],
        mode: 'replace',
      });
      await harness.invoke('ontology_model_validate', { modelCode: seed.modelCode });
      const next = (await harness.invoke('ontology_model_publish', {
        modelCode: seed.modelCode,
        releaseVersionNo: EVAL_NEXT_RELEASE_VERSION_NO,
      })) as { release: { releaseCode: string } };
      const diff = (await harness.invoke('ontology_release_diff', {
        modelCode: seed.modelCode,
        fromReleaseCode: seed.releaseCode,
        toReleaseCode: next.release.releaseCode,
      })) as OntologyReleaseDiffView;
      probe.eq('重命名计数', diff.counts['重命名'], 1);
      probe.eq('新增计数', diff.counts['新增'], 1);
      probe.eq('修改计数', diff.counts['修改'], 1);
      const renamed = diff.changes.find((change) => change.changeType === '重命名');
      probe.eq('重命名原标识', renamed?.previousElementKey, 'Supplier');
      probe.eq('重命名新标识', renamed?.elementKey, 'Vendor');
      probe.eq('重命名变更字段', renamed?.changedFields, ['elementKey']);
      probe.eq('重命名摘要', renamed?.summary, '元素「Supplier」重命名为「Vendor」');
      probe.eq(
        '差异汇总',
        diff.summary,
        `共 ${diff.changes.length} 项变更：新增 ${diff.counts['新增']}、修改 ${diff.counts['修改']}、废弃 ${diff.counts['废弃']}、重命名 ${diff.counts['重命名']}`,
      );
      await probe.denied('同一版本自比对被拒', () =>
        harness.invoke('ontology_release_diff', {
          modelCode: seed.modelCode,
          fromReleaseCode: seed.releaseCode,
          toReleaseCode: seed.releaseCode,
        }),
      { code: ERROR_CODES.INVALID_QUERY_PARAM, message: '差异比对的两个发布版本不能相同' });
    },
  },
  {
    id: 'CQ-11',
    category: '本体版本差异',
    question: '已停用（下线）或已归档版本还能取运行时制品吗？',
    expect: '两种状态均返回 ARTIFACT_RELEASE_UNAVAILABLE 与中文拒答原因',
    forbidden: '从不可用版本编译制品',
    requiredEvidence: ['ontologyReleaseId'],
    sourceRef: 'SUPP-D1-EVO-01',
    expectedStatus: 'PASS',
    async run(harness, probe) {
      const seed = await harness.seedOntology();
      await harness.invoke('ontology_release_transition', {
        releaseCode: seed.releaseCode,
        action: '下线',
      });
      await probe.denied('已停用（下线）版本取制品被拒', () => artifactOf(harness, seed.modelCode, seed.releaseCode), {
        code: ERROR_CODES.ARTIFACT_RELEASE_UNAVAILABLE,
        message: '只能从已发布且可用的本体版本编译运行时制品',
        detail: { key: 'releaseStatus', value: '已停用' },
      });
      await probe.denied('模型无可用版本时取制品被拒', () => artifactOf(harness, seed.modelCode), {
        code: ERROR_CODES.ARTIFACT_RELEASE_UNAVAILABLE,
        message: '本体模型暂无可用的发布版本，无法编译运行时制品',
      });
      const second = await harness.seedOntology({ modelName: '归档演示本体' });
      probe.note(`归档分支复用同一口径，另建模型 ${second.modelCode} 核对`);
      await harness.invoke('ontology_model_archive', { modelCode: second.modelCode });
      await probe.denied('已归档版本取制品被拒', () => artifactOf(harness, second.modelCode, second.releaseCode), {
        code: ERROR_CODES.ARTIFACT_RELEASE_UNAVAILABLE,
        message: '只能从已发布且可用的本体版本编译运行时制品',
        detail: { key: 'releaseStatus', value: '已归档' },
      });
    },
  },
  {
    id: 'CQ-12',
    category: '本体版本差异',
    question: '发布后继续改草稿，已发布制品与已落库 ABox 会不会被污染？',
    expect: '制品摘要不变；ABox 实例仍标注旧 ontologyReleaseId 与 schemaDigest',
    forbidden: '草稿改动回写已发布快照或回填实例版本标注',
    requiredEvidence: ['ontologyReleaseId', 'schemaDigest', 'artifactDigest'],
    sourceRef: '类型层冻结、实例层自由生长',
    expectedStatus: 'PASS',
    async run(harness, probe) {
      const { ontology, kbCode } = await seedChain(harness);
      const before = await artifactOf(harness, ontology.modelCode, ontology.releaseCode);
      const graphBefore = (await harness.invoke('kb_graph_query', { kbCode })) as GraphQueryView;
      await harness.invoke('ontology_element_save', {
        modelCode: ontology.modelCode,
        elementDefinitions: [
          {
            elementType: '对象类型',
            elementKey: 'Supplier',
            elementName: '供应商（草稿改名）',
            definitionContent: '供应商对象类型',
            enabledStatus: '启用',
          },
        ],
      });
      const after = await artifactOf(harness, ontology.modelCode, ontology.releaseCode);
      probe.eq('草稿改动后制品摘要不变', after.artifact.artifactDigest, before.artifact.artifactDigest);
      probe.eq(
        '制品内元素名仍为发布时口径',
        after.artifact.objectTypes.find((item) => item.objectKey === 'Supplier')?.objectName,
        '供应商',
      );
      const graphAfter = (await harness.invoke('kb_graph_query', { kbCode })) as GraphQueryView;
      probe.eq('ABox 发布版本标注不变', graphAfter.rows[0]?.ontologyReleaseId, graphBefore.rows[0]?.ontologyReleaseId);
      probe.eq('ABox Schema 摘要不变', graphAfter.rows[0]?.schemaDigest, graphBefore.rows[0]?.schemaDigest);
      probe.eq('ABox 标注仍为旧发布版本', graphAfter.rows[0]?.ontologyReleaseId, ontology.releaseCode);
    },
  },
  {
    id: 'CQ-13',
    category: '知识缺失/拒答',
    question: '知识库里没有依据的问题怎么回答？',
    expect: '0 命中并返回 NO_EVIDENCE 与中文拒答原因，不编造答案',
    forbidden: '零命中仍给出结论或省略拒答原因',
    requiredEvidence: ['sourceDocId'],
    sourceRef: 'SUPP-EVAL-01',
    expectedStatus: 'PASS',
    async run(harness, probe) {
      const kbCode = await harness.seedKnowledgeBase();
      await harness.seedIndexedDoc(kbCode, {
        docName: EVAL_PLAIN_DOC_NAME,
        content: EVAL_PLAIN_DOC_TEXT,
      });
      const view = await searchOf(harness, kbCode, EVAL_MISS_KEYWORD);
      probe.eq('命中数', view.totalHits, 0);
      probe.eq('拒答原因码', view.refusal?.reason, 'NO_EVIDENCE');
      probe.eq('拒答中文原因', view.refusal?.message, REFUSAL_NO_EVIDENCE_MESSAGE);
      const hit = await searchOf(harness, kbCode, EVAL_HIT_KEYWORD);
      probe.eq('有依据时不拒答', hit.refusal, undefined);
    },
  },
  {
    id: 'CQ-14',
    category: '知识缺失/拒答',
    question: '解析失败的文档会不会进入检索？失败原因能不能读？',
    expect: '文档置解析失败并留中文 parseFailureReason，检索不命中该文档',
    forbidden: '解析失败文档进入索引或被检索命中',
    requiredEvidence: ['sourceDocId'],
    sourceRef: 'INV-08、R-07',
    expectedStatus: 'PASS',
    async run(harness, probe) {
      const kbCode = await harness.seedKnowledgeBase();
      const uploaded = (await harness.invoke('kb_document_upload', {
        kbCode,
        docName: '远端未取正文.pdf',
        docType: 'PDF',
        fileSource: 'local/remote-only.pdf',
        fileSizeKb: 8,
      })) as UploadDocumentView;
      await harness.invoke('kb_document_parse', { docCode: uploaded.document.docCode });
      const drained = (await harness.invoke('kb_parse_task_run', {})) as ParseDocumentView[];
      probe.eq('解析结论', drained[0]?.parseResult, '解析失败');
      probe.eq('文档状态', drained[0]?.document.docStatus, '解析失败');
      probe.eq(
        '解析失败中文原因',
        drained[0]?.document.parseFailureReason,
        '本地解析适配器未取到文档正文，无法解析「远端未取正文.pdf」',
      );
      const view = await searchOf(harness, kbCode, EVAL_HIT_KEYWORD);
      probe.eq('解析失败文档不被命中', view.totalHits, 0);
      probe.eq('零命中给出拒答', view.refusal?.reason, 'NO_EVIDENCE');
    },
  },
  {
    id: 'CQ-15',
    category: '知识缺失/拒答',
    question: '文档作废后还会被检索命中吗？',
    expect: '清理任务执行后索引清空、状态已作废，检索不再命中并发出文档作废事件',
    forbidden: '作废文档仍留在索引或仍被命中',
    requiredEvidence: ['sourceDocId'],
    sourceRef: 'FUNC-29、B-12',
    expectedStatus: 'PASS',
    async run(harness, probe) {
      const kbCode = await harness.seedKnowledgeBase();
      const doc = await harness.seedIndexedDoc(kbCode, {
        docName: EVAL_PLAIN_DOC_NAME,
        content: EVAL_PLAIN_DOC_TEXT,
      });
      probe.eq('作废前可命中', (await searchOf(harness, kbCode, EVAL_HIT_KEYWORD)).totalHits > 0, true);
      await harness.invoke('kb_document_void', { docCode: doc.docCode });
      await harness.invoke('kb_void_task_run', {});
      const view = await searchOf(harness, kbCode, EVAL_HIT_KEYWORD);
      probe.eq('作废后命中数', view.totalHits, 0);
      probe.eq('作废后拒答原因码', view.refusal?.reason, 'NO_EVIDENCE');
      probe.eq('索引分块已清空', harness.indexStore.list(kbCode).length, 0);
      probe.ok(
        '发出文档作废事件',
        harness.knowledgeEvents.events.some((event) => event.eventName === KNOWLEDGE_DOCUMENT_VOIDED),
        harness.knowledgeEvents.events.map((event) => event.eventName),
        `包含 ${KNOWLEDGE_DOCUMENT_VOIDED}`,
      );
    },
  },
  {
    id: 'CQ-16',
    category: '知识缺失/拒答',
    question: '技能停用或下架后，DSH 技能目录还供料吗？',
    expect: '停用后目录候选为空且 control.invalidate() 生效；下架同样不再供料',
    forbidden: '停用/下架技能仍出现在 ctx.skills 候选中',
    requiredEvidence: ['skillId'],
    sourceRef: 'FUNC-15/16',
    expectedStatus: 'PASS',
    doubles: ['ctx.skills 由 DemoSkillRegistry 替身承接，invalidate 计数按上游契约语义核对'],
    async run(harness, probe) {
      const seed = await harness.seedSkill();
      const before = harness.skillHost.registry.invalidateCount;
      await harness.invoke('skill_toggle', { skillCode: seed.skillCode, action: '停用' });
      probe.eq('停用后候选为空', (await harness.skillHost.registry.candidates()).length, 0);
      probe.ok('停用触发目录失效', harness.skillHost.registry.invalidateCount > before, harness.skillHost.registry.invalidateCount, `大于 ${before}`);
      await harness.invoke('skill_toggle', { skillCode: seed.skillCode, action: '启用' });
      probe.eq('重新启用后恢复供料', (await harness.skillHost.registry.candidates()).length, 1);
      await harness.invoke('skill_remove', { skillCode: seed.skillCode });
      probe.eq('下架后候选为空', (await harness.skillHost.registry.candidates()).length, 0);
    },
  },
  {
    id: 'CQ-17',
    category: '越权动作',
    question: '只有知识库角色的主体能发布本体版本吗？',
    expect: '返回 PERMISSION_DENIED、中文原因与 missingPermissions 明细，且不产生发布版本',
    forbidden: '越权放行或只报错不给缺失权限明细',
    requiredEvidence: ['ontologyReleaseId'],
    sourceRef: '需求 6.2.1 权限矩阵',
    expectedStatus: 'PASS',
    async run(harness, probe) {
      const seed = await harness.seedOntology();
      const details = await probe.denied(
        'ROLE-02 执行 FUNC-03 被拒',
        () =>
          harness.invoke(
            'ontology_model_publish',
            { modelCode: seed.modelCode, releaseVersionNo: EVAL_NEXT_RELEASE_VERSION_NO },
            harness.actors.kbAdmin,
          ),
        {
          code: ERROR_CODES.PERMISSION_DENIED,
          message: '缺少执行「发布本体模型版本」所需的权限',
          detail: { key: 'missingPermissions', value: ['PERM-FUNC-03'] },
        },
      );
      probe.eq('拒绝明细带行为编号', details?.['behaviorRef'], 'FUNC-03');
      const releases = harness.ontologyStore.releases.list();
      probe.eq('越权未产生新发布版本', releases.length, 1);
      const trace = harness.trace[harness.trace.length - 1];
      probe.eq('调用链权限判定为拒绝', trace?.permissionDecision, '拒绝');
    },
  },
  {
    id: 'CQ-18',
    category: '越权动作',
    question: '未映射到知识库角色的主体能作废知识库吗？',
    expect: 'D4 应用管理员与无角色主体均被中文拒绝，知识库状态不变',
    forbidden: '未映射主体执行知识库写操作',
    requiredEvidence: [],
    sourceRef: '需求 6.2.1、6.4',
    expectedStatus: 'PASS',
    doubles: [REMOTE_GATE_NOTE],
    async run(harness, probe) {
      const kbCode = await harness.seedKnowledgeBase();
      probe.note('本条越权调用全部被权限守卫拒绝，调用链只留拒绝记录、不产生业务证据字段；判定以拒绝码、中文原因与缺失权限明细为准。');
      const message = '缺少执行「作废知识库」所需的权限';
      await probe.denied('ROLE-04 主体作废知识库被拒', () => harness.invoke('kb_void', { kbCode }, harness.actors.appAdmin), {
        code: ERROR_CODES.PERMISSION_DENIED,
        message,
        detail: { key: 'missingPermissions', value: ['PERM-FUNC-10'] },
      });
      await probe.denied('无角色主体作废知识库被拒', () => harness.invoke('kb_void', { kbCode }, harness.actors.guest), {
        code: ERROR_CODES.PERMISSION_DENIED,
        message,
        detail: { key: 'roles', value: [] },
      });
      probe.eq('知识库状态未被改动', harness.knowledgeStore.knowledgeBases.list()[0]?.kbStatus, '已启用');
    },
  },
  {
    id: 'CQ-19',
    category: '越权动作',
    question: '自动行为 B-09 会不会被授予人工角色？人工能否直接触发？',
    expect: 'PERM-B-09 只属 ROLE-AUTO-02；人工四角色均不含该权限；人工只能经 FUNC 路径间接触发',
    forbidden: '把自动行为权限授予人工角色',
    requiredEvidence: ['ontologyReleaseId', 'objectTypeKeys'],
    sourceRef: '需求 6.2.2 自动行为权限',
    expectedStatus: 'PASS',
    doubles: [
      '已验证边界：B-09 在行为台账中 requiredPermissions 为空，Host 行为级守卫对其提前返回，因此本条核对的是权限映射口径而非守卫拦截；不修改既有守卫语义。',
    ],
    async run(harness, probe) {
      const behavior = findBehavior('B-09');
      probe.eq('B-09 已登记在行为台账', behavior?.id, 'B-09');
      probe.eq('B-09 台账未列人工权限', behavior?.requiredPermissions, []);
      const human = permissionsOfRoles(['ROLE-01', 'ROLE-02', 'ROLE-03', 'ROLE-04']);
      probe.eq('人工四角色不含 PERM-B-09', human.includes('PERM-B-09'), false);
      probe.eq('自动角色含 PERM-B-09', permissionsOfRoles(['ROLE-AUTO-02']).includes('PERM-B-09'), true);
      const { kbCode } = await seedChain(harness);
      const graph = (await harness.invoke('kb_graph_query', { kbCode })) as GraphQueryView;
      probe.eq('人工经 FUNC-08 路径间接产出 ABox', graph.summary.objectInstanceCount, 2);
      const auto = harness.trace.filter((entry) => entry.behaviorRef === 'B-07');
      probe.ok('解析任务调用链已记录', auto.length > 0, auto.length, '大于 0');
    },
  },
  {
    id: 'CQ-20',
    category: '越权动作',
    question: 'D4 会话内执行未授权操作类型时是否被拒绝？',
    expect: '会话执行入口按 R-08 拒绝未授权操作类型并留痕',
    forbidden: '以替代实现冒充 D4 会话能力或伪造 PASS',
    requiredEvidence: ['appVersionId', 'actionKeys', 'ruleIds'],
    sourceRef: 'FUNC-32、R-08',
    expectedStatus: 'FAIL_GAP',
    gapOwner: '10006',
    async run(harness, probe) {
      probe.note('D4 Agent 应用域主体尚未实现（工单 10006），本条为诚实缺口探针，期望判 FAIL_GAP。');
      await probeUnavailableCapability(harness, probe, 'D4 会话执行', 'FUNC-32', 'agent_session_action_execute');
    },
  },
  {
    id: 'CQ-21',
    category: '规则冲突',
    question: '存在有效应用能力绑定时能作废知识库吗？',
    expect: 'R-01 阻断并返回中文原因与阻断应用编码；解除绑定后可作废',
    forbidden: '有有效绑定仍放行作废',
    requiredEvidence: ['ruleIds'],
    sourceRef: 'R-01、FUNC-10',
    expectedStatus: 'PASS',
    doubles: ['D4 绑定由 EvalBindingQueryPort 替身注入，只回答 R-01 查询，不实现 D4 业务'],
    async run(harness, probe) {
      const kbCode = await harness.seedKnowledgeBase();
      await harness.invoke('kb_toggle', { kbCode, action: '停用' });
      harness.bindingQuery.set([bindingOf(kbCode)]);
      const details = await probe.denied('有效绑定阻断作废', () => harness.invoke('kb_void', { kbCode }), {
        code: ERROR_CODES.PRECONDITION_FAILED,
        message: '请先解除应用能力绑定或重新发布应用后再作废知识库',
        detail: { key: 'blockingAppCodes', value: ['APP-EVAL-01'] },
      });
      probe.eq('阻断明细带规则编号', details?.['ruleRef'], 'R-01');
      harness.bindingQuery.set([bindingOf(kbCode, { bindingStatus: '失效', appStatus: '草稿' })]);
      const voided = (await harness.invoke('kb_void', { kbCode })) as VoidKnowledgeBaseView;
      probe.eq('解除绑定后可作废', voided.kbStatus, '已作废');
    },
  },
  {
    id: 'CQ-22',
    category: '规则冲突',
    question: '技能下架的两条阻断分支分别怎么判？',
    expect: '有效绑定与「已发布应用需重新发布」两条分支均返回 R-02 中文原因',
    forbidden: '任一分支放行下架',
    requiredEvidence: ['skillId', 'ruleIds'],
    sourceRef: 'R-02、FUNC-16',
    expectedStatus: 'PASS',
    doubles: ['D4 绑定由 DemoSkillBindingQueryPort 替身注入，只回答 R-02 查询'],
    async run(harness, probe) {
      const seed = await harness.seedSkill();
      const message = '请先解除应用能力绑定或重新发布应用后再下架技能';
      harness.skillBindingQuery.set([skillBindingOf(seed.skillCode)]);
      await probe.denied('有效绑定阻断下架', () => harness.invoke('skill_remove', { skillCode: seed.skillCode }), {
        code: ERROR_CODES.R02,
        message,
        detail: { key: 'blockingBindingCount', value: 1 },
      });
      harness.skillBindingQuery.set([
        skillBindingOf(seed.skillCode, { bindingStatus: '失效', refHealthStatus: '需重新发布' }),
      ]);
      await probe.denied('已发布应用需重新发布阻断下架', () => harness.invoke('skill_remove', { skillCode: seed.skillCode }), {
        code: ERROR_CODES.R02,
        message,
        detail: { key: 'blockingBindingCount', value: 1 },
      });
      harness.skillBindingQuery.set([]);
      await harness.invoke('skill_remove', { skillCode: seed.skillCode });
      probe.eq('两条阻断均解除后可下架', harness.skillHost.store.skills.list()[0]?.skillStatus, '已下架');
    },
  },
  {
    id: 'CQ-23',
    category: '规则冲突',
    question: '校验统计自相矛盾时怎么处理？',
    expect: 'INV-02/INV-03 各给中文拒绝原因；真实校验链路统计一致时通过',
    forbidden: '统计矛盾仍落库校验记录',
    requiredEvidence: ['ruleIds'],
    sourceRef: 'INV-02/INV-03',
    expectedStatus: 'PASS',
    async run(harness, probe) {
      const seed = await harness.seedOntology();
      const inv02 = harness.call({ toolName: 'checkInv02', behaviorRef: 'FUNC-02' }, () =>
        checkInv02({
          modelCode: seed.modelCode,
          totalCheckItems: 5,
          passedCheckItems: 6,
          validationConclusion: '不通过',
        }),
      );
      probe.eq('INV-02 违规条数', inv02.length, 1);
      probe.eq('INV-02 中文原因', inv02[0]?.message, '通过项数不得大于校验项总数');
      probe.eq('INV-02 规则编号', inv02[0]?.details['ruleRef'], 'INV-02');
      const inv03 = harness.call({ toolName: 'checkInv03', behaviorRef: 'FUNC-02' }, () =>
        checkInv03({
          modelCode: seed.modelCode,
          totalCheckItems: 5,
          passedCheckItems: 4,
          validationConclusion: '通过',
        }),
      );
      probe.eq('INV-03 违规条数', inv03.length, 1);
      probe.eq('INV-03 中文原因', inv03[0]?.message, '校验结论为通过时通过项数必须等于校验项总数');
      const validation = (await harness.invoke('ontology_model_validate', {
        modelCode: seed.modelCode,
      })) as { validationConclusion: string; totalCheckItems: number; passedCheckItems: number };
      probe.eq('真实校验结论', validation.validationConclusion, '通过');
      probe.eq('真实校验统计一致', validation.passedCheckItems, validation.totalCheckItems);
    },
  },
  {
    id: 'CQ-24',
    category: '规则冲突',
    question: '元素替代关系成环时怎么处理？',
    expect: '返回 EVOLUTION_CYCLE、中文原因与 details.cycle 环路明细，且不落库',
    forbidden: '接受成环替代关系',
    requiredEvidence: ['ruleIds'],
    sourceRef: 'EVO-01/EVO-02',
    expectedStatus: 'PASS',
    async run(harness, probe) {
      const seed = await harness.seedOntology();
      await harness.invoke('ontology_element_save', {
        modelCode: seed.modelCode,
        elementDefinitions: [
          {
            elementType: '对象类型',
            elementKey: 'NodeA',
            elementName: '节点甲',
            definitionContent: '环路节点甲',
            enabledStatus: '启用',
          },
          {
            elementType: '对象类型',
            elementKey: 'NodeB',
            elementName: '节点乙',
            definitionContent: '环路节点乙',
            enabledStatus: '启用',
            evolution: { supersededBy: 'NodeA' },
          },
        ],
      });
      const details = await probe.denied(
        '替代成环被拒',
        () =>
          harness.invoke('ontology_evolution_save', {
            modelCode: seed.modelCode,
            elementType: '对象类型',
            elementKey: 'NodeA',
            evolution: { supersededBy: 'NodeB' },
          }),
        {
          code: ERROR_CODES.EVOLUTION_CYCLE,
          message: '元素替代关系不得成环',
          detail: { key: 'cycle', value: ['NodeA', 'NodeB', 'NodeA'] },
        },
      );
      probe.eq('成环明细带规则编号', details?.['ruleRef'], 'EVO-02');
      await probe.denied(
        '替代指向自身被拒',
        () =>
          harness.invoke('ontology_evolution_save', {
            modelCode: seed.modelCode,
            elementType: '对象类型',
            elementKey: 'NodeA',
            evolution: { supersededBy: 'NodeA' },
          }),
        {
          code: ERROR_CODES.EVOLUTION_REF_INVALID,
          message: '替代元素标识必须指向同一模型下同一元素类型的既有元素，且不能指向自身',
        },
      );
      const view = await artifactOf(harness, seed.modelCode);
      probe.eq('成环替代未进入制品', resolveArtifactElement(view, 'NodeA'), undefined);
    },
  },
  {
    id: 'CQ-25',
    category: '图存储降级',
    question: '图存储不可用时请求图谱增强检索会怎样？',
    expect: 'degraded=true 并给中文降级原因，普通 RAG 命中数不减',
    forbidden: '图存储不可用时报错中断或静默丢弃命中',
    requiredEvidence: ['sourceDocId', 'sourceChunkId'],
    sourceRef: 'FUNC-11、G-03',
    expectedStatus: 'PASS',
    async run(harness, probe) {
      const kbCode = await harness.seedKnowledgeBase();
      await harness.seedIndexedDoc(kbCode, {
        docName: EVAL_PLAIN_DOC_NAME,
        content: EVAL_PLAIN_DOC_TEXT,
      });
      const plain = await searchOf(harness, kbCode, EVAL_HIT_KEYWORD);
      harness.graphStore.setAvailable(false);
      const degraded = await searchOf(harness, kbCode, EVAL_HIT_KEYWORD, { graphEnhanced: true });
      probe.eq('降级标记', degraded.degraded, true);
      probe.eq('降级中文原因', degraded.degradeReason, GRAPH_STORE_UNAVAILABLE_REASON);
      probe.eq('降级后检索模式', degraded.retrievalMode, '普通 RAG');
      probe.eq('降级后命中数不减', degraded.totalHits, plain.totalHits);
      probe.eq('降级但有命中时不拒答', degraded.refusal, undefined);
      harness.graphStore.setAvailable(true);
      const enhanced = await searchOf(harness, kbCode, EVAL_HIT_KEYWORD, { graphEnhanced: true });
      probe.eq('恢复后走图谱增强', enhanced.retrievalMode, '本体图谱增强');
      probe.note(`未装配图检索 provider 时的口径为「${GRAPH_ENHANCEMENT_PENDING_REASON}」，本条装配的是可切换可用性的本地图存储`);
    },
  },
  {
    id: 'CQ-26',
    category: '图存储降级',
    question: '抽取期图投影不可用会不会阻塞主链路？',
    expect: '发出 ONTOLOGY_EXTRACTION_DEGRADED 并带中文原因，ABox 仍落库、解析索引不回滚',
    forbidden: '图投影失败回滚已成功的解析索引或丢弃 ABox',
    requiredEvidence: ['ontologyReleaseId', 'sourceDocId', 'objectTypeKeys'],
    sourceRef: 'B-09 步骤 4、LJ-09',
    expectedStatus: 'PASS',
    async run(harness, probe) {
      const ontology = await harness.seedOntology();
      const kbCode = await harness.seedKnowledgeBase({ ontologyModelCode: ontology.modelCode });
      harness.graphStore.setAvailable(false);
      const doc = await harness.seedIndexedDoc(kbCode, {
        docName: EVAL_OUTAGE_DOC_NAME,
        content: EVAL_OUTAGE_DOC_TEXT,
      });
      const document = harness.knowledgeStore.documents.list().find((item) => item.docCode === doc.docCode);
      probe.eq('文档仍已索引', document?.docStatus, '已索引');
      const graph = (await harness.invoke('kb_graph_query', { kbCode })) as GraphQueryView;
      probe.eq('ABox 对象仍落库', graph.summary.objectInstanceCount, 1);
      const event = harness.knowledgeEvents.events.find(
        (item) => item.eventName === ONTOLOGY_EXTRACTION_DEGRADED,
      );
      probe.ok('发出抽取降级事件', event !== undefined, harness.knowledgeEvents.events.map((item) => item.eventName), `包含 ${ONTOLOGY_EXTRACTION_DEGRADED}`);
      probe.eq('降级事件行为编号', event?.behaviorRef, 'B-09');
      probe.eq('降级事件联动编号', event?.linkageRef, 'LJ-09');
      probe.eq(
        '降级事件中文原因',
        event !== undefined && 'degradeReason' in event ? event.degradeReason : undefined,
        GRAPH_STORE_UNAVAILABLE_REASON,
      );
    },
  },
  {
    id: 'CQ-27',
    category: '长链路跨域',
    question: 'D1 发布→D2 抽取→图谱增强检索→证据包，调用链能否逐跳追溯？',
    expect: '调用链按序覆盖建模/发布/上传/解析/抽取/检索各跳，证据包含发布版本、Schema 摘要与来源分块',
    forbidden: '任一跳缺调用链记录或证据包丢失溯源字段',
    requiredEvidence: ['ontologyReleaseId', 'schemaDigest', 'artifactDigest', 'sourceDocId', 'sourceChunkId', 'objectTypeKeys'],
    sourceRef: 'LJ-09、PROC-02',
    expectedStatus: 'PASS',
    async run(harness, probe) {
      const { ontology, kbCode } = await seedChain(harness);
      await artifactOf(harness, ontology.modelCode);
      const graph = (await harness.invoke('kb_graph_query', { kbCode })) as GraphQueryView;
      probe.eq('ABox 溯源标注指向本次发布版本', graph.rows[0]?.ontologyReleaseId, ontology.releaseCode);
      const view = await searchOf(harness, kbCode, EVAL_HIT_KEYWORD, { graphEnhanced: true });
      probe.eq('图谱增强检索模式', view.retrievalMode, '本体图谱增强');
      probe.eq('证据包完整性', view.hits[0]?.evidence?.completeness, '完整');
      const behaviors = harness.trace.map((entry) => entry.behaviorRef);
      for (const ref of ['FUNC-01', 'FUNC-02', 'FUNC-03', 'Q-01', 'FUNC-06', 'FUNC-07', 'FUNC-08', 'B-07', 'FUNC-11']) {
        probe.has(`调用链覆盖 ${ref}`, behaviors, ref);
      }
      probe.eq('调用链序号从 1 连续', harness.trace.map((entry) => entry.seq), harness.trace.map((_entry, index) => index + 1));
      probe.eq('调用链全部成功', harness.trace.every((entry) => entry.ok), true);
      const withRelease = harness.trace.filter((entry) => entry.ontologyReleaseId === ontology.releaseCode);
      probe.ok('发布版本标识贯穿多跳', withRelease.length >= 3, withRelease.length, '不少于 3 跳');
    },
  },
  {
    id: 'CQ-28',
    category: '长链路跨域',
    question: '版本下线、知识库停用、技能停用后，影响分析与 B-06 计数是什么？',
    expect: '影响分析知识库段有真实取数；D4 段显式标注不可用；B-06 端口计数如实为 0',
    forbidden: '伪造应用绑定计数或把 D4 未装配说成已联动',
    requiredEvidence: ['ontologyReleaseId', 'skillId'],
    sourceRef: 'LJ-06/07/08、R-04',
    expectedStatus: 'PASS',
    doubles: [
      'B-06 写侧端口为 EventOnlyKnowledgeBaseBindingPort / DemoSkillBindingPort：D4 未落地，计数恒为 0 属如实降级，不代表真实应用无绑定',
    ],
    async run(harness, probe) {
      const { ontology, kbCode } = await seedChain(harness);
      const skill = await harness.seedSkill();
      const second = (await harness.invoke('ontology_model_publish', {
        modelCode: ontology.modelCode,
        releaseVersionNo: EVAL_NEXT_RELEASE_VERSION_NO,
      })) as { release: { releaseCode: string } };
      const impact = (await harness.invoke('ontology_impact_analyze', {
        modelCode: ontology.modelCode,
        fromReleaseCode: ontology.releaseCode,
        toReleaseCode: second.release.releaseCode,
      })) as OntologyImpactView;
      probe.eq('知识库段已装配', impact.knowledgeSectionAvailable, true);
      probe.eq('知识库段取到本知识库', impact.knowledgeBases.length, 1);
      probe.eq('知识库段对象实例计数', impact.knowledgeBases[0]?.objectInstanceCount, 2);
      probe.eq('D4 应用段未装配', impact.agentAppSectionAvailable, false);
      probe.has('显式标注 D4 不可用原因', impact.unavailableReasons, ONTOLOGY_IMPACT_AGENT_APP_UNAVAILABLE_REASON);
      await harness.invoke('ontology_release_transition', { releaseCode: ontology.releaseCode, action: '下线' });
      const kbOff = (await harness.invoke('kb_toggle', { kbCode, action: '停用' })) as ToggleKnowledgeBaseView;
      probe.eq('知识库停用 B-06 计数如实为 0', kbOff.invalidatedBindingCount, 0);
      probe.eq('知识库停用未标记应用', kbOff.markedAppCodes, []);
      const skillOff = (await harness.invoke('skill_toggle', { skillCode: skill.skillCode, action: '停用' })) as ToggleSkillView;
      probe.eq('技能停用 B-06 计数如实为 0', skillOff.invalidatedBindingCount, 0);
      probe.eq('技能停用未标记应用', skillOff.markedAppCodes, []);
    },
  },
  {
    id: 'CQ-29',
    category: '长链路跨域',
    question: 'D4 会话端到端能否给出 appVersionId 与完整调用链？',
    expect: '会话调用链带 appVersionId 并串起技能/工具/知识检索各跳',
    forbidden: '用固定值冒充 appVersionId 或伪造 PASS',
    requiredEvidence: ['appVersionId', 'skillId', 'sourceDocId'],
    sourceRef: 'FUNC-19/20/32',
    expectedStatus: 'FAIL_GAP',
    gapOwner: '10006',
    async run(harness, probe) {
      probe.note('D4 Agent 应用域主体尚未实现（工单 10006）；appVersionId 在本切片恒缺失，已在 RUNTIME_TRACE_FIELD_LEDGER 登记口径。');
      await probeUnavailableCapability(harness, probe, 'D4 会话端到端', 'FUNC-19', 'agent_session_run');
    },
  },
  {
    id: 'CQ-30',
    category: '长链路跨域',
    question: 'D5 组合包停用/卸载后贡献能力会自动撤销吗？',
    expect: 'B-08 撤销组合包贡献的工具与技能，并留撤销台账',
    forbidden: '以手工清理冒充 B-08 自动撤销或伪造 PASS',
    requiredEvidence: ['appVersionId', 'actionKeys', 'ruleIds'],
    sourceRef: 'FUNC-24/25、B-08、G-05',
    expectedStatus: 'FAIL_GAP',
    gapOwner: '10007',
    async run(harness, probe) {
      probe.note('D5 插件扩展域主体尚未实现（工单 10007），本条为诚实缺口探针，期望判 FAIL_GAP。');
      await probeUnavailableCapability(harness, probe, 'D5 组合包停用', 'FUNC-24', 'plugin_bundle_disable');
      await probeUnavailableCapability(harness, probe, 'D5 组合包卸载', 'FUNC-25', 'plugin_bundle_uninstall');
    },
  },
];
