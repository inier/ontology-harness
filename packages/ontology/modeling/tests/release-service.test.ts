import { beforeEach, describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  InMemoryEventSink,
  ONTOLOGY_RELEASE_INVALIDATED,
  isDomainError,
} from '@ontology-harness/contracts';
import { OntologyApi } from '../src/api/ontology-api.js';
import type { SemanticEntryRecord } from '../src/models/semantic-entry.js';
import { createMemoryStore, type MemoryOntologyStore, type OntologyStore, type Repository } from '../src/repository/repository.js';
import { OntologyReleaseService, parseVersionSnapshot } from '../src/services/ontology-release-service.js';
import { ACTOR, VALID_ELEMENTS, createDraft, createPublished, createValidated } from './helpers.js';

let store: MemoryOntologyStore;
let sink: InMemoryEventSink;
let api: OntologyApi;

beforeEach(() => {
  store = createMemoryStore();
  sink = new InMemoryEventSink();
  api = new OntologyApi(store, sink);
});

function codeOf(action: () => unknown): string {
  try {
    action();
  } catch (error) {
    return isDomainError(error) ? error.code : String(error);
  }
  return 'NO_ERROR';
}

describe('R-06 + FUNC-03 + B-01/B-02 发布链路', () => {
  it('校验通过后发布：版本可用、语义条目有效、模型已发布并回填版本号', () => {
    const model = createValidated(api);
    const result = api.publishModel(ACTOR, { modelCode: model.modelCode, releaseVersionNo: 'v1.0', releaseNote: '首次发布' });
    expect(result.model.currentStatus).toBe('已发布');
    expect(result.model.currentVersionNo).toBe('v1.0');
    expect(result.release.releaseStatus).toBe('可用');
    expect(result.release.releaseVersionNo).toBe('v1.0');
    expect(result.release.releaseNote).toBe('首次发布');
    expect(result.release.releaseTime).toBe('2026-01-01T00:00:00.000Z');
    expect(result.release.releaseCode.startsWith('REL_')).toBe(true);
    expect(result.semanticEntryCount).toBe(8);

    const entries = store.entries.list();
    expect(entries).toHaveLength(8);
    expect(entries.every((entry) => entry.entryStatus === '有效')).toBe(true);
    expect(entries.every((entry) => entry.releaseCode === result.release.releaseCode)).toBe(true);
    expect(entries.every((entry) => entry.modelCode === model.modelCode)).toBe(true);
    expect(new Set(entries.map((entry) => entry.elementType)).size).toBe(6);
    expect(entries.find((entry) => entry.semanticKey === 'Supplier')?.semanticName).toBe('供应商');
  });

  it.each(['未校验', '不通过'] as const)('最近校验结论=%s 时阻止发布', (conclusion) => {
    const model = createDraft(api);
    if (conclusion === '不通过') {
      api.validateModel(ACTOR, { modelCode: model.modelCode });
      // 构造不通过：注入悬空函数引用后重新校验
      const current = store.models.list()[0]!;
      store.models.update({
        ...current,
        elementDefinitions: [
          ...current.elementDefinitions,
          {
            ...current.elementDefinitions[0]!,
            id: 'elem_bad',
            definitionCode: 'DEF_BAD',
            elementType: '函数',
            elementKey: 'badFn',
            elementName: '悬空函数',
            relatedDefKey: 'Ghost',
            parentDefKey: undefined,
          },
        ],
      });
      api.validateModel(ACTOR, { modelCode: model.modelCode });
    }
    expect(codeOf(() => api.publishModel(ACTOR, { modelCode: model.modelCode, releaseVersionNo: 'v1.0' }))).toBe(
      ERROR_CODES.R06,
    );
    expect(store.releases.listAll()).toEqual([]);
    expect(store.entries.listAll()).toEqual([]);
  });

  it('已归档模型阻止发布', () => {
    const model = createValidated(api);
    api.archiveModel(ACTOR, { modelCode: model.modelCode });
    expect(() => api.publishModel(ACTOR, { modelCode: model.modelCode, releaseVersionNo: 'v1.0' })).toThrowError(
      '本体发布准入校验不通过：本体模型状态必须为草稿或已发布，且最近一次校验结论必须为通过',
    );
  });

  it('无元素定义时阻止发布（ONE_OR_MORE 基数）', () => {
    const model = api.createModel(ACTOR, { modelName: '空模型', businessDomain: '供应链' });
    store.models.update({ ...store.models.list()[0]!, latestValidationResult: '通过' });
    expect(() => api.publishModel(ACTOR, { modelCode: model.modelCode, releaseVersionNo: 'v1.0' })).toThrowError(
      '本体模型至少需要一个本体元素定义',
    );
  });

  it('发布版本号为空时拒绝', () => {
    const model = createValidated(api);
    expect(() => api.publishModel(ACTOR, { modelCode: model.modelCode, releaseVersionNo: ' ' })).toThrowError(
      '发布版本号不能为空',
    );
  });

  it('INV-04 重复版本号拒绝且模型状态回滚', () => {
    const model = createValidated(api);
    api.publishModel(ACTOR, { modelCode: model.modelCode, releaseVersionNo: 'v1.0' });
    expect(codeOf(() => api.publishModel(ACTOR, { modelCode: model.modelCode, releaseVersionNo: 'v1.0' }))).toBe(
      ERROR_CODES.INV_04,
    );
    expect(store.releases.list()).toHaveLength(1);
    expect(store.models.list()[0]?.currentVersionNo).toBe('v1.0');
  });

  it('INV-06 跨元素类型同标识导致 B-02 失败，发布整体回滚', () => {
    const model = api.createModel(ACTOR, {
      modelName: '跨类型同标识',
      businessDomain: '供应链',
      elementDefinitions: [
        ...VALID_ELEMENTS,
        { elementType: '属性类型', elementKey: 'Supplier', elementName: '与对象同标识的属性', definitionContent: 'x' },
      ],
    });
    const validation = api.validateModel(ACTOR, { modelCode: model.modelCode });
    expect(validation.validationConclusion).toBe('通过');
    expect(codeOf(() => api.publishModel(ACTOR, { modelCode: model.modelCode, releaseVersionNo: 'v1.0' }))).toBe(
      ERROR_CODES.INV_06,
    );
    expect(store.releases.listAll()).toEqual([]);
    expect(store.entries.listAll()).toEqual([]);
    const rolledBack = store.models.list()[0]!;
    expect(rolledBack.currentStatus).toBe('草稿');
    expect(rolledBack.currentVersionNo).toBeUndefined();
    expect(rolledBack.latestValidationResult).toBe('通过');
  });

  it('版本快照不可变：发布后修改元素不影响旧快照', () => {
    const model = createValidated(api);
    const { release } = api.publishModel(ACTOR, { modelCode: model.modelCode, releaseVersionNo: 'v1.0' });
    const snapshotBefore = release.versionSnapshot;
    api.saveElements(ACTOR, {
      modelCode: model.modelCode,
      elementDefinitions: [
        { elementType: '对象类型', elementKey: 'Extra', elementName: '新增对象', definitionContent: 'x' },
      ],
    });
    const storedRelease = store.releases.list()[0]!;
    expect(storedRelease.versionSnapshot).toBe(snapshotBefore);
    const snapshot = parseVersionSnapshot(storedRelease);
    expect(snapshot.elementDefinitions).toHaveLength(8);
    expect(snapshot.releaseVersionNo).toBe('v1.0');
    expect(snapshot.compiledSchema.entityTypes).toHaveLength(2);
    expect(snapshot.compiledSchema.actionTypes[0]?.participatesInExtraction).toBe(false);
  });

  it('再次发布保留历史版本与历史语义条目', () => {
    const model = createValidated(api);
    const first = api.publishModel(ACTOR, { modelCode: model.modelCode, releaseVersionNo: 'v1.0' });
    const second = api.publishModel(ACTOR, { modelCode: model.modelCode, releaseVersionNo: 'v1.1' });
    expect(second.model.currentStatus).toBe('已发布');
    expect(second.model.currentVersionNo).toBe('v1.1');
    expect(store.releases.list()).toHaveLength(2);
    expect(store.entries.list()).toHaveLength(16);
    expect(first.release.releaseStatus).toBe('可用');
    expect(store.releases.list().find((item) => item.releaseCode === first.release.releaseCode)?.releaseStatus).toBe('可用');
  });
});

