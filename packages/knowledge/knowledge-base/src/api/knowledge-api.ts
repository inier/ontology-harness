import type {
  DocExportView,
  DocQueryView,
  DocumentDetailView,
  KnowledgeBaseBindingPort,
  KnowledgeBaseView,
  KnowledgeDataSourceView,
  KnowledgeDocumentView,
  KbSearchView,
  PagedView,
  ParseDocumentView,
  PushDocumentView,
  SyncDataSourceView,
  ToggleKnowledgeBaseView,
  TriggerParseView,
  UploadDocumentView,
} from '@ontology-harness/contracts';
import type {
  ActorContext,
  DataSourceListInput,
  DataSourceRefInput,
  DocExportInput,
  DocQueryInput,
  DocumentListInput,
  DocumentRefInput,
  KbListInput,
  KbRefInput,
  KbSearchInput,
  PushDocumentInput,
  RunParseTaskInput,
  SaveDataSourceInput,
  SaveKnowledgeBaseInput,
  ToggleDataSourceInput,
  ToggleKnowledgeBaseInput,
  UploadDocumentInput,
} from '../dtos/index.js';
import type { CredentialCipher } from '../contracts/credential-cipher.js';
import type { DataSourceProvider } from '../contracts/data-source-provider.js';
import type { IndexProvider } from '../contracts/index-provider.js';
import type { ParseProvider } from '../contracts/parse-provider.js';
import type { GraphRetrievalProvider, RetrievalProvider } from '../contracts/retrieval-provider.js';
import type { KnowledgeStore } from '../repository/repository.js';
import type { ChunkOptions } from '../services/chunk-service.js';
import { DataSourceService } from '../services/data-source-service.js';
import { DocumentService } from '../services/document-service.js';
import { KnowledgeBaseService, toKnowledgeBaseView } from '../services/knowledge-base-service.js';
import { KnowledgeQueryService } from '../services/knowledge-query-service.js';
import { KnowledgeReadService } from '../services/knowledge-read-service.js';
import { KnowledgeSearchService } from '../services/knowledge-search-service.js';
import { ParseWorker, type ParseExecutionResult } from '../workers/parse-worker.js';
import { assertPermission } from './permission-guard.js';

export interface KnowledgeApiDependencies {
  readonly cipher: CredentialCipher;
  readonly parseProvider: ParseProvider;
  readonly indexProvider: IndexProvider;
  readonly dataSourceProvider: DataSourceProvider;
  readonly retrievalProvider: RetrievalProvider;
  readonly graphProvider: GraphRetrievalProvider;
  readonly bindingPort?: KnowledgeBaseBindingPort;
  readonly chunkOptions?: ChunkOptions;
}

/**
 * 应用服务编排层：权限守卫在事务外，同聚合联动在同一事务内执行，
 * 任一强一致联动失败整体回滚（工单架构约束 4）。
 * B-07 解析失败按需求 Q-2-01 不回滚 FUNC-07/FUNC-08，只置「解析失败」。
 * 视图在本层出口完成映射：数据源凭据只以脱敏字段离开 Host。
 */
export class KnowledgeApi {
  constructor(
    private readonly store: KnowledgeStore,
    private readonly deps: KnowledgeApiDependencies,
  ) {}

  private kbService(uow: KnowledgeStore): KnowledgeBaseService {
    return new KnowledgeBaseService(uow, this.deps.bindingPort);
  }

  private dataSourceService(uow: KnowledgeStore): DataSourceService {
    return new DataSourceService(uow, this.deps.cipher, this.deps.dataSourceProvider);
  }

  private documentService(uow: KnowledgeStore): DocumentService {
    return new DocumentService(uow, this.deps.cipher);
  }

  private parseWorker(uow: KnowledgeStore): ParseWorker {
    return new ParseWorker(uow, this.deps.parseProvider, this.deps.indexProvider, this.deps.chunkOptions);
  }

  private toParseView(uow: KnowledgeStore, result: ParseExecutionResult): ParseDocumentView {
    const read = new KnowledgeReadService(uow);
    return {
      document: read.toView(result.document),
      task: read.toTaskView(result.task),
      chunkCount: result.chunkCount,
      indexedDocumentCount: result.indexedDocumentCount,
      parseResult: result.parseResult,
    };
  }

  /** FUNC-06 */
  saveKnowledgeBase(actor: ActorContext, input: SaveKnowledgeBaseInput): KnowledgeBaseView {
    assertPermission(actor, 'FUNC-06');
    return this.store.transaction((uow) => toKnowledgeBaseView(this.kbService(uow).saveKnowledgeBase(actor, input)));
  }

  /** FUNC-09（停用同步触发 B-06 / LJ-07） */
  toggleKnowledgeBase(actor: ActorContext, input: ToggleKnowledgeBaseInput): ToggleKnowledgeBaseView {
    assertPermission(actor, 'FUNC-09');
    return this.store.transaction((uow) => {
      const result = this.kbService(uow).toggleKnowledgeBase(actor, input);
      return {
        kbCode: result.kb.kbCode,
        kbStatus: result.kb.kbStatus,
        enabledAt: result.kb.enabledAt,
        invalidatedBindingCount: result.invalidatedBindingCount,
        markedAppCodes: result.markedAppCodes,
      };
    });
  }

