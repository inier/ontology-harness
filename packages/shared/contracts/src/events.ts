import type { ReleaseStatus } from './enums.js';

/**
 * B-06「失效应用能力绑定并标记应用需重新发布」跨域事件契约。
 *
 * yaml/m2 B-06 的 ownerEntity 是 AGG-AGENT-APP（Agent 应用管理域 D4），
 * 本切片非目标，因此只声明并发出事件，不实现 R-04 判定、不落库应用能力绑定。
 * 消费方（D4 Host 插件）后续按此契约订阅：
 *   事件名 ONTOLOGY_RELEASE_INVALIDATED
 *   消费动作 将指向该 releaseCode 的有效应用能力绑定置失效，
 *            并把所属 Agent 应用 refHealthStatus 置「需重新发布」（R-04）。
 */
export const ONTOLOGY_RELEASE_INVALIDATED = 'ONTOLOGY_RELEASE_INVALIDATED';

export interface OntologyReleaseInvalidatedEvent {
  readonly eventName: typeof ONTOLOGY_RELEASE_INVALIDATED;
  readonly behaviorRef: 'B-06';
  /** 触发来源：FUNC-27 直接下线/归档，或 B-04 随模型归档联动 */
  readonly triggeredBy: 'FUNC-27' | 'B-04';
  readonly releaseCode: string;
  readonly modelCode: string;
  readonly releaseStatus: ReleaseStatus;
  readonly occurredAt: string;
}

export interface DomainEventSink {
  publish(event: OntologyReleaseInvalidatedEvent): void;
}

/** 默认事件收集器：便于单测断言联动事件，真实宿主可替换为 ctx.emit 适配 */
export class InMemoryEventSink implements DomainEventSink {
  readonly events: OntologyReleaseInvalidatedEvent[] = [];

  publish(event: OntologyReleaseInvalidatedEvent): void {
    this.events.push(event);
  }
}