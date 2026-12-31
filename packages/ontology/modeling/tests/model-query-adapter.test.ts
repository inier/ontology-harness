import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryEventSink } from '@ontology-harness/contracts';
import { OntologyApi } from '../src/api/ontology-api.js';
import { createMemoryStore, type MemoryOntologyStore } from '../src/repository/repository.js';
import { PublishedReleaseExtractionSchemaAdapter } from '../src/services/ontology-extraction-schema-adapter.js';
import { OntologyModelQueryAdapter } from '../src/services/ontology-model-query-adapter.js';
import { ACTOR, createDraft, createPublished } from './helpers.js';

let store: MemoryOntologyStore;
let api: OntologyApi;
let adapter: OntologyModelQueryAdapter;

beforeEach(() => {
  store = createMemoryStore();
  api = new OntologyApi(store, new InMemoryEventSink());
  adapter = new OntologyModelQueryAdapter(store);
});

describe('Q-06 J02 模型名称只读端口（D1 侧适配器）', () => {
  it('草稿模型即可返回名称，不要求存在可用发布版本', () => {
    const model = createDraft(api);
    expect(adapter.findModelName(model.modelCode)).toBe('供应链本体');
    expect(new PublishedReleaseExtractionSchemaAdapter(store).resolveAvailableSchema(model.modelCode)).toBeNull();
  });

  it('按模型编码取数，多模型互不串名', () => {
    const first = createDraft(api, '供应链本体');
    const second = createDraft(api, '制造本体');
    expect(adapter.findModelName(first.modelCode)).toBe('供应链本体');
    expect(adapter.findModelName(second.modelCode)).toBe('制造本体');
  });

  it('未知模型编码返回 undefined，供 LEFT JOIN 落 null', () => {
    createDraft(api);
    expect(adapter.findModelName('MDL_NOT_EXIST')).toBeUndefined();
    expect(adapter.findModelName('')).toBeUndefined();
  });

  it('发布版本下线后仍返回名称（历史 ABox 查询不受发布状态影响）', () => {
    const published = createPublished(api);
    api.transitionRelease(ACTOR, { releaseCode: published.release.releaseCode, action: '下线' });
    expect(adapter.findModelName(published.model.modelCode)).toBe('供应链本体');
    expect(
      new PublishedReleaseExtractionSchemaAdapter(store).resolveAvailableSchema(published.model.modelCode),
    ).toBeNull();
  });

  it('模型改名后返回最新名称', () => {
    const model = createDraft(api);
    api.updateModel(ACTOR, { modelCode: model.modelCode, modelName: '制造本体' });
    expect(adapter.findModelName(model.modelCode)).toBe('制造本体');
  });
});
