import {
  CORRECTION_MEMORY_STATUSES,
  CORRECTION_MEMORY_TYPES,
  DomainError,
  ERROR_CODES,
  FRESHNESS_ASSET_TYPES,
  FRESHNESS_STATUSES,
  FRESHNESS_UNLABELED,
  GOVERNANCE_REPORT_IDS,
  type CorrectionMemoryStatus,
  type CorrectionMemoryType,
  type FreshnessAssetType,
  type FreshnessDisplayStatus,
  type GovernanceExportFormat,
  type GovernanceReportId,
  type ToolDefinitionLike,
} from '@ontology-harness/contracts';
import type { ActorContext } from '../dtos/index.js';
import type { GovernanceApi } from './governance-api.js';
import { adaptGovernanceTool, type GovernanceToolSpec } from './tool-adapter.js';

const STRING_SCHEMA = { type: 'string' } as const;
const NUMBER_SCHEMA = { type: 'number' } as const;

const FRESHNESS_DISPLAY_STATUSES: readonly FreshnessDisplayStatus[] = [
  ...FRESHNESS_STATUSES,
  FRESHNESS_UNLABELED,
];
const EXPORT_FORMATS: readonly GovernanceExportFormat[] = ['CSV', 'XLSX'];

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

function optionalNumber(input: Record<string, unknown>, key: string): number | undefined {
  const value = input[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw argError(`工具参数「${key}」必须是数字`, key);
  }
  return value;
}

function requireEnum<T extends string>(
  input: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
): T {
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
  const raw = optionalString(input, key);
  if (raw === undefined) return undefined;
  if (!allowed.includes(raw as T)) {
    throw argError(`工具参数「${key}」取值不在模型枚举范围内`, key);
  }
  return raw as T;
}

