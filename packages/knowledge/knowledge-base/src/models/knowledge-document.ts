import {
  DomainError,
  ERROR_CODES,
  type BaseRecord,
  type DocStatus,
  type KnowledgeFreshness,
  type DocType,
} from '@ontology-harness/contracts';

/** 子实体 知识文档（yaml/m1 KnowledgeDocument，OBJ-07） */
export interface KnowledgeDocumentRecord extends BaseRecord {
  docCode: string;
  kbCode: string;
  dataSourceCode?: string;
  docName: string;
  docType: DocType;
  fileSource: string;
  fileSizeKb: number;
  contentSummary?: string;
  /** 对齐 jonex rag_task_id */
  parseTaskId?: string;
  /** 对齐 jonex rag_doc_ids */
  indexDocId?: string;
  docStatus: DocStatus;
  parseFailureReason?: string;
  lastIndexTime?: string;
  /** 解析用正文；出站拉取/对象存储由 provider 取回后回填 */
  content?: string;
  /** 保鲜增补字段（工单 10012）：可选，旧数据缺失按「未标注」 */
  freshness?: KnowledgeFreshness;
}

/** 需求 §3.7.1 文档状态机（对齐 jonex pending/parsing/ready/failed/deleting/deleted） */
export const DOC_TRANSITIONS: Readonly<Record<DocStatus, readonly DocStatus[]>> = {
  待解析: ['解析中', '作废中'],
  解析中: ['已索引', '解析失败'],
  已索引: ['作废中'],
  解析失败: ['解析中', '作废中'],
  作废中: ['已作废', '解析失败'],
  已作废: [],
};

export function assertDocTransition(from: DocStatus, to: DocStatus, behaviorRef: string): void {
  if (from === to || DOC_TRANSITIONS[from].includes(to)) return;
  throw new DomainError(
    ERROR_CODES.INVALID_STATE_TRANSITION,
    `知识文档不允许从「${from}」迁移到「${to}」`,
    { behaviorRef, from, to },
  );
}

/** FUNC-08 前置：文档状态∈{待解析,解析失败} */
export const PARSE_TRIGGERABLE_STATUSES: readonly DocStatus[] = ['待解析', '解析失败'];

/** FUNC-29 前置：文档状态∈{待解析,已索引,解析失败}（yaml/m2 L192~L205） */
export const VOID_TRIGGERABLE_STATUSES: readonly DocStatus[] = ['待解析', '已索引', '解析失败'];
