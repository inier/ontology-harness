/**
 * 本体治理观测（Slice 9 后续增强）契约：六项可重算指标、保鲜/纠错/导出 DTO 与跨域端口。
 * 所有指标均给出 formula 与 dataPath，禁止用随机数或假数据填充；
 * D4/D5 未落地项经端口降级为诚实 0 并显式标注 implementedInSlice=false。
 */
import type { CorrectionMemoryStatus, CorrectionMemoryType, CorrectionMemoryView } from './correction-memory.js';
import type { ClientActorView, PageCommand, PagedView } from './client-gateway.js';
import type {
  FreshnessDisplayStatus,
  FreshnessRefreshScope,
  FreshnessStatus,
  FreshnessTriggerType,
  KnowledgeFreshness,
} from './knowledge-freshness.js';
import type { ParseTaskStatus } from './enums.js';

export const GOVERNANCE_SOURCE_REF = '工单 10012 Slice 9 后续增强';

/** 指标口径公式与数据路径说明（README 与 Dashboard 视图共用） */
export const GOVERNANCE_METRIC_DEFINITIONS = {
  ontologyScale: {
    label: '本体规模与版本数',
    formula: 'modelCount=COUNT(有效模型); elementCount=SUM(有效元素定义); availableReleaseCount=COUNT(releaseStatus=可用)',
    dataPath: 'D1 GovernanceOntologyReadPort（ontology-modeling store: models/releases/validations）',
  },
  confidenceDistribution: {
    label: '抽取置信度分布',
    formula: 'buckets=[0,0.6)/[0.6,0.8)/[0.8,1)/=1；未标注单列；桶内计数来自 AboxProvenance.confidence',
    dataPath: 'D2 KnowledgeFreshnessReadPort（knowledge-base store: objectInstances/linkInstances）',
  },
  freshness: {
    label: '知识保鲜与失鲜比例',
    formula: 'staleRatio=(待刷新+已过期)/有效已标注资产总数；未标注单列且不进分母，保留 4 位小数',
    dataPath: 'D2 KnowledgeFreshnessReadPort（knowledge-base store: documents/chunks/objects/links.freshness）',
  },
  interception: {
    label: '拒答与越权拦截次数',
    formula: 'unauthorizedCount=治理权限守卫实际拒绝次数；refusalCount=D4 拒答事件次数（D4 缺失时 0 并标注降级）',
    dataPath: '治理 API 守卫计数 + D4 RefusalPolicyReadPort（缺省不可用适配器）',
  },
  pendingGaps: {
    label: '待处理缺口',
    formula: 'totalPendingCount=待复核纠错记忆数+失鲜资产数(待刷新+已过期)+D1 最近校验不通过数',
    dataPath: '治理 store 纠错记忆 + D2 保鲜快照 + D1 GovernanceOntologyReadPort.validationFailureCount',
  },
  versionDrift: {
    label: '版本漂移与受影响应用',
    formula: 'driftRatio=漂移资产数/已标注本体基线资产数；affectedAppCount=D4 应用绑定命中数（D4 缺失时 0 并标注降级）',
    dataPath: 'D2 KnowledgeFreshnessReadPort 漂移计数 + D4 GovernanceAppBindingReadPort（缺省不可用适配器）',
  },
} as const;

export const CONFIDENCE_BUCKETS = ['[0,0.6)', '[0.6,0.8)', '[0.8,1)', '=1', '未标注'] as const;
export type ConfidenceBucket = (typeof CONFIDENCE_BUCKETS)[number];

export interface ConfidenceBucketCount {
  readonly bucket: ConfidenceBucket;
  readonly count: number;
  readonly ratio: number;
}

export interface OntologyScaleMetric {
  readonly metricId: 'ontology-scale';
  readonly label: string;
  readonly value: number;
  readonly modelCount: number;
  readonly publishedModelCount: number;
  readonly archivedModelCount: number;
  readonly elementCount: number;
  readonly availableReleaseCount: number;
  readonly formula: string;
  readonly dataPath: string;
  readonly implementedInSlice: boolean;
  readonly degradationReason?: string;
}

