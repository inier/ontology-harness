import type { ElementType } from '@ontology-harness/contracts';
import {
  activeElements,
  parseLinkEndpoints,
  parseRelatedKeys,
  type OntologyElementDefinition,
  type OntologyModelRecord,
} from '../models/ontology-model.js';

/** 参与知识抽取的元素类型（C-04：操作类型与函数只保留定义元数据） */
export const EXTRACTION_ELEMENT_TYPES: readonly ElementType[] = ['对象类型', '属性类型', '链接类型', '接口'];

export interface CompiledProperty {
  propertyKey: string;
  propertyName: string;
  ownerObjectKey?: string;
  definitionContent: string;
  enabledStatus: string;
}

export interface CompiledEntityType {
  objectKey: string;
  objectName: string;
  definitionContent: string;
  enabledStatus: string;
  properties: CompiledProperty[];
  implementedInterfaces: string[];
}

export interface CompiledRelationType {
  linkKey: string;
  linkName: string;
  sourceObjectKey: string;
  targetObjectKey: string;
  definitionContent: string;
  enabledStatus: string;
}

export interface CompiledInterface {
  interfaceKey: string;
  interfaceName: string;
  ownerObjectKey?: string;
  definitionContent: string;
  enabledStatus: string;
}

export interface CompiledKineticElement {
  elementKey: string;
  elementName: string;
  ownerObjectKey?: string;
  referencedKeys: string[];
  definitionContent: string;
  enabledStatus: string;
  /** 操作类型/函数不参与抽取，只保留定义元数据 */
  participatesInExtraction: false;
}

export interface CompiledOntologySchema {
  modelCode: string;
  modelName: string;
  entityTypes: CompiledEntityType[];
  relationTypes: CompiledRelationType[];
  interfaces: CompiledInterface[];
  actionTypes: CompiledKineticElement[];
  functions: CompiledKineticElement[];
  extractionElementTypes: readonly ElementType[];
}

function toProperty(element: OntologyElementDefinition): CompiledProperty {
  return {
    propertyKey: element.elementKey,
    propertyName: element.elementName,
    ownerObjectKey: element.parentDefKey,
    definitionContent: element.definitionContent,
    enabledStatus: element.enabledStatus,
  };
}

function toKinetic(element: OntologyElementDefinition): CompiledKineticElement {
  return {
    elementKey: element.elementKey,
    elementName: element.elementName,
    ownerObjectKey: element.parentDefKey,
    referencedKeys: parseRelatedKeys(element.relatedDefKey),
    definitionContent: element.definitionContent,
    enabledStatus: element.enabledStatus,
    participatesInExtraction: false,
  };
}

/**
 * 编译本体定义为抽取 Schema（需求 1.2.4 C-04 / Palantir Ontology 口径）：
 * 对象类型→实体类型，属性类型→实体属性，链接类型→关系类型，接口→接口契约；
 * 操作类型与函数保留元数据但不参与抽取。
 */
export function compileOntologySchema(model: OntologyModelRecord): CompiledOntologySchema {
  const elements = activeElements(model);
  const properties = elements.filter((element) => element.elementType === '属性类型');

  const entityTypes: CompiledEntityType[] = elements
    .filter((element) => element.elementType === '对象类型')
    .map((object) => ({
      objectKey: object.elementKey,
      objectName: object.elementName,
      definitionContent: object.definitionContent,
      enabledStatus: object.enabledStatus,
      properties: properties
        .filter((property) => property.parentDefKey === object.elementKey)
        .map(toProperty),
      implementedInterfaces: elements
        .filter(
          (element) => element.elementType === '接口' && element.parentDefKey === object.elementKey,
        )
        .map((element) => element.elementKey),
    }));

  const relationTypes: CompiledRelationType[] = elements
    .filter((element) => element.elementType === '链接类型')
    .map((link) => {
      const endpoints = parseLinkEndpoints(link.relatedDefKey) ?? ['', ''];
      return {
        linkKey: link.elementKey,
        linkName: link.elementName,
        sourceObjectKey: endpoints[0],
        targetObjectKey: endpoints[1],
        definitionContent: link.definitionContent,
        enabledStatus: link.enabledStatus,
      };
    });

  const interfaces: CompiledInterface[] = elements
    .filter((element) => element.elementType === '接口')
    .map((element) => ({
      interfaceKey: element.elementKey,
      interfaceName: element.elementName,
      ownerObjectKey: element.parentDefKey,
      definitionContent: element.definitionContent,
      enabledStatus: element.enabledStatus,
    }));

  return {
    modelCode: model.modelCode,
    modelName: model.modelName,
    entityTypes,
    relationTypes,
    interfaces,
    actionTypes: elements.filter((element) => element.elementType === '操作类型').map(toKinetic),
    functions: elements.filter((element) => element.elementType === '函数').map(toKinetic),
    extractionElementTypes: EXTRACTION_ELEMENT_TYPES,
  };
}