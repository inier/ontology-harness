import { beforeEach, describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  isDomainError,
  type OntologyRuntimeArtifactView,
  type ToolDefinitionLike,
} from '@ontology-harness/contracts';
import { createOntologyEvolutionTools } from '../src/api/evolution-tools.js';
import { OntologyApi } from '../src/api/ontology-api.js';
import { createOntologyTools } from '../src/api/tools.js';
import type { ElementInput } from '../src/dtos/index.js';
import type { OntologyElementDefinition, OntologyModelRecord } from '../src/models/ontology-model.js';
import { createMemoryStore, type MemoryOntologyStore } from '../src/repository/repository.js';
import { ACTOR, VALID_ELEMENTS } from './helpers.js';

let store: MemoryOntologyStore;
let api: OntologyApi;
let tools: ToolDefinitionLike[];
let evolutionTools: ToolDefinitionLike[];

beforeEach(() => {
  store = createMemoryStore();
  api = new OntologyApi(store);
  tools = createOntologyTools(api, ACTOR);
  evolutionTools = createOntologyEvolutionTools(api, ACTOR);
});

function tool(name: string): ToolDefinitionLike {
  const found = [...tools, ...evolutionTools].find((item) => item.name === name);
  if (!found) throw new Error(`工具未注册：${name}`);
  return found;
}

function newModel(modelName = '供应链本体'): OntologyModelRecord {
  return tool('ontology_model_save').handler({
    modelName,
    businessDomain: '供应链',
  }) as OntologyModelRecord;
}

function saveElements(
  modelCode: string,
  elementDefinitions: unknown[],
  mode?: string,
): OntologyModelRecord {
  return tool('ontology_element_save').handler({
    modelCode,
    elementDefinitions,
    ...(mode === undefined ? {} : { mode }),
  }) as OntologyModelRecord;
}

function elementOf(model: OntologyModelRecord, elementKey: string): OntologyElementDefinition {
  const found = model.elementDefinitions.find(
    (element) => element.elementKey === elementKey && element.flag === 0,
  );
  if (!found) throw new Error(`元素不存在：${elementKey}`);
  return found;
}

function errorOf(action: () => unknown): { code: string; attribute: unknown } {
  try {
    action();
  } catch (error) {
    if (!isDomainError(error)) throw error;
    return { code: error.code, attribute: error.details['attribute'] };
  }
  throw new Error('期望抛出领域异常，实际正常返回');
}

const SUPPLIER = VALID_ELEMENTS[0] as ElementInput;