export interface ConfidenceDistributionMetric {
  readonly metricId: 'confidence-distribution';
  readonly label: string;
  readonly value: number;
  readonly buckets: readonly ConfidenceBucketCount[];
  readonly totalLabeled: number;
  readonly unlabeledCount: number;
  readonly formula: string;
  readonly dataPath: string;
  readonly implementedInSlice: boolean;
  readonly degradationReason?: string;
}

export interface FreshnessMetric {
  readonly metricId: 'freshness';
  readonly label: string;
  readonly value: number;
  readonly totalAssets: number;
  readonly labeledAssets: number;
  readonly freshCount: number;
  readonly pendingCount: number;
  readonly expiredCount: number;
  readonly unlabeledCount: number;
  readonly staleRatio: number;
  readonly pendingRefreshTaskCount: number;
  readonly formula: string;
  readonly dataPath: string;
  readonly implementedInSlice: boolean;
  readonly degradationReason?: string;
}

export interface InterceptionMetric {
  readonly metricId: 'interception';
  readonly label: string;
  readonly value: number;
  readonly refusalCount: number;
  readonly unauthorizedCount: number;
  readonly refusalImplemented: boolean;
  readonly unauthorizedImplemented: boolean;
  readonly formula: string;
  readonly dataPath: string;
  readonly implementedInSlice: boolean;
  readonly degradationReason?: string;
}

export interface PendingGapMetric {
  readonly metricId: 'pending-gaps';
  readonly label: string;
  readonly value: number;
  readonly pendingCorrectionMemoryCount: number;
  readonly staleAssetCount: number;
  readonly validationFailureCount: number;
  readonly formula: string;
  readonly dataPath: string;
  readonly implementedInSlice: boolean;
  readonly degradationReason?: string;
}

export interface VersionDriftMetric {
  readonly metricId: 'version-drift';
  readonly label: string;
  readonly value: number;
  readonly driftedAssetCount: number;
  readonly basisAssetCount: number;
  readonly driftRatio: number;
  readonly affectedAppCount: number;
  readonly appBindingImplemented: boolean;
  readonly formula: string;
  readonly dataPath: string;
  readonly implementedInSlice: boolean;
  readonly degradationReason?: string;
}

export interface GovernanceDashboardMetrics {
  readonly ontologyScale: OntologyScaleMetric;
  readonly confidenceDistribution: ConfidenceDistributionMetric;
  readonly freshness: FreshnessMetric;
  readonly interception: InterceptionMetric;
  readonly pendingGaps: PendingGapMetric;
  readonly versionDrift: VersionDriftMetric;
}

export interface GovernanceDashboardView {
  readonly generatedAt: string;
  readonly metrics: GovernanceDashboardMetrics;
  readonly notes: readonly string[];
  readonly sourceRef: string;
}

export interface GovernanceDashboardCommand {
  readonly now?: string;
}

/** 单资产保鲜视图（文档 / 分块 / 对象实例 / 链接实例） */
export interface FreshnessAssetView {
  readonly assetType: FreshnessAssetType;
  readonly assetId: string;
  readonly assetName: string;
  readonly kbCode: string;
  readonly docCode?: string;
  readonly status: FreshnessDisplayStatus;
  readonly lastVerifiedAt?: string;
  readonly effectiveVerifiedAt?: string;
  readonly verifiedAtCaliber: string;
  readonly freshnessTtlDays: number;
  readonly staleReason?: string;
  readonly refreshTaskId?: string;
  readonly ontologyReleaseId?: string;
  readonly schemaDigest?: string;
  readonly missingData: boolean;
}

export const FRESHNESS_ASSET_TYPES = ['文档', '分块', '对象实例', '链接实例'] as const;
export type FreshnessAssetType = (typeof FRESHNESS_ASSET_TYPES)[number];

export interface FreshnessListCommand extends PageCommand {
  readonly assetType?: FreshnessAssetType;
  readonly status?: FreshnessDisplayStatus;
  readonly keyword?: string;
  readonly kbCode?: string;
}

export interface FreshnessScanResult {
  readonly scannedAt: string;
  readonly scannedCount: number;
  readonly freshCount: number;
  readonly pendingCount: number;
  readonly expiredCount: number;
  readonly unlabeledCount: number;
  readonly updatedAssetIds: readonly string[];
}

