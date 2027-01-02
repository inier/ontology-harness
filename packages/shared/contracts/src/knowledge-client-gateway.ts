import type { AnswerRefusal } from './answer-policy.js';
import type { ContextEvidencePack, Rep06ProvenanceColumn } from './abox-provenance.js';
import type {
  AccessType,
  DocStatus,
  DocType,
  EnabledStatus,
  KbStatus,
  LinkStatus,
  ObjectStatus,
  ParseTaskStatus,
} from './enums.js';
import type { PagedView, ClientActorView, PageCommand } from './client-gateway.js';
import type {
  Rep02ExportFormat,
  Rep02KbGroupSummary,
  Rep02ResultColumn,
  Rep02Row,
  Rep02Summary,
} from './report-rep02.js';
import type {
  Rep06ExportFormat,
  Rep06LinkRow,
  Rep06ResultColumn,
  Rep06Row,
  Rep06Summary,
} from './report-rep06.js';

/**
 * D2 Client → Host 网关契约与中立视图 DTO。
 *
 * Client 界面插件（ui-knowledge）只依赖本契约，不依赖 Host 实现包（C-03 包独立性）。
 * 错误一律以 DomainError{code,message,details} 抛出，message 为 yaml violationMessage
 * 中文原文，Client 直接展示不另造文案。
 * 数据源凭据只以脱敏视图 accessConfigMasked 出口，明文与密文都不进入 Client 契约。
 */