describe('SUPP-EVAL-05 element_save 工具透传演化标记', () => {
  it('新建元素时别名/废弃/替代/变更说明/生效版本逐字落库', () => {
    const model = newModel();
    const saved = saveElements(model.modelCode, [
      {
        ...SUPPLIER,
        evolution: {
          aliases: ['Vendor', 'Acme'],
          deprecated: true,
          supersededBy: 'Material',
          changeSummary: '标识重命名',
          effectiveRelease: 'v2.0',
        },
      },
      VALID_ELEMENTS[1],
    ]);
    expect(elementOf(saved, 'Supplier').evolution).toEqual({
      deprecated: true,
      supersededBy: 'Material',
      aliases: ['Acme', 'Vendor'],
      changeSummary: '标识重命名',
      effectiveRelease: 'v2.0',
    });
  });

  it('维护既有元素时未给 evolution 保持原标记', () => {
    const model = newModel();
    saveElements(model.modelCode, [
      { ...SUPPLIER, evolution: { aliases: ['Vendor'] } },
      VALID_ELEMENTS[1],
    ]);
    const updated = saveElements(model.modelCode, [
      { ...SUPPLIER, elementName: '供应商（改名）' },
    ]);
    expect(elementOf(updated, 'Supplier').evolution).toEqual({ aliases: ['Vendor'] });
    expect(elementOf(updated, 'Supplier').elementName).toBe('供应商（改名）');
  });

  it('给空对象 evolution 表示清除全部标记', () => {
    const model = newModel();
    saveElements(model.modelCode, [
      { ...SUPPLIER, evolution: { aliases: ['Vendor'], deprecated: true } },
      VALID_ELEMENTS[1],
    ]);
    const cleared = saveElements(model.modelCode, [{ ...SUPPLIER, evolution: {} }]);
    expect(elementOf(cleared, 'Supplier').evolution).toBeUndefined();
  });

  it('不传 evolution 的既有调用方返回值不含该键', () => {
    const model = newModel();
    const saved = saveElements(model.modelCode, VALID_ELEMENTS);
    expect(saved.elementDefinitions).toHaveLength(8);
    for (const element of saved.elementDefinitions) {
      expect(Object.hasOwn(element, 'evolution')).toBe(false);
    }
  });

  it('evolution 不是对象时按必填字段异常拒绝并指明属性', () => {
    const model = newModel();
    for (const value of ['Vendor', 3, true, ['Vendor']]) {
      const error = errorOf(() =>
        saveElements(model.modelCode, [{ ...SUPPLIER, evolution: value }]),
      );
      expect(error.code).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
      expect(error.attribute).toBe('evolution');
    }
    expect(store.models.list()[0]?.elementDefinitions).toHaveLength(0);
  });

  it('aliases 不是字符串数组时拒绝并指明属性', () => {
    const model = newModel();
    for (const value of ['Vendor', { key: 'Vendor' }, ['Vendor', 3]]) {
      const error = errorOf(() =>
        saveElements(model.modelCode, [{ ...SUPPLIER, evolution: { aliases: value } }]),
      );
      expect(error.code).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
      expect(error.attribute).toBe('aliases');
    }
  });

  it('deprecated 不是布尔值时拒绝并指明属性', () => {
    const model = newModel();
    const error = errorOf(() =>
      saveElements(model.modelCode, [{ ...SUPPLIER, evolution: { deprecated: 'true' } }]),
    );
    expect(error.code).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
    expect(error.attribute).toBe('deprecated');
  });

  it('element_save 与 evolution_save 两条入口写同一标记得到的记录一致', () => {
    const viaElements = newModel();
    saveElements(viaElements.modelCode, [
      { ...SUPPLIER, evolution: { aliases: ['Vendor'], changeSummary: '补充别名' } },
      VALID_ELEMENTS[1],
    ]);
    const viaEvolution = newModel('供应链本体对照');
    saveElements(viaEvolution.modelCode, VALID_ELEMENTS);
    tool('ontology_evolution_save').handler({
      modelCode: viaEvolution.modelCode,
      elementType: '对象类型',
      elementKey: 'Supplier',
      evolution: { aliases: ['Vendor'], changeSummary: '补充别名' },
    });
    const left = elementOf(store.models.list()[0] as OntologyModelRecord, 'Supplier');
    const right = elementOf(store.models.list()[1] as OntologyModelRecord, 'Supplier');
    expect(left.evolution).toEqual(right.evolution);
  });

  it('工具入口写入的别名与废弃标记经发布冻结进制品', () => {
    const model = newModel();
    saveElements(model.modelCode, [
      { ...SUPPLIER, evolution: { aliases: ['Vendor'] } },
      ...VALID_ELEMENTS.slice(1),
    ]);
    tool('ontology_model_validate').handler({ modelCode: model.modelCode });
    const published = tool('ontology_model_publish').handler({
      modelCode: model.modelCode,
      releaseVersionNo: 'v1.0',
    }) as { release: { releaseCode: string } };
    const view = tool('ontology_runtime_artifact_get').handler({
      modelCode: model.modelCode,
      releaseCode: published.release.releaseCode,
    }) as OntologyRuntimeArtifactView;
    const supplier = view.artifact.objectTypes.find((item) => item.objectKey === 'Supplier');
    expect(supplier?.evolution.aliases).toEqual(['Vendor']);
    expect(supplier?.evolution.deprecated).toBe(false);
    expect(view.artifact.lineage.releaseCode).toBe(published.release.releaseCode);
  });

  it('工具入口写入的替代关系同样受 EVO-01/EVO-02 约束', () => {
    const model = newModel();
    saveElements(model.modelCode, VALID_ELEMENTS);
    const selfRef = errorOf(() =>
      saveElements(model.modelCode, [
        { ...SUPPLIER, evolution: { supersededBy: 'Supplier' } },
      ]),
    );
    expect(selfRef.code).toBe(ERROR_CODES.EVOLUTION_REF_INVALID);
    const cycle = errorOf(() =>
      saveElements(model.modelCode, [
        { ...SUPPLIER, evolution: { supersededBy: 'Material' } },
        { ...VALID_ELEMENTS[1], evolution: { supersededBy: 'Supplier' } },
      ]),
    );
    expect(cycle.code).toBe(ERROR_CODES.EVOLUTION_CYCLE);
    expect(elementOf(store.models.list()[0] as OntologyModelRecord, 'Supplier').evolution).toBeUndefined();
  });
});
