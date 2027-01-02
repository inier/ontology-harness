import {
  DomainError,
  ENABLED_STATUSES,
  ERROR_CODES,
  INVOCATION_POLICIES,
  REP03_EXPORT_FORMATS,
  SKILL_SOURCE_TYPES,
  SKILL_STATUSES,
  type EnabledStatus,
  type InvocationPolicy,
  type Rep03ExportFormat,
  type SkillSourceType,
  type SkillStatus,
  type ToolDefinitionLike,
} from '@ontology-harness/contracts';
import type { ActorContext, SkillCatalogQueryInput } from '../dtos/index.js';
import type { SkillApi } from './skill-api.js';
import { adaptSkillTool, type SkillToolSpec } from './tool-adapter.js';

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
const EXPORT_FORMATS = REP03_EXPORT_FORMATS.map((item) => item.format);
const TOGGLE_ACTIONS = ['启用', '停用'] as const;

/** Q-03 查询条件（yaml C01~C04 + V9 §5.2.3 增补 C05/C06），查询与导出共用 */
const CATALOG_QUERY_PROPERTIES = {
  sourceCode: STRING_SCHEMA,
  skillStatus: { type: 'array', items: { type: 'string', enum: [...SKILL_STATUSES] } },
  invocationPolicy: { type: 'array', items: { type: 'string', enum: [...INVOCATION_POLICIES] } },
  hasValidBinding: { type: 'boolean' },
  boundAppCode: STRING_SCHEMA,
  keyword: STRING_SCHEMA,
  page: NUMBER_SCHEMA,
  pageSize: NUMBER_SCHEMA,
} as const;

function catalogQueryOf(input: Record<string, unknown>): SkillCatalogQueryInput {
  return {
    sourceCode: optionalString(input, 'sourceCode'),
    skillStatus: optionalEnumArray<SkillStatus>(input, 'skillStatus', SKILL_STATUSES),
    invocationPolicy: optionalEnumArray<InvocationPolicy>(input, 'invocationPolicy', INVOCATION_POLICIES),
    hasValidBinding: optionalBoolean(input, 'hasValidBinding'),
    boundAppCode: optionalString(input, 'boundAppCode'),
    keyword: optionalString(input, 'keyword'),
    page: optionalNumber(input, 'page'),
    pageSize: optionalNumber(input, 'pageSize'),
  };
}