export interface KnowledgeBaseView {
  readonly kbCode: string;
  readonly kbName: string;
  readonly kbDescription?: string;
  readonly ontologyModelCode?: string;
  readonly ontologyEnabled: EnabledStatus;
  readonly documentCount: number;
  readonly indexedDocumentCount: number;
  readonly kbStatus: KbStatus;
  readonly enabledAt?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface KnowledgeDataSourceView {
  readonly dataSourceCode: string;
  readonly kbCode: string;
  readonly kbName: string;
  readonly dataSourceName: string;
  readonly accessType: AccessType;
  /** 凭据脱敏展示（M1 accessConfig：凭据加密保存、展示脱敏） */
  readonly accessConfigMasked: string;
  readonly enabledStatus: EnabledStatus;
  readonly lastSyncTime?: string;
  readonly remark?: string;
}

export interface KnowledgeDocumentView {
  readonly docCode: string;
  readonly kbCode: string;
  readonly kbName: string;
  readonly dataSourceCode?: string;
  readonly dataSourceName?: string;
  readonly docName: string;
  readonly docType: DocType;
  readonly fileSource: string;
  readonly fileSizeKb: number;
  readonly contentSummary?: string;
  readonly parseTaskId?: string;
  readonly indexDocId?: string;
  readonly docStatus: DocStatus;
  readonly parseFailureReason?: string;
  readonly lastIndexTime?: string;
  readonly chunkCount: number;
}

export interface DocumentChunkView {
  readonly chunkCode: string;
  readonly docCode: string;
  readonly kbCode: string;
  readonly chunkSeq: number;
  readonly chunkContent: string;
  readonly charCount: number;
  readonly indexRef?: string;
}

export interface ParseTaskView {
  readonly parseTaskId: string;
  readonly docCode: string;
  readonly kbCode: string;
  readonly taskStatus: ParseTaskStatus;
  readonly attemptCount: number;
  readonly failureReason?: string;
  /** 终态收敛原因（文档已作废/状态失配时任务无需执行，CR-01） */
  readonly skipReason?: string;
  readonly startedAt?: string;
  readonly finishedAt?: string;
  readonly indexDocId?: string;
}

export interface DocumentDetailView {
  readonly document: KnowledgeDocumentView;
  readonly chunks: readonly DocumentChunkView[];
  readonly task?: ParseTaskView;
}

export interface ToggleKnowledgeBaseView {
  readonly kbCode: string;
  readonly kbStatus: KbStatus;
  readonly enabledAt?: string;
  /** 停用时 B-06（LJ-07）联动结果；启用时为 0 */
  readonly invalidatedBindingCount: number;
  readonly markedAppCodes: readonly string[];
}

export interface UploadDocumentView {
  readonly document: KnowledgeDocumentView;
  readonly documentCount: number;
}

export interface TriggerParseView {
  readonly document: KnowledgeDocumentView;
  readonly task: ParseTaskView;
}

export interface ParseDocumentView {
  readonly document: KnowledgeDocumentView;
  readonly task: ParseTaskView;
  readonly chunkCount: number;
  readonly indexedDocumentCount: number;
  /** R-07 文档解析结果判定输出 */
  readonly parseResult: string;
  /** R-05 通过时登记的抽取任务（LJ-09）；不通过时缺省 */
  readonly extractionTask?: ExtractionTaskView;
}

/** 本体抽取任务台账视图（B-09/B-10，yaml 未建模的内部异步记录） */
export interface ExtractionTaskView {
  readonly extractionTaskId: string;
  readonly docCode: string;
  readonly kbCode: string;
  readonly modelCode: string;
  readonly releaseCode?: string;
  readonly taskStatus: ParseTaskStatus;
  readonly attemptCount: number;
  readonly objectCount: number;
  readonly linkCount: number;
  readonly failureReason?: string;
  /** 降级跳过原因（R-05 不再通过 / 图存储不可用），不阻塞主链路 */
  readonly skipReason?: string;
  readonly startedAt?: string;
  readonly finishedAt?: string;
}

/** 文档作废清理任务台账视图（B-12） */
export interface VoidTaskView {
  readonly voidTaskId: string;
  readonly docCode: string;
  readonly kbCode: string;
  readonly taskStatus: ParseTaskStatus;
  readonly attemptCount: number;
  readonly failureReason?: string;
  readonly skipReason?: string;
  readonly startedAt?: string;
  readonly finishedAt?: string;
}

export interface ExtractionResultView {
  readonly document: KnowledgeDocumentView;
  readonly task: ExtractionTaskView;
  readonly objectCount: number;
  readonly linkCount: number;
  /** 图存储不可用时跳过图谱投影，ABox 权威记录仍落本地 */
  readonly degraded: boolean;
  readonly degradeReason?: string;
}

/** FUNC-10 作废知识库：级联失效文档/分块 + 无条件同步 B-11（LJ-11） */
export interface VoidKnowledgeBaseView {
  readonly kbCode: string;
  readonly kbStatus: KbStatus;
  readonly voidedDocumentCount: number;
  /** 级联收敛的遗留待执行任务数（parse + void + extraction） */
  readonly convergedTaskCount: number;
  readonly invalidatedObjectCount: number;
  readonly invalidatedLinkCount: number;
}

/** FUNC-29 作废知识文档：置作废中并登记 B-12 清理任务 */
export interface VoidDocumentView {
  readonly document: KnowledgeDocumentView;
  readonly task: VoidTaskView;
}

/** B-12 完成文档作废：清理索引/图谱 + B-11 + 重算知识库计数 */
export interface VoidDocumentResultView {
  readonly document: KnowledgeDocumentView;
  readonly task: VoidTaskView;
  readonly invalidatedObjectCount: number;
  readonly invalidatedLinkCount: number;
  readonly documentCount: number;
  readonly indexedDocumentCount: number;
}

/** Q-06 / REP-06 本体对象实例与链接实例查询结果 */
export interface GraphQueryView extends PagedView<Rep06Row> {
  readonly reportRef: string;
  readonly behaviorRef: string;
  readonly columns: readonly Rep06ResultColumn[];
  /** 溯源增补列（追加在 yaml 基准列之后，来源见 REP06_SUPPLEMENT_PROVENANCE） */
  readonly supplementColumns: readonly Rep06ProvenanceColumn[];
  readonly summary: Rep06Summary;
  /** 过滤后全量链接实例明细（XLSX 第二工作表数据源） */
  readonly links: readonly Rep06LinkRow[];
}

export interface GraphExportView {
  readonly format: Rep06ExportFormat;
  readonly fileName: string;
  readonly mimeType: string;
  readonly content: Uint8Array;
  /** 对象实例主表行数＝过滤后全量结果集行数（不受分页限制） */
  readonly rowCount: number;
  /** 链接实例明细行数；CSV 仅导出主表时为 0 */
  readonly linkRowCount: number;
}

export interface SyncDataSourceView {
  readonly dataSource: KnowledgeDataSourceView;
  readonly ingestedDocuments: readonly KnowledgeDocumentView[];
  readonly documentCount: number;
}

export interface PushDocumentView {
  readonly document: KnowledgeDocumentView;
  readonly documentCount: number;
}

export interface DocQueryView extends PagedView<Rep02Row> {
  readonly reportRef: string;
  readonly behaviorRef: string;
  readonly columns: readonly Rep02ResultColumn[];
  readonly summary: Rep02Summary;
  readonly groups: readonly Rep02KbGroupSummary[];
}

export interface DocExportView {
  readonly format: Rep02ExportFormat;
  readonly fileName: string;
  readonly mimeType: string;
  readonly content: Uint8Array;
  /** 导出行数＝过滤后全量结果集行数（不受分页限制） */
  readonly rowCount: number;
}

/** 检索模式：普通 RAG 与本体图谱增强；图存储不可用时降级普通 RAG（需求 Q-3-01） */
export const RETRIEVAL_MODES = ['普通 RAG', '本体图谱增强'] as const;
export type RetrievalMode = (typeof RETRIEVAL_MODES)[number];

export interface KbSearchHitView {
  readonly chunkCode: string;
  readonly chunkSeq: number;
  readonly docCode: string;
  readonly docName: string;
  /** 命中分块摘要（S09 grdResult 列） */
  readonly chunkSummary: string;
  readonly score: number;
  readonly indexRef?: string;
  /**
   * FUNC-11 上下文证据包（工单 L26）：对象/链接溯源、口径/版本与 tracePath。
   * 普通 RAG 与图谱增强两条路径均返回；无证据或字段缺失时由 completeness/missingReason 显式标记。
   */
  readonly evidence?: ContextEvidencePack;
}

export interface KbSearchView {
  readonly kbCode: string;
  readonly keyword: string;
  readonly hits: readonly KbSearchHitView[];
  readonly totalHits: number;
  readonly retrievalMode: RetrievalMode;
  /** 请求图谱增强但图存储不可用/未实现时降级为普通 RAG */
  readonly degraded: boolean;
  readonly degradeReason?: string;
  /** SUPP-EVAL-01：零命中时给出中文拒答原因；有命中时不写该字段，既有返回值逐字不变 */
  readonly refusal?: AnswerRefusal;
}

/** ── 命令（与 Host DTO 同构，字段名不变） ── */

export interface KbListCommand extends PageCommand {
  readonly kbName?: string;
  readonly kbStatus?: readonly KbStatus[];
}

export interface KbRefCommand {
  readonly kbCode: string;
}

export interface SaveKnowledgeBaseCommand {
  readonly kbCode?: string;
  readonly kbName: string;
  readonly kbDescription?: string;
  readonly ontologyModelCode?: string;
  readonly ontologyEnabled?: EnabledStatus;
}

export interface ToggleKnowledgeBaseCommand {
  readonly kbCode: string;
  readonly action: '启用' | '停用';
}

export interface DataSourceListCommand extends PageCommand {
  readonly kbCode?: string;
  readonly accessType?: AccessType;
  readonly enabledStatus?: EnabledStatus;
}

export interface SaveDataSourceCommand {
  readonly dataSourceCode?: string;
  readonly kbCode: string;
  readonly dataSourceName: string;
  readonly accessType: AccessType;
  /** 明文接入配置（含凭据）；Host 侧加密落库，更新时省略表示保留原配置 */
  readonly accessConfig?: string;
  readonly enabledStatus?: EnabledStatus;
  readonly remark?: string;
}

export interface DataSourceRefCommand {
  readonly dataSourceCode: string;
}

export interface ToggleDataSourceCommand {
  readonly dataSourceCode: string;
  readonly action: '启用' | '停用';
}

export interface DocumentListCommand extends PageCommand {
  readonly kbCode?: string;
  readonly dataSourceCode?: string;
  readonly docStatus?: readonly DocStatus[];
}

export interface UploadDocumentCommand {
  readonly kbCode: string;
  readonly dataSourceCode?: string;
  readonly docName: string;
  readonly docType: DocType;
  readonly fileSource: string;
  readonly fileSizeKb: number;
  readonly contentSummary?: string;
  /** 文件上传/录入的正文内容；出站拉取与对象存储由 provider 取回 */
  readonly content?: string;
}

export interface DocumentRefCommand {
  readonly docCode: string;
}

export interface RunParseTaskCommand {
  readonly parseTaskId: string;
}

export interface PushDocumentCommand {
  readonly dataSourceCode: string;
  readonly ingestKey: string;
  readonly docName: string;
  readonly docType: DocType;
  readonly fileSource: string;
  readonly fileSizeKb: number;
  readonly contentSummary?: string;
  readonly content?: string;
}

export interface DocQueryCommand extends PageCommand {
  readonly kbCode?: string;
  readonly dataSourceCode?: string;
  readonly docStatus?: readonly DocStatus[];
  readonly docType?: readonly DocType[];
  readonly indexFrom?: string;
  readonly indexTo?: string;
  readonly keyword?: string;
  readonly fileSizeFrom?: number;
  readonly fileSizeTo?: number;
}

export interface DocExportCommand extends DocQueryCommand {
  readonly format: Rep02ExportFormat;
}

export interface KbSearchCommand {
  readonly kbCode: string;
  readonly keyword: string;
  readonly docType?: DocType;
  readonly topK?: number;
  /** 请求本体图谱增强检索；图存储不可用时降级普通 RAG */
  readonly graphEnhanced?: boolean;
}

export interface RunExtractionTaskCommand {
  readonly extractionTaskId: string;
}

export interface RunVoidTaskCommand {
  readonly voidTaskId: string;
}

/** Q-06 查询条件：yaml C01~C06 + V9 §5.2.6 增补 C07~C09 */
export interface GraphQueryCommand extends PageCommand {
  readonly kbCode?: string;
  readonly modelCode?: string;
  readonly objectTypeKey?: string;
  readonly canonicalName?: string;
  readonly objectStatus?: readonly ObjectStatus[];
  readonly linkTypeKey?: string;
  readonly linkStatus?: readonly LinkStatus[];
  readonly sourceDocKeyword?: string;
  readonly keyword?: string;
}

export interface GraphExportCommand extends GraphQueryCommand {
  readonly format: Rep06ExportFormat;
}

export interface KnowledgeClientGateway {
  readonly actor: ClientActorView;
  listKnowledgeBases(input?: KbListCommand): PagedView<KnowledgeBaseView>;
  getKnowledgeBase(input: KbRefCommand): KnowledgeBaseView;
  saveKnowledgeBase(input: SaveKnowledgeBaseCommand): KnowledgeBaseView;
  toggleKnowledgeBase(input: ToggleKnowledgeBaseCommand): ToggleKnowledgeBaseView;
  voidKnowledgeBase(input: KbRefCommand): VoidKnowledgeBaseView;
  listDataSources(input?: DataSourceListCommand): PagedView<KnowledgeDataSourceView>;
  saveDataSource(input: SaveDataSourceCommand): KnowledgeDataSourceView;
  toggleDataSource(input: ToggleDataSourceCommand): KnowledgeDataSourceView;
  syncDataSource(input: DataSourceRefCommand): SyncDataSourceView;
  listDocuments(input?: DocumentListCommand): PagedView<KnowledgeDocumentView>;
  getDocumentDetail(input: DocumentRefCommand): DocumentDetailView;
  uploadDocument(input: UploadDocumentCommand): UploadDocumentView;
  triggerParse(input: DocumentRefCommand): TriggerParseView;
  runParseTask(input: RunParseTaskCommand): ParseDocumentView;
  voidKnowledgeDocument(input: DocumentRefCommand): VoidDocumentView;
  runVoidTask(input: RunVoidTaskCommand): VoidDocumentResultView;
  runExtractionTask(input: RunExtractionTaskCommand): ExtractionResultView;
  pushDocument(input: PushDocumentCommand): PushDocumentView;
  queryDocuments(input?: DocQueryCommand): DocQueryView;
  exportDocuments(input: DocExportCommand): DocExportView;
  queryOntologyGraph(input?: GraphQueryCommand): GraphQueryView;
  exportOntologyGraph(input: GraphExportCommand): GraphExportView;
  searchKnowledge(input: KbSearchCommand): KbSearchView;
}
