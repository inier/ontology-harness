import { describe, expect, it } from 'vitest';
import { ERROR_CODES, createBaseRecord } from '@ontology-harness/contracts';
import type {
  ExtractionLinkCandidate,
  ExtractionObjectCandidate,
  ExtractionOutcome,
} from '../src/contracts/extraction-provider.js';
import type { GraphStoreProvider } from '../src/contracts/graph-store-provider.js';
import { LocalGraphStoreProvider } from '../src/integrations/local-graph-store-provider.js';
import { LocalRuleExtractionProvider } from '../src/integrations/local-rule-extraction-provider.js';
import type { KnowledgeBaseRecord } from '../src/models/knowledge-base.js';
import { createMemoryKnowledgeStore, type MemoryKnowledgeStore } from '../src/repository/repository.js';
import { OntologyExtractionService } from '../src/services/ontology-extraction-service.js';
import { GRAPH_STORE_NOT_CONFIGURED_REASON } from '../src/services/graph-projection.js';
import { ANNOTATED_CONTENT, MODEL_CODE, PROVENANCE, REPARSE_CONTENT, SCHEMA } from './abox-helpers.js';
import { ACTOR, codeOf, messageOf } from './helpers.js';

function seedKb(store: MemoryKnowledgeStore, overrides: Partial<KnowledgeBaseRecord> = {}): KnowledgeBaseRecord {
  return store.knowledgeBases.insert({
    ...createBaseRecord({ actorId: ACTOR.actorId, now: ACTOR.now }, 'kb'),
    kbCode: 'KB-1',
    kbName: '供应链知识库',
    ontologyModelCode: MODEL_CODE,
    ontologyEnabled: '启用',
    documentCount: 0,
    indexedDocumentCount: 0,
    kbStatus: '已启用',
    ...overrides,
  });
}

function obj(
  objectTypeKey: string,
  canonicalName: string,
  attributeValues: Record<string, string> = {},
  chunkCode = 'CHK-1',
): ExtractionObjectCandidate {
  return { objectTypeKey, canonicalName, attributeValues, chunkCode };
}

function lnk(
  sourceCanonicalName: string,
  targetCanonicalName: string,
  overrides: Partial<ExtractionLinkCandidate> = {},
): ExtractionLinkCandidate {
  return {
    linkTypeKey: 'supplies',
    sourceObjectKey: 'Supplier',
    sourceCanonicalName,
    targetObjectKey: 'Material',
    targetCanonicalName,
    chunkCode: 'CHK-1',
    ...overrides,
  };
}

function outcome(
  objects: readonly ExtractionObjectCandidate[],
  links: readonly ExtractionLinkCandidate[] = [],
): ExtractionOutcome {
  return { objects, links, skippedObjectCount: 0, skippedLinkCount: 0, skippedReasons: [] };
}

function merge(
  store: MemoryKnowledgeStore,
  kb: KnowledgeBaseRecord,
  docCode: string,
  result: ExtractionOutcome,
  graphStore?: GraphStoreProvider,
) {
  return new OntologyExtractionService(store, graphStore).merge(ACTOR, {
    kb,
    docCode,
    schema: SCHEMA,
    outcome: result,
    provenance: PROVENANCE,
  });
}

