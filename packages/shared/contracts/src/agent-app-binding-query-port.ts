/**
 * R-01「知识库作废引用校验」的 D4 侧只读查询端口契约。
 *
 * yaml/m3-rule-model.yaml L31 表达式：
 *   exists b in appCapabilityBinding where b.bindingType == '知识库'
 *     and b.bindingTargetKey == knowledgeBase.kbCode
 *     and (b.bindingStatus == '有效'
 *          or (agentApp.appStatus == '已发布' and agentApp.refHealthStatus == '需重新发布'))
 *
 * AGG-AGENT-APP / AppCapabilityBinding 属 D4（Slice 6），本域非目标：
 * 只定义查询端口 + 空实现默认值，判定逻辑（rules/r01.ts）在本域按 yaml 表达式落地。
 * D4 落地后由组合根注入实现替换默认端口；与写入侧 KnowledgeBaseBindingPort（LJ-07）分开。
 */
export const AGENT_APP_BINDING_QUERY_PORT_KEY = 'agentAppBindingQuery';

/** AppCapabilityBinding.bindingType（yaml/m1-object-model.yaml L996~L1003） */
export const BINDING_TYPES = ['本体版本', '知识库', '技能'] as const;
export type BindingType = (typeof BINDING_TYPES)[number];

/** AppCapabilityBinding.bindingStatus（yaml/m1-object-model.yaml L1009~L1016） */
export const BINDING_STATUSES = ['有效', '失效'] as const;
export type BindingStatus = (typeof BINDING_STATUSES)[number];

/** AgentApp.appStatus（yaml/m1-object-model.yaml L929~L938） */
export const APP_STATUSES = ['草稿', '已发布', '已停用', '已归档'] as const;
export type AppStatus = (typeof APP_STATUSES)[number];

/** AgentApp.refHealthStatus（yaml/m1-object-model.yaml L921~L928） */
export const REF_HEALTH_STATUSES = ['正常', '需重新发布'] as const;
export type RefHealthStatus = (typeof REF_HEALTH_STATUSES)[number];

/** 绑定 + 所属应用的只读投影，字段名与 yaml 属性一致 */
export interface KnowledgeBaseBindingView {
  readonly bindingType: BindingType;
  readonly bindingTargetKey: string;
  readonly bindingStatus: BindingStatus;
  readonly appCode: string;
  readonly appStatus: AppStatus;
  readonly refHealthStatus: RefHealthStatus;
}

export interface AgentAppBindingQueryPort {
  /** 列出绑定目标为该知识库的应用能力绑定（含所属应用状态），供 R-01 判定 */
  listKnowledgeBaseBindings(kbCode: string): readonly KnowledgeBaseBindingView[];
}

/** 默认端口：D4 未实现时无绑定可查，R-01 恒通过（与 EventOnly* 端口零计数口径一致） */
export class EmptyAgentAppBindingQueryPort implements AgentAppBindingQueryPort {
  listKnowledgeBaseBindings(): readonly KnowledgeBaseBindingView[] {
    return [];
  }
}
