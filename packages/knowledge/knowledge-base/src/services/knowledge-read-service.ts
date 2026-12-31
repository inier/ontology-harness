import type {
  DocumentChunkView,
  DocumentDetailView,
  ExtractionTaskView,
  KnowledgeDocumentView,
  PagedView,
  ParseTaskView,
  VoidTaskView,
} from '@ontology-harness/contracts';
import type { DocumentListInput } from '../dtos/index.js';
import type { DocumentChunkRecord } from '../models/document-chunk.js';
import type { ExtractionTaskRecord } from '../models/extraction-task.js';
import type { KnowledgeDocumentRecord } from '../models/knowledge-document.js';
import type { ParseTaskRecord } from '../models/parse-task.js';
import type { VoidTaskRecord } from '../models/void-task.js';
import type { KnowledgeStore } from '../repository/repository.js';
import { chunksOfDoc, normalizePage, paginate, requireDocument, requireParseTask } from './support.js';

/** 文档、分块与异步任务台账读接口（S07 列表、文档详情、B-09/B-12 对账视图） */
export class KnowledgeReadService {
  constructor(private readonly store: KnowledgeStore) {}

  listDocuments(input: DocumentListInput = {}): PagedView<KnowledgeDocumentView> {
    const { page, pageSize } = normalizePage(input, { behaviorRef: 'FUNC-07' });
    const knowledgeBases = new Map(this.store.knowledgeBases.list().map((kb) => [kb.kbCode, kb.kbName]));
    const dataSources = new Map(
      this.store.dataSources.list().map((ds) => [ds.dataSourceCode, ds.dataSourceName]),
    );
    const rows = this.store.documents
      .list()
      .filter((doc) => input.kbCode === undefined || doc.kbCode === input.kbCode)
      .filter((doc) => input.dataSourceCode === undefined || doc.dataSourceCode === input.dataSourceCode)
      .filter((doc) => input.docStatus === undefined || input.docStatus.includes(doc.docStatus))
      .sort((left, right) => left.docCode.localeCompare(right.docCode))
      .map((doc) => this.toView(doc, knowledgeBases, dataSources));
    return paginate(rows, page, pageSize);
  }

  getDocumentDetail(docCode: string): DocumentDetailView {
    const document = requireDocument(this.store, docCode);
    const knowledgeBases = new Map(this.store.knowledgeBases.list().map((kb) => [kb.kbCode, kb.kbName]));
    const dataSources = new Map(
      this.store.dataSources.list().map((ds) => [ds.dataSourceCode, ds.dataSourceName]),
    );
    const task =
      document.parseTaskId === undefined ? undefined : this.toTaskView(requireParseTask(this.store, document.parseTaskId));
    return {
      document: this.toView(document, knowledgeBases, dataSources),
      chunks: chunksOfDoc(this.store, docCode).map(toChunkView),
      task,
    };
  }

  toView(
    record: KnowledgeDocumentRecord,
    knowledgeBases: Map<string, string> = new Map(
      this.store.knowledgeBases.list().map((kb) => [kb.kbCode, kb.kbName]),
    ),
    dataSources: Map<string, string> = new Map(
      this.store.dataSources.list().map((ds) => [ds.dataSourceCode, ds.dataSourceName]),
    ),
  ): KnowledgeDocumentView {
    return {
      docCode: record.docCode,
      kbCode: record.kbCode,
      kbName: knowledgeBases.get(record.kbCode) ?? '',
      dataSourceCode: record.dataSourceCode,
      dataSourceName:
        record.dataSourceCode === undefined ? undefined : dataSources.get(record.dataSourceCode),
      docName: record.docName,
      docType: record.docType,
      fileSource: record.fileSource,
      fileSizeKb: record.fileSizeKb,
      contentSummary: record.contentSummary,
      parseTaskId: record.parseTaskId,
      indexDocId: record.indexDocId,
      docStatus: record.docStatus,
      parseFailureReason: record.parseFailureReason,
      lastIndexTime: record.lastIndexTime,
      chunkCount: chunksOfDoc(this.store, record.docCode).length,
    };
  }

  toTaskView(record: ParseTaskRecord): ParseTaskView {
    return {
      parseTaskId: record.parseTaskId,
      docCode: record.docCode,
      kbCode: record.kbCode,
      taskStatus: record.taskStatus,
      attemptCount: record.attemptCount,
      failureReason: record.failureReason,
      skipReason: record.skipReason,
      startedAt: record.startedAt,
      finishedAt: record.finishedAt,
      indexDocId: record.indexDocId,
    };
  }

  toExtractionTaskView(record: ExtractionTaskRecord): ExtractionTaskView {
    return {
      extractionTaskId: record.extractionTaskId,
      docCode: record.docCode,
      kbCode: record.kbCode,
      modelCode: record.modelCode,
      releaseCode: record.releaseCode,
      taskStatus: record.taskStatus,
      attemptCount: record.attemptCount,
      objectCount: record.objectCount,
      linkCount: record.linkCount,
      failureReason: record.failureReason,
      skipReason: record.skipReason,
      startedAt: record.startedAt,
      finishedAt: record.finishedAt,
    };
  }

  toVoidTaskView(record: VoidTaskRecord): VoidTaskView {
    return {
      voidTaskId: record.voidTaskId,
      docCode: record.docCode,
      kbCode: record.kbCode,
      taskStatus: record.taskStatus,
      attemptCount: record.attemptCount,
      failureReason: record.failureReason,
      skipReason: record.skipReason,
      startedAt: record.startedAt,
      finishedAt: record.finishedAt,
    };
  }
}

export function toChunkView(record: DocumentChunkRecord): DocumentChunkView {
  return {
    chunkCode: record.chunkCode,
    docCode: record.docCode,
    kbCode: record.kbCode,
    chunkSeq: record.chunkSeq,
    chunkContent: record.chunkContent,
    charCount: record.charCount,
    indexRef: record.indexRef,
  };
}
