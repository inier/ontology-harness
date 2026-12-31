import type { AppStatus, BindingStatus, BindingType, RefHealthStatus } from './agent-app-binding-query-port.js';

/**
 * R-02「技能下架引用校验」与 REP-03 绑定统计的 D4 侧只读查询端口契约。
 *
 * yaml/m3-rule-model.yaml R-02 表达式：
 *   exists b in appCapabilityBinding where b.bindingType == '技能'
 *     and b.bindingTargetKey == skill.skillCode
 *     and (b.bindingStatus == '有效'
 *          or (agentApp.appStatus == '已发布' and agentApp.refHealthStatus == '需重新发布'))
 *
 * AGG-AGENT-APP / AppCapabilityBinding 属 D4（Slice 6），本域非目标：只定义查询端口 + 空实现，
 * 判定逻辑（rules/r02.ts）与统计（REP-03）在本域按 yaml / §5.2.3 口径落地。
 * 与 D2 的 AgentAppBindingQueryPort 并列而非扩展：D2 的接口签名与 5 处实现保持不变。
 */
export const SKILL_BINDING_QUERY_PORT_KEY = 'skillBindingQuery';

/** 绑定 + 所属应用的只读投影；appName 供 REP-03「绑定应用」列（有效绑定应用名称去重列表） */
export interface SkillBindingView {
  readonly bindingType: BindingType;
  readonly bindingTargetKey: string;
  readonly bindingStatus: BindingStatus;
  readonly appCode: string;
  readonly appName: string;
  readonly appStatus: AppStatus;
  readonly refHealthStatus: RefHealthStatus;
}

export interface SkillBindingQueryPort {
  /** 列出绑定目标为该技能的应用能力绑定（含所属应用状态），供 R-02 判定 */
  listSkillBindings(skillCode: string): readonly SkillBindingView[];
  /** 列出全部技能类型绑定，供 REP-03 按技能聚合有效/失效应用数与绑定应用列表 */
  listAllSkillBindings(): readonly SkillBindingView[];
}

/** 默认端口：D4 未实现时无绑定可查，R-02 恒通过、REP-03 绑定统计恒为 0 */
export class EmptySkillBindingQueryPort implements SkillBindingQueryPort {
  listSkillBindings(): readonly SkillBindingView[] {
    return [];
  }

  listAllSkillBindings(): readonly SkillBindingView[] {
    return [];
  }
}