import { DomainError, ERROR_CODES, type BaseRecord } from '@ontology-harness/contracts';
import type { KnowledgeBaseRecord } from '../models/knowledge-base.js';
import type { KnowledgeDataSourceRecord } from '../models/knowledge-data-source.js';
import type { KnowledgeDocumentRecord } from '../models/knowledge-document.js';
import type { DocumentChunkRecord } from '../models/document-chunk.js';
import type { ParseTaskRecord } from '../models/parse-task.js';
import type { OntologyObjectInstanceRecord } from '../models/ontology-object-instance.js';
import type { OntologyLinkInstanceRecord } from '../models/ontology-link-instance.js';
import type { ExtractionTaskRecord } from '../models/extraction-task.js';
import type { VoidTaskRecord } from '../models/void-task.js';
import type { RefreshTaskRecord } from '../models/refresh-task.js';

/** 仓储接口：零原生依赖，便于后续替换 SQLite（工单架构约束 7） */
export interface Repository<T extends BaseRecord> {
  insert(record: T): T;
  update(record: T): T;
  get(id: string): T | undefined;
  /** 只返回 flag=0 的有效记录 */
  list(): T[];
  /** 含逻辑删除记录，供快照/回滚与审计使用 */
  listAll(): T[];
  replaceAll(records: readonly T[]): void;
}

export interface KnowledgeStore {
  readonly knowledgeBases: Repository<KnowledgeBaseRecord>;
  readonly dataSources: Repository<KnowledgeDataSourceRecord>;
  readonly documents: Repository<KnowledgeDocumentRecord>;
  readonly chunks: Repository<DocumentChunkRecord>;
  readonly parseTasks: Repository<ParseTaskRecord>;
  readonly objectInstances: Repository<OntologyObjectInstanceRecord>;
  readonly linkInstances: Repository<OntologyLinkInstanceRecord>;
  readonly extractionTasks: Repository<ExtractionTaskRecord>;
  readonly voidTasks: Repository<VoidTaskRecord>;
  readonly refreshTasks: Repository<RefreshTaskRecord>;
  /** 强一致工作单元：联动失败整体回滚（工单架构约束 4） */
  transaction<R>(work: (uow: KnowledgeStore) => R): R;
}

export class MemoryRepository<T extends BaseRecord> implements Repository<T> {
  private records: T[] = [];

  insert(record: T): T {
    this.records.push(structuredClone(record));
    return record;
  }

  update(record: T): T {
    const index = this.records.findIndex((item) => item.id === record.id);
    if (index < 0) {
      throw new DomainError(ERROR_CODES.NOT_FOUND, '待更新的业务记录不存在', { id: record.id });
    }
    this.records[index] = structuredClone(record);
    return record;
  }

  get(id: string): T | undefined {
    const found = this.records.find((item) => item.id === id);
    return found ? structuredClone(found) : undefined;
  }

  list(): T[] {
    return structuredClone(this.records.filter((item) => item.flag === 0));
  }

  listAll(): T[] {
    return structuredClone(this.records);
  }

  replaceAll(records: readonly T[]): void {
    this.records = structuredClone(records) as T[];
  }
}

interface StoreSnapshot {
  knowledgeBases: KnowledgeBaseRecord[];
  dataSources: KnowledgeDataSourceRecord[];
  documents: KnowledgeDocumentRecord[];
  chunks: DocumentChunkRecord[];
  parseTasks: ParseTaskRecord[];
  objectInstances: OntologyObjectInstanceRecord[];
  linkInstances: OntologyLinkInstanceRecord[];
  extractionTasks: ExtractionTaskRecord[];
  voidTasks: VoidTaskRecord[];
  refreshTasks: RefreshTaskRecord[];
}

export class MemoryKnowledgeStore implements KnowledgeStore {
  readonly knowledgeBases = new MemoryRepository<KnowledgeBaseRecord>();
  readonly dataSources = new MemoryRepository<KnowledgeDataSourceRecord>();
  readonly documents = new MemoryRepository<KnowledgeDocumentRecord>();
  readonly chunks = new MemoryRepository<DocumentChunkRecord>();
  readonly parseTasks = new MemoryRepository<ParseTaskRecord>();
  readonly objectInstances = new MemoryRepository<OntologyObjectInstanceRecord>();
  readonly linkInstances = new MemoryRepository<OntologyLinkInstanceRecord>();
  readonly extractionTasks = new MemoryRepository<ExtractionTaskRecord>();
  readonly voidTasks = new MemoryRepository<VoidTaskRecord>();
  readonly refreshTasks = new MemoryRepository<RefreshTaskRecord>();

  transaction<R>(work: (uow: KnowledgeStore) => R): R {
    const snapshot = this.snapshot();
    try {
      return work(this);
    } catch (error) {
      this.restore(snapshot);
      throw error;
    }
  }

  protected snapshot(): StoreSnapshot {
    return {
      knowledgeBases: this.knowledgeBases.listAll(),
      dataSources: this.dataSources.listAll(),
      documents: this.documents.listAll(),
      chunks: this.chunks.listAll(),
      parseTasks: this.parseTasks.listAll(),
      objectInstances: this.objectInstances.listAll(),
      linkInstances: this.linkInstances.listAll(),
      extractionTasks: this.extractionTasks.listAll(),
      voidTasks: this.voidTasks.listAll(),
      refreshTasks: this.refreshTasks.listAll(),
    };
  }

  protected restore(snapshot: StoreSnapshot): void {
    this.knowledgeBases.replaceAll(snapshot.knowledgeBases);
    this.dataSources.replaceAll(snapshot.dataSources);
    this.documents.replaceAll(snapshot.documents);
    this.chunks.replaceAll(snapshot.chunks);
    this.parseTasks.replaceAll(snapshot.parseTasks);
    this.objectInstances.replaceAll(snapshot.objectInstances);
    this.linkInstances.replaceAll(snapshot.linkInstances);
    this.extractionTasks.replaceAll(snapshot.extractionTasks);
    this.voidTasks.replaceAll(snapshot.voidTasks);
    this.refreshTasks.replaceAll(snapshot.refreshTasks);
  }
}

export function createMemoryKnowledgeStore(): MemoryKnowledgeStore {
  return new MemoryKnowledgeStore();
}