describe('FUNC-27 + B-05 + B-06 事件', () => {
  it('下线：可用→已停用，语义条目失效，发出 B-06 事件', () => {
    const { release } = createPublished(api);
    const result = api.transitionRelease(ACTOR, { releaseCode: release.releaseCode, action: '下线' });
    expect(result.releaseStatus).toBe('已停用');
    expect(result.invalidatedEntryCount).toBe(8);
    expect(store.entries.list().every((entry) => entry.entryStatus === '失效')).toBe(true);
    expect(sink.events).toHaveLength(1);
    expect(sink.events[0]).toMatchObject({
      eventName: ONTOLOGY_RELEASE_INVALIDATED,
      behaviorRef: 'B-06',
      triggeredBy: 'FUNC-27',
      releaseCode: release.releaseCode,
      releaseStatus: '已停用',
    });
  });

  it('归档：可用→已归档；已停用→已归档', () => {
    const { release } = createPublished(api);
    expect(api.transitionRelease(ACTOR, { releaseCode: release.releaseCode, action: '归档' }).releaseStatus).toBe('已归档');
    const second = api.publishModel(ACTOR, { modelCode: release.modelCode, releaseVersionNo: 'v1.1' });
    api.transitionRelease(ACTOR, { releaseCode: second.release.releaseCode, action: '下线' });
    expect(api.transitionRelease(ACTOR, { releaseCode: second.release.releaseCode, action: '归档' }).releaseStatus).toBe('已归档');
    expect(sink.events.map((event) => event.triggeredBy)).toEqual(['FUNC-27', 'FUNC-27', 'FUNC-27']);
  });

  it('已停用再下线、已归档任何迁移均拒绝', () => {
    const { release } = createPublished(api);
    api.transitionRelease(ACTOR, { releaseCode: release.releaseCode, action: '下线' });
    expect(() => api.transitionRelease(ACTOR, { releaseCode: release.releaseCode, action: '下线' })).toThrowError(
      '本体发布版本不允许从「已停用」迁移到「已停用」',
    );
    api.transitionRelease(ACTOR, { releaseCode: release.releaseCode, action: '归档' });
    expect(() => api.transitionRelease(ACTOR, { releaseCode: release.releaseCode, action: '下线' })).toThrowError(
      '本体发布版本不允许从「已归档」迁移到「已停用」',
    );
    expect(() => api.transitionRelease(ACTOR, { releaseCode: release.releaseCode, action: '归档' })).toThrowError(
      '本体发布版本不允许从「已归档」迁移到「已归档」',
    );
  });

  it('未知发布版本报 NOT_FOUND', () => {
    expect(codeOf(() => api.transitionRelease(ACTOR, { releaseCode: 'REL_不存在', action: '下线' }))).toBe(
      ERROR_CODES.NOT_FOUND,
    );
  });

  it('B-05 中途失败时发布版本与语义条目全部还原', () => {
    const { release } = createPublished(api);
    let updateCalls = 0;
    const failingEntries: Repository<SemanticEntryRecord> = {
      insert: (record) => store.entries.insert(record),
      get: (id) => store.entries.get(id),
      list: () => store.entries.list(),
      listAll: () => store.entries.listAll(),
      replaceAll: (records) => store.entries.replaceAll(records),
      update: (record) => {
        updateCalls += 1;
        if (updateCalls === 2) throw new Error('语义条目联动失败');
        return store.entries.update(record);
      },
    };
    const failingStore: OntologyStore = {
      models: store.models,
      validations: store.validations,
      releases: store.releases,
      entries: failingEntries,
      transaction: (work) => store.transaction(() => work(failingStore)),
    };
    const failingApi = new OntologyApi(failingStore, sink);
    expect(() => failingApi.transitionRelease(ACTOR, { releaseCode: release.releaseCode, action: '下线' })).toThrowError(
      '语义条目联动失败',
    );
    expect(store.releases.list()[0]?.releaseStatus).toBe('可用');
    expect(store.entries.list().every((entry) => entry.entryStatus === '有效')).toBe(true);
    expect(sink.events).toEqual([]);
  });
});