export interface FreshnessRefreshCommand {
  readonly assetType?: FreshnessAssetType;
  readonly assetId?: string;
  readonly docCode?: string;
  readonly triggerType?: FreshnessTriggerType;
  readonly reason?: string;
  readonly now?: string;
}

export interface RefreshTaskView {
  readonly refreshTaskId: string;
  readonly docCode: string;
  readonly kbCode: string;
  readonly triggerType: FreshnessTriggerType;
  readonly refreshScope: FreshnessRefreshScope;
  readonly taskStatus: ParseTaskStatus;
  readonly attemptCount: number;
  readonly failureReason?: string;
  readonly skipReason?: string;
  readonly startedAt?: string;
  readonly finishedAt?: string;
  readonly assetIds: readonly string[];
}

export interface FreshnessRefreshView {
  readonly task: RefreshTaskView;
  readonly affectedAssetCount: number;
  readonly assetIds: readonly string[];
  readonly status: FreshnessStatus;
}

export interface FreshnessVerifyCommand {
  readonly assetType?: FreshnessAssetType;
  readonly assetId?: string;
  readonly docCode?: string;
  readonly now?: string;
}

export interface FreshnessVerifyView {
  readonly verifiedAt: string;
  readonly verifiedCount: number;
  readonly assetIds: readonly string[];
  readonly assets: readonly FreshnessAssetView[];
}

export interface FreshnessRunTaskCommand {
  readonly refreshTaskId?: string;
  readonly now?: string;
}

export interface FreshnessRunTaskView {
  readonly tasks: readonly RefreshTaskView[];
  readonly refreshedCount: number;
  readonly failedCount: number;
  readonly skippedCount: number;
}

/* ===== 跨域只读/能力端口（C-03：均定义于共享契约，治理包不 import 其它域内部实现） ===== */

export interface GovernanceModelBasis {
  readonly modelCode: string;
  readonly modelName: string;
  readonly currentStatus: string;
  readonly currentVersionNo?: string;
  readonly elementCount: number;
  readonly availableReleaseCount: number;
  readonly currentReleaseCode?: string;
  readonly currentSchemaDigest?: string;
}

export interface GovernanceOntologySnapshot {
  readonly modelCount: number;
  readonly publishedModelCount: number;
  readonly archivedModelCount: number;
  readonly elementCount: number;
  readonly availableReleaseCount: number;
  readonly validationFailureCount: number;
  readonly models: readonly GovernanceModelBasis[];
}

/** D1 本体模型/发布/校验只读端口 */
export interface GovernanceOntologyReadPort {
  snapshot(): GovernanceOntologySnapshot;
}

export interface GovernanceAppBinding {
  readonly appCode: string;
  readonly modelCode?: string;
  readonly ontologyReleaseId?: string;
}

/** D4 应用能力绑定只读端口：D4 未落地时 available()=false，受影响应用诚实记 0 */
export interface GovernanceAppBindingReadPort {
  available(): boolean;
  listBindings(): readonly GovernanceAppBinding[];
  unavailableReason(): string;
}

export interface GovernanceRefusalReadPort {
  /** D4/D5 拒答策略是否已落地；未落地时拒绝将拒绝次数降级为 0 并标注 */
  available(): boolean;
  refusalCount(): number;
  unavailableReason(): string;
}

/** D2 知识保鲜只读端口（知识库包实现）：治理域只通过本端口消费保鲜/置信度/漂移数据 */
export interface KnowledgeFreshnessSnapshot {
  readonly totalAssets: number;
  readonly labeledAssets: number;
  readonly freshCount: number;
  readonly pendingCount: number;
  readonly expiredCount: number;
  readonly unlabeledCount: number;
  readonly staleRatio: number;
  readonly pendingRefreshTaskCount: number;
  readonly staleAssetCount: number;
  readonly objectTotal: number;
  readonly objectDrifted: number;
  readonly linkTotal: number;
  readonly linkDrifted: number;
  readonly basisAssetCount: number;
  readonly driftedAssetCount: number;
  readonly driftRatio: number;
  readonly confidenceBuckets: Readonly<Record<ConfidenceBucket, number>>;
  readonly confidenceTotalLabeled: number;
  readonly confidenceUnlabeled: number;
}

