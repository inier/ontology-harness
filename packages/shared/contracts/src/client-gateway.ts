import type {
  ElementType,
  EnabledStatus,
  ModelStatus,
  ReleaseStatus,
  ValidationConclusion,
  ValidationResult,
} from './enums.js';
import type {
  Rep01ExportFormat,
  Rep01ResultColumn,
  Rep01Row,
  Rep01Summary,
} from './report-rep01.js';
import type { OntologyEvolutionInput, OntologyEvolutionMetadata } from './ontology-evolution.js';

/**
 * Client → Host 网关契约与中立视图 DTO。
 *
 * Client 界面插件只依赖本契约，不依赖 Host 实现包；Host 侧提供 in-process 适配器，
 * 真实 DSH Client→Host 传输由宿主接线（本切片未真机装载验证）。
 * 视图字段与 Host 记录同构，错误一律以 DomainError{code,message,details} 抛出，
 * message 为 yaml violationMessage 中文原文，Client 直接展示不另造文案。
 */

export interface ClientActorView {
  readonly actorId: string;
  readonly roles: readonly string[];
  /** 已授予权限（角色映射 + 显式授权位），供界面按 permissionRef 计算可用性 */
  readonly permissions: readonly string[];
}

export interface OntologyElementView {
  readonly definitionCode: string;
  readonly elementType: ElementType;
  readonly elementKey: string;
  readonly elementName: string;
  readonly parentDefKey?: string;
  readonly relatedDefKey?: string;
  readonly definitionContent: string;
  readonly enabledStatus: EnabledStatus;
  readonly sortOrder?: number;
  /** SUPP-D1-EVO-02 演化标记；未标记时缺省，既有视图字段与顺序不变 */
  readonly evolution?: OntologyEvolutionMetadata;
}

export interface OntologyModelView {
  readonly modelCode: string;
  readonly modelName: string;
  readonly businessDomain: string;
  readonly modelDescription?: string;
  readonly currentStatus: ModelStatus;
  readonly currentVersionNo?: string;
  readonly latestValidationResult: ValidationResult;
  readonly businessOwner?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly elementDefinitions: readonly OntologyElementView[];
}

export interface OntologyReleaseView {
  readonly releaseCode: string;
  readonly modelCode: string;
  /** 所属本体模型名称（S03 grdList 列） */
  readonly modelName: string;
  readonly releaseVersionNo: string;
  readonly releaseTime: string;
  readonly releaseStatus: ReleaseStatus;
  readonly releaseNote?: string;
}

export interface ValidationCheckItemView {
  readonly checkItem: string;
  readonly passed: boolean;
  readonly violations: readonly string[];
}

export interface OntologyValidationView {
  readonly modelCode: string;
  readonly validationCode: string;
  readonly totalCheckItems: number;
  readonly passedCheckItems: number;
  readonly validationConclusion: ValidationConclusion;
  readonly checkItems: readonly ValidationCheckItemView[];
}