describe('FUNC-04 + B-04/B-05 归档联动', () => {
  it('草稿归档无版本联动', () => {
    const model = createDraft(api);
    const result = api.archiveModel(ACTOR, { modelCode: model.modelCode });
    expect(result.model.currentStatus).toBe('已归档');
    expect(result.archivedReleaseCodes).toEqual([]);
    expect(result.invalidatedEntryCount).toBe(0);
    expect(sink.events).toEqual([]);
  });

  it('已发布模型归档：全部版本归档、语义条目全失效、逐版本发出 B-06 事件', () => {
    const model = createValidated(api);
    const first = api.publishModel(ACTOR, { modelCode: model.modelCode, releaseVersionNo: 'v1.0' });
    api.transitionRelease(ACTOR, { releaseCode: first.release.releaseCode, action: '下线' });
    api.publishModel(ACTOR, { modelCode: model.modelCode, releaseVersionNo: 'v1.1' });
    sink.events.length = 0;

    const result = api.archiveModel(ACTOR, { modelCode: model.modelCode });
    expect(result.model.currentStatus).toBe('已归档');
    expect(result.archivedReleaseCodes).toHaveLength(2);
    expect(result.invalidatedEntryCount).toBe(8);
    expect(store.releases.list().every((release) => release.releaseStatus === '已归档')).toBe(true);
    expect(store.entries.list().every((entry) => entry.entryStatus === '失效')).toBe(true);
    expect(sink.events).toHaveLength(2);
    expect(sink.events.every((event) => event.triggeredBy === 'B-04')).toBe(true);
  });

  it('已归档模型重复归档拒绝，归档后只读', () => {
    const model = createValidated(api);
    api.publishModel(ACTOR, { modelCode: model.modelCode, releaseVersionNo: 'v1.0' });
    api.archiveModel(ACTOR, { modelCode: model.modelCode });
    expect(() => api.archiveModel(ACTOR, { modelCode: model.modelCode })).toThrowError(
      '本体模型不允许从「已归档」迁移到「已归档」',
    );
    expect(() => api.validateModel(ACTOR, { modelCode: model.modelCode })).toThrowError(
      '本体模型已归档，不可编辑、不可校验、不可发布',
    );
    expect(() => api.exportYaml(ACTOR, { modelCode: model.modelCode, source: '草稿定义' })).toThrowError(
      '已归档的本体模型不允许导出本体定义',
    );
  });
});

