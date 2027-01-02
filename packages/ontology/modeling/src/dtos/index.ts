import type {
  ElementType,
  EnabledStatus,
  ModelStatus,
  OntologyEvolutionInput,
  Rep01ExportFormat,
  ValidationResult,
} from '@ontology-harness/contracts';

/** 操作主体：角色来自 yaml/m5，permissions 为可扩展显式授权位 */
export interface ActorContext {
  actorId: string;
  roles: readonly string[];
  permissions?: readonly string[];
  /** 便于测试固定时间；缺省取当前时间 */
  now?: string;
}

export interface ElementInput {
  /** 缺省表示新增；提供则表示按定义编码维护既有条目 */
  definitionCode?: string;
  elementType: ElementType;
  elementKey: string;
  elementName: string;
  parentDefKey?: string;
  relatedDefKey?: string;
  definitionContent: string;
  enabledStatus?: EnabledStatus;
  sortOrder?: number;
  /** SUPP-D1-EVO-02 演化标记，随元素定义保存并冻结进发布快照 */
  evolution?: OntologyEvolutionInput;
}

/** FUNC-01 新建本体模型 */
export interface CreateModelInput {
  modelName: string;
  businessDomain: string;
  modelDescription?: string;
  businessOwner?: string;
  elementDefinitions?: readonly ElementInput[];
}

/** FUNC-01 维护本体模型属性（不改变状态） */
export interface UpdateModelInput {
  modelCode: string;
  modelName?: string;
  businessDomain?: string;
  modelDescription?: string;
  businessOwner?: string;
}

/** FUNC-01 维护本体元素定义 */
export interface SaveElementsInput {
  modelCode: string;
  elementDefinitions: readonly ElementInput[];
  /** merge=按 definitionCode/elementType+elementKey 增量维护；replace=整体覆盖 */
  mode?: 'merge' | 'replace';
}

/** FUNC-02 校验 */
export interface ValidateModelInput {
  modelCode: string;
}

/** FUNC-03 发布 */
export interface PublishModelInput {
  modelCode: string;
  releaseVersionNo: string;
  releaseNote?: string;
}

/** FUNC-04 归档模型 */
export interface ArchiveModelInput {
  modelCode: string;
}

/** FUNC-27 下线/归档发布版本 */
export interface ReleaseTransitionInput {
  releaseCode: string;
  action: '下线' | '归档';
}

/** FUNC-28 删除草稿模型 */
export interface DeleteDraftInput {
  modelCode: string;
}

/** FUNC-05 导入：给出 modelCode 则覆盖该草稿，缺省则按 YAML 头新建草稿 */
export interface ImportYamlInput {
  modelCode?: string;
  yamlText: string;
}

/** FUNC-05 导出：草稿定义或发布版本快照 */
export interface ExportYamlInput {
  modelCode: string;
  source: '草稿定义' | '发布版本快照';
  releaseCode?: string;
}

/** Q-01 / REP-01 查询参数（yaml C01~C06 + 需求 §5.2.1 增补 C07/C08 + 分页） */
export interface AssetQueryInput {
  modelKeyword?: string;
  businessDomain?: string;
  currentStatus?: readonly ModelStatus[];
  latestValidationResult?: readonly ValidationResult[];
  createdFrom?: string;
  createdTo?: string;
  /** C07 最近发布时间从（OPEN-02，需求 §5.2.1；模型下发布版本 releaseTime 最大值） */
  releasedFrom?: string;
  /** C08 最近发布时间到（OPEN-02，需求 §5.2.1） */
  releasedTo?: string;
  page?: number;
  pageSize?: number;
}

/** Q-01 资产清单导出（OPEN-04，需求 §5.2.1 XLSX/CSV）；导出过滤后全量结果集 */
export interface AssetExportInput extends AssetQueryInput {
  format: Rep01ExportFormat;
}

/** UI 支撑读接口：分页参数（MU S01/S03 grdList 分页） */
export interface PageInput {
  page?: number;
  pageSize?: number;
}

/** UI 支撑读接口：模型详情（MU S02 主表 + grdElements 从表） */
export interface ModelDetailInput {
  modelCode: string;
}

/** UI 支撑读接口：发布版本列表（MU S03 grdList），可按所属模型过滤 */
export interface ListReleasesInput extends PageInput {
  modelCode?: string;
}

/** SUPP-D1-EVO-02 维护单个元素的演化标记（FUNC-01 增补入口） */
export interface SaveEvolutionInput {
  modelCode: string;
  elementType: ElementType;
  elementKey: string;
  /** 省略表示保留既有标记；空对象表示清除该元素的全部演化标记 */
  evolution?: OntologyEvolutionInput;
}

/** SUPP-D1-EVO-01/04 按发布版本查询或导出运行时制品 */
export interface RuntimeArtifactInput {
  modelCode: string;
  /** 省略时取该模型最新「可用」发布版本 */
  releaseCode?: string;
}

/** SUPP-D1-EVO-03 两个发布版本的差异比对 */
export interface ReleaseDiffInput {
  modelCode: string;
  fromReleaseCode: string;
  toReleaseCode: string;
}

/** SUPP-D1-EVO-03 变更影响分析（入参与差异比对一致） */
export type ImpactAnalyzeInput = ReleaseDiffInput;