export interface PagedView<T> {
  readonly rows: readonly T[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly totalPages: number;
}

export interface AssetQueryView extends PagedView<Rep01Row> {
  readonly reportRef: string;
  readonly behaviorRef: string;
  readonly columns: readonly Rep01ResultColumn[];
  readonly summary: Rep01Summary;
}

export interface AssetExportView {
  readonly format: Rep01ExportFormat;
  readonly fileName: string;
  readonly mimeType: string;
  readonly content: Uint8Array;
  /** 导出行数＝过滤后全量结果集行数（不受分页限制） */
  readonly rowCount: number;
}

export interface PublishModelView {
  readonly model: OntologyModelView;
  readonly release: OntologyReleaseView;
  readonly semanticEntryCount: number;
}

export interface ArchiveModelView {
  readonly model: OntologyModelView;
  readonly archivedReleaseCodes: readonly string[];
  readonly invalidatedEntryCount: number;
}

export interface ReleaseTransitionView {
  readonly releaseCode: string;
  readonly releaseStatus: ReleaseStatus;
  readonly invalidatedEntryCount: number;
}

export interface DeleteDraftView {
  readonly modelCode: string;
  readonly deletedElementCount: number;
  readonly deletedValidationCount: number;
}

export interface ImportYamlView {
  readonly modelCode: string;
  readonly mode: '新建草稿' | '覆盖草稿';
  readonly elementCount: number;
}

export interface ExportYamlView {
  readonly modelCode: string;
  readonly source: '草稿定义' | '发布版本快照';
  readonly releaseCode?: string;
  readonly elementCount: number;
  readonly yamlText: string;
}

/** ── 命令（与 Host DTO 同构，字段名不变） ── */

export interface OntologyElementCommand {
  readonly definitionCode?: string;
  readonly elementType: ElementType;
  readonly elementKey: string;
  readonly elementName: string;
  readonly parentDefKey?: string;
  readonly relatedDefKey?: string;
  readonly definitionContent: string;
  readonly enabledStatus?: EnabledStatus;
  readonly sortOrder?: number;
  /** SUPP-D1-EVO-02 演化标记，随元素定义一并保存并冻结进发布快照 */
  readonly evolution?: OntologyEvolutionInput;
}

export interface CreateModelCommand {
  readonly modelName: string;
  readonly businessDomain: string;
  readonly modelDescription?: string;
  readonly businessOwner?: string;
  readonly elementDefinitions?: readonly OntologyElementCommand[];
}

export interface UpdateModelCommand {
  readonly modelCode: string;
  readonly modelName?: string;
  readonly businessDomain?: string;
  readonly modelDescription?: string;
  readonly businessOwner?: string;
}

export interface SaveElementsCommand {
  readonly modelCode: string;
  readonly elementDefinitions: readonly OntologyElementCommand[];
  readonly mode?: 'merge' | 'replace';
}

export interface ModelRefCommand {
  readonly modelCode: string;
}

export interface PublishModelCommand {
  readonly modelCode: string;
  readonly releaseVersionNo: string;
  readonly releaseNote?: string;
}

export interface ReleaseTransitionCommand {
  readonly releaseCode: string;
  readonly action: '下线' | '归档';
}

export interface ImportYamlCommand {
  readonly modelCode?: string;
  readonly yamlText: string;
}

export interface ExportYamlCommand {
  readonly modelCode: string;
  readonly source: '草稿定义' | '发布版本快照';
  readonly releaseCode?: string;
}

export interface PageCommand {
  readonly page?: number;
  readonly pageSize?: number;
}

export interface ReleaseQueryCommand extends PageCommand {
  readonly modelCode?: string;
}

export interface AssetQueryCommand extends PageCommand {
  readonly modelKeyword?: string;
  readonly businessDomain?: string;
  readonly currentStatus?: readonly ModelStatus[];
  readonly latestValidationResult?: readonly ValidationResult[];
  readonly createdFrom?: string;
  readonly createdTo?: string;
  readonly releasedFrom?: string;
  readonly releasedTo?: string;
}

export interface AssetExportCommand extends AssetQueryCommand {
  readonly format: Rep01ExportFormat;
}

export interface OntologyClientGateway {
  readonly actor: ClientActorView;
  listModels(input?: PageCommand): PagedView<OntologyModelView>;
  getModelDetail(input: ModelRefCommand): OntologyModelView;
  listReleases(input?: ReleaseQueryCommand): PagedView<OntologyReleaseView>;
  createModel(input: CreateModelCommand): OntologyModelView;
  updateModel(input: UpdateModelCommand): OntologyModelView;
  saveElements(input: SaveElementsCommand): OntologyModelView;
  validateModel(input: ModelRefCommand): OntologyValidationView;
  publishModel(input: PublishModelCommand): PublishModelView;
  archiveModel(input: ModelRefCommand): ArchiveModelView;
  transitionRelease(input: ReleaseTransitionCommand): ReleaseTransitionView;
  deleteDraft(input: ModelRefCommand): DeleteDraftView;
  importYaml(input: ImportYamlCommand): ImportYamlView;
  exportYaml(input: ExportYamlCommand): ExportYamlView;
  queryAssetList(input?: AssetQueryCommand): AssetQueryView;
  exportAssetList(input: AssetExportCommand): AssetExportView;
}