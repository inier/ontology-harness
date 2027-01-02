import {
  DomainError,
  ELEMENT_TYPES,
  ENABLED_STATUSES,
  ERROR_CODES,
  MODEL_STATUSES,
  VALIDATION_RESULTS,
  type ElementType,
  type EnabledStatus,
  type ModelStatus,
  type OntologyEvolutionInput,
  type ToolDefinitionLike,
  type ValidationResult,
} from '@ontology-harness/contracts';
import type { ActorContext, ElementInput } from '../dtos/index.js';
import type { OntologyApi } from './ontology-api.js';
import { adaptOntologyTool, type OntologyToolSpec } from './tool-adapter.js';

function argError(message: string, attribute: string): DomainError {
  return new DomainError(ERROR_CODES.REQUIRED_FIELD_MISSING, message, { attribute });
}

export function requireString(input: Record<string, unknown>, key: string): string {
  const value = input[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw argError(`工具参数「${key}」必须是非空字符串`, key);
  }
  return value;
}

export function optionalString(input: Record<string, unknown>, key: string): string | undefined {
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

function optionalBoolean(input: Record<string, unknown>, key: string): boolean | undefined {
  const value = input[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'boolean') {
    throw argError(`工具参数「${key}」必须是布尔值`, key);
  }
  return value;
}

/** 演化标记解析：element_save 与 evolution_save 共用同一口径，避免两条入口解析不一致 */
export function parseEvolution(value: unknown): OntologyEvolutionInput | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw argError('工具参数「evolution」必须是对象', 'evolution');
  }
  const raw = value as Record<string, unknown>;
  const deprecated = optionalBoolean(raw, 'deprecated');
  const supersededBy = optionalString(raw, 'supersededBy');
  const changeSummary = optionalString(raw, 'changeSummary');
  const effectiveRelease = optionalString(raw, 'effectiveRelease');
  const aliasesValue = raw.aliases;
  if (aliasesValue !== undefined && aliasesValue !== null && !Array.isArray(aliasesValue)) {
    throw argError('工具参数「aliases」必须是字符串数组', 'aliases');
  }
  const aliases = (aliasesValue ?? []).map((item: unknown) => {
    if (typeof item !== 'string') {
      throw argError('工具参数「aliases」必须是字符串数组', 'aliases');
    }
    return item;
  });
  return {
    ...(deprecated === undefined ? {} : { deprecated }),
    ...(supersededBy === undefined ? {} : { supersededBy }),
    ...(aliases.length === 0 ? {} : { aliases }),
    ...(changeSummary === undefined ? {} : { changeSummary }),
    ...(effectiveRelease === undefined ? {} : { effectiveRelease }),
  };
}

function parseElement(value: unknown, index: number): ElementInput {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw argError(`第 ${index + 1} 个元素定义必须是对象`, 'elementDefinitions');
  }
  const raw = value as Record<string, unknown>;
  const elementType = requireString(raw, 'elementType');
  if (!ELEMENT_TYPES.includes(elementType as ElementType)) {
    throw argError('工具参数「elementType」取值不在模型枚举范围内', 'elementType');
  }
  const enabledStatus = optionalString(raw, 'enabledStatus');
  if (enabledStatus !== undefined && !ENABLED_STATUSES.includes(enabledStatus as EnabledStatus)) {
    throw argError('工具参数「enabledStatus」取值不在模型枚举范围内', 'enabledStatus');
  }
  const definitionCode = optionalString(raw, 'definitionCode');
  const parentDefKey = optionalString(raw, 'parentDefKey');
  const relatedDefKey = optionalString(raw, 'relatedDefKey');
  const sortOrder = optionalNumber(raw, 'sortOrder');
  const evolution = parseEvolution(raw.evolution);
  return {
    ...(definitionCode === undefined ? {} : { definitionCode }),
    elementType: elementType as ElementType,
    elementKey: requireString(raw, 'elementKey'),
    elementName: requireString(raw, 'elementName'),
    ...(parentDefKey === undefined ? {} : { parentDefKey }),
    ...(relatedDefKey === undefined ? {} : { relatedDefKey }),
    definitionContent: requireString(raw, 'definitionContent'),
    ...(enabledStatus === undefined ? {} : { enabledStatus: enabledStatus as EnabledStatus }),
    ...(sortOrder === undefined ? {} : { sortOrder }),
    // 未给 evolution 时保持原标记（服务层口径），故此处只在解析出值时透传
    ...(evolution === undefined ? {} : { evolution }),
  };
}

function requireElements(input: Record<string, unknown>): ElementInput[] {
  const value = input.elementDefinitions;
  if (!Array.isArray(value)) {
    throw argError('工具参数「elementDefinitions」必须是数组', 'elementDefinitions');
  }
  return value.map(parseElement);
}

const STRING_SCHEMA = { type: 'string' } as const;

