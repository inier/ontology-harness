import {
  ACCESS_TYPES,
  DOC_STATUSES,
  DOC_TYPES,
  DomainError,
  FRESHNESS_ASSET_TYPES,
  FRESHNESS_STATUSES,
  FRESHNESS_TRIGGER_TYPES,
  FRESHNESS_UNLABELED,
  ENABLED_STATUSES,
  ERROR_CODES,
  LINK_STATUSES,
  OBJECT_STATUSES,
  REP02_EXPORT_FORMATS,
  REP06_EXPORT_FORMATS,
  type AccessType,
  type DocStatus,
  type DocType,
  type EnabledStatus,
  type FreshnessAssetType,
  type FreshnessDisplayStatus,
  type FreshnessTriggerType,
  type LinkStatus,
  type ObjectStatus,
  type Rep02ExportFormat,
  type Rep06ExportFormat,
  type ToolDefinitionLike,
} from '@ontology-harness/contracts';
import type { ActorContext, GraphQueryInput } from '../dtos/index.js';
import type { KnowledgeApi } from './knowledge-api.js';
import { adaptKnowledgeTool, type KnowledgeToolSpec } from './tool-adapter.js';

function argError(message: string, attribute: string): DomainError {
  return new DomainError(ERROR_CODES.REQUIRED_FIELD_MISSING, message, { attribute });
}

function requireString(input: Record<string, unknown>, key: string): string {
  const value = input[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw argError(`工具参数「${key}」必须是非空字符串`, key);
  }
  return value;
}

function optionalString(input: Record<string, unknown>, key: string): string | undefined {
  const value = input[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') {
    throw argError(`工具参数「${key}」必须是字符串`, key);
  }
  return value;
}

function requireNumber(input: Record<string, unknown>, key: string): number {
  const value = input[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw argError(`工具参数「${key}」必须是数字`, key);
  }
  return value;
}

function optionalNumber(input: Record<string, unknown>, key: string): number | undefined {
  const value = input[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw argError(`工具参数「${key}」必须是数字`, key);
  }
  return value;
}

function optionalBoolean(input: Record<string, unknown>, key: string): boolean | undefined {
  const value = input[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'boolean') {
    throw argError(`工具参数「${key}」必须是布尔值`, key);
  }
  return value;
}

function requireEnum<T extends string>(input: Record<string, unknown>, key: string, allowed: readonly T[]): T {
  const value = requireString(input, key);
  if (!allowed.includes(value as T)) {
    throw argError(`工具参数「${key}」取值不在模型枚举范围内`, key);
  }
  return value as T;
}

function optionalEnum<T extends string>(
  input: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
): T | undefined {
  const value = optionalString(input, key);
  if (value === undefined) return undefined;
  if (!allowed.includes(value as T)) {
    throw argError(`工具参数「${key}」取值不在模型枚举范围内`, key);
  }
  return value as T;
}

function optionalEnumArray<T extends string>(
  input: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
): T[] | undefined {
  const value = input[key];
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) {
    throw argError(`工具参数「${key}」必须是数组`, key);
  }
  return value.map((item) => {
    if (typeof item !== 'string' || !allowed.includes(item as T)) {
      throw argError(`工具参数「${key}」取值不在模型枚举范围内`, key);
    }
    return item as T;
  });
}

const STRING_SCHEMA = { type: 'string' } as const;
const NUMBER_SCHEMA = { type: 'number' } as const;
const EXPORT_FORMATS = REP02_EXPORT_FORMATS.map((item) => item.format);
const GRAPH_EXPORT_FORMATS = REP06_EXPORT_FORMATS.map((item) => item.format);
const FRESHNESS_DISPLAY_STATUSES: readonly FreshnessDisplayStatus[] = [
  ...FRESHNESS_STATUSES,
  FRESHNESS_UNLABELED,
];

