import { describe, expect, it } from 'vitest';
import { ERROR_CODES, createBaseRecord, markDeleted } from '@ontology-harness/contracts';
import {
  MODEL_TRANSITIONS,
  activeElements,
  assertModelMutable,
  assertModelTransition,
  parseLinkEndpoints,
  parseRelatedKeys,
  type OntologyModelRecord,
} from '../src/models/ontology-model.js';
import {
  RELEASE_TRANSITIONS,
  assertReleaseNotDeleted,
  assertReleaseTransition,
  type OntologyReleaseRecord,
} from '../src/models/ontology-release.js';
import { ENTRY_TRANSITIONS, assertEntryTransition } from '../src/models/semantic-entry.js';
import {
  deserializeValidationReport,
  serializeValidationReport,
} from '../src/models/ontology-validation.js';

function model(status: OntologyModelRecord['currentStatus']): OntologyModelRecord {
  return {
    ...createBaseRecord({ actorId: 'tester' }, 'model'),
    modelCode: 'MDL_1',
    modelName: '供应链本体',
    businessDomain: '供应链',
    currentStatus: status,
    latestValidationResult: '未校验',
    elementDefinitions: [],
  };
}

function release(status: OntologyReleaseRecord['releaseStatus']): OntologyReleaseRecord {
  return {
    ...createBaseRecord({ actorId: 'tester' }, 'release'),
    releaseCode: 'REL_1',
    modelCode: 'MDL_1',
    releaseVersionNo: 'v1.0',
    versionSnapshot: '{}',
    releaseTime: '2026-01-01T00:00:00.000Z',
    releaseStatus: status,
  };
}

describe('本体模型状态机（需求 3.1.1）', () => {
  it('迁移表与需求一致，已归档为终态', () => {
    expect(MODEL_TRANSITIONS).toEqual({
      草稿: ['已发布', '已归档'],
      已发布: ['已发布', '已归档'],
      已归档: [],
    });
  });

  it.each([
    ['草稿', '已发布'],
    ['草稿', '已归档'],
    ['已发布', '已发布'],
    ['已发布', '已归档'],
  ] as const)('%s → %s 允许', (from, to) => {
    expect(() => assertModelTransition(from, to, 'FUNC-03')).not.toThrow();
  });

  it.each([
    ['草稿', '草稿'],
    ['已归档', '已发布'],
    ['已归档', '已归档'],
    ['已归档', '草稿'],
  ] as const)('%s → %s 拒绝', (from, to) => {
    expect(() => assertModelTransition(from, to, 'FUNC-03')).toThrowError(
      `本体模型不允许从「${from}」迁移到「${to}」`,
    );
    try {
      assertModelTransition(from, to, 'FUNC-03');
    } catch (error) {
      expect((error as { code: string }).code).toBe(ERROR_CODES.INVALID_STATE_TRANSITION);
    }
  });

  it('已归档模型只读', () => {
    expect(() => assertModelMutable(model('草稿'), 'FUNC-01')).not.toThrow();
    expect(() => assertModelMutable(model('已发布'), 'FUNC-02')).not.toThrow();
    expect(() => assertModelMutable(model('已归档'), 'FUNC-01')).toThrowError(
      '本体模型已归档，不可编辑、不可校验、不可发布',
    );
  });
});

describe('链接端点与多引用解析约定', () => {
  it('parseLinkEndpoints 解析两端并裁剪空白', () => {
    expect(parseLinkEndpoints('Supplier->Material')).toEqual(['Supplier', 'Material']);
    expect(parseLinkEndpoints(' Supplier -> Material ')).toEqual(['Supplier', 'Material']);
  });

  it.each([undefined, '', 'Supplier', 'A->B->C', '->B', 'A->'])('%s 视为非法端点', (value) => {
    expect(parseLinkEndpoints(value)).toBeUndefined();
  });

  it('parseRelatedKeys 拆分逗号分隔并忽略空项', () => {
    expect(parseRelatedKeys('a,b')).toEqual(['a', 'b']);
    expect(parseRelatedKeys(' a , , b ')).toEqual(['a', 'b']);
    expect(parseRelatedKeys('')).toEqual([]);
    expect(parseRelatedKeys(undefined)).toEqual([]);
  });

  it('activeElements 只返回未逻辑删除的元素', () => {
    const base = model('草稿');
    const element = {
      ...createBaseRecord({ actorId: 'tester' }, 'elem'),
      definitionCode: 'DEF_1',
      modelCode: 'MDL_1',
      elementType: '对象类型' as const,
      elementKey: 'Supplier',
      elementName: '供应商',
      definitionContent: '定义',
      enabledStatus: '启用' as const,
    };
    const withElements = {
      ...base,
      elementDefinitions: [element, markDeleted(element, { actorId: 'tester' })],
    };
    expect(activeElements(withElements)).toHaveLength(1);
  });
});

describe('发布版本状态机（需求 3.4.1）', () => {
  it('迁移表不可恢复为可用', () => {
    expect(RELEASE_TRANSITIONS).toEqual({
      可用: ['已停用', '已归档'],
      已停用: ['已归档'],
      已归档: [],
    });
  });

  it.each([
    ['可用', '已停用'],
    ['可用', '已归档'],
    ['已停用', '已归档'],
  ] as const)('%s → %s 允许', (from, to) => {
    expect(() => assertReleaseTransition(from, to, 'FUNC-27')).not.toThrow();
  });

  it.each([
    ['已停用', '已停用'],
    ['已停用', '可用'],
    ['已归档', '可用'],
    ['已归档', '已停用'],
  ] as const)('%s → %s 拒绝', (from, to) => {
    expect(() => assertReleaseTransition(from, to, 'FUNC-27')).toThrowError(
      `本体发布版本不允许从「${from}」迁移到「${to}」`,
    );
  });

  it('发布版本不允许删除', () => {
    expect(() => assertReleaseNotDeleted(release('可用'))).not.toThrow();
    expect(() => assertReleaseNotDeleted(markDeleted(release('已归档'), { actorId: 'tester' }))).toThrowError(
      '本体发布版本不允许删除，只能下线或归档',
    );
  });
});

describe('语义条目状态机与校验报告序列化', () => {
  it('有效→失效单向，不可恢复', () => {
    expect(ENTRY_TRANSITIONS).toEqual({ 有效: ['失效'], 失效: [] });
    expect(() => assertEntryTransition('有效', '失效', 'B-05')).not.toThrow();
    expect(() => assertEntryTransition('失效', '有效', 'B-05')).toThrowError(
      '语义注册表条目不允许从「失效」迁移到「有效」',
    );
  });

  it('校验报告 JSON 往返等价', () => {
    const items = [
      { checkItem: '元素结构完整性', passed: true, violations: [] },
      { checkItem: '接口实现一致性', passed: false, violations: ['接口缺少属性'] },
    ];
    expect(deserializeValidationReport(serializeValidationReport(items))).toEqual(items);
  });
});