/** 面向模型的 ontology_* 工具：behaviorRef 与 yaml/m2 一一对应，权限由 OntologyApi 守卫 */
export function createOntologyTools(api: OntologyApi, actor: ActorContext): ToolDefinitionLike[] {
  const specs: OntologyToolSpec[] = [
    {
      name: 'ontology_model_save',
      description: '新建或维护本体模型（FUNC-01）；给出 modelCode 表示维护既有模型属性',
      behaviorRef: 'FUNC-01',
      parameters: {
        type: 'object',
        properties: {
          modelCode: STRING_SCHEMA,
          modelName: STRING_SCHEMA,
          businessDomain: STRING_SCHEMA,
          modelDescription: STRING_SCHEMA,
          businessOwner: STRING_SCHEMA,
        },
        required: ['modelName', 'businessDomain'],
      },
      handler: (input) => {
        const modelCode = optionalString(input, 'modelCode');
        if (modelCode === undefined) {
          return api.createModel(actor, {
            modelName: requireString(input, 'modelName'),
            businessDomain: requireString(input, 'businessDomain'),
            modelDescription: optionalString(input, 'modelDescription'),
            businessOwner: optionalString(input, 'businessOwner'),
          });
        }
        return api.updateModel(actor, {
          modelCode,
          modelName: optionalString(input, 'modelName'),
          businessDomain: optionalString(input, 'businessDomain'),
          modelDescription: optionalString(input, 'modelDescription'),
          businessOwner: optionalString(input, 'businessOwner'),
        });
      },
    },
    {
      name: 'ontology_element_save',
      description: '维护本体元素定义（FUNC-01），支持对象/属性/链接/操作/函数/接口六类元素',
      behaviorRef: 'FUNC-01',
      parameters: {
        type: 'object',
        properties: {
          modelCode: STRING_SCHEMA,
          elementDefinitions: { type: 'array', items: { type: 'object' } },
          mode: { type: 'string', enum: ['merge', 'replace'] },
        },
        required: ['modelCode', 'elementDefinitions'],
      },
      handler: (input) => {
        const mode = optionalString(input, 'mode');
        if (mode !== undefined && mode !== 'merge' && mode !== 'replace') {
          throw argError('工具参数「mode」只允许 merge 或 replace', 'mode');
        }
        return api.saveElements(actor, {
          modelCode: requireString(input, 'modelCode'),
          elementDefinitions: requireElements(input),
          ...(mode === undefined ? {} : { mode }),
        });
      },
    },
    {
      name: 'ontology_model_validate',
      description: '校验本体模型一致性并写入校验记录（FUNC-02 → B-03）',
      behaviorRef: 'FUNC-02',
      parameters: {
        type: 'object',
        properties: { modelCode: STRING_SCHEMA },
        required: ['modelCode'],
      },
      handler: (input) => api.validateModel(actor, { modelCode: requireString(input, 'modelCode') }),
    },
    {
      name: 'ontology_model_publish',
      description: '发布本体模型版本并登记语义注册表条目（FUNC-03 → B-01 → B-02）',
      behaviorRef: 'FUNC-03',
      parameters: {
        type: 'object',
        properties: {
          modelCode: STRING_SCHEMA,
          releaseVersionNo: STRING_SCHEMA,
          releaseNote: STRING_SCHEMA,
        },
        required: ['modelCode', 'releaseVersionNo'],
      },
      handler: (input) =>
        api.publishModel(actor, {
          modelCode: requireString(input, 'modelCode'),
          releaseVersionNo: requireString(input, 'releaseVersionNo'),
          releaseNote: optionalString(input, 'releaseNote'),
        }),
    },
    {
      name: 'ontology_release_transition',
      description: '下线或归档本体发布版本并失效语义条目（FUNC-27 → B-05 → B-06 事件）',
      behaviorRef: 'FUNC-27',
      parameters: {
        type: 'object',
        properties: {
          releaseCode: STRING_SCHEMA,
          action: { type: 'string', enum: ['下线', '归档'] },
        },
        required: ['releaseCode', 'action'],
      },
      handler: (input) => {
        const action = requireString(input, 'action');
        if (action !== '下线' && action !== '归档') {
          throw argError('工具参数「action」只允许下线或归档', 'action');
        }
        return api.transitionRelease(actor, {
          releaseCode: requireString(input, 'releaseCode'),
          action,
        });
      },
    },
    {
      name: 'ontology_model_archive',
      description: '归档本体模型并联动归档其发布版本（FUNC-04 → B-04 → B-05 → B-06 事件）',
      behaviorRef: 'FUNC-04',
      parameters: {
        type: 'object',
        properties: { modelCode: STRING_SCHEMA },
        required: ['modelCode'],
      },
      handler: (input) => api.archiveModel(actor, { modelCode: requireString(input, 'modelCode') }),
    },
    {
      name: 'ontology_asset_query',
      description: '查询本体模型资产清单（Q-01 / REP-01），支持关键词（名称或编码）、业务域、状态、校验结论、创建时间范围与最近发布时间范围，返回分页结果与顶部汇总',
      behaviorRef: 'Q-01',
      parameters: {
        type: 'object',
        properties: {
          modelKeyword: STRING_SCHEMA,
          businessDomain: STRING_SCHEMA,
          currentStatus: { type: 'array', items: { type: 'string', enum: [...MODEL_STATUSES] } },
          latestValidationResult: {
            type: 'array',
            items: { type: 'string', enum: [...VALIDATION_RESULTS] },
          },
          createdFrom: STRING_SCHEMA,
          createdTo: STRING_SCHEMA,
          releasedFrom: STRING_SCHEMA,
          releasedTo: STRING_SCHEMA,
          page: { type: 'number' },
          pageSize: { type: 'number' },
        },
        required: [],
      },
      handler: (input) =>
        api.queryAssetList(actor, {
          modelKeyword: optionalString(input, 'modelKeyword'),
          businessDomain: optionalString(input, 'businessDomain'),
          currentStatus: optionalEnumArray<ModelStatus>(input, 'currentStatus', MODEL_STATUSES),
          latestValidationResult: optionalEnumArray<ValidationResult>(
            input,
            'latestValidationResult',
            VALIDATION_RESULTS,
          ),
          createdFrom: optionalString(input, 'createdFrom'),
          createdTo: optionalString(input, 'createdTo'),
          releasedFrom: optionalString(input, 'releasedFrom'),
          releasedTo: optionalString(input, 'releasedTo'),
          page: optionalNumber(input, 'page'),
          pageSize: optionalNumber(input, 'pageSize'),
        }),
    },
  ];
  return specs.map((spec) => adaptOntologyTool(spec));
}
