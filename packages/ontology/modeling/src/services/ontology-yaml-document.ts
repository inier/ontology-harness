import {
  DomainError,
  ELEMENT_TYPES,
  ENABLED_STATUSES,
  ERROR_CODES,
  type ElementType,
  type EnabledStatus,
} from '@ontology-harness/contracts';
import type { ElementInput } from '../dtos/index.js';
import type { OntologyElementDefinition, OntologyModelRecord } from '../models/ontology-model.js';
import { parseRestrictedYaml, stringifyRestrictedYaml } from './ontology-yaml-codec.js';

export interface OntologyYamlModelHeader {
  modelCode?: string;
  modelName: string;
  businessDomain: string;
  modelDescription?: string;
  businessOwner?: string;
}

export interface OntologyYamlDocument {
  model: OntologyYamlModelHeader;
  elementDefinitions: ElementInput[];
}

const YAML_HEADER = '# ontology-harness 本体定义（受限 YAML 子集，语义源为 yaml/ 七模型）';

function fail(message: string, attribute?: string): DomainError {
  return new DomainError(
    ERROR_CODES.INVALID_YAML,
    message,
    attribute === undefined ? {} : { attribute },
  );
}

function asRecord(value: unknown, message: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw fail(message);
  }
  return value as Record<string, unknown>;
}

function requiredString(source: Record<string, unknown>, key: string): string {
  const value = source[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw fail(`YAML 字段「${key}」必须是非空字符串`, key);
  }
  return value;
}

function optionalString(source: Record<string, unknown>, key: string): string | undefined {
  const value = source[key];
  if (value === null || value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw fail(`YAML 字段「${key}」必须是字符串`, key);
  }
  return value.length === 0 ? undefined : value;
}

function optionalNumber(source: Record<string, unknown>, key: string): number | undefined {
  const value = source[key];
  if (value === null || value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw fail(`YAML 字段「${key}」必须是数字`, key);
  }
  return value;
}

function toElementInput(value: unknown, index: number): ElementInput {
  const source = asRecord(value, `YAML 第 ${index + 1} 个元素定义必须是映射`);
  const elementType = requiredString(source, 'elementType');
  if (!ELEMENT_TYPES.includes(elementType as ElementType)) {
    throw fail(`YAML 元素类型「${elementType}」不在模型枚举范围内`, 'elementType');
  }
  const enabledStatus = optionalString(source, 'enabledStatus');
  if (enabledStatus !== undefined && !ENABLED_STATUSES.includes(enabledStatus as EnabledStatus)) {
    throw fail(`YAML 启用状态「${enabledStatus}」不在模型枚举范围内`, 'enabledStatus');
  }
  const definitionCode = optionalString(source, 'definitionCode');
  const parentDefKey = optionalString(source, 'parentDefKey');
  const relatedDefKey = optionalString(source, 'relatedDefKey');
  const sortOrder = optionalNumber(source, 'sortOrder');
  return {
    ...(definitionCode === undefined ? {} : { definitionCode }),
    elementType: elementType as ElementType,
    elementKey: requiredString(source, 'elementKey'),
    elementName: requiredString(source, 'elementName'),
    ...(parentDefKey === undefined ? {} : { parentDefKey }),
    ...(relatedDefKey === undefined ? {} : { relatedDefKey }),
    definitionContent: requiredString(source, 'definitionContent'),
    ...(enabledStatus === undefined ? {} : { enabledStatus: enabledStatus as EnabledStatus }),
    ...(sortOrder === undefined ? {} : { sortOrder }),
  };
}

export function decodeOntologyYaml(text: string): OntologyYamlDocument {
  const root = asRecord(parseRestrictedYaml(text), 'YAML 顶层必须是包含 model 与 elementDefinitions 的映射');
  const modelSource = asRecord(root.model, 'YAML 缺少 model 映射');
  const rawElements = root.elementDefinitions;
  if (rawElements !== null && rawElements !== undefined && !Array.isArray(rawElements)) {
    throw fail('YAML elementDefinitions 必须是序列', 'elementDefinitions');
  }
  const elements = (rawElements ?? []) as unknown[];

  const modelCode = optionalString(modelSource, 'modelCode');
  const modelDescription = optionalString(modelSource, 'modelDescription');
  const businessOwner = optionalString(modelSource, 'businessOwner');
  return {
    model: {
      ...(modelCode === undefined ? {} : { modelCode }),
      modelName: requiredString(modelSource, 'modelName'),
      businessDomain: requiredString(modelSource, 'businessDomain'),
      ...(modelDescription === undefined ? {} : { modelDescription }),
      ...(businessOwner === undefined ? {} : { businessOwner }),
    },
    elementDefinitions: elements.map(toElementInput),
  };
}

function elementToYaml(element: OntologyElementDefinition | ElementInput): Record<string, unknown> {
  return {
    definitionCode: 'definitionCode' in element ? element.definitionCode : undefined,
    elementType: element.elementType,
    elementKey: element.elementKey,
    elementName: element.elementName,
    parentDefKey: element.parentDefKey,
    relatedDefKey: element.relatedDefKey,
    definitionContent: element.definitionContent,
    enabledStatus: element.enabledStatus,
    sortOrder: element.sortOrder,
  };
}

export function encodeOntologyYaml(
  header: OntologyYamlModelHeader,
  elements: readonly (OntologyElementDefinition | ElementInput)[],
): string {
  const document = {
    model: {
      modelCode: header.modelCode,
      modelName: header.modelName,
      businessDomain: header.businessDomain,
      modelDescription: header.modelDescription,
      businessOwner: header.businessOwner,
    },
    elementDefinitions: elements.map(elementToYaml),
  };
  return `${YAML_HEADER}\n${stringifyRestrictedYaml(document)}`;
}

export function encodeModelYaml(model: OntologyModelRecord): string {
  return encodeOntologyYaml(
    {
      modelCode: model.modelCode,
      modelName: model.modelName,
      businessDomain: model.businessDomain,
      modelDescription: model.modelDescription,
      businessOwner: model.businessOwner,
    },
    model.elementDefinitions.filter((element) => element.flag === 0),
  );
}