/** Q-06 查询条件（yaml C01~C06 + V9 §5.2.6 增补 C07~C09），查询与导出共用 */
const GRAPH_QUERY_PROPERTIES = {
  kbCode: STRING_SCHEMA,
  modelCode: STRING_SCHEMA,
  objectTypeKey: STRING_SCHEMA,
  canonicalName: STRING_SCHEMA,
  objectStatus: { type: 'array', items: { type: 'string', enum: [...OBJECT_STATUSES] } },
  linkTypeKey: STRING_SCHEMA,
  linkStatus: { type: 'array', items: { type: 'string', enum: [...LINK_STATUSES] } },
  sourceDocKeyword: STRING_SCHEMA,
  keyword: STRING_SCHEMA,
  page: NUMBER_SCHEMA,
  pageSize: NUMBER_SCHEMA,
} as const;

function graphQueryOf(input: Record<string, unknown>): GraphQueryInput {
  return {
    kbCode: optionalString(input, 'kbCode'),
    modelCode: optionalString(input, 'modelCode'),
    objectTypeKey: optionalString(input, 'objectTypeKey'),
    canonicalName: optionalString(input, 'canonicalName'),
    objectStatus: optionalEnumArray<ObjectStatus>(input, 'objectStatus', OBJECT_STATUSES),
    linkTypeKey: optionalString(input, 'linkTypeKey'),
    linkStatus: optionalEnumArray<LinkStatus>(input, 'linkStatus', LINK_STATUSES),
    sourceDocKeyword: optionalString(input, 'sourceDocKeyword'),
    keyword: optionalString(input, 'keyword'),
    page: optionalNumber(input, 'page'),
    pageSize: optionalNumber(input, 'pageSize'),
  };
}

