/**
 * 评测夹具：固定主体操作时刻、固定文本、固定角色，保证状态与指标口径确定。
 * 业务编码（发布/文档/分块/技能等）仍由既有编码生成器按进程时钟生成并原样记录，
 * 因此报告状态可重复，但逐字节比对需排除这些业务编码。
 *
 * 全部文本为评测夹具，不含真实凭据与内部环境地址；口令字段只是本地确定性
 * 加解密适配器的夹具口令，与任何真实数据源凭据无关。
 */

import type { ActorContext, ElementInput } from '@ontology-harness/ontology-modeling';

/** 固定评测操作时刻：所有主体统一传入，避免主体操作时间出现运行时时钟 */
export const EVAL_NOW = '2027-01-02T00:00:00.000Z';

/** 本地夹具口令（非真实凭据）：仅供 LocalCredentialCipher 做可逆脱敏演示 */
export const EVAL_FIXTURE_CIPHER_SECRET = 'eval-fixture-secret';

export const EVAL_CHUNK_SIZE = 200;

export const EVAL_MODEL_NAME = '供应链本体';
export const EVAL_BUSINESS_DOMAIN = '供应链';
export const EVAL_RELEASE_VERSION_NO = 'v1.0';
export const EVAL_NEXT_RELEASE_VERSION_NO = 'v2.0';

/** 覆盖六类元素且满足全部校验项的最小本体（与知识库域端到端演示同口径） */
export const EVAL_ELEMENTS: ElementInput[] = [
  { elementType: '对象类型', elementKey: 'Supplier', elementName: '供应商', definitionContent: '供应商对象类型', enabledStatus: '启用' },
  { elementType: '对象类型', elementKey: 'Material', elementName: '物料', definitionContent: '物料对象类型', enabledStatus: '启用' },
  { elementType: '属性类型', elementKey: 'supplierName', elementName: '供应商名称', parentDefKey: 'Supplier', definitionContent: '供应商名称属性', enabledStatus: '启用' },
  { elementType: '属性类型', elementKey: 'materialCode', elementName: '物料编码', parentDefKey: 'Material', definitionContent: '物料编码属性', enabledStatus: '启用' },
  { elementType: '链接类型', elementKey: 'supplies', elementName: '供应关系', relatedDefKey: 'Supplier->Material', definitionContent: '供应商供应物料', enabledStatus: '启用' },
  { elementType: '接口', elementKey: 'ISupplier', elementName: '供应商接口', parentDefKey: 'Supplier', relatedDefKey: 'supplierName', definitionContent: '供应商接口契约', enabledStatus: '启用' },
  { elementType: '操作类型', elementKey: 'renameSupplier', elementName: '重命名供应商', parentDefKey: 'Supplier', relatedDefKey: 'supplierName', definitionContent: '写回供应商名称', enabledStatus: '启用' },
  { elementType: '函数', elementKey: 'supplierLabel', elementName: '供应商标签', relatedDefKey: 'supplierName', definitionContent: '拼接供应商标签', enabledStatus: '启用' },
];

/** 可被确定性规则抽取适配器识别的 ABox 文档正文 */
export const EVAL_ABOX_DOC_TEXT = [
  '[对象] Supplier | ACME 供应商 | supplierName=ACME 供应商',
  '[对象] Material | 螺栓 | materialCode=M8',
  '[链接] supplies | Supplier:ACME 供应商 -> Material:螺栓',
].join('\n');

/** 只有对象、没有链接的降级文档正文（图投影不可用时仍落 ABox） */
export const EVAL_OUTAGE_DOC_TEXT = [
  '[对象] Supplier | 宏远供应商 | supplierName=宏远供应商',
  '宏远供应商供应螺栓类物料，资质等级=B级。',
].join('\n');

/** 纯文本文档：可检索命中，但不产生本体实例证据 */
export const EVAL_PLAIN_DOC_TEXT = '供应商准入要求包含资质证明与质量承诺。\n\n供应商年度评审需复核质量承诺履行情况。';

export const EVAL_KB_NAME = '供应链知识库';
export const EVAL_DOC_NAME = '供应商名录.pdf';
export const EVAL_PLAIN_DOC_NAME = '供应商准入要求.pdf';
export const EVAL_OUTAGE_DOC_NAME = '宏远供应商说明.pdf';