export function createGovernanceTools(api: GovernanceApi, actor: ActorContext): ToolDefinitionLike[] {
  const specs: GovernanceToolSpec[] = [
    {
      name: 'gov_dashboard_query',
      description: '查询治理观测总览六项可重算指标（GOV-01），D4 未落地项诚实记 0 并标注降级说明',
      behaviorRef: 'GOV-01',
      parameters: {
        type: 'object',
        properties: { now: STRING_SCHEMA },
        required: [],
      },
      handler: (input) => {
        const now = optionalString(input, 'now');
        return api.getGovernanceDashboard(actor, now === undefined ? {} : { now });
      },
    },
    {
      name: 'gov_freshness_list',
      description: '查询知识资产保鲜清单（GOV-01），旧数据缺失保鲜字段按「未标注」单列',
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
      handler: (input) => {
        const assetType = optionalEnum<FreshnessAssetType>(input, 'assetType', FRESHNESS_ASSET_TYPES);
        const status = optionalEnum<FreshnessDisplayStatus>(
          input,
          'status',
          FRESHNESS_DISPLAY_STATUSES,
        );
        const kbCode = optionalString(input, 'kbCode');
        const keyword = optionalString(input, 'keyword');
        const page = optionalNumber(input, 'page');
        const pageSize = optionalNumber(input, 'pageSize');
        return api.listFreshnessAssets(actor, {
          ...(assetType === undefined ? {} : { assetType }),
          ...(status === undefined ? {} : { status }),
          ...(kbCode === undefined ? {} : { kbCode }),
          ...(keyword === undefined ? {} : { keyword }),
          ...(page === undefined ? {} : { page }),
          ...(pageSize === undefined ? {} : { pageSize }),
        });
      },
    },
    {
      name: 'gov_report_export',
      description: '导出治理观测报表（GOV-04）：REP-SUPP-S9-01/02/03，支持 CSV 与 XLSX',
      behaviorRef: 'GOV-04',
      parameters: {
        type: 'object',
        properties: {
          reportId: { type: 'string', enum: [...GOVERNANCE_REPORT_IDS] },
          format: { type: 'string', enum: [...EXPORT_FORMATS] },
          now: STRING_SCHEMA,
        },
        required: ['reportId', 'format'],
      },
      handler: (input) => {
        const reportId = requireEnum<GovernanceReportId>(input, 'reportId', GOVERNANCE_REPORT_IDS);
        const format = requireEnum<GovernanceExportFormat>(input, 'format', EXPORT_FORMATS);
        const now = optionalString(input, 'now');
        return api.exportGovernanceReport(actor, {
          reportId,
          format,
          ...(now === undefined ? {} : { now }),
        });
      },
    },
    {
      name: 'gov_correction_save',
      description: '新增或更新纠错记忆（GOV-03）：记录错误答案、纠正结果与本体基线',
      behaviorRef: 'GOV-03',
      parameters: {
        type: 'object',
        properties: {
          memoryId: STRING_SCHEMA,
          question: STRING_SCHEMA,
          wrongAnswer: STRING_SCHEMA,
          correction: STRING_SCHEMA,
          memoryType: { type: 'string', enum: [...CORRECTION_MEMORY_TYPES] },
          memoryStatus: { type: 'string', enum: [...CORRECTION_MEMORY_STATUSES] },
          ontologyReleaseId: STRING_SCHEMA,
          schemaDigest: STRING_SCHEMA,
          sourceDocCode: STRING_SCHEMA,
          sourceChunkCode: STRING_SCHEMA,
        },
        required: ['question', 'wrongAnswer', 'correction', 'memoryType'],
      },
      handler: (input) => {
        const memoryId = optionalString(input, 'memoryId');
        const memoryType = requireEnum<CorrectionMemoryType>(
          input,
          'memoryType',
          CORRECTION_MEMORY_TYPES,
        );
        const memoryStatus = optionalEnum<CorrectionMemoryStatus>(
          input,
          'memoryStatus',
          CORRECTION_MEMORY_STATUSES,
        );
        const ontologyReleaseId = optionalString(input, 'ontologyReleaseId');
        const schemaDigest = optionalString(input, 'schemaDigest');
        const sourceDocCode = optionalString(input, 'sourceDocCode');
        const sourceChunkCode = optionalString(input, 'sourceChunkCode');
        return api.saveCorrectionMemory(actor, {
          ...(memoryId === undefined ? {} : { memoryId }),
          question: requireString(input, 'question'),
          wrongAnswer: requireString(input, 'wrongAnswer'),
          correction: requireString(input, 'correction'),
          memoryType,
          ...(memoryStatus === undefined ? {} : { memoryStatus }),
          ...(ontologyReleaseId === undefined ? {} : { ontologyReleaseId }),
          ...(schemaDigest === undefined ? {} : { schemaDigest }),
          ...(sourceDocCode === undefined ? {} : { sourceDocCode }),
          ...(sourceChunkCode === undefined ? {} : { sourceChunkCode }),
        });
      },
    },
    {
      name: 'gov_correction_query',
      description: '分页查询纠错记忆台账（GOV-01）',
      behaviorRef: 'GOV-01',
      parameters: {
        type: 'object',
        properties: {
          memoryType: { type: 'string', enum: [...CORRECTION_MEMORY_TYPES] },
          memoryStatus: { type: 'string', enum: [...CORRECTION_MEMORY_STATUSES] },
          keyword: STRING_SCHEMA,
          page: NUMBER_SCHEMA,
          pageSize: NUMBER_SCHEMA,
        },
        required: [],
      },
      handler: (input) => {
        const memoryType = optionalEnum<CorrectionMemoryType>(
          input,
          'memoryType',
          CORRECTION_MEMORY_TYPES,
        );
        const memoryStatus = optionalEnum<CorrectionMemoryStatus>(
          input,
          'memoryStatus',
          CORRECTION_MEMORY_STATUSES,
        );
        const keyword = optionalString(input, 'keyword');
        const page = optionalNumber(input, 'page');
        const pageSize = optionalNumber(input, 'pageSize');
        return api.listCorrectionMemories(actor, {
          ...(memoryType === undefined ? {} : { memoryType }),
          ...(memoryStatus === undefined ? {} : { memoryStatus }),
          ...(keyword === undefined ? {} : { keyword }),
          ...(page === undefined ? {} : { page }),
          ...(pageSize === undefined ? {} : { pageSize }),
        });
      },
    },
    {
      name: 'gov_correction_reuse',
      description: '按问题检索纠错记忆并给出复用决策（GOV-03）：采用纠错/触发拒答/无命中',
      behaviorRef: 'GOV-03',
      parameters: {
        type: 'object',
        properties: {
          question: STRING_SCHEMA,
          limit: NUMBER_SCHEMA,
        },
        required: ['question'],
      },
      handler: (input) => {
        const question = requireString(input, 'question');
        const limit = optionalNumber(input, 'limit');
        return api.reuseCorrectionMemory(actor, {
          question,
          ...(limit === undefined ? {} : { limit }),
        });
      },
    },
  ];
  return specs.map(adaptGovernanceTool);
}
