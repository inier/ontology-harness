import {
  DomainError,
  ERROR_CODES,
  type AgentAppBindingQueryPort,
  type AnswerPolicyConfig,
  type DocExportView,
  type DocQueryView,
  type DocumentDetailView,
  type ExtractionResultView,
  type GraphExportView,
  type GraphQueryView,
  type KnowledgeBaseBindingPort,
  type KnowledgeBaseView,
  type KnowledgeDataSourceView,
  type KnowledgeDocumentView,
  type KnowledgeDomainEventSink,
  type KbSearchView,
  type OntologyExtractionSchemaPort,
  type OntologyModelQueryPort,
  type PagedView,
  type ParseDocumentView,
  type PushDocumentView,
  type SyncDataSourceView,
  type ToggleKnowledgeBaseView,
  type TriggerParseView,
  type UploadDocumentView,
  type VoidDocumentResultView,
  type VoidDocumentView,
  type VoidKnowledgeBaseView,
} from '@ontology-harness/contracts';
import type {
  ActorContext,
  DataSourceListInput,
  DataSourceRefInput,
  DocExportInput,
  DocQueryInput,
  DocumentListInput,
  DocumentRefInput,
  GraphExportInput,
  GraphQueryInput,
  KbListInput,
  KbRefInput,
  KbSearchInput,
  PushDocumentInput,
  RunExtractionTaskInput,
  RunParseTaskInput,
  RunVoidTaskInput,
  SaveDataSourceInput,
  SaveKnowledgeBaseInput,
  ToggleDataSourceInput,
  ToggleKnowledgeBaseInput,
  UploadDocumentInput,
} from '../dtos/index.js';
import type { CredentialCipher } from '../contracts/credential-cipher.js';
import type { DataSourceProvider } from '../contracts/data-source-provider.js';
import type { ExtractionProvider } from '../contracts/extraction-provider.js';
import type { GraphStoreProvider } from '../contracts/graph-store-provider.js';
import type { IndexProvider } from '../contracts/index-provider.js';
import type { ParseProvider } from '../contracts/parse-provider.js';
import type { GraphRetrievalProvider, RetrievalProvider } from '../contracts/retrieval-provider.js';
import type { ExtractionTaskRecord } from '../models/extraction-task.js';
import type { KnowledgeStore } from '../repository/repository.js';
import type { ChunkOptions } from '../services/chunk-service.js';
import { DataSourceService } from '../services/data-source-service.js';
import { DocumentService } from '../services/document-service.js';
import { KnowledgeBaseService, toKnowledgeBaseView } from '../services/knowledge-base-service.js';
import { OntologyGraphQueryService } from '../services/ontology-graph-query-service.js';
import { KnowledgeQueryService } from '../services/knowledge-query-service.js';
import { KnowledgeReadService } from '../services/knowledge-read-service.js';
import { KnowledgeSearchService } from '../services/knowledge-search-service.js';
import { requireDocument } from '../services/support.js';
import { ExtractionWorker, type ExtractionExecutionResult } from '../workers/extraction-worker.js';
import { ParseWorker, type ParseExecutionResult } from '../workers/parse-worker.js';
import { VoidWorker, type VoidExecutionResult } from '../workers/void-worker.js';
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
  /** LJ-09 抽取链：两项齐备才在解析成功后自动入队并执行 B-09/B-10，缺省保持纯解析索引行为 */
  readonly extractionSchemaPort?: OntologyExtractionSchemaPort;
  readonly extractionProvider?: ExtractionProvider;
  /** 图存储投影出口（B-09/B-10 写入、B-11 失效镜像）；缺省跳过投影并降级 */
  readonly graphStore?: GraphStoreProvider;
  /** R-01 所需的 D4 应用能力绑定只读端口；缺省空列表（R-01 恒通过） */
  readonly bindingQueryPort?: AgentAppBindingQueryPort;
  /** REP-06 J02 模型名称只读端口；缺省落 null */
  readonly modelQueryPort?: OntologyModelQueryPort;
  readonly events?: KnowledgeDomainEventSink;
  /** SUPP-EVAL-01：检索拒答策略；缺省用 DEFAULT_ANSWER_POLICY，既有装配不变 */
  readonly answerPolicy?: AnswerPolicyConfig;
}

