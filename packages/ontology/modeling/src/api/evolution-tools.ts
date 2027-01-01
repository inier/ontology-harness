import {
  DomainError,
  ELEMENT_TYPES,
  ERROR_CODES,
  ONTOLOGY_EVOLUTION_TOOLS,
  type ElementType,
  type OntologyEvolutionInput,
  type ToolDefinitionLike,
} from '@ontology-harness/contracts';
import type { ActorContext } from '../dtos/index.js';
import type { OntologyApi } from './ontology-api.js';
import { adaptOntologyTool, type OntologyToolSpec } from './tool-adapter.js';
import { optionalString, requireString } from './tools.js';

/**
 * SUPP-D1-EVO-04 增补 ontology_* 工具：与既有 7 个工具分开声明，
 * 名称/描述/behaviorRef/权限一律取自 contracts 台账 ONTOLOGY_EVOLUTION_TOOLS，
 * 由 Host 插件在 evolutionTools 开启时注册（组合包补丁行已开启）。
 */

const STRING_SCHEMA = { type: 'string' } as const;

function argError(message: string, attribute: string): DomainError {
  return new DomainError(ERROR_CODES.REQUIRED_FIELD_MISSING, message, { attribute });
}

function optionalBoolean(input: Record<string, unknown>, key: string): boolean | undefined {
  const value = input[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'boolean') {
    throw argError(`工具参数「${key}」必须是布尔值`, key);
  }
  return value;
}

function parseEvolution(value: unknown): OntologyEvolutionInput | undefined {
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

function requireElementType(input: Record<string, unknown>): ElementType {
  const value = requireString(input, 'elementType');
  if (!ELEMENT_TYPES.includes(value as ElementType)) {
    throw argError('工具参数「elementType」取值不在模型枚举范围内', 'elementType');
  }
  return value as ElementType;
}

const PARAMETERS: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  ontology_evolution_save: {
    type: 'object',
    properties: {
      modelCode: STRING_SCHEMA,
      elementType: { type: 'string', enum: [...ELEMENT_TYPES] },
      elementKey: STRING_SCHEMA,
      evolution: { type: 'object' },
    },
    required: ['modelCode', 'elementType', 'elementKey'],
  },
  ontology_runtime_artifact_get: {
    type: 'object',
    properties: { modelCode: STRING_SCHEMA, releaseCode: STRING_SCHEMA },
    required: ['modelCode'],
  },
  ontology_runtime_artifact_export: {
    type: 'object',
    properties: { modelCode: STRING_SCHEMA, releaseCode: STRING_SCHEMA },
    required: ['modelCode'],
  },
  ontology_release_diff: {
    type: 'object',
    properties: {
      modelCode: STRING_SCHEMA,
      fromReleaseCode: STRING_SCHEMA,
      toReleaseCode: STRING_SCHEMA,
    },
    required: ['modelCode', 'fromReleaseCode', 'toReleaseCode'],
  },
  ontology_impact_analyze: {
    type: 'object',
    properties: {
      modelCode: STRING_SCHEMA,
      fromReleaseCode: STRING_SCHEMA,
      toReleaseCode: STRING_SCHEMA,
    },
    required: ['modelCode', 'fromReleaseCode', 'toReleaseCode'],
  },
};

export function createOntologyEvolutionTools(api: OntologyApi, actor: ActorContext): ToolDefinitionLike[] {
  const handlers: Readonly<Record<string, (input: Record<string, unknown>) => unknown>> = {
    ontology_evolution_save: (input) => {
      const evolution = parseEvolution(input.evolution);
      return api.saveEvolution(actor, {
        modelCode: requireString(input, 'modelCode'),
        elementType: requireElementType(input),
        elementKey: requireString(input, 'elementKey'),
        ...(evolution === undefined ? {} : { evolution }),
      });
    },
    ontology_runtime_artifact_get: (input) => {
      const releaseCode = optionalString(input, 'releaseCode');
      return api.getRuntimeArtifact(actor, {
        modelCode: requireString(input, 'modelCode'),
        ...(releaseCode === undefined ? {} : { releaseCode }),
      });
    },
    ontology_runtime_artifact_export: (input) => {
      const releaseCode = optionalString(input, 'releaseCode');
      return api.exportRuntimeArtifact(actor, {
        modelCode: requireString(input, 'modelCode'),
        ...(releaseCode === undefined ? {} : { releaseCode }),
      });
    },
    ontology_release_diff: (input) =>
      api.diffReleases(actor, {
        modelCode: requireString(input, 'modelCode'),
        fromReleaseCode: requireString(input, 'fromReleaseCode'),
        toReleaseCode: requireString(input, 'toReleaseCode'),
      }),
    ontology_impact_analyze: (input) =>
      api.analyzeImpact(actor, {
        modelCode: requireString(input, 'modelCode'),
        fromReleaseCode: requireString(input, 'fromReleaseCode'),
        toReleaseCode: requireString(input, 'toReleaseCode'),
      }),
  };

  const specs: OntologyToolSpec[] = ONTOLOGY_EVOLUTION_TOOLS.map((tool) => ({
    name: tool.toolName,
    description: tool.description,
    behaviorRef: tool.behaviorRef,
    parameters: PARAMETERS[tool.toolName] ?? { type: 'object', properties: {}, required: [] },
    handler: (input) => (handlers[tool.toolName] as (input: Record<string, unknown>) => unknown)(input),
  }));
  return specs.map(adaptOntologyTool);
}
