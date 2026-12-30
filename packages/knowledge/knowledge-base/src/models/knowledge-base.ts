import {
  DomainError,
  ERROR_CODES,
  type BaseRecord,
  type EnabledStatus,
  type KbStatus,
} from '@ontology-harness/contracts';

/** AGG-KNOWLEDGE-BASE 聚合根 知识库（yaml/m1 L330~L400） */
export interface KnowledgeBaseRecord extends BaseRecord {
  kbCode: string;
  kbName: string;
  kbDescription?: string;
  ontologyModelCode?: string;
  ontologyEnabled: EnabledStatus;
  documentCount: number;
  indexedDocumentCount: number;
  kbStatus: KbStatus;
  enabledAt?: string;
}

/** 需求 §3.6.1 状态机：草稿/已停用 可启用或作废，已启用 只能停用 */
export const KB_TRANSITIONS: Readonly<Record<KbStatus, readonly KbStatus[]>> = {
  草稿: ['已启用', '已作废'],
  已启用: ['已停用'],
  已停用: ['已启用', '已作废'],
  已作废: [],
};

export function assertKbTransition(from: KbStatus, to: KbStatus, behaviorRef: string): void {
  if (from === to || KB_TRANSITIONS[from].includes(to)) return;
  throw new DomainError(
    ERROR_CODES.INVALID_STATE_TRANSITION,
    `知识库不允许从「${from}」迁移到「${to}」`,
    { behaviorRef, from, to },
  );
}

/** 可接收新文档的知识库状态（FUNC-07 前置：草稿/已启用/已停用） */
export const KB_DOCUMENT_ACCEPTING_STATUSES: readonly KbStatus[] = ['草稿', '已启用', '已停用'];