  /** FUNC-33 */
  saveDataSource(actor: ActorContext, input: SaveDataSourceInput): KnowledgeDataSourceView {
    assertPermission(actor, 'FUNC-33');
    return this.store.transaction((uow) => {
      const service = this.dataSourceService(uow);
      return service.toView(service.saveDataSource(actor, input));
    });
  }

  /** FUNC-33（启停维护） */
  toggleDataSource(actor: ActorContext, input: ToggleDataSourceInput): KnowledgeDataSourceView {
    assertPermission(actor, 'FUNC-33');
    return this.store.transaction((uow) => {
      const service = this.dataSourceService(uow);
      return service.toView(service.toggleDataSource(actor, input));
    });
  }

  /** FUNC-34 → B-13 */
  syncDataSource(actor: ActorContext, input: DataSourceRefInput): SyncDataSourceView {
    assertPermission(actor, 'FUNC-34');
    return this.store.transaction((uow) => {
      const result = this.dataSourceService(uow).syncDataSource(actor, input);
      const read = new KnowledgeReadService(uow);
      return {
        dataSource: this.dataSourceService(uow).toView(result.dataSource),
        ingestedDocuments: result.ingestedDocuments.map((doc) => read.toView(doc)),
        documentCount: result.documentCount,
      };
    });
  }

  /** FUNC-07 */
  uploadDocument(actor: ActorContext, input: UploadDocumentInput): UploadDocumentView {
    assertPermission(actor, 'FUNC-07');
    return this.store.transaction((uow) => {
      const result = this.documentService(uow).uploadDocument(actor, input);
      return { document: new KnowledgeReadService(uow).toView(result.document), documentCount: result.documentCount };
    });
  }

  /** API 推送接入（ingest key 校验后复用 FUNC-07 文档入库） */
  pushDocument(actor: ActorContext, input: PushDocumentInput): PushDocumentView {
    assertPermission(actor, 'FUNC-07');
    return this.store.transaction((uow) => {
      const result = this.documentService(uow).pushDocument(actor, input);
      return { document: new KnowledgeReadService(uow).toView(result.document), documentCount: result.documentCount };
    });
  }

  /** FUNC-08：入队解析任务（B-07 由 worker 独立执行） */
  triggerParse(actor: ActorContext, input: DocumentRefInput): TriggerParseView {
    assertPermission(actor, 'FUNC-08');
    return this.store.transaction((uow) => {
      const result = this.documentService(uow).triggerParse(actor, input);
      const read = new KnowledgeReadService(uow);
      return { document: read.toView(result.document), task: read.toTaskView(result.task) };
    });
  }

  /** B-07：执行单个解析任务（系统行为，requiredPermissions 为空） */
  runParseTask(actor: ActorContext, input: RunParseTaskInput): ParseDocumentView {
    assertPermission(actor, 'B-07');
    return this.store.transaction((uow) => this.toParseView(uow, this.parseWorker(uow).execute(actor, input.parseTaskId)));
  }

  /** B-07：排空待执行任务队列 */
  drainParseTasks(actor: ActorContext): ParseDocumentView[] {
    assertPermission(actor, 'B-07');
    return this.store.transaction((uow) => this.parseWorker(uow).drain(actor).map((result) => this.toParseView(uow, result)));
  }

  /** Q-02 / REP-02 */
  queryDocuments(actor: ActorContext, input: DocQueryInput = {}): DocQueryView {
    assertPermission(actor, 'Q-02');
    return new KnowledgeQueryService(this.store).query(input);
  }

  /** Q-02 导出：过滤后全量结果集，CSV/XLSX 真实字节 */
  exportDocuments(actor: ActorContext, input: DocExportInput): DocExportView {
    assertPermission(actor, 'Q-02');
    return new KnowledgeQueryService(this.store).export(input);
  }

  /** FUNC-11 */
  searchKnowledge(actor: ActorContext, input: KbSearchInput): KbSearchView {
    assertPermission(actor, 'FUNC-11');
    return new KnowledgeSearchService(this.store, this.deps.retrievalProvider, this.deps.graphProvider).search(input);
  }

  /** UI 支撑读接口：S05 grdList / S06 pslKb / S09 pslKb（PERM-FUNC-06） */
  listKnowledgeBases(actor: ActorContext, input: KbListInput = {}): PagedView<KnowledgeBaseView> {
    assertPermission(actor, 'FUNC-06');
    return new KnowledgeBaseService(this.store).listKnowledgeBases(input);
  }

  getKnowledgeBase(actor: ActorContext, input: KbRefInput): KnowledgeBaseView {
    assertPermission(actor, 'FUNC-06');
    return new KnowledgeBaseService(this.store).getKnowledgeBase(input.kbCode);
  }

  /** UI 支撑读接口：S06 grdList（PERM-FUNC-33） */
  listDataSources(actor: ActorContext, input: DataSourceListInput = {}): PagedView<KnowledgeDataSourceView> {
    assertPermission(actor, 'FUNC-33');
    return this.dataSourceService(this.store).listDataSources(input);
  }

  /** UI 支撑读接口：S07 grdList（PERM-FUNC-07） */
  listDocuments(actor: ActorContext, input: DocumentListInput = {}): PagedView<KnowledgeDocumentView> {
    assertPermission(actor, 'FUNC-07');
    return new KnowledgeReadService(this.store).listDocuments(input);
  }

  getDocumentDetail(actor: ActorContext, input: DocumentRefInput): DocumentDetailView {
    assertPermission(actor, 'FUNC-07');
    return new KnowledgeReadService(this.store).getDocumentDetail(input.docCode);
  }
}