/** 面向模型的 kb_* 工具：behaviorRef 与 yaml/m2 一一对应，权限由 KnowledgeApi 守卫 */
export function createKnowledgeTools(api: KnowledgeApi, actor: ActorContext): ToolDefinitionLike[] {
  const specs: KnowledgeToolSpec[] = [
    {
      name: 'kb_save',
      description: '新建或维护知识库（FUNC-06）；给出 kbCode 表示维护既有知识库',
      behaviorRef: 'FUNC-06',
      parameters: {
        type: 'object',
        properties: {
          kbCode: STRING_SCHEMA,
          kbName: STRING_SCHEMA,
          kbDescription: STRING_SCHEMA,
          ontologyModelCode: STRING_SCHEMA,
          ontologyEnabled: { type: 'string', enum: [...ENABLED_STATUSES] },
        },
        required: ['kbName'],
      },
      handler: (input) =>
        api.saveKnowledgeBase(actor, {
          kbCode: optionalString(input, 'kbCode'),
          kbName: requireString(input, 'kbName'),
          kbDescription: optionalString(input, 'kbDescription'),
          ontologyModelCode: optionalString(input, 'ontologyModelCode'),
          ontologyEnabled: optionalEnum<EnabledStatus>(input, 'ontologyEnabled', ENABLED_STATUSES),
        }),
    },
    {
      name: 'kb_toggle',
      description: '启用/停用知识库（FUNC-09）；停用同步触发 B-06 失效应用能力绑定',
      behaviorRef: 'FUNC-09',
      parameters: {
        type: 'object',
        properties: { kbCode: STRING_SCHEMA, action: { type: 'string', enum: ['启用', '停用'] } },
        required: ['kbCode', 'action'],
      },
      handler: (input) =>
        api.toggleKnowledgeBase(actor, {
          kbCode: requireString(input, 'kbCode'),
          action: requireEnum(input, 'action', ['启用', '停用'] as const),
        }),
    },
    {
      name: 'kb_void',
      description: '作废知识库（FUNC-10）；R-01 校验绑定后级联作废文档并同步失效本体实例（B-11）',
      behaviorRef: 'FUNC-10',
      parameters: {
        type: 'object',
        properties: { kbCode: STRING_SCHEMA },
        required: ['kbCode'],
      },
      handler: (input) => api.voidKnowledgeBase(actor, { kbCode: requireString(input, 'kbCode') }),
    },
    {
      name: 'kb_data_source_save',
      description: '登记/维护知识数据源（FUNC-33），支持文件上传/API 拉取/对象存储/API 推送四类接入',
      behaviorRef: 'FUNC-33',
      parameters: {
        type: 'object',
        properties: {
          dataSourceCode: STRING_SCHEMA,
          kbCode: STRING_SCHEMA,
          dataSourceName: STRING_SCHEMA,
          accessType: { type: 'string', enum: [...ACCESS_TYPES] },
          accessConfig: STRING_SCHEMA,
          enabledStatus: { type: 'string', enum: [...ENABLED_STATUSES] },
          remark: STRING_SCHEMA,
        },
        required: ['kbCode', 'dataSourceName', 'accessType'],
      },
      handler: (input) =>
        api.saveDataSource(actor, {
          dataSourceCode: optionalString(input, 'dataSourceCode'),
          kbCode: requireString(input, 'kbCode'),
          dataSourceName: requireString(input, 'dataSourceName'),
          accessType: requireEnum<AccessType>(input, 'accessType', ACCESS_TYPES),
          accessConfig: optionalString(input, 'accessConfig'),
          enabledStatus: optionalEnum<EnabledStatus>(input, 'enabledStatus', ENABLED_STATUSES),
          remark: optionalString(input, 'remark'),
        }),
    },
    {
      name: 'kb_data_source_sync',
      description: '触发数据源同步（FUNC-34 → B-13），仅 API 拉取与对象存储可用',
      behaviorRef: 'FUNC-34',
      parameters: {
        type: 'object',
        properties: { dataSourceCode: STRING_SCHEMA },
        required: ['dataSourceCode'],
      },
      handler: (input) => api.syncDataSource(actor, { dataSourceCode: requireString(input, 'dataSourceCode') }),
    },
    {
      name: 'kb_document_upload',
      description: '上传/录入知识文档（FUNC-07），入库后状态为待解析',
      behaviorRef: 'FUNC-07',
      parameters: {
        type: 'object',
        properties: {
          kbCode: STRING_SCHEMA,
          dataSourceCode: STRING_SCHEMA,
          docName: STRING_SCHEMA,
          docType: { type: 'string', enum: [...DOC_TYPES] },
          fileSource: STRING_SCHEMA,
          fileSizeKb: NUMBER_SCHEMA,
          contentSummary: STRING_SCHEMA,
          content: STRING_SCHEMA,
        },
        required: ['kbCode', 'docName', 'docType', 'fileSource', 'fileSizeKb'],
      },
      handler: (input) =>
        api.uploadDocument(actor, {
          kbCode: requireString(input, 'kbCode'),
          dataSourceCode: optionalString(input, 'dataSourceCode'),
          docName: requireString(input, 'docName'),
          docType: requireEnum<DocType>(input, 'docType', DOC_TYPES),
          fileSource: requireString(input, 'fileSource'),
          fileSizeKb: requireNumber(input, 'fileSizeKb'),
          contentSummary: optionalString(input, 'contentSummary'),
          content: optionalString(input, 'content'),
        }),
    },
    {
      name: 'kb_document_push',
      description: 'API 推送接入入库（ingest key 校验后复用 FUNC-07 文档入库）',
      behaviorRef: 'FUNC-07',
      parameters: {
        type: 'object',
        properties: {
          dataSourceCode: STRING_SCHEMA,
          ingestKey: STRING_SCHEMA,
          docName: STRING_SCHEMA,
          docType: { type: 'string', enum: [...DOC_TYPES] },
          fileSource: STRING_SCHEMA,
          fileSizeKb: NUMBER_SCHEMA,
          content: STRING_SCHEMA,
        },
        required: ['dataSourceCode', 'ingestKey', 'docName', 'docType', 'fileSource', 'fileSizeKb'],
      },
      handler: (input) =>
        api.pushDocument(actor, {
          dataSourceCode: requireString(input, 'dataSourceCode'),
          ingestKey: requireString(input, 'ingestKey'),
          docName: requireString(input, 'docName'),
          docType: requireEnum<DocType>(input, 'docType', DOC_TYPES),
          fileSource: requireString(input, 'fileSource'),
          fileSizeKb: requireNumber(input, 'fileSizeKb'),
          contentSummary: optionalString(input, 'contentSummary'),
          content: optionalString(input, 'content'),
        }),
    },
    {
      name: 'kb_document_parse',
      description: '触发文档解析与索引（FUNC-08），置解析中并创建异步解析任务',
      behaviorRef: 'FUNC-08',
      parameters: {
        type: 'object',
        properties: { docCode: STRING_SCHEMA },
        required: ['docCode'],
      },
      handler: (input) => api.triggerParse(actor, { docCode: requireString(input, 'docCode') }),
    },
    {
      name: 'kb_parse_task_run',
      description: '执行异步解析任务（B-07）；省略 parseTaskId 时排空全部待执行任务',
      behaviorRef: 'B-07',
      parameters: {
        type: 'object',
        properties: { parseTaskId: STRING_SCHEMA },
        required: [],
      },
      handler: (input) => {
        const parseTaskId = optionalString(input, 'parseTaskId');
        return parseTaskId === undefined
          ? api.drainParseTasks(actor)
          : api.runParseTask(actor, { parseTaskId });
      },
    },
    {
      name: 'kb_document_void',
      description: '作废知识文档（FUNC-29）；置作废中并登记异步清理任务（B-12）',
      behaviorRef: 'FUNC-29',
      parameters: {
        type: 'object',
        properties: { docCode: STRING_SCHEMA },
        required: ['docCode'],
      },
      handler: (input) => api.voidKnowledgeDocument(actor, { docCode: requireString(input, 'docCode') }),
    },
    {
      name: 'kb_extraction_task_run',
      description: '执行本体抽取与建链任务（B-09/B-10）；省略 extractionTaskId 时排空全部待执行任务',
      behaviorRef: 'B-09',
      parameters: {
        type: 'object',
        properties: { extractionTaskId: STRING_SCHEMA },
        required: [],
      },
      handler: (input) => {
        const extractionTaskId = optionalString(input, 'extractionTaskId');
        return extractionTaskId === undefined
          ? api.drainExtractionTasks(actor)
          : api.runExtractionTask(actor, { extractionTaskId });
      },
    },
    {
      name: 'kb_void_task_run',
      description: '执行文档作废清理任务（B-12）；省略 voidTaskId 时排空全部待执行任务',
      behaviorRef: 'B-12',
      parameters: {
        type: 'object',
        properties: { voidTaskId: STRING_SCHEMA },
        required: [],
      },
      handler: (input) => {
        const voidTaskId = optionalString(input, 'voidTaskId');
        return voidTaskId === undefined ? api.drainVoidTasks(actor) : api.runVoidTask(actor, { voidTaskId });
      },
    },
    {
      name: 'kb_document_query',
      description: '查询知识库文档与索引状态（Q-02 / REP-02），支持分组汇总与 CSV/XLSX 导出',
      behaviorRef: 'Q-02',
      parameters: {
        type: 'object',
        properties: {
          kbCode: STRING_SCHEMA,
          dataSourceCode: STRING_SCHEMA,
          docStatus: { type: 'array', items: { type: 'string', enum: [...DOC_STATUSES] } },
          docType: { type: 'array', items: { type: 'string', enum: [...DOC_TYPES] } },
          indexFrom: STRING_SCHEMA,
          indexTo: STRING_SCHEMA,
          keyword: STRING_SCHEMA,
          fileSizeFrom: NUMBER_SCHEMA,
          fileSizeTo: NUMBER_SCHEMA,
          page: NUMBER_SCHEMA,
          pageSize: NUMBER_SCHEMA,
          format: { type: 'string', enum: EXPORT_FORMATS },
        },
        required: [],
      },
      handler: (input) => {
        const query = {
          kbCode: optionalString(input, 'kbCode'),
          dataSourceCode: optionalString(input, 'dataSourceCode'),
          docStatus: optionalEnumArray<DocStatus>(input, 'docStatus', DOC_STATUSES),
          docType: optionalEnumArray<DocType>(input, 'docType', DOC_TYPES),
          indexFrom: optionalString(input, 'indexFrom'),
          indexTo: optionalString(input, 'indexTo'),
          keyword: optionalString(input, 'keyword'),
          fileSizeFrom: optionalNumber(input, 'fileSizeFrom'),
          fileSizeTo: optionalNumber(input, 'fileSizeTo'),
          page: optionalNumber(input, 'page'),
          pageSize: optionalNumber(input, 'pageSize'),
        };
        const format = optionalEnum<Rep02ExportFormat>(input, 'format', EXPORT_FORMATS);
        return format === undefined
          ? api.queryDocuments(actor, query)
          : api.exportDocuments(actor, { ...query, format });
      },
    },
    {
      name: 'kb_graph_query',
      description: '查询本体对象实例与链接实例（Q-06 / REP-06），含有效链接数、链接摘要与顶部汇总',
      behaviorRef: 'Q-06',
      parameters: {
        type: 'object',
        properties: GRAPH_QUERY_PROPERTIES,
        required: [],
      },
      handler: (input) => api.queryOntologyGraph(actor, graphQueryOf(input)),
    },
    {
      name: 'kb_graph_export',
      description: '导出本体对象实例与链接实例（Q-06 / REP-06）；XLSX 双工作表，CSV 仅对象实例主表',
      behaviorRef: 'Q-06',
      parameters: {
        type: 'object',
        properties: { ...GRAPH_QUERY_PROPERTIES, format: { type: 'string', enum: GRAPH_EXPORT_FORMATS } },
        required: ['format'],
      },
      handler: (input) =>
        api.exportOntologyGraph(actor, {
          ...graphQueryOf(input),
          format: requireEnum<Rep06ExportFormat>(input, 'format', GRAPH_EXPORT_FORMATS),
        }),
    },
    {
      name: 'kb_search',
      description: '知识检索测试（FUNC-11），普通 RAG；graphEnhanced 不可用时降级并给出原因',
      behaviorRef: 'FUNC-11',
      parameters: {
        type: 'object',
        properties: {
          kbCode: STRING_SCHEMA,
          keyword: STRING_SCHEMA,
          docType: { type: 'string', enum: [...DOC_TYPES] },
          topK: NUMBER_SCHEMA,
          graphEnhanced: { type: 'boolean' },
        },
        required: ['kbCode', 'keyword'],
      },
      handler: (input) =>
        api.searchKnowledge(actor, {
          kbCode: requireString(input, 'kbCode'),
          keyword: requireString(input, 'keyword'),
          docType: optionalEnum<DocType>(input, 'docType', DOC_TYPES),
          topK: optionalNumber(input, 'topK'),
          graphEnhanced: optionalBoolean(input, 'graphEnhanced'),
        }),
    },
    {
      name: 'kb_freshness_status',
      description: '查询知识资产保鲜状态清单（GOV-01），旧数据缺失保鲜字段按「未标注」单列',
      behaviorRef: 'GOV-01',
      parameters: {
        type: 'object',
        properties: {
          assetType: { type: 'string', enum: [...FRESHNESS_ASSET_TYPES] },
          status: { type: 'string', enum: [...FRESHNESS_DISPLAY_STATUSES] },
          kbCode: STRING_SCHEMA,
          keyword: STRING_SCHEMA,
          page: NUMBER_SCHEMA,
          pageSize: NUMBER_SCHEMA,
        },
        required: [],
      },
      handler: (input) =>
        api.listFreshnessAssets(actor, {
          ...(optionalEnum<FreshnessAssetType>(input, 'assetType', FRESHNESS_ASSET_TYPES) === undefined
            ? {}
            : { assetType: optionalEnum<FreshnessAssetType>(input, 'assetType', FRESHNESS_ASSET_TYPES) }),
          ...(optionalEnum<FreshnessDisplayStatus>(input, 'status', FRESHNESS_DISPLAY_STATUSES) === undefined
            ? {}
            : { status: optionalEnum<FreshnessDisplayStatus>(input, 'status', FRESHNESS_DISPLAY_STATUSES) }),
          ...(optionalString(input, 'kbCode') === undefined ? {} : { kbCode: optionalString(input, 'kbCode') }),
          ...(optionalString(input, 'keyword') === undefined ? {} : { keyword: optionalString(input, 'keyword') }),
          ...(optionalNumber(input, 'page') === undefined ? {} : { page: optionalNumber(input, 'page') }),
          ...(optionalNumber(input, 'pageSize') === undefined ? {} : { pageSize: optionalNumber(input, 'pageSize') }),
        }),
    },
    {
      name: 'kb_freshness_scan',
      description: '扫描知识资产保鲜有效期（GOV-02），把已到期资产置为「已过期」并返回扫描统计',
      behaviorRef: 'GOV-02',
      parameters: {
        type: 'object',
        properties: { now: STRING_SCHEMA },
        required: [],
      },
      handler: (input) => {
        const now = optionalString(input, 'now');
        return api.scanFreshness(actor, now === undefined ? {} : { now });
      },
    },
    {
      name: 'kb_freshness_verify',
      description: '人工校验知识资产保鲜状态（GOV-02），置为「新鲜」并刷新校验时间',
      behaviorRef: 'GOV-02',
      parameters: {
        type: 'object',
        properties: {
          assetType: { type: 'string', enum: [...FRESHNESS_ASSET_TYPES] },
          assetId: STRING_SCHEMA,
          docCode: STRING_SCHEMA,
          now: STRING_SCHEMA,
        },
        required: [],
      },
      handler: (input) => {
        const assetId = optionalString(input, 'assetId');
        const docCode = optionalString(input, 'docCode');
        if (assetId === undefined && docCode === undefined) {
          throw argError('工具参数必须提供 assetId 或 docCode', 'assetId');
        }
        const assetType = optionalEnum<FreshnessAssetType>(input, 'assetType', FRESHNESS_ASSET_TYPES);
        const now = optionalString(input, 'now');
        return api.verifyFreshness(actor, {
          ...(assetType === undefined ? {} : { assetType }),
          ...(assetId === undefined ? {} : { assetId }),
          ...(docCode === undefined ? {} : { docCode }),
          ...(now === undefined ? {} : { now }),
        });
      },
    },
    {
      name: 'kb_freshness_refresh',
      description: '入队知识保鲜刷新任务（GOV-02）：标记受影响资产「待刷新」并复用重解析/重抽取',
      behaviorRef: 'GOV-02',
      parameters: {
        type: 'object',
        properties: {
          assetType: { type: 'string', enum: [...FRESHNESS_ASSET_TYPES] },
          assetId: STRING_SCHEMA,
          docCode: STRING_SCHEMA,
          triggerType: { type: 'string', enum: [...FRESHNESS_TRIGGER_TYPES] },
          reason: STRING_SCHEMA,
          now: STRING_SCHEMA,
        },
        required: [],
      },
      handler: (input) => {
        const assetId = optionalString(input, 'assetId');
        const docCode = optionalString(input, 'docCode');
        if (assetId === undefined && docCode === undefined) {
          throw argError('工具参数必须提供 docCode 或 assetId', 'docCode');
        }
        const assetType = optionalEnum<FreshnessAssetType>(input, 'assetType', FRESHNESS_ASSET_TYPES);
        const triggerType = optionalEnum<FreshnessTriggerType>(input, 'triggerType', FRESHNESS_TRIGGER_TYPES);
        const reason = optionalString(input, 'reason');
        const now = optionalString(input, 'now');
        return api.refreshFreshness(actor, {
          ...(assetType === undefined ? {} : { assetType }),
          ...(assetId === undefined ? {} : { assetId }),
          ...(docCode === undefined ? {} : { docCode }),
          ...(triggerType === undefined ? {} : { triggerType }),
          ...(reason === undefined ? {} : { reason }),
          ...(now === undefined ? {} : { now }),
        });
      },
    },
    {
      name: 'kb_freshness_task_run',
      description: '执行或排空知识保鲜刷新任务（GOV-02）；省略 refreshTaskId 时排空全部待执行任务',
      behaviorRef: 'GOV-02',
      parameters: {
        type: 'object',
        properties: { refreshTaskId: STRING_SCHEMA, now: STRING_SCHEMA },
        required: [],
      },
      handler: (input) => {
        const refreshTaskId = optionalString(input, 'refreshTaskId');
        const now = optionalString(input, 'now');
        return api.runRefreshTasks(actor, {
          ...(refreshTaskId === undefined ? {} : { refreshTaskId }),
          ...(now === undefined ? {} : { now }),
        });
      },
    },
  ];
  return specs.map((spec) => adaptKnowledgeTool(spec));
}