describe('B-09 对象实例隔离合并（INV-18）', () => {
  it('新建实例：字段对齐 yaml，规范名称归一化，属性按键升序序列化', () => {
    const store = createMemoryKnowledgeStore();
    const kb = seedKb(store);
    const result = merge(store, kb, 'DOC-1', outcome([obj('Supplier', ' ACME ', { city: '上海', supplierName: 'ACME 公司' })]));
    expect(result.objects).toHaveLength(1);
    const record = store.objectInstances.list()[0];
    expect(record).toMatchObject({
      kbCode: 'KB-1',
      modelCode: MODEL_CODE,
      objectTypeKey: 'Supplier',
      canonicalName: 'acme',
      attributeValues: 'city=上海;supplierName=ACME 公司',
      sourceDocCode: 'DOC-1',
      sourceChunkCode: 'CHK-1',
      objectStatus: '有效',
      flag: 0,
    });
    expect(record?.objectInstanceCode).toMatch(/^OBJ_/);
    expect(result.convergedObjectCodes).toEqual([]);
    expect(result.graph.skipReason).toBe(GRAPH_STORE_NOT_CONFIGURED_REASON);
  });

  it('无属性时不写空串（yaml attributeValues 可选）', () => {
    const store = createMemoryKnowledgeStore();
    const kb = seedKb(store);
    merge(store, kb, 'DOC-1', outcome([obj('Supplier', 'ACME')]));
    expect(store.objectInstances.list()[0]?.attributeValues).toBeUndefined();
  });

  it('同键重抽取不新增行，属性键级合并（新值覆盖同键、旧键保留）', () => {
    const store = createMemoryKnowledgeStore();
    const kb = seedKb(store);
    merge(store, kb, 'DOC-1', outcome([obj('Supplier', 'ACME', { city: '上海', supplierName: 'ACME 公司' })]));
    const first = store.objectInstances.list()[0];
    const result = merge(store, kb, 'DOC-2', outcome([obj('Supplier', 'acme', { city: '北京' }, 'CHK-9')]));
    expect(store.objectInstances.list()).toHaveLength(1);
    expect(result.objects[0]?.objectInstanceCode).toBe(first?.objectInstanceCode);
    expect(store.objectInstances.list()[0]).toMatchObject({
      attributeValues: 'city=北京;supplierName=ACME 公司',
      sourceDocCode: 'DOC-2',
      sourceChunkCode: 'CHK-9',
      objectStatus: '有效',
    });
  });

  it('全角/大小写变体命中同一实例（合并键稳定）', () => {
    const store = createMemoryKnowledgeStore();
    const kb = seedKb(store);
    merge(store, kb, 'DOC-1', outcome([obj('Supplier', 'ACME')]));
    merge(store, kb, 'DOC-1', outcome([obj('Supplier', 'ＡＣＭＥ')]));
    expect(store.objectInstances.list()).toHaveLength(1);
    expect(store.objectInstances.list()[0]?.canonicalName).toBe('acme');
  });

  it('失效实例重抽取复活为有效（B-09 后置「新增/更新为有效」）', () => {
    const store = createMemoryKnowledgeStore();
    const kb = seedKb(store);
    merge(store, kb, 'DOC-1', outcome([obj('Supplier', 'ACME')]));
    const record = store.objectInstances.list()[0];
    if (!record) throw new Error('夹具对象实例缺失');
    store.objectInstances.update({ ...record, objectStatus: '失效' });
    const result = merge(store, kb, 'DOC-1', outcome([obj('Supplier', 'ACME')]));
    expect(result.objects[0]?.objectStatus).toBe('有效');
    expect(store.objectInstances.list()).toHaveLength(1);
  });

  it('不同对象类型或不同知识库不合并', () => {
    const store = createMemoryKnowledgeStore();
    const kb = seedKb(store);
    const otherKb = seedKb(store, { kbCode: 'KB-2', kbName: '另一知识库' });
    merge(store, kb, 'DOC-1', outcome([obj('Supplier', 'ACME'), obj('Material', 'ACME')]));
    merge(store, otherKb, 'DOC-1', outcome([obj('Supplier', 'ACME')]));
    expect(store.objectInstances.list()).toHaveLength(3);
    expect(store.objectInstances.list().filter((item) => item.kbCode === 'KB-1')).toHaveLength(2);
  });

  it('Schema 模型与知识库关联模型不一致时拒绝写入（需求 §3.18 冗余一致性）', () => {
    const store = createMemoryKnowledgeStore();
    const kb = seedKb(store, { ontologyModelCode: 'MDL-OTHER' });
    expect(codeOf(() => merge(store, kb, 'DOC-1', outcome([obj('Supplier', 'ACME')])))).toBe(
      ERROR_CODES.PRECONDITION_FAILED,
    );
    expect(messageOf(() => merge(store, kb, 'DOC-1', outcome([obj('Supplier', 'ACME')])))).toBe(
      '抽取 Schema 所属本体模型与知识库关联本体模型不一致',
    );
    expect(store.objectInstances.list()).toEqual([]);
  });

  it('知识库未关联本体模型时同样拒绝写入', () => {
    const store = createMemoryKnowledgeStore();
    const kb = seedKb(store, { ontologyModelCode: undefined });
    expect(codeOf(() => merge(store, kb, 'DOC-1', outcome([obj('Supplier', 'ACME')])))).toBe(
      ERROR_CODES.PRECONDITION_FAILED,
    );
  });
});