export interface KnowledgeFreshnessSnapshotCommand {
  /** 各模型当前可用发布基线：用于判定 ABox 溯源漂移 */
  readonly currentBasisByModel?: Readonly<Record<string, { readonly releaseCode?: string; readonly schemaDigest?: string }>>;
  /** 判定时间（测试可注入，缺省取当前时间） */
  readonly now?: string;
}

export interface KnowledgeFreshnessReadPort {
  snapshot(input?: KnowledgeFreshnessSnapshotCommand): KnowledgeFreshnessSnapshot;
  listAssets(input: FreshnessListCommand): PagedView<FreshnessAssetView>;
  scan(input: { readonly now?: string }): FreshnessScanResult;
  refresh(input: FreshnessRefreshCommand): FreshnessRefreshView;
  runRefreshTasks(input: FreshnessRunTaskCommand): FreshnessRunTaskView;
}

/** 治理观测 Client 网关：Host 实现 + Remote 暴露 + 浏览器适配共用同一形状 */
export interface GovernanceClientGateway {
  readonly actor: ClientActorView;
  getGovernanceDashboard(input: GovernanceDashboardCommand): GovernanceDashboardView;
  listFreshnessAssets(input: FreshnessListCommand): PagedView<FreshnessAssetView>;
  scanFreshness(input: GovernanceDashboardCommand): FreshnessScanResult;
  refreshFreshness(input: FreshnessRefreshCommand): FreshnessRefreshView;
  runRefreshTasks(input: FreshnessRunTaskCommand): FreshnessRunTaskView;
  listCorrectionMemories(input: CorrectionMemoryQueryCommand): PagedView<CorrectionMemoryView>;
  saveCorrectionMemory(input: SaveCorrectionMemoryCommand): CorrectionMemoryView;
  voidCorrectionMemory(input: VoidCorrectionMemoryCommand): CorrectionMemoryView;
  reuseCorrectionMemory(input: ReuseCorrectionCommand): CorrectionMemoryReuseDecisionView;
  exportGovernanceReport(input: GovernanceReportExportCommand): GovernanceReportExportView;
}

export interface SaveCorrectionMemoryCommand {
  readonly memoryId?: string;
  readonly question: string;
  readonly wrongAnswer: string;
  readonly correction: string;
  readonly memoryType: CorrectionMemoryType;
  readonly memoryStatus?: CorrectionMemoryStatus;
  readonly ontologyReleaseId?: string;
  readonly schemaDigest?: string;
  readonly sourceDocCode?: string;
  readonly sourceChunkCode?: string;
}

export interface CorrectionMemoryQueryCommand extends PageCommand {
  readonly memoryType?: CorrectionMemoryType;
  readonly memoryStatus?: CorrectionMemoryStatus;
  readonly keyword?: string;
}

export interface VoidCorrectionMemoryCommand {
  readonly memoryId: string;
  readonly now?: string;
}

export interface ReuseCorrectionCommand {
  readonly question: string;
  readonly limit?: number;
}

export type CorrectionMemoryReuseDecisionView = import('./correction-memory.js').CorrectionMemoryReuseDecision;

export const GOVERNANCE_REPORT_IDS = ['REP-SUPP-S9-01', 'REP-SUPP-S9-02', 'REP-SUPP-S9-03'] as const;
export type GovernanceReportId = (typeof GOVERNANCE_REPORT_IDS)[number];
export type GovernanceExportFormat = 'CSV' | 'XLSX';

export interface GovernanceReportExportCommand {
  readonly reportId: GovernanceReportId;
  readonly format: GovernanceExportFormat;
  readonly now?: string;
}

export interface GovernanceReportExportView {
  readonly reportId: GovernanceReportId;
  readonly reportName: string;
  readonly format: GovernanceExportFormat;
  readonly fileName: string;
  readonly mimeType: string;
  readonly rowCount: number;
  readonly contentBase64: string;
  readonly byteLength: number;
  readonly sourceRef: string;
  readonly generatedAt: string;
}

export type FreshnessAssetFreshness = KnowledgeFreshness;