/** 检索关键词：命中夹具正文 */
export const EVAL_HIT_KEYWORD = '供应商';
/**
 * 检索关键词：夹具中无任何依据，用于验「宁可不答」。
 * 本地检索按单字切词，故本关键词的每个汉字都不得出现在任何夹具正文中。
 */
export const EVAL_MISS_KEYWORD = '区块链跨域清算票据';

export const EVAL_SKILL_SOURCE_NAME = '项目技能目录';
export const EVAL_SKILL_SOURCE_PATH = '.dsh/skills';
export const EVAL_SKILL_KEY = 'report-helper';
export const EVAL_SKILL_NAME = '报表助手';
export const EVAL_SKILL_DESCRIPTION = '按用户口径生成周报的技能';
export const EVAL_SKILL_VERSION_NO = '1.0.0';
export const EVAL_SKILL_INSTRUCTION = '# 报表助手\n\n按用户口径汇总本周数据并输出周报。';

export interface EvalActors {
  /** 评测装配主体：人工三域 + 两个自动角色，仅用于装配与主链路，不用于越权判定 */
  readonly operator: ActorContext;
  readonly modeler: ActorContext;
  readonly kbAdmin: ActorContext;
  /** 只有人工知识库角色，不含任何自动角色 */
  readonly kbOperator: ActorContext;
  readonly skillAdmin: ActorContext;
  /** D4 应用管理员：无知识库/本体/技能写权限，用于构造未映射主体 */
  readonly appAdmin: ActorContext;
  readonly guest: ActorContext;
}

function actorOf(actorId: string, roles: readonly string[]): ActorContext {
  return { actorId, roles, now: EVAL_NOW };
}

export const EVAL_ACTORS: EvalActors = {
  operator: actorOf('eval-operator', ['ROLE-01', 'ROLE-02', 'ROLE-03', 'ROLE-AUTO-02', 'ROLE-AUTO-03']),
  modeler: actorOf('eval-modeler', ['ROLE-01']),
  kbAdmin: actorOf('eval-kb-admin', ['ROLE-02', 'ROLE-AUTO-02']),
  kbOperator: actorOf('eval-kb-operator', ['ROLE-02']),
  skillAdmin: actorOf('eval-skill-admin', ['ROLE-03', 'ROLE-AUTO-03']),
  appAdmin: actorOf('eval-app-admin', ['ROLE-04']),
  guest: actorOf('eval-guest', []),
};

/** 评测装配使用的替身与本地确定性适配器：报告逐条标注，不冒充真实外部依赖 */
export const EVAL_HARNESS_DOUBLES: readonly string[] = [
  'cordis 宿主契约替身（mountSkillHost 提供 ctx.provide/tools/skills/logger/emit/effect 六面，非真机 DSH 运行时）',
  'DSH 技能注册表替身 DemoSkillRegistry（按 rank/注册序合并 provider，非真实 ctx.skills 实现）',
  'D4 应用能力绑定只读端口替身 EvalBindingQueryPort（知识库侧）与 DemoSkillBindingQueryPort（技能侧）',
  'B-06 写侧端口演示桩 DemoSkillBindingPort（按桩内有效绑定回传计数，不落库应用绑定）',
  '本地确定性适配器：LocalParseProvider / LocalVectorIndexProvider / LocalRetrievalProvider / LocalRuleExtractionProvider / LocalGraphStoreProvider',
  '内存仓储：createMemoryStore / createMemoryKnowledgeStore / createMemorySkillStore',
  '本地夹具口令驱动 LocalCredentialCipher（非真实凭据）',
];

/** 明确未使用的真实依赖：避免把进程内结论冒充真机结论 */
export const EVAL_NOT_USED: readonly string[] = [
  '真实外部 LLM（无模型调用，抽取与检索均为仓库既有确定性规则适配器）',
  '真实图数据库（图投影与图谱增强检索由 LocalGraphStoreProvider 内存实现）',
  '真机 DSH 运行时（rc.2 要求 Node ≥24.22.3，本胶囊运行时不满足，平台命令在自测步实跑留原文）',
  'D4 Agent 应用域与 D5 插件扩展域主体（工单 10006 / 10007 仍在开发中）',
];