/**
 * 应用服务编排层：权限守卫在事务外，同聚合联动在同一事务内执行，
 * 任一强一致联动失败整体回滚（工单架构约束 4）。
 * B-07 解析失败按需求 Q-2-01 不回滚 FUNC-07/FUNC-08，只置「解析失败」。
 * B-09/B-10 抽取失败与图存储降级同样不回滚解析索引（§4.1.6 异步失败语义）。
 * 视图在本层出口完成映射：数据源凭据只以脱敏字段离开 Host。
 */
export class KnowledgeApi {
  constructor(
    private readonly store: KnowledgeStore,
    private readonly deps: KnowledgeApiDependencies,
  ) {}

  private kbService(uow: KnowledgeStore): KnowledgeBaseService {
    return new KnowledgeBaseService(uow, this.deps.bindingPort, {
      bindingQueryPort: this.deps.bindingQueryPort,
      graphStore: this.deps.graphStore,
      events: this.deps.events,
    });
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

  private extractionWorker(uow: KnowledgeStore): ExtractionWorker | undefined {
    const { extractionSchemaPort, extractionProvider } = this.deps;
    if (extractionSchemaPort === undefined || extractionProvider === undefined) return undefined;
    return new ExtractionWorker(
      uow,
      extractionSchemaPort,
      extractionProvider,
      this.deps.graphStore,
      this.deps.events,
    );
  }

  private requireExtractionWorker(uow: KnowledgeStore): ExtractionWorker {
    const worker = this.extractionWorker(uow);
    if (worker === undefined) {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '本体抽取链未装配，无法执行抽取任务', {
        behaviorRef: 'B-09',
      });
    }
    return worker;
  }

  private voidWorker(uow: KnowledgeStore): VoidWorker {
    return new VoidWorker(uow, this.deps.indexProvider, this.deps.graphStore, this.deps.events);
  }

  private graphQueryService(): OntologyGraphQueryService {
    return new OntologyGraphQueryService(this.store, this.deps.modelQueryPort);
  }

  private toParseView(
    uow: KnowledgeStore,
    result: ParseExecutionResult,
    extractionTask?: ExtractionTaskRecord,
  ): ParseDocumentView {
    const read = new KnowledgeReadService(uow);
    const view = {
      document: read.toView(result.document),
      task: read.toTaskView(result.task),
      chunkCount: result.chunkCount,
      indexedDocumentCount: result.indexedDocumentCount,
      parseResult: result.parseResult,
    };
    return extractionTask === undefined
      ? view
      : { ...view, extractionTask: read.toExtractionTaskView(extractionTask) };
  }

  /**
   * LJ-09：解析成功（已索引）后按 R-05 判定入队并同事务执行 B-09/B-10。
   * R-05 不通过时只留带 skipReason 的终态台账，视图不带 extractionTask（契约口径）。
   * 抽取内部失败由 worker 记为任务失败，不回滚已成功的解析索引。
   */
  private parseWithExtraction(
    actor: ActorContext,
    uow: KnowledgeStore,
    result: ParseExecutionResult,
  ): ParseDocumentView {
    const worker = this.extractionWorker(uow);
    if (worker === undefined || result.document.docStatus !== '已索引') {
      return this.toParseView(uow, result);
    }
    const task = worker.enqueueAfterParse(actor, result.document.docCode);
    if (task.taskStatus !== '待执行') return this.toParseView(uow, result);
    return this.toParseView(uow, result, worker.execute(actor, task.extractionTaskId).task);
  }

  private toExtractionResultView(uow: KnowledgeStore, result: ExtractionExecutionResult): ExtractionResultView {
    const read = new KnowledgeReadService(uow);
    return {
      document: read.toView(requireDocument(uow, result.task.docCode)),
      task: read.toExtractionTaskView(result.task),
      objectCount: result.objectCount,
      linkCount: result.linkCount,
      degraded: result.degraded,
      degradeReason: result.degradeReason,
    };
  }