describe('B-10 链接实例去重建链（INV-19）', () => {
  it('端点解析为对象实例编码并新建链接', () => {
    const store = createMemoryKnowledgeStore();
    const kb = seedKb(store);
    const result = merge(
      store,
      kb,
      'DOC-1',
      outcome([obj('Supplier', 'ACME'), obj('Material', '螺栓')], [lnk('ACME', '螺栓')]),
    );
    expect(result.links).toHaveLength(1);
    const objects = store.objectInstances.list();
    const link = store.linkInstances.list()[0];
    expect(link).toMatchObject({
      kbCode: 'KB-1',
      linkTypeKey: 'supplies',
      srcObjectInstanceCode: objects.find((item) => item.objectTypeKey === 'Supplier')?.objectInstanceCode,
      tgtObjectInstanceCode: objects.find((item) => item.objectTypeKey === 'Material')?.objectInstanceCode,
      sourceDocCode: 'DOC-1',
      sourceChunkCode: 'CHK-1',
      linkStatus: '有效',
      flag: 0,
    });
    expect(link?.linkInstanceCode).toMatch(/^LNK_/);
    expect(result.skippedLinkCount).toBe(0);
  });

  it('同键重抽取去重更新而非新增，失效链接复活', () => {
    const store = createMemoryKnowledgeStore();
    const kb = seedKb(store);
    const candidates = outcome([obj('Supplier', 'ACME'), obj('Material', '螺栓')], [lnk('ACME', '螺栓')]);
    merge(store, kb, 'DOC-1', candidates);
    const first = store.linkInstances.list()[0];
    if (!first) throw new Error('夹具链接实例缺失');
    store.linkInstances.update({ ...first, linkStatus: '失效' });
    const result = merge(store, kb, 'DOC-2', candidates);
    expect(store.linkInstances.list()).toHaveLength(1);
    expect(result.links[0]?.linkInstanceCode).toBe(first.linkInstanceCode);
    expect(store.linkInstances.list()[0]).toMatchObject({ linkStatus: '有效', sourceDocCode: 'DOC-2' });
  });

  it('端点名称变体归一化后仍命中同一链接键', () => {
    const store = createMemoryKnowledgeStore();
    const kb = seedKb(store);
    merge(store, kb, 'DOC-1', outcome([obj('Supplier', 'ACME'), obj('Material', '螺栓')], [lnk('ACME', '螺栓')]));
    merge(store, kb, 'DOC-1', outcome([obj('Supplier', 'ＡＣＭＥ'), obj('Material', '螺栓')], [lnk('ＡＣＭＥ', '螺栓')]));
    expect(store.linkInstances.list()).toHaveLength(1);
  });

  it('未定义/停用的链接类型跳过并计数，不抛错', () => {
    const store = createMemoryKnowledgeStore();
    const kb = seedKb(store);
    const result = merge(
      store,
      kb,
      'DOC-1',
      outcome(
        [obj('Supplier', 'ACME'), obj('Material', '螺栓')],
        [lnk('ACME', '螺栓', { linkTypeKey: 'produces' })],
      ),
    );
    expect(result.links).toEqual([]);
    expect(result.skippedLinkCount).toBe(1);
    expect(result.skippedReasons).toEqual([
      '链接类型「produces」未在可用发布版本中定义或已停用（1 条）',
    ]);
    expect(store.linkInstances.list()).toEqual([]);
  });

  it('端点对象类型与链接定义不一致时跳过', () => {
    const store = createMemoryKnowledgeStore();
    const kb = seedKb(store);
    const result = merge(
      store,
      kb,
      'DOC-1',
      outcome(
        [obj('Supplier', 'ACME'), obj('Material', '螺栓')],
        [lnk('ACME', '螺栓', { sourceObjectKey: 'Material', targetObjectKey: 'Supplier' })],
      ),
    );
    expect(result.skippedReasons).toEqual([
      '链接「supplies」端点对象类型与 Schema 定义不一致（1 条）',
    ]);
  });

  it('端点对象实例不存在时跳过（B-10 前置：对象实例已生成）', () => {
    const store = createMemoryKnowledgeStore();
    const kb = seedKb(store);
    const result = merge(store, kb, 'DOC-1', outcome([obj('Supplier', 'ACME')], [lnk('ACME', '螺栓')]));
    expect(result.links).toEqual([]);
    expect(result.skippedLinkCount).toBe(1);
    expect(result.skippedReasons).toEqual(['链接「supplies」端点对象实例不存在（1 条）']);
  });

  it('同一原因多条候选合并计数', () => {
    const store = createMemoryKnowledgeStore();
    const kb = seedKb(store);
    const result = merge(
      store,
      kb,
      'DOC-1',
      outcome([obj('Supplier', 'ACME')], [lnk('ACME', '螺栓'), lnk('ACME', '垫片')]),
    );
    expect(result.skippedLinkCount).toBe(2);
    expect(result.skippedReasons).toEqual(['链接「supplies」端点对象实例不存在（2 条）']);
  });
});

