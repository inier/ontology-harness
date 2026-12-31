import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryEventSink, schemaDigestPayload } from '@ontology-harness/contracts';
import { OntologyApi } from '../src/api/ontology-api.js';
import { createMemoryStore, type MemoryOntologyStore } from '../src/repository/repository.js';
import { PublishedReleaseExtractionSchemaAdapter } from '../src/services/ontology-extraction-schema-adapter.js';
import { compileOntologySchema } from '../src/services/ontology-schema-compiler.js';
import { parseVersionSnapshot } from '../src/services/ontology-release-service.js';
import { ACTOR, VALID_ELEMENTS, actorAt, createPublished, createValidated } from './helpers.js';

let store: MemoryOntologyStore;
let api: OntologyApi;
let adapter: PublishedReleaseExtractionSchemaAdapter;

beforeEach(() => {
  store = createMemoryStore();
  api = new OntologyApi(store, new InMemoryEventSink());
  adapter = new PublishedReleaseExtractionSchemaAdapter(store);
});

describe('B-09 抽取输入端口：只消费可用发布版本的编译 Schema', () => {
  it('草稿未发布时无可用版本，返回 null 供 R-05 降级跳过', () => {
    const model = createValidated(api);
    expect(adapter.resolveAvailableSchema(model.modelCode)).toBeNull();
  });

  it('未知模型编码返回 null，不抛错', () => {
    expect(adapter.resolveAvailableSchema('MDL_NOT_EXIST')).toBeNull();
    expect(adapter.resolveAvailableSchema('')).toBeNull();
  });

  it('发布后返回该版本的编译 Schema 快照与版本标识', () => {
    const published = createPublished(api);
    const snapshot = adapter.resolveAvailableSchema(published.model.modelCode);
    const compiled = parseVersionSnapshot(published.release).compiledSchema;
    expect(snapshot).not.toBeNull();
    expect(snapshot?.modelCode).toBe(published.model.modelCode);
    expect(snapshot?.modelName).toBe(published.model.modelName);
    expect(snapshot?.releaseCode).toBe(published.release.releaseCode);
    expect(snapshot?.releaseVersionNo).toBe('v1.0');
    expect(snapshot?.entityTypes).toEqual(compiled.entityTypes);
    expect(snapshot?.relationTypes).toEqual(compiled.relationTypes);
    expect(snapshot?.entityTypes.map((entity) => entity.objectKey)).toEqual(['Supplier', 'Material']);
    expect(snapshot?.relationTypes[0]?.linkKey).toBe('supplies');
    expect(snapshot?.relationTypes[0]?.sourceObjectKey).toBe('Supplier');
    expect(snapshot?.relationTypes[0]?.targetObjectKey).toBe('Material');
  });

  it('快照冻结：发布后维护草稿元素不影响已发布版本的抽取 Schema', () => {
    const published = createPublished(api);
    const frozen = adapter.resolveAvailableSchema(published.model.modelCode);
    api.saveElements(ACTOR, {
      modelCode: published.model.modelCode,
      mode: 'merge',
      elementDefinitions: [
        { elementType: '对象类型', elementKey: 'Warehouse', elementName: '仓库', definitionContent: '仓库对象类型' },
      ],
    });
    const afterDraftEdit = adapter.resolveAvailableSchema(published.model.modelCode);
    expect(afterDraftEdit).toEqual(frozen);
    expect(afterDraftEdit?.entityTypes.map((entity) => entity.objectKey)).toEqual(['Supplier', 'Material']);
    // 草稿侧编译结果已含新对象类型，证明适配器读的是发布快照而非当前草稿
    const draft = store.models.list().find((model) => model.modelCode === published.model.modelCode);
    expect(draft).toBeDefined();
    expect(compileOntologySchema(draft as NonNullable<typeof draft>).entityTypes.map((entity) => entity.objectKey)).toContain('Warehouse');
  });

  it('多版本取最新可用版本（releaseTime DESC，同刻按 releaseCode ASC）', () => {
    const model = createValidated(api);
    const first = api.publishModel(ACTOR, { modelCode: model.modelCode, releaseVersionNo: 'v1.0' });
    api.saveElements(ACTOR, {
      modelCode: model.modelCode,
      mode: 'merge',
      elementDefinitions: [
        { elementType: '对象类型', elementKey: 'Warehouse', elementName: '仓库', definitionContent: '仓库对象类型' },
      ],
    });
    api.validateModel(ACTOR, { modelCode: model.modelCode });
    const second = api.publishModel(actorAt('2026-01-02T00:00:00.000Z'), {
      modelCode: model.modelCode,
      releaseVersionNo: 'v2.0',
    });
    const snapshot = adapter.resolveAvailableSchema(model.modelCode);
    expect(snapshot?.releaseCode).toBe(second.release.releaseCode);
    expect(snapshot?.releaseVersionNo).toBe('v2.0');
    expect(snapshot?.entityTypes.map((entity) => entity.objectKey)).toContain('Warehouse');
    expect(first.release.releaseStatus).toBe('可用');
  });

  it('最新版本下线后回退到上一个可用版本', () => {
    const model = createValidated(api);
    const first = api.publishModel(ACTOR, { modelCode: model.modelCode, releaseVersionNo: 'v1.0' });
    api.validateModel(ACTOR, { modelCode: model.modelCode });
    const second = api.publishModel(actorAt('2026-01-02T00:00:00.000Z'), {
      modelCode: model.modelCode,
      releaseVersionNo: 'v2.0',
    });
    api.transitionRelease(ACTOR, { releaseCode: second.release.releaseCode, action: '下线' });
    const snapshot = adapter.resolveAvailableSchema(model.modelCode);
    expect(snapshot?.releaseCode).toBe(first.release.releaseCode);
    expect(snapshot?.releaseVersionNo).toBe('v1.0');
  });

  it('全部版本归档后无可用版本，返回 null', () => {
    const published = createPublished(api);
    api.transitionRelease(ACTOR, { releaseCode: published.release.releaseCode, action: '下线' });
    api.transitionRelease(ACTOR, { releaseCode: published.release.releaseCode, action: '归档' });
    expect(adapter.resolveAvailableSchema(published.model.modelCode)).toBeNull();
  });

  it('同一模型多个可用版本时不串到其它模型的版本', () => {
    const first = createPublished(api, '供应链本体');
    const second = createPublished(api, '客户本体');
    expect(adapter.resolveAvailableSchema(first.model.modelCode)?.releaseCode).toBe(first.release.releaseCode);
    expect(adapter.resolveAvailableSchema(second.model.modelCode)?.releaseCode).toBe(second.release.releaseCode);
    expect(adapter.resolveAvailableSchema(first.model.modelCode)?.modelName).toBe('供应链本体');
  });

  it('CR-02 快照携带确定性 schemaDigest：同一冻结快照重复解析稳定，换版本即变化', () => {
    const published = createPublished(api);
    const first = adapter.resolveAvailableSchema(published.model.modelCode);
    const again = adapter.resolveAvailableSchema(published.model.modelCode);
    expect(first?.schemaDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(again?.schemaDigest).toBe(first?.schemaDigest);
    const compiled = parseVersionSnapshot(published.release).compiledSchema;
    expect(first?.schemaDigest).toBe(
      createHash('sha256')
        .update(
          schemaDigestPayload({
            modelCode: published.model.modelCode,
            releaseCode: published.release.releaseCode,
            releaseVersionNo: published.release.releaseVersionNo,
            entityTypes: compiled.entityTypes,
            relationTypes: compiled.relationTypes,
          }),
          'utf8',
        )
        .digest('hex'),
    );

    api.validateModel(ACTOR, { modelCode: published.model.modelCode });
    const second = api.publishModel(actorAt('2026-01-02T00:00:00.000Z'), {
      modelCode: published.model.modelCode,
      releaseVersionNo: 'v2.0',
    });
    const next = adapter.resolveAvailableSchema(published.model.modelCode);
    expect(next?.releaseCode).toBe(second.release.releaseCode);
    expect(next?.schemaDigest).not.toBe(first?.schemaDigest);
  });

  it('只读端口：解析快照不写入任何仓储记录', () => {
    const published = createPublished(api);
    const before = {
      models: store.models.listAll().length,
      releases: store.releases.listAll().length,
      entries: store.entries.listAll().length,
      validations: store.validations.listAll().length,
    };
    adapter.resolveAvailableSchema(published.model.modelCode);
    adapter.resolveAvailableSchema('MDL_NOT_EXIST');
    expect({
      models: store.models.listAll().length,
      releases: store.releases.listAll().length,
      entries: store.entries.listAll().length,
      validations: store.validations.listAll().length,
    }).toEqual(before);
    expect(VALID_ELEMENTS).toHaveLength(8);
  });
});