  private toVoidResultView(uow: KnowledgeStore, result: VoidExecutionResult): VoidDocumentResultView {
    const read = new KnowledgeReadService(uow);
    return {
      document: read.toView(result.document),
      task: read.toVoidTaskView(result.task),
      invalidatedObjectCount: result.invalidatedObjectCount,
      invalidatedLinkCount: result.invalidatedLinkCount,
      documentCount: result.documentCount,
      indexedDocumentCount: result.indexedDocumentCount,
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

  /** FUNC-10（R-01 准入 + 同聚合级联 + 无条件同步 B-11 / LJ-11） */
  voidKnowledgeBase(actor: ActorContext, input: KbRefInput): VoidKnowledgeBaseView {
    assertPermission(actor, 'FUNC-10');
    return this.store.transaction((uow) => {
      const result = this.kbService(uow).voidKnowledgeBase(actor, input);
      return {
        kbCode: result.kb.kbCode,
        kbStatus: result.kb.kbStatus,
        voidedDocumentCount: result.voidedDocumentCount,
        convergedTaskCount: result.convergedTaskCount,
        invalidatedObjectCount: result.invalidatedObjectCount,
        invalidatedLinkCount: result.invalidatedLinkCount,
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

  /** B-07：执行单个解析任务（系统行为，requiredPermissions 为空），成功后按 LJ-09 续跑抽取链 */
  runParseTask(actor: ActorContext, input: RunParseTaskInput): ParseDocumentView {
    assertPermission(actor, 'B-07');
    return this.store.transaction((uow) =>
      this.parseWithExtraction(actor, uow, this.parseWorker(uow).execute(actor, input.parseTaskId)),
    );
  }

  /** B-07：排空待执行任务队列 */
  drainParseTasks(actor: ActorContext): ParseDocumentView[] {
    assertPermission(actor, 'B-07');
    return this.store.transaction((uow) =>
      this.parseWorker(uow).drain(actor).map((result) => this.parseWithExtraction(actor, uow, result)),
    );
  }

  /** FUNC-29：置作废中并登记 B-12 清理任务（LJ-12 由 worker 异步续跑） */
  voidKnowledgeDocument(actor: ActorContext, input: DocumentRefInput): VoidDocumentView {
    assertPermission(actor, 'FUNC-29');
    return this.store.transaction((uow) => {
      const result = this.documentService(uow).voidDocument(actor, input);
      const read = new KnowledgeReadService(uow);
      return { document: read.toView(result.document), task: read.toVoidTaskView(result.task) };
    });
  }

  /** B-12：执行单个作废清理任务（系统行为） */
  runVoidTask(actor: ActorContext, input: RunVoidTaskInput): VoidDocumentResultView {
    assertPermission(actor, 'B-12');
    return this.store.transaction((uow) =>
      this.toVoidResultView(uow, this.voidWorker(uow).execute(actor, input.voidTaskId)),
    );
  }

  /** B-12：排空待执行作废清理任务 */
  drainVoidTasks(actor: ActorContext): VoidDocumentResultView[] {
    assertPermission(actor, 'B-12');
    return this.store.transaction((uow) =>
      this.voidWorker(uow).drain(actor).map((result) => this.toVoidResultView(uow, result)),
    );
  }

  /** B-09/B-10：执行单个抽取任务（对账重试入口） */
  runExtractionTask(actor: ActorContext, input: RunExtractionTaskInput): ExtractionResultView {
    assertPermission(actor, 'B-09');
    return this.store.transaction((uow) =>
      this.toExtractionResultView(uow, this.requireExtractionWorker(uow).execute(actor, input.extractionTaskId)),
    );
  }

  /** B-09/B-10：排空待执行抽取任务 */
  drainExtractionTasks(actor: ActorContext): ExtractionResultView[] {
    assertPermission(actor, 'B-09');
    return this.store.transaction((uow) =>
      this.requireExtractionWorker(uow).drain(actor).map((result) => this.toExtractionResultView(uow, result)),
    );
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

  /** Q-06 / REP-06：本体对象实例与链接实例查询（只读，无事务） */
  queryOntologyGraph(actor: ActorContext, input: GraphQueryInput = {}): GraphQueryView {
    assertPermission(actor, 'Q-06');
    return this.graphQueryService().query(input);
  }

  /** Q-06 导出：过滤后全量结果集，XLSX 双工作表 / CSV 仅主表 */
  exportOntologyGraph(actor: ActorContext, input: GraphExportInput): GraphExportView {
    assertPermission(actor, 'Q-06');
    return this.graphQueryService().export(input);
  }

  /** FUNC-11 */
  searchKnowledge(actor: ActorContext, input: KbSearchInput): KbSearchView {
    assertPermission(actor, 'FUNC-11');
    return new KnowledgeSearchService(
      this.store,
      this.deps.retrievalProvider,
      this.deps.graphProvider,
      this.deps.answerPolicy,
    ).search(input);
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