/** 面向模型的 skill_* 工具：behaviorRef 与 yaml/m2 一一对应，权限由 SkillApi 守卫 */
export function createSkillTools(api: SkillApi, actor: ActorContext): ToolDefinitionLike[] {
  const specs: SkillToolSpec[] = [
    {
      name: 'skill_source_save',
      description: '登记或维护技能来源（FUNC-12）；给出 sourceCode 表示维护既有来源，新建默认启用',
      behaviorRef: 'FUNC-12',
      parameters: {
        type: 'object',
        properties: {
          sourceCode: STRING_SCHEMA,
          sourceName: STRING_SCHEMA,
          sourceType: { type: 'string', enum: [...SKILL_SOURCE_TYPES] },
          sourcePath: STRING_SCHEMA,
          sourceStatus: { type: 'string', enum: [...ENABLED_STATUSES] },
          remark: STRING_SCHEMA,
        },
        required: ['sourceName', 'sourceType', 'sourcePath'],
      },
      handler: (input) =>
        api.saveSkillSource(actor, {
          sourceCode: optionalString(input, 'sourceCode'),
          sourceName: requireString(input, 'sourceName'),
          sourceType: requireEnum<SkillSourceType>(input, 'sourceType', SKILL_SOURCE_TYPES),
          sourcePath: requireString(input, 'sourcePath'),
          sourceStatus: optionalEnum<EnabledStatus>(input, 'sourceStatus', ENABLED_STATUSES),
          remark: optionalString(input, 'remark'),
        }),
    },
    {
      name: 'skill_source_toggle',
      description: '启用/停用技能来源（FUNC-12）；停用后该来源技能不再进入 DSH 技能目录',
      behaviorRef: 'FUNC-12',
      parameters: {
        type: 'object',
        properties: { sourceCode: STRING_SCHEMA, action: { type: 'string', enum: [...TOGGLE_ACTIONS] } },
        required: ['sourceCode', 'action'],
      },
      handler: (input) =>
        api.toggleSkillSource(actor, {
          sourceCode: requireString(input, 'sourceCode'),
          action: requireEnum(input, 'action', TOGGLE_ACTIONS),
        }),
    },
    {
      name: 'skill_import',
      description: '导入/安装技能与版本（FUNC-13）；标识不存在则新建为已登记，否则追加版本并切换当前版本',
      behaviorRef: 'FUNC-13',
      parameters: {
        type: 'object',
        properties: {
          sourceCode: STRING_SCHEMA,
          skillKey: STRING_SCHEMA,
          displayName: STRING_SCHEMA,
          skillDescription: STRING_SCHEMA,
          versionNo: STRING_SCHEMA,
          changeNote: STRING_SCHEMA,
          instructionContent: STRING_SCHEMA,
          instructionPath: STRING_SCHEMA,
        },
        required: ['sourceCode', 'skillKey', 'displayName', 'skillDescription', 'versionNo', 'instructionContent'],
      },
      handler: (input) =>
        api.importSkill(actor, {
          sourceCode: requireString(input, 'sourceCode'),
          skillKey: requireString(input, 'skillKey'),
          displayName: requireString(input, 'displayName'),
          skillDescription: requireString(input, 'skillDescription'),
          versionNo: requireString(input, 'versionNo'),
          changeNote: optionalString(input, 'changeNote'),
          instructionContent: requireString(input, 'instructionContent'),
          instructionPath: optionalString(input, 'instructionPath'),
        }),
    },
    {
      name: 'skill_policy_set',
      description: '配置技能调用策略（FUNC-14）；四种策略映射 DSH modelInvocable/userInvocable 双布尔',
      behaviorRef: 'FUNC-14',
      parameters: {
        type: 'object',
        properties: {
          skillCode: STRING_SCHEMA,
          invocationPolicy: { type: 'string', enum: [...INVOCATION_POLICIES] },
        },
        required: ['skillCode', 'invocationPolicy'],
      },
      handler: (input) =>
        api.setSkillPolicy(actor, {
          skillCode: requireString(input, 'skillCode'),
          invocationPolicy: requireEnum<InvocationPolicy>(input, 'invocationPolicy', INVOCATION_POLICIES),
        }),
    },
    {
      name: 'skill_toggle',
      description: '启用/停用技能（FUNC-15）；停用无条件同步触发 B-06 失效应用能力绑定并标记应用需重新发布',
      behaviorRef: 'FUNC-15',
      parameters: {
        type: 'object',
        properties: { skillCode: STRING_SCHEMA, action: { type: 'string', enum: [...TOGGLE_ACTIONS] } },
        required: ['skillCode', 'action'],
      },
      handler: (input) =>
        api.toggleSkill(actor, {
          skillCode: requireString(input, 'skillCode'),
          action: requireEnum(input, 'action', TOGGLE_ACTIONS),
        }),
    },
    {
      name: 'skill_remove',
      description: '下架技能（FUNC-16）；R-02 校验存在有效绑定或已发布应用待重新发布时拒绝下架',
      behaviorRef: 'FUNC-16',
      parameters: {
        type: 'object',
        properties: { skillCode: STRING_SCHEMA },
        required: ['skillCode'],
      },
      handler: (input) => api.removeSkill(actor, { skillCode: requireString(input, 'skillCode') }),
    },
    {
      name: 'skill_delete',
      description: '删除已下架技能（FUNC-30）；逻辑删除技能并级联逻辑删除其全部版本',
      behaviorRef: 'FUNC-30',
      parameters: {
        type: 'object',
        properties: { skillCode: STRING_SCHEMA },
        required: ['skillCode'],
      },
      handler: (input) => api.deleteSkill(actor, { skillCode: requireString(input, 'skillCode') }),
    },
    {
      name: 'skill_catalog_query',
      description: '查询技能目录与绑定情况（Q-03 / REP-03）；含有效/失效绑定应用数、绑定应用与顶部汇总',
      behaviorRef: 'Q-03',
      parameters: { type: 'object', properties: { ...CATALOG_QUERY_PROPERTIES } },
      handler: (input) => api.querySkillCatalog(actor, catalogQueryOf(input)),
    },
    {
      name: 'skill_catalog_export',
      description: '导出技能目录与绑定情况（Q-03 / REP-03）；XLSX 与 CSV，导出过滤后全量结果集',
      behaviorRef: 'Q-03',
      parameters: {
        type: 'object',
        properties: { ...CATALOG_QUERY_PROPERTIES, format: { type: 'string', enum: EXPORT_FORMATS } },
        required: ['format'],
      },
      handler: (input) =>
        api.exportSkillCatalog(actor, {
          ...catalogQueryOf(input),
          format: requireEnum<Rep03ExportFormat>(input, 'format', EXPORT_FORMATS),
        }),
    },
  ];
  return specs.map((spec) => adaptSkillTool(spec));
}