import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryEventSink, schemaDigestPayload } from '@ontology-harness/contracts';
import { OntologyApi } from '../src/api/ontology-api.js';
import { createMemoryStore, type MemoryOntologyStore } from '../src/repository/repository.js';
import { GovernanceOntologyReadAdapter } from '../src/services/governance-ontology-read-adapter.js';
import { PublishedReleaseExtractionSchemaAdapter } from '../src/services/ontology-extraction-schema-adapter.js';
import { parseVersionSnapshot } from '../src/services/ontology-release-service.js';
import { ACTOR, actorAt, createDraft, createPublished, createValidated } from './helpers.js';

let store: MemoryOntologyStore;
let api: OntologyApi;
let adapter: GovernanceOntologyReadAdapter;

beforeEach(() => {
  store = createMemoryStore();
  api = new OntologyApi(store, new InMemoryEventSink());
  adapter = new GovernanceOntologyReadAdapter(store);
});

describe('D1 治理只读快照适配器', () => {
  it('空库返回全 0 快照且 models 为空', () => {
    expect(adapter.snapshot()).toEqual({
      modelCount: 0,
      publishedModelCount: 0,
      archivedModelCount: 0,
      elementCount: 0,
      availableReleaseCount: 0,
      validationFailureCount: 0,
      models: [],
    });
  });

  it('草稿/未校验模型：计数有效元素，无可用发布基线字段', () => {
    const model = createDraft(api);
    const snapshot = adapter.snapshot();
    expect(snapshot.modelCount).toBe(1);
    expect(snapshot.publishedModelCount).toBe(0);
    expect(snapshot.archivedModelCount).toBe(0);
    expect(snapshot.elementCount).toBe(8);
    expect(snapshot.availableReleaseCount).toBe(0);
    expect(snapshot.validationFailureCount).toBe(0);
    expect(snapshot.models).toHaveLength(1);
    expect(snapshot.models[0]).toMatchObject({
      modelCode: model.modelCode,
      modelName: '供应链本体',
      currentStatus: '草稿',
      elementCount: 8,
      availableReleaseCount: 0,
    });
    expect(snapshot.models[0]?.currentReleaseCode).toBeUndefined();
    expect(snapshot.models[0]?.currentSchemaDigest).toBeUndefined();
  });

  it('发布模型：当前可用发布编码与 Schema 摘要和 B-09 抽取端口口径一致', () => {
    const published = createPublished(api);
    const snapshot = adapter.snapshot();
    const extraction = new PublishedReleaseExtractionSchemaAdapter(store);
    const schema = extraction.resolveAvailableSchema(published.model.modelCode);
    const basis = snapshot.models[0];
    expect(snapshot.publishedModelCount).toBe(1);
    expect(snapshot.availableReleaseCount).toBe(1);
    expect(snapshot.validationFailureCount).toBe(0);
    expect(basis?.currentStatus).toBe('已发布');
    expect(basis?.currentVersionNo).toBe('v1.0');
    expect(basis?.currentReleaseCode).toBe(published.release.releaseCode);
    expect(basis?.availableReleaseCount).toBe(1);
    expect(basis?.currentSchemaDigest).toBe(schema?.schemaDigest);
    expect(basis?.currentSchemaDigest).toMatch(/^[0-9a-f]{64}$/);
  });

  it('Schema 摘要按发布快照内容确定性计算（与 schemaDigestPayload 契约一致）', () => {
    const published = createPublished(api);
    const snapshot = adapter.snapshot();
    const compiled = parseVersionSnapshot(published.release).compiledSchema;
    const expected = createHash('sha256')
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
      .digest('hex');
    expect(snapshot.models[0]?.currentSchemaDigest).toBe(expected);
    expect(adapter.snapshot().models[0]?.currentSchemaDigest).toBe(expected);
  });

  it('多版本时取最新可用版本（releaseTime DESC），下线最新版回退到上一可用版', () => {
    const model = createValidated(api);
    const first = api.publishModel(ACTOR, { modelCode: model.modelCode, releaseVersionNo: 'v1.0' });
    api.validateModel(actorAt('2026-01-02T00:00:00.000Z'), { modelCode: model.modelCode });
    const second = api.publishModel(actorAt('2026-01-02T00:00:00.000Z'), {
      modelCode: model.modelCode,
      releaseVersionNo: 'v2.0',
    });
    let snapshot = adapter.snapshot();
    expect(snapshot.availableReleaseCount).toBe(2);
    expect(snapshot.models[0]?.availableReleaseCount).toBe(2);
    expect(snapshot.models[0]?.currentReleaseCode).toBe(second.release.releaseCode);

    api.transitionRelease(ACTOR, { releaseCode: second.release.releaseCode, action: '下线' });
    snapshot = adapter.snapshot();
    expect(snapshot.availableReleaseCount).toBe(1);
    expect(snapshot.models[0]?.currentReleaseCode).toBe(first.release.releaseCode);
  });

  it('全部发布版本下线归档后当前基线与可用版本数归零', () => {
    const published = createPublished(api);
    api.transitionRelease(ACTOR, { releaseCode: published.release.releaseCode, action: '下线' });
    api.transitionRelease(ACTOR, { releaseCode: published.release.releaseCode, action: '归档' });
    const snapshot = adapter.snapshot();
    expect(snapshot.availableReleaseCount).toBe(0);
    expect(snapshot.models[0]?.availableReleaseCount).toBe(0);
    expect(snapshot.models[0]?.currentReleaseCode).toBeUndefined();
    expect(snapshot.models[0]?.currentSchemaDigest).toBeUndefined();
  });

  it('校验不通过计入 validationFailureCount，归档模型计入 archivedModelCount', () => {
    const invalid = createDraft(api, '缺对象模型', []);
    api.validateModel(ACTOR, { modelCode: invalid.modelCode });
    const published = createPublished(api, '供应链本体');
    api.archiveModel(ACTOR, { modelCode: published.model.modelCode });
    const snapshot = adapter.snapshot();
    expect(snapshot.validationFailureCount).toBe(1);
    expect(snapshot.archivedModelCount).toBe(1);
    expect(snapshot.publishedModelCount).toBe(0);
    expect(snapshot.modelCount).toBe(2);
    expect(snapshot.models.map((item) => item.modelName).sort()).toEqual(['供应链本体', '缺对象模型'].sort());
  });

  it('models 按 modelCode 升序稳定排序', () => {
    createPublished(api, '模型乙');
    createPublished(api, '模型甲');
    createDraft(api, '模型丙');
    const snapshot = adapter.snapshot();
    const codes = snapshot.models.map((item) => item.modelCode);
    expect(codes).toEqual([...codes].sort((left, right) => left.localeCompare(right)));
    expect(snapshot.elementCount).toBe(24);
  });
});
