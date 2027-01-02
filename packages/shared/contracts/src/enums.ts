/**
 * 枚举值逐字取自 yaml/m1-object-model.yaml，禁止另造别名。
 */

/** AGG-ONTOLOGY-MODEL.currentStatus / AGG-ONTOLOGY-MODEL.lifecycle */
export const MODEL_STATUSES = ['草稿', '已发布', '已归档'] as const;
export type ModelStatus = (typeof MODEL_STATUSES)[number];

/** AGG-ONTOLOGY-MODEL.latestValidationResult */
export const VALIDATION_RESULTS = ['未校验', '通过', '不通过'] as const;
export type ValidationResult = (typeof VALIDATION_RESULTS)[number];

/** OntologyElementDefinition.elementType / AGG-SEMANTIC-ENTRY.elementType（Palantir 本体元素类型，C-04） */
export const ELEMENT_TYPES = ['对象类型', '属性类型', '链接类型', '操作类型', '函数', '接口'] as const;
export type ElementType = (typeof ELEMENT_TYPES)[number];

/** OntologyElementDefinition.enabledStatus */
export const ENABLED_STATUSES = ['启用', '停用'] as const;
export type EnabledStatus = (typeof ENABLED_STATUSES)[number];

/** AGG-ONTOLOGY-VALIDATION.validationConclusion */
export const VALIDATION_CONCLUSIONS = ['通过', '不通过'] as const;
export type ValidationConclusion = (typeof VALIDATION_CONCLUSIONS)[number];

/** AGG-ONTOLOGY-VALIDATION.lifecycle：校验记录一次性只增 */
export const VALIDATION_RECORD_LIFECYCLE = ['已记录'] as const;

/** AGG-ONTOLOGY-RELEASE.releaseStatus / lifecycle */
export const RELEASE_STATUSES = ['可用', '已停用', '已归档'] as const;
export type ReleaseStatus = (typeof RELEASE_STATUSES)[number];

/** AGG-SEMANTIC-ENTRY.entryStatus / lifecycle */
export const ENTRY_STATUSES = ['有效', '失效'] as const;
export type EntryStatus = (typeof ENTRY_STATUSES)[number];

/** 逻辑删除标记：flag=0 有效，flag=1 已逻辑删除 */
export const FLAG_ACTIVE = 0;
export const FLAG_DELETED = 1;

/** 链接类型 relatedDefKey 的源/目标对象类型分隔约定（INV-16 需要两端标识） */
export const LINK_ENDPOINT_SEPARATOR = '->';

/** 非链接类型 relatedDefKey 的多引用分隔约定 */
export const RELATED_KEY_SEPARATOR = ',';

/* ===== D2 知识库域（AGG-KNOWLEDGE-BASE），逐字取自 yaml/m1-object-model.yaml ===== */

/** KnowledgeBase.kbStatus / lifecycle */
export const KB_STATUSES = ['草稿', '已启用', '已停用', '已作废'] as const;
export type KbStatus = (typeof KB_STATUSES)[number];

/** KnowledgeDocument.docStatus（对齐 jonex pending/parsing/ready/failed/deleting/deleted） */
export const DOC_STATUSES = ['待解析', '解析中', '已索引', '解析失败', '作废中', '已作废'] as const;
export type DocStatus = (typeof DOC_STATUSES)[number];

/** KnowledgeDataSource.accessType */
export const ACCESS_TYPES = ['文件上传', 'API 拉取', '对象存储', 'API 推送'] as const;
export type AccessType = (typeof ACCESS_TYPES)[number];

/** KnowledgeDocument.docType：DictionaryRef DICT-DOC-TYPE / DOC_TYPE */
export const DOC_TYPES = [
  'PDF',
  'WORD',
  'MARKDOWN',
  'TXT',
  'HTML',
  'URL',
  'EXCEL',
  'IMAGE',
  'AUDIO',
  'VIDEO',
] as const;
export type DocType = (typeof DOC_TYPES)[number];

/** KnowledgeBase.ontologyEnabled / KnowledgeDataSource.enabledStatus 复用 ENABLED_STATUSES */
export const ONTOLOGY_ENABLED_DEFAULT: EnabledStatus = '停用';
export const DATA_SOURCE_ENABLED_DEFAULT: EnabledStatus = '启用';

/**
 * 异步解析任务状态：yaml 未建模，按需求 §2.2.7 B-07「解析任务异步持久化与终态回写」增补，
 * 与 jonex 任务生命周期（待执行/执行中/成功/失败）对齐；溯源见 REP02_SUPPLEMENT 同类约定。
 */
export const PARSE_TASK_STATUSES = ['待执行', '执行中', '成功', '失败'] as const;
export type ParseTaskStatus = (typeof PARSE_TASK_STATUSES)[number];
export const PARSE_TASK_STATUS_SOURCE_REF = '需求规格说明书-V9 §2.2.7 B-07';