describe('系统行为前置条件守卫', () => {
  it('B-02 仅允许可用版本登记条目', () => {
    const { release } = createPublished(api);
    const service = new OntologyReleaseService(store, sink);
    const offlineRelease = { ...release, releaseStatus: '已停用' as const };
    expect(() => service.registerSemanticEntries(ACTOR, offlineRelease, [])).toThrowError(
      '仅可用的本体发布版本允许登记语义注册表条目',
    );
  });

  it('B-05 仅允许已停用/已归档版本失效条目', () => {
    const { release } = createPublished(api);
    expect(() => new OntologyReleaseService(store, sink).invalidateEntries(ACTOR, release, 'B-05')).toThrowError(
      '仅已停用或已归档的发布版本允许失效语义注册表条目',
    );
  });

  it('B-04 仅允许已归档模型联动归档版本', () => {
    const model = createValidated(api);
    expect(() => new OntologyReleaseService(store, sink).archiveReleasesOfModel(ACTOR, model.modelCode)).toThrowError(
      '仅已归档的本体模型允许联动归档其发布版本',
    );
  });

  it('B-04 跳过已归档版本，保持幂等', () => {
    const model = createValidated(api);
    const { release } = api.publishModel(ACTOR, { modelCode: model.modelCode, releaseVersionNo: 'v1.0' });
    api.transitionRelease(ACTOR, { releaseCode: release.releaseCode, action: '归档' });
    api.archiveModel(ACTOR, { modelCode: model.modelCode });
    const before = store.releases.list()[0]!;
    const again = new OntologyReleaseService(store, sink).archiveReleasesOfModel(ACTOR, model.modelCode);
    expect(again.archivedReleaseCodes).toEqual([]);
    expect(store.releases.list()[0]).toEqual(before);
  });
});