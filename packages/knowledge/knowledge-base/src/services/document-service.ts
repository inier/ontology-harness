import {
  DOC_TYPES,
  DomainError,
  ERROR_CODES,
  createBaseRecord,
  markDeleted,
  touchRecord,
  type DocType,
} from '@ontology-harness/contracts';
import type {
  ActorContext,
  DocumentRefInput,
  PushDocumentInput,
  UploadDocumentInput,
} from '../dtos/index.js';
import type { KnowledgeDataSourceRecord } from '../models/knowledge-data-source.js';
import {
  KB_DOCUMENT_ACCEPTING_STATUSES,
  type KnowledgeBaseRecord,
} from '../models/knowledge-base.js';
import {
  PARSE_TRIGGERABLE_STATUSES,
  VOID_TRIGGERABLE_STATUSES,
  assertDocTransition,
  type KnowledgeDocumentRecord,
} from '../models/knowledge-document.js';
import { SYNCABLE_ACCESS_TYPES } from '../models/knowledge-data-source.js';
import type { ParseTaskRecord } from '../models/parse-task.js';
import type { VoidTaskRecord } from '../models/void-task.js';
import type { RemoteDocument } from '../contracts/data-source-provider.js';
import type { CredentialCipher } from '../contracts/credential-cipher.js';
import type { KnowledgeStore } from '../repository/repository.js';
import { checkInv07 } from '../rules/invariants.js';
import { checkRef05, checkRef06, checkRef07 } from '../rules/ref-rules.js';
import { throwIfViolations } from '../rules/types.js';
import {
  chunksOfDoc,
  contextOf,
  documentsOfKb,
  requireDataSource,
  requireDocument,
  requireKb,
  requireNonEmpty,
  uniqueCode,
} from './support.js';

export interface UploadDocumentResult {
  document: KnowledgeDocumentRecord;
  documentCount: number;
}

export interface TriggerParseResult {
  document: KnowledgeDocumentRecord;
  task: ParseTaskRecord;
}

/** FUNC-29 作废知识文档：置作废中 + 同聚合失效分块 + 登记 B-12 清理任务 */
export interface VoidDocumentResult {
  document: KnowledgeDocumentRecord;
  task: VoidTaskRecord;
}

/** 重算知识库统计（系统统计字段只读，由文档变化驱动） */
export function recomputeKbCounts(store: KnowledgeStore, kbCode: string): KnowledgeBaseRecord {
  const kb = requireKb(store, kbCode);
  // B-12 后置「按有效文档重算」：已作废文档保留历史（flag=0）但不计入统计
  const documents = documentsOfKb(store, kbCode).filter((item) => item.docStatus !== '已作废');
  const documentCount = documents.length;
  const indexedDocumentCount = documents.filter((item) => item.docStatus === '已索引').length;
  throwIfViolations([
    ...checkRef05(documentCount),
    ...checkRef06(indexedDocumentCount),
    ...checkInv07(indexedDocumentCount, documentCount),
  ]);
  return store.knowledgeBases.update({ ...kb, documentCount, indexedDocumentCount });
}

/** FUNC-07 上传/录入知识文档、FUNC-08 触发解析、B-13 数据源文档入库、API 推送入库 */
export class DocumentService {
  constructor(
    private readonly store: KnowledgeStore,
    private readonly cipher: CredentialCipher,
  ) {}

