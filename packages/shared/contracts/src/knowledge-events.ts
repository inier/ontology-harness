import type { KbStatus } from './enums.js';

/**
 * LJ-07「知识库停用→失效应用能力绑定并标记应用需重新发布」跨域事件契约。
 *
 * 目标行为 B-06 的 ownerEntity 是 AGG-AGENT-APP（D4），本切片非目标：
 * 只声明并发出事件，不实现 R-04 判定、不落库应用能力绑定。
 * 与 D1 的 ONTOLOGY_RELEASE_INVALIDATED 分属不同事件通道，互不影响。
 */
export const KNOWLEDGE_BASE_DISABLED = 'KNOWLEDGE_BASE_DISABLED';

export interface KnowledgeBaseDisabledEvent {
  readonly eventName: typeof KNOWLEDGE_BASE_DISABLED;
  readonly behaviorRef: 'B-06';
  readonly triggeredBy: 'FUNC-09';
  readonly linkageRef: 'LJ-07';
  readonly kbCode: string;
  readonly kbName: string;
  readonly kbStatus: KbStatus;
  readonly occurredAt: string;
}

export interface KnowledgeDomainEventSink {
  publish(event: KnowledgeBaseDisabledEvent): void;
}

/** 默认事件收集器：便于单测断言联动事件，真实宿主可替换为 ctx.emit 适配 */
export class InMemoryKnowledgeEventSink implements KnowledgeDomainEventSink {
  readonly events: KnowledgeBaseDisabledEvent[] = [];

  publish(event: KnowledgeBaseDisabledEvent): void {
    this.events.push(event);
  }
}