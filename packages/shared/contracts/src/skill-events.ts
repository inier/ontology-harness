import type { SkillStatus } from './enums.js';

/**
 * D3 技能管理域跨域事件契约。
 *
 * LJ-08「技能停用→失效应用能力绑定并标记应用需重新发布」：目标行为 B-06 的 ownerEntity 是
 * AGG-AGENT-APP（D4，Slice 6），本域只声明并发出事件，不实现 R-04 判定、不落库应用能力绑定。
 * 与 D2 的 KNOWLEDGE_BASE_DISABLED（LJ-07）分属不同事件通道，互不影响。
 */
export const SKILL_DISABLED = 'SKILL_DISABLED';

export interface SkillDisabledEvent {
  readonly eventName: typeof SKILL_DISABLED;
  readonly behaviorRef: 'B-06';
  readonly triggeredBy: 'FUNC-15';
  readonly linkageRef: 'LJ-08';
  readonly skillCode: string;
  readonly skillKey: string;
  readonly displayName: string;
  readonly skillStatus: SkillStatus;
  readonly occurredAt: string;
}

export type SkillDomainEvent = SkillDisabledEvent;

export interface SkillDomainEventSink {
  publish(event: SkillDomainEvent): void;
}

/** 默认事件收集器：便于单测断言联动事件，真实宿主可替换为 ctx.emit 适配 */
export class InMemorySkillEventSink implements SkillDomainEventSink {
  readonly events: SkillDomainEvent[] = [];

  publish(event: SkillDomainEvent): void {
    this.events.push(event);
  }
}