import type { SkillStatus } from './enums.js';
import { InMemorySkillEventSink, SKILL_DISABLED, type SkillDomainEventSink } from './skill-events.js';

/**
 * B-06 技能侧跨域端口契约（LJ-08：FUNC-15 停用 → B-06，无条件）。
 *
 * 与 D2 的 KnowledgeBaseBindingPort（LJ-07）并列定义，互不改动签名。
 * postconditions：appCapabilityBinding.bindingStatus=失效、agentApp.refHealthStatus=需重新发布。
 * D4（Slice 6）落地后由组合根注入实现替换默认端口。
 */
export const SKILL_BINDING_PORT_KEY = 'skillBinding';

export interface InvalidateSkillBindingsCommand {
  readonly behaviorRef: 'B-06';
  readonly triggeredBy: 'FUNC-15';
  readonly linkageRef: 'LJ-08';
  readonly skillCode: string;
  readonly skillKey: string;
  readonly displayName: string;
  readonly skillStatus: SkillStatus;
  readonly occurredAt: string;
}

export interface InvalidateSkillBindingsOutcome {
  readonly skillCode: string;
  /** 置为「失效」的应用能力绑定数量 */
  readonly invalidatedBindingCount: number;
  /** refHealthStatus 置为「需重新发布」的 Agent 应用编码 */
  readonly markedAppCodes: readonly string[];
}

export interface SkillBindingPort {
  invalidateSkillBindings(command: InvalidateSkillBindingsCommand): InvalidateSkillBindingsOutcome;
}

/** 默认端口：只发 SKILL_DISABLED 事件、返回零计数（D4 未实现时无绑定可失效） */
export class EventOnlySkillBindingPort implements SkillBindingPort {
  constructor(private readonly events: SkillDomainEventSink = new InMemorySkillEventSink()) {}

  invalidateSkillBindings(command: InvalidateSkillBindingsCommand): InvalidateSkillBindingsOutcome {
    this.events.publish({
      eventName: SKILL_DISABLED,
      behaviorRef: command.behaviorRef,
      triggeredBy: command.triggeredBy,
      linkageRef: command.linkageRef,
      skillCode: command.skillCode,
      skillKey: command.skillKey,
      displayName: command.displayName,
      skillStatus: command.skillStatus,
      occurredAt: command.occurredAt,
    });
    return {
      skillCode: command.skillCode,
      invalidatedBindingCount: 0,
      markedAppCodes: [],
    };
  }
}