describe('B-09/B-10 幂等重解析收敛', () => {
  it('本文档不再抽出的实例与链接收敛为失效，其他文档独占来源不受影响', () => {
    const store = createMemoryKnowledgeStore();
    const kb = seedKb(store);
    merge(
      store,
      kb,
      'DOC-1',
      outcome([obj('Supplier', 'ACME'), obj('Material', '螺栓')], [lnk('ACME', '螺栓')]),
    );
    merge(store, kb, 'DOC-2', outcome([obj('Material', '垫片'), obj('Material', '螺母')], []));
    const result = merge(
      store,
      kb,
      'DOC-1',
      outcome([obj('Supplier', 'ACME'), obj('Material', '垫片')], [lnk('ACME', '垫片')]),
    );
    expect(result.convergedObjectCodes).toHaveLength(1);
    expect(result.convergedLinkCodes).toHaveLength(1);
    const objects = store.objectInstances.list();
    expect(objects).toHaveLength(4);
    expect(objects.find((item) => item.canonicalName === '螺栓')?.objectStatus).toBe('失效');
    expect(objects.find((item) => item.canonicalName === 'acme')?.objectStatus).toBe('有效');
    // 来源文档随最近一次抽取更新：垫片被 DOC-1 重新抽出后归 DOC-1，收敛只作用于本文档当前拥有的实例
    expect(objects.find((item) => item.canonicalName === '垫片')?.sourceDocCode).toBe('DOC-1');
    expect(objects.find((item) => item.canonicalName === '垫片')?.objectStatus).toBe('有效');
    // DOC-2 独占的螺母不被 DOC-1 的重解析收敛波及
    const nut = objects.find((item) => item.canonicalName === '螺母');
    expect(nut?.sourceDocCode).toBe('DOC-2');
    expect(nut?.objectStatus).toBe('有效');
    const links = store.linkInstances.list();
    expect(links).toHaveLength(2);
    expect(links.filter((item) => item.linkStatus === '失效')).toHaveLength(1);
    // 收敛保留历史：不物理删除
    expect(store.objectInstances.listAll()).toHaveLength(4);
    expect(store.objectInstances.listAll().every((item) => item.flag === 0)).toBe(true);
  });

  it('重跑同一抽取任务不新增重复实例或链接', () => {
    const store = createMemoryKnowledgeStore();
    const kb = seedKb(store);
    const candidates = outcome([obj('Supplier', 'ACME'), obj('Material', '螺栓')], [lnk('ACME', '螺栓')]);
    merge(store, kb, 'DOC-1', candidates);
    const second = merge(store, kb, 'DOC-1', candidates);
    const third = merge(store, kb, 'DOC-1', candidates);
    expect(store.objectInstances.list()).toHaveLength(2);
    expect(store.linkInstances.list()).toHaveLength(1);
    expect(second.convergedObjectCodes).toEqual([]);
    expect(third.convergedLinkCodes).toEqual([]);
  });

  it('空抽取结果把本文档来源的全部实例与链接收敛为失效', () => {
    const store = createMemoryKnowledgeStore();
    const kb = seedKb(store);
    merge(store, kb, 'DOC-1', outcome([obj('Supplier', 'ACME'), obj('Material', '螺栓')], [lnk('ACME', '螺栓')]));
    const result = merge(store, kb, 'DOC-1', outcome([]));
    expect(result.convergedObjectCodes).toHaveLength(2);
    expect(result.convergedLinkCodes).toHaveLength(1);
    expect(store.objectInstances.list().every((item) => item.objectStatus === '失效')).toBe(true);
    expect(store.linkInstances.list().every((item) => item.linkStatus === '失效')).toBe(true);
  });

  it('已失效记录不重复计入收敛结果', () => {
    const store = createMemoryKnowledgeStore();
    const kb = seedKb(store);
    merge(store, kb, 'DOC-1', outcome([obj('Supplier', 'ACME')]));
    merge(store, kb, 'DOC-1', outcome([]));
    const again = merge(store, kb, 'DOC-1', outcome([]));
    expect(again.convergedObjectCodes).toEqual([]);
  });
});