/* ===== D2 本体 ABox（AGG-ONTOLOGY-OBJECT-INSTANCE / AGG-ONTOLOGY-LINK-INSTANCE），逐字取自 yaml/m1-object-model.yaml ===== */

/** OntologyObjectInstance.objectStatus / lifecycle */
export const OBJECT_STATUSES = ['有效', '失效'] as const;
export type ObjectStatus = (typeof OBJECT_STATUSES)[number];

/** OntologyLinkInstance.linkStatus / lifecycle */
export const LINK_STATUSES = ['有效', '失效'] as const;
export type LinkStatus = (typeof LINK_STATUSES)[number];

export const OBJECT_STATUS_DEFAULT: ObjectStatus = '有效';
export const LINK_STATUS_DEFAULT: LinkStatus = '有效';

/** 本体抽取任务（B-09/B-10）与作废清理任务（B-12）复用解析任务状态机，yaml 未建模 */
export const EXTRACTION_TASK_STATUS_SOURCE_REF = '需求规格说明书-V9 §2.2.7 B-09/B-10';
export const VOID_TASK_STATUS_SOURCE_REF = '需求规格说明书-V9 §2.2.7 B-12';

/** 抽取/作废任务台账与解析任务同口径（待执行/执行中/成功/失败） */
export const KNOWLEDGE_TASK_STATUSES = PARSE_TASK_STATUSES;
export type KnowledgeTaskStatus = ParseTaskStatus;

/* ===== D3 技能管理域（AGG-SKILL / AGG-SKILL-SOURCE），逐字取自 yaml/m1-object-model.yaml ===== */

/** Skill.skillStatus / lifecycle */
export const SKILL_STATUSES = ['已登记', '已启用', '已停用', '已下架'] as const;
export type SkillStatus = (typeof SKILL_STATUSES)[number];

/** Skill.invocationPolicy */
export const INVOCATION_POLICIES = [
  '模型与用户均可调用',
  '仅模型调用',
  '仅用户调用',
  '均不可调用',
] as const;
export type InvocationPolicy = (typeof INVOCATION_POLICIES)[number];

/** SkillSource.sourceType */
export const SKILL_SOURCE_TYPES = ['项目目录', '用户目录', '自定义目录', '内置', '远程仓库'] as const;
export type SkillSourceType = (typeof SKILL_SOURCE_TYPES)[number];

/** SkillSource.sourceStatus / lifecycle 复用 ENABLED_STATUSES（启用/停用） */
export const SKILL_STATUS_DEFAULT: SkillStatus = '已登记';
export const SKILL_SOURCE_STATUS_DEFAULT: EnabledStatus = '启用';
export const SKILL_VERSION_CURRENT_DEFAULT = false;

/* ===== D5 插件扩展域（AGG-PLUGIN-PACKAGE / AGG-PLUGIN-BUNDLE / AGG-PLUGIN-ACTIVATION），逐字取自 yaml/m1-object-model.yaml ===== */

/** AGG-PLUGIN-PACKAGE.compatStatus */
export const PLUGIN_COMPAT_STATUSES = ['兼容', '不兼容', '未知'] as const;
export type PluginCompatStatus = (typeof PLUGIN_COMPAT_STATUSES)[number];

/** AGG-PLUGIN-BUNDLE.installStatus / lifecycle */
export const PLUGIN_INSTALL_STATUSES = ['已安装', '未安装', '安装失败'] as const;
export type PluginInstallStatus = (typeof PLUGIN_INSTALL_STATUSES)[number];

/** AGG-PLUGIN-BUNDLE.enableStatus */
export const PLUGIN_BUNDLE_ENABLE_STATUSES = ['已启用', '未启用'] as const;
export type PluginBundleEnableStatus = (typeof PLUGIN_BUNDLE_ENABLE_STATUSES)[number];

/** AGG-PLUGIN-ACTIVATION.enabledStatus / lifecycle */
export const PLUGIN_ENABLED_STATUSES = ['启用', '禁用', '未配置'] as const;
export type PluginEnabledStatus = (typeof PLUGIN_ENABLED_STATUSES)[number];

/** AGG-PLUGIN-ACTIVATION.configSource */
export const PLUGIN_CONFIG_SOURCES = ['默认组合包', '用户覆盖'] as const;
export type PluginConfigSource = (typeof PLUGIN_CONFIG_SOURCES)[number];

/** AGG-PLUGIN-PACKAGE.lifecycle（投影） */
export const PLUGIN_PACKAGE_LIFECYCLE = ['投影'] as const;

export const PLUGIN_COMPAT_STATUS_DEFAULT: PluginCompatStatus = '未知';
export const PLUGIN_INSTALL_STATUS_DEFAULT: PluginInstallStatus = '未安装';
export const PLUGIN_BUNDLE_ENABLE_STATUS_DEFAULT: PluginBundleEnableStatus = '未启用';
export const PLUGIN_ENABLED_STATUS_DEFAULT: PluginEnabledStatus = '未配置';
export const PLUGIN_CONFIG_SOURCE_DEFAULT: PluginConfigSource = '默认组合包';
