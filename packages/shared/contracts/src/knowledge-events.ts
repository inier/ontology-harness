import type { DocStatus, KbStatus } from './enums.js';

/**
 * D2 知识库域跨聚合/跨域事件契约。
 *
 * LJ-07「知识库停用→失效应用能力绑定并标记应用需重新发布」：目标行为 B-06 的 ownerEntity 是
 * AGG-AGENT-APP（D4），本域只声明并发出事件，不实现 R-04 判定、不落库应用能力绑定。
 * LJ-11/LJ-12「作废→失效本体对象实例与链接实例」：B-11 在本域内同事务落地，事件用于对外通知。
 * LJ-09「解析成功→本体抽取」：图存储不可用时降级跳过并发出事件，不阻塞文档索引状态（需求 §2.2.7 B-09 步骤 4）。
 * 与 D1 的 ONTOLOGY_RELEASE_INVALIDATED 分属不同事件通道，互不影响。
 */
export const KNOWLEDGE_BASE_DISABLED = 'KNOWLEDGE_BASE_DISABLED';
export const KNOWLEDGE_BASE_VOIDED = 'KNOWLEDGE_BASE_VOIDED';
export const KNOWLEDGE_DOCUMENT_VOIDED = 'KNOWLEDGE_DOCUMENT_VOIDED';
export const ONTOLOGY_INSTANCES_INVALIDATED = 'ONTOLOGY_INSTANCES_INVALIDATED';
export const ONTOLOGY_EXTRACTION_DEGRADED = 'ONTOLOGY_EXTRACTION_DEGRADED';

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

/** FUNC-10 作废知识库：同聚合级联失效文档/分块，并无条件同步 B-11（LJ-11） */
export interface KnowledgeBaseVoidedEvent {
  readonly eventName: typeof KNOWLEDGE_BASE_VOIDED;
  readonly behaviorRef: 'B-11';
  readonly triggeredBy: 'FUNC-10';
  readonly linkageRef: 'LJ-11';
  readonly kbCode: string;
  readonly kbName: string;
  readonly kbStatus: KbStatus;
  readonly voidedDocumentCount: number;
  readonly invalidatedObjectCount: number;
  readonly invalidatedLinkCount: number;
  readonly occurredAt: string;
}

/** B-12 完成文档作废：清理索引/图谱后置已作废，并无条件同步 B-11（LJ-12） */
export interface KnowledgeDocumentVoidedEvent {
  readonly eventName: typeof KNOWLEDGE_DOCUMENT_VOIDED;
  readonly behaviorRef: 'B-12';
  readonly triggeredBy: 'FUNC-29';
  readonly linkageRef: 'LJ-12';
  readonly kbCode: string;
  readonly docCode: string;
  readonly docName: string;
  readonly docStatus: DocStatus;
  readonly invalidatedObjectCount: number;
  readonly invalidatedLinkCount: number;
  readonly occurredAt: string;
}

/** B-11 失效明细：先链接后对象，对象仅在无其他有效来源时失效 */
export interface OntologyInstancesInvalidatedEvent {
  readonly eventName: typeof ONTOLOGY_INSTANCES_INVALIDATED;
  readonly behaviorRef: 'B-11';
  readonly triggeredBy: 'FUNC-10' | 'B-12';
  readonly linkageRef: 'LJ-11' | 'LJ-12';
  readonly kbCode: string;
  readonly docCode?: string;
  readonly objectInstanceCodes: readonly string[];
  readonly linkInstanceCodes: readonly string[];
  readonly occurredAt: string;
}

/** B-09 降级：图存储不可用时跳过图谱投影并记录原因，ABox 权威记录仍落本地 */
export interface OntologyExtractionDegradedEvent {
  readonly eventName: typeof ONTOLOGY_EXTRACTION_DEGRADED;
  readonly behaviorRef: 'B-09';
  readonly triggeredBy: 'B-07';
  readonly linkageRef: 'LJ-09';
  readonly kbCode: string;
  readonly docCode: string;
  readonly degradeReason: string;
  readonly occurredAt: string;
}

export type KnowledgeDomainEvent =
  | KnowledgeBaseDisabledEvent
  | KnowledgeBaseVoidedEvent
  | KnowledgeDocumentVoidedEvent
  | OntologyInstancesInvalidatedEvent
  | OntologyExtractionDegradedEvent;

export interface KnowledgeDomainEventSink {
  publish(event: KnowledgeDomainEvent): void;
}

/** 默认事件收集器：便于单测断言联动事件，真实宿主可替换为 ctx.emit 适配 */
export class InMemoryKnowledgeEventSink implements KnowledgeDomainEventSink {
  readonly events: KnowledgeDomainEvent[] = [];

  publish(event: KnowledgeDomainEvent): void {
    this.events.push(event);
  }
}