describe('B-09 步骤 4 图投影镜像与降级', () => {
  it('新增/更新/收敛记录一并 upsert 到图存储', () => {
    const store = createMemoryKnowledgeStore();
    const kb = seedKb(store);
    const graph = new LocalGraphStoreProvider();
    merge(store, kb, 'DOC-1', outcome([obj('Supplier', 'ACME'), obj('Material', '螺栓')], [lnk('ACME', '螺栓')]), graph);
    const result = merge(store, kb, 'DOC-1', outcome([obj('Supplier', 'ACME')]), graph);
    expect(result.graph).toEqual({ projected: true, objectCount: 2, linkCount: 1 });
    expect(graph.listObjects('KB-1')).toHaveLength(2);
    expect(graph.listObjects('KB-1').find((item) => item.canonicalName === '螺栓')?.objectStatus).toBe('失效');
    expect(graph.listLinks('KB-1')[0]?.linkStatus).toBe('失效');
  });

  it('图存储不可用时权威记录仍落库，只记录降级原因', () => {
    const store = createMemoryKnowledgeStore();
    const kb = seedKb(store);
    const graph = new LocalGraphStoreProvider();
    graph.setAvailable(false);
    const result = merge(store, kb, 'DOC-1', outcome([obj('Supplier', 'ACME')]), graph);
    expect(result.objects).toHaveLength(1);
    expect(store.objectInstances.list()).toHaveLength(1);
    expect(result.graph.projected).toBe(false);
    expect(result.graph.skipReason).toBe(graph.unavailableReason());
  });
});

describe('B-09 与确定性抽取 provider 串联', () => {
  it('标注行正文经 provider 抽取后落库为对象/链接实例', () => {
    const store = createMemoryKnowledgeStore();
    const kb = seedKb(store);
    const extracted = new LocalRuleExtractionProvider().extract({
      kbCode: kb.kbCode,
      docCode: 'DOC-1',
      schema: SCHEMA,
      chunks: [{ chunkCode: 'CHK-1', chunkSeq: 1, chunkContent: ANNOTATED_CONTENT }],
    });
    const result = merge(store, kb, 'DOC-1', extracted);
    expect(result.objects).toHaveLength(2);
    expect(result.links).toHaveLength(1);
    expect(store.objectInstances.list().map((item) => item.canonicalName)).toEqual(['acme', '螺栓']);
  });

  it('重解析夹具：ACME 属性覆盖、螺栓收敛失效、垫片新增', () => {
    const store = createMemoryKnowledgeStore();
    const kb = seedKb(store);
    const provider = new LocalRuleExtractionProvider();
    const chunksOf = (content: string) => [{ chunkCode: 'CHK-1', chunkSeq: 1, chunkContent: content }];
    merge(store, kb, 'DOC-1', provider.extract({ kbCode: 'KB-1', docCode: 'DOC-1', schema: SCHEMA, chunks: chunksOf(ANNOTATED_CONTENT) }));
    const result = merge(
      store,
      kb,
      'DOC-1',
      provider.extract({ kbCode: 'KB-1', docCode: 'DOC-1', schema: SCHEMA, chunks: chunksOf(REPARSE_CONTENT) }),
    );
    expect(result.convergedObjectCodes).toHaveLength(1);
    expect(result.convergedLinkCodes).toHaveLength(1);
    const acme = store.objectInstances.list().find((item) => item.canonicalName === 'acme');
    expect(acme?.attributeValues).toBe('city=北京;supplierName=ACME 公司');
    expect(store.objectInstances.list().find((item) => item.canonicalName === '螺栓')?.objectStatus).toBe('失效');
    expect(store.objectInstances.list().find((item) => item.canonicalName === '垫片')?.objectStatus).toBe('有效');
    expect(store.linkInstances.list()).toHaveLength(2);
  });
});
