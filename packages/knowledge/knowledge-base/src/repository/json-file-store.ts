import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { MemoryKnowledgeStore, type KnowledgeStore } from './repository.js';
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

export const DEFAULT_KNOWLEDGE_DATA_FILE = 'data/knowledge-base.json';

interface PersistedShape {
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

/**
 * JSON 文件适配器：零原生依赖，事务成功后原子写盘（临时文件 + rename）。
 * 所有服务操作都在 transaction 内执行，因此落盘时机与事务边界一致。
 */
export class JsonFileKnowledgeStore extends MemoryKnowledgeStore {
  readonly filePath: string;

  constructor(filePath: string = DEFAULT_KNOWLEDGE_DATA_FILE) {
    super();
    this.filePath = resolve(filePath);
    this.load();
  }

  override transaction<R>(work: (uow: KnowledgeStore) => R): R {
    const result = super.transaction(work);
    this.flush();
    return result;
  }

  flush(): void {
    const payload: PersistedShape = {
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
    mkdirSync(dirname(this.filePath), { recursive: true });
    const tempPath = `${this.filePath}.tmp`;
    writeFileSync(tempPath, JSON.stringify(payload, null, 2), 'utf8');
    renameSync(tempPath, this.filePath);
  }

  private load(): void {
    if (!existsSync(this.filePath)) return;
    const raw = readFileSync(this.filePath, 'utf8');
    if (raw.trim().length === 0) return;
    const parsed = JSON.parse(raw) as Partial<PersistedShape>;
    this.knowledgeBases.replaceAll(parsed.knowledgeBases ?? []);
    this.dataSources.replaceAll(parsed.dataSources ?? []);
    this.documents.replaceAll(parsed.documents ?? []);
    this.chunks.replaceAll(parsed.chunks ?? []);
    this.parseTasks.replaceAll(parsed.parseTasks ?? []);
    this.objectInstances.replaceAll(parsed.objectInstances ?? []);
    this.linkInstances.replaceAll(parsed.linkInstances ?? []);
    this.extractionTasks.replaceAll(parsed.extractionTasks ?? []);
    this.voidTasks.replaceAll(parsed.voidTasks ?? []);
    this.refreshTasks.replaceAll(parsed.refreshTasks ?? []);
  }
}

export function createJsonFileKnowledgeStore(
  filePath: string = DEFAULT_KNOWLEDGE_DATA_FILE,
): JsonFileKnowledgeStore {
  return new JsonFileKnowledgeStore(filePath);
}