  private assertAccepting(kb: KnowledgeBaseRecord, behaviorRef: string): void {
    if (!KB_DOCUMENT_ACCEPTING_STATUSES.includes(kb.kbStatus)) {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '所属知识库状态不允许入库文档', {
        behaviorRef,
        kbCode: kb.kbCode,
        kbStatus: kb.kbStatus,
      });
    }
  }

  private buildDocument(
    actor: ActorContext,
    kb: KnowledgeBaseRecord,
    fields: {
      docName: string;
      docType: DocType;
      fileSource: string;
      fileSizeKb: number;
      contentSummary?: string;
      content?: string;
      dataSourceCode?: string;
    },
  ): KnowledgeDocumentRecord {
    const docName = requireNonEmpty(fields.docName, '文档名称不能为空', 'docName');
    if (!DOC_TYPES.includes(fields.docType)) {
      throw new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, '文档类型不在 DOC_TYPE 字典范围内', {
        attribute: 'docType',
        value: fields.docType,
      });
    }
    const fileSource = requireNonEmpty(fields.fileSource, '文件来源不能为空', 'fileSource');
    throwIfViolations(checkRef07(fields.fileSizeKb));
    const ctx = contextOf(actor);
    const record: KnowledgeDocumentRecord = {
      ...createBaseRecord(ctx, 'doc'),
      docCode: uniqueCode('DOC', this.store.documents.listAll().map((item) => item.docCode)),
      kbCode: kb.kbCode,
      dataSourceCode: fields.dataSourceCode,
      docName,
      docType: fields.docType,
      fileSource,
      fileSizeKb: fields.fileSizeKb,
      contentSummary: fields.contentSummary,
      docStatus: '待解析',
      content: fields.content,
    };
    return this.store.documents.insert(record);
  }

  /** FUNC-07 */
  uploadDocument(actor: ActorContext, input: UploadDocumentInput): UploadDocumentResult {
    const kb = requireKb(this.store, input.kbCode);
    this.assertAccepting(kb, 'FUNC-07');
    if (input.dataSourceCode !== undefined) {
      const dataSource = requireDataSource(this.store, input.dataSourceCode);
      if (dataSource.kbCode !== kb.kbCode) {
        throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '来源数据源不属于该知识库', {
          behaviorRef: 'FUNC-07',
          dataSourceCode: dataSource.dataSourceCode,
          kbCode: kb.kbCode,
        });
      }
    }
    const document = this.buildDocument(actor, kb, input);
    const updatedKb = recomputeKbCounts(this.store, kb.kbCode);
    return { document, documentCount: updatedKb.documentCount };
  }

  /** B-13：出站拉取结果入库（前置：数据源启用、接入类型可同步、知识库未作废） */
  ingestRemoteDocuments(
    actor: ActorContext,
    dataSource: KnowledgeDataSourceRecord,
    documents: readonly RemoteDocument[],
  ): KnowledgeDocumentRecord[] {
    if (dataSource.enabledStatus !== '启用') {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '数据源未启用，不能入库文档', {
        behaviorRef: 'B-13',
        dataSourceCode: dataSource.dataSourceCode,
      });
    }
    if (!SYNCABLE_ACCESS_TYPES.includes(dataSource.accessType)) {
      throw new DomainError(ERROR_CODES.ACCESS_TYPE_UNSUPPORTED, '该接入类型不支持数据源同步入库', {
        behaviorRef: 'B-13',
        accessType: dataSource.accessType,
      });
    }
    const kb = requireKb(this.store, dataSource.kbCode);
    if (kb.kbStatus === '已作废') {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '所属知识库已作废，不能入库文档', {
        behaviorRef: 'B-13',
        kbCode: kb.kbCode,
      });
    }
    return documents.map((remote) =>
      this.buildDocument(actor, kb, {
        docName: remote.docName,
        docType: remote.docType,
        fileSource: remote.fileSource,
        fileSizeKb: remote.fileSizeKb,
        contentSummary: remote.contentSummary,
        content: remote.content,
        dataSourceCode: dataSource.dataSourceCode,
      }),
    );
  }

  /** API 推送接入（OpenAPI + ingest key），入库后同样置「待解析」 */
  pushDocument(actor: ActorContext, input: PushDocumentInput): UploadDocumentResult {
    const dataSource = requireDataSource(this.store, input.dataSourceCode);
    if (dataSource.accessType !== 'API 推送') {
      throw new DomainError(ERROR_CODES.ACCESS_TYPE_UNSUPPORTED, '该数据源不是 API 推送接入类型', {
        dataSourceCode: dataSource.dataSourceCode,
        accessType: dataSource.accessType,
      });
    }
    if (dataSource.enabledStatus !== '启用') {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '数据源未启用，不能推送文档', {
        dataSourceCode: dataSource.dataSourceCode,
      });
    }
    let config: { ingestKey?: string };
    try {
      config = JSON.parse(this.cipher.decrypt(dataSource.accessConfigCipher)) as {
        ingestKey?: string;
      };
    } catch {
      // 原生 SyntaxError 的 message 会回显被解析原文，直接冒泡等于披露凭据
      throw new DomainError(ERROR_CODES.CREDENTIAL_INVALID, '数据源接入配置不是合法 JSON，无法推送文档', {
        dataSourceCode: dataSource.dataSourceCode,
      });
    }
    const configuredKey = config.ingestKey ?? '';
    if (configuredKey.trim().length === 0 || input.ingestKey !== configuredKey) {
      throw new DomainError(ERROR_CODES.INGEST_KEY_INVALID, '推送 ingest key 校验失败', {
        dataSourceCode: dataSource.dataSourceCode,
      });
    }
    const kb = requireKb(this.store, dataSource.kbCode);
    if (kb.kbStatus === '已作废') {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '所属知识库已作废，不能推送文档', {
        kbCode: kb.kbCode,
      });
    }
    const document = this.buildDocument(actor, kb, {
      docName: input.docName,
      docType: input.docType,
      fileSource: input.fileSource,
      fileSizeKb: input.fileSizeKb,
      contentSummary: input.contentSummary,
      content: input.content,
      dataSourceCode: dataSource.dataSourceCode,
    });
    const updatedKb = recomputeKbCounts(this.store, kb.kbCode);
    return { document, documentCount: updatedKb.documentCount };
  }

  /** FUNC-08：置解析中并创建异步解析任务（B-07 由 worker 独立执行） */
  triggerParse(actor: ActorContext, input: DocumentRefInput): TriggerParseResult {
    const document = requireDocument(this.store, input.docCode);
    if (!PARSE_TRIGGERABLE_STATUSES.includes(document.docStatus)) {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '仅待解析或解析失败的文档可触发解析', {
        behaviorRef: 'FUNC-08',
        docCode: document.docCode,
        docStatus: document.docStatus,
      });
    }
    const kb = requireKb(this.store, document.kbCode);
    if (kb.kbStatus === '已作废') {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '所属知识库已作废，不能触发解析', {
        behaviorRef: 'FUNC-08',
        kbCode: kb.kbCode,
      });
    }
    assertDocTransition(document.docStatus, '解析中', 'FUNC-08');
    const ctx = contextOf(actor);
    const previousAttempts = this.store.parseTasks
      .listAll()
      .filter((task) => task.docCode === document.docCode).length;
    const task: ParseTaskRecord = this.store.parseTasks.insert({
      ...createBaseRecord(ctx, 'task'),
      parseTaskId: uniqueCode('TASK', this.store.parseTasks.listAll().map((item) => item.parseTaskId)),
      docCode: document.docCode,
      kbCode: document.kbCode,
      taskStatus: '待执行',
      attemptCount: previousAttempts,
    });
    const updated = this.store.documents.update(
      touchRecord(
        { ...document, docStatus: '解析中', parseTaskId: task.parseTaskId, parseFailureReason: undefined },
        ctx,
      ),
    );
    return { document: updated, task };
  }

  /**
   * FUNC-29 作废知识文档（yaml/m2 L192~L205，需求规格说明书-V9 L925~L936）。
   * 前置：文档状态∈{待解析,已索引,解析失败} 且所属知识库≠已作废。
   * 步骤 3 置「作废中」，步骤 4 同聚合失效文档分块并登记 B-12 清理任务（LJ-12 异步）。
   * 向量索引与 indexDocId 由 B-12 清理，本步不动；知识库统计在 B-12 完成后重算。
   */
  voidDocument(actor: ActorContext, input: DocumentRefInput): VoidDocumentResult {
    const document = requireDocument(this.store, input.docCode);
    if (!VOID_TRIGGERABLE_STATUSES.includes(document.docStatus)) {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '仅待解析、已索引或解析失败的文档可作废', {
        behaviorRef: 'FUNC-29',
        docCode: document.docCode,
        docStatus: document.docStatus,
      });
    }
    const kb = requireKb(this.store, document.kbCode);
    if (kb.kbStatus === '已作废') {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '所属知识库已作废，不能作废文档', {
        behaviorRef: 'FUNC-29',
        kbCode: kb.kbCode,
      });
    }
    assertDocTransition(document.docStatus, '作废中', 'FUNC-29');
    const ctx = contextOf(actor);
    for (const chunk of chunksOfDoc(this.store, document.docCode)) {
      this.store.chunks.update(markDeleted(chunk, ctx));
    }
    const previousAttempts = this.store.voidTasks
      .listAll()
      .filter((task) => task.docCode === document.docCode).length;
    const task: VoidTaskRecord = this.store.voidTasks.insert({
      ...createBaseRecord(ctx, 'voidtask'),
      voidTaskId: uniqueCode('VOID', this.store.voidTasks.listAll().map((item) => item.voidTaskId)),
      docCode: document.docCode,
      kbCode: document.kbCode,
      taskStatus: '待执行',
      attemptCount: previousAttempts,
    });
    const updated = this.store.documents.update(
      touchRecord({ ...document, docStatus: '作废中' }, ctx),
    );
    return { document: updated, task };
  }

  chunkCountOf(docCode: string): number {
    return chunksOfDoc(this.store, docCode).length;
  }
}
