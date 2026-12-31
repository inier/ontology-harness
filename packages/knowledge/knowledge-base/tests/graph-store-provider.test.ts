import { describe, expect, it } from 'vitest';
import { ERROR_CODES, type DocType } from '@ontology-harness/contracts';
import type { GraphLinkEdge, GraphObjectNode, GraphStoreProvider } from '../src/contracts/graph-store-provider.js';
import type { RetrievalHit, RetrievalRequest } from '../src/contracts/retrieval-provider.js';
import { LocalGraphStoreProvider, GRAPH_STORE_UNAVAILABLE_REASON } from '../src/integrations/local-graph-store-provider.js';
import { LocalIndexStore, tokenize, type IndexedChunk } from '../src/integrations/local-index-store.js';
import { LocalRetrievalProvider } from '../src/integrations/local-retrieval-provider.js';
import {
  GRAPH_STORE_NOT_CONFIGURED_REASON,
  projectToGraph,
} from '../src/services/graph-projection.js';
import type { OntologyLinkInstanceRecord } from '../src/models/ontology-link-instance.js';
import type { OntologyObjectInstanceRecord } from '../src/models/ontology-object-instance.js';
import { codeOf, messageOf } from './helpers.js';

const DOC_TYPES: Readonly<Record<string, DocType>> = { 'DOC-1': 'PDF', 'DOC-2': 'WORD' };

function chunk(docCode: string, chunkCode: string, chunkSeq: number, chunkContent: string): IndexedChunk {
  return {
    kbCode: 'KB-1',
    docCode,
    chunkCode,
    chunkSeq,
    chunkContent,
    indexRef: `vec_${chunkCode}`,
    tokens: tokenize(chunkContent),
  };
}

function node(
  objectInstanceCode: string,
  objectTypeKey: string,
  canonicalName: string,
  overrides: Partial<GraphObjectNode> = {},
): GraphObjectNode {
  return {
    objectInstanceCode,
    kbCode: 'KB-1',
    objectTypeKey,
    canonicalName,
    objectStatus: '有效',
    ...overrides,
  };
}

function edge(
  linkInstanceCode: string,
  srcObjectInstanceCode: string,
  tgtObjectInstanceCode: string,
  overrides: Partial<GraphLinkEdge> = {},
): GraphLinkEdge {
  return {
    linkInstanceCode,
    kbCode: 'KB-1',
    linkTypeKey: 'supplies',
    srcObjectInstanceCode,
    tgtObjectInstanceCode,
    linkStatus: '有效',
    ...overrides,
  };
}

function fixture(): { indexStore: LocalIndexStore; graph: LocalGraphStoreProvider } {
  const indexStore = new LocalIndexStore();
  indexStore.upsert('DOC-1', 'idx_DOC-1', [
    chunk('DOC-1', 'CHK-1', 1, 'ACME 供应商简介'),
    chunk('DOC-1', 'CHK-2', 2, '螺栓物料规格'),
    chunk('DOC-1', 'CHK-3', 3, '垫片物料规格'),
  ]);
  const graph = new LocalGraphStoreProvider(indexStore, (docCode) => DOC_TYPES[docCode]);
  graph.upsertObjects('KB-1', [
    node('OBJ-1', 'Supplier', 'acme', { attributeValues: 'city=上海', sourceDocCode: 'DOC-1' }),
    node('OBJ-2', 'Material', '螺栓', { sourceDocCode: 'DOC-1' }),
    node('OBJ-3', 'Material', '垫片', { sourceDocCode: 'DOC-1' }),
  ]);
  graph.upsertLinks('KB-1', [edge('LNK-1', 'OBJ-1', 'OBJ-2')]);
  return { indexStore, graph };
}

function search(graph: LocalGraphStoreProvider, keyword: string, topK = 10, docType?: DocType): readonly RetrievalHit[] {
  const request: RetrievalRequest = { kbCode: 'KB-1', keyword, topK, docType };
  return graph.search(request);
}

function objectRecord(overrides: Partial<OntologyObjectInstanceRecord> = {}): OntologyObjectInstanceRecord {
  return {
    id: 'obj-1',
    createdAt: '2026-12-30T10:00:00.000Z',
    updatedAt: '2026-12-30T10:00:00.000Z',
    createdBy: 'tester',
    updatedBy: 'tester',
    flag: 0,
    objectInstanceCode: 'OBJ-1',
    kbCode: 'KB-1',
    modelCode: 'MDL-1',
    objectTypeKey: 'Supplier',
    canonicalName: 'acme',
    objectStatus: '有效',
    ...overrides,
  };
}

function linkRecord(overrides: Partial<OntologyLinkInstanceRecord> = {}): OntologyLinkInstanceRecord {
  return {
    id: 'lnk-1',
    createdAt: '2026-12-30T10:00:00.000Z',
    updatedAt: '2026-12-30T10:00:00.000Z',
    createdBy: 'tester',
    updatedBy: 'tester',
    flag: 0,
    linkInstanceCode: 'LNK-1',
    kbCode: 'KB-1',
    linkTypeKey: 'supplies',
    srcObjectInstanceCode: 'OBJ-1',
    tgtObjectInstanceCode: 'OBJ-2',
    linkStatus: '有效',
    ...overrides,
  };
}

describe('LocalGraphStoreProvider 投影写入', () => {
  it('按编码 upsert 节点与边，并镜像失效状态（权威判定在本地仓储）', () => {
    const { graph } = fixture();
    expect(graph.name).toBe('local-graph-store');
    expect(graph.available()).toBe(true);
    expect(graph.listObjects('KB-1').map((item) => item.objectInstanceCode)).toEqual([
      'OBJ-1',
      'OBJ-2',
      'OBJ-3',
    ]);
    expect(graph.listLinks('KB-1')).toHaveLength(1);

    graph.upsertObjects('KB-1', [node('OBJ-2', 'Material', '螺栓', { objectStatus: '失效' })]);
    graph.upsertLinks('KB-1', [edge('LNK-1', 'OBJ-1', 'OBJ-2', { linkStatus: '失效' })]);
    expect(graph.listObjects('KB-1')).toHaveLength(3);
    expect(graph.listObjects('KB-1').find((item) => item.objectInstanceCode === 'OBJ-2')?.objectStatus).toBe('失效');
    expect(graph.listLinks('KB-1')[0]?.linkStatus).toBe('失效');
  });

  it('知识库隔离：listObjects/listLinks 按 kbCode 过滤，不带参数返回全部', () => {
    const { graph } = fixture();
    graph.upsertObjects('KB-2', [node('OBJ-9', 'Supplier', 'other', { kbCode: 'KB-2' })]);
    expect(graph.listObjects('KB-2').map((item) => item.objectInstanceCode)).toEqual(['OBJ-9']);
    expect(graph.listObjects('KB-1')).toHaveLength(3);
    expect(graph.listObjects()).toHaveLength(4);
    expect(graph.listLinks('KB-2')).toEqual([]);
    expect(graph.listLinks()).toHaveLength(1);
  });

  it('图存储故障时写入与检索抛 PROVIDER_UNAVAILABLE，恢复后可用', () => {
    const { graph } = fixture();
    graph.setAvailable(false);
    expect(graph.available()).toBe(false);
    expect(graph.unavailableReason()).toBe(GRAPH_STORE_UNAVAILABLE_REASON);
    expect(codeOf(() => graph.upsertObjects('KB-1', [node('OBJ-1', 'Supplier', 'acme')]))).toBe(
      ERROR_CODES.PROVIDER_UNAVAILABLE,
    );
    expect(codeOf(() => graph.upsertLinks('KB-1', [edge('LNK-1', 'OBJ-1', 'OBJ-2')]))).toBe(
      ERROR_CODES.PROVIDER_UNAVAILABLE,
    );
    expect(messageOf(() => search(graph, 'acme'))).toBe(GRAPH_STORE_UNAVAILABLE_REASON);
    graph.setAvailable(true);
    expect(search(graph, 'acme').length).toBeGreaterThan(0);
  });

  it('故障原因可自定义（宿主注入真实图数据库错误）', () => {
    const { graph } = fixture();
    graph.setAvailable(false, 'Neo4j 连接超时');
    expect(graph.unavailableReason()).toBe('Neo4j 连接超时');
    expect(messageOf(() => search(graph, 'acme'))).toBe('Neo4j 连接超时');
  });
});

describe('LocalGraphStoreProvider 图谱增强检索', () => {
  it('命中对象后沿有效链接一跳扩展，召回邻居相关分块', () => {
    const { graph } = fixture();
    const hits = search(graph, 'ACME');
    expect(hits.map((hit) => hit.chunkCode)).toEqual(['CHK-2', 'CHK-1']);
    expect(hits[0]?.score).toBeCloseTo(2 / 3, 10);
    expect(hits[1]?.score).toBeCloseTo(1 / 3, 10);
    expect(hits[0]?.indexRef).toBe('vec_CHK-2');
  });

  it('增强只增不减：普通 RAG 的命中必然仍在图谱增强结果中', () => {
    const { indexStore, graph } = fixture();
    const plain = new LocalRetrievalProvider(indexStore, (docCode) => DOC_TYPES[docCode]);
    for (const keyword of ['ACME', '螺栓', '物料', '上海', '规格']) {
      const request: RetrievalRequest = { kbCode: 'KB-1', keyword, topK: 10 };
      const plainCodes = plain.search(request).map((hit) => hit.chunkCode);
      const graphCodes = graph.search(request).map((hit) => hit.chunkCode);
      for (const code of plainCodes) expect(graphCodes).toContain(code);
    }
  });

  it('属性值参与起点命中（canonicalName 未含关键词也能增强）', () => {
    const { indexStore, graph } = fixture();
    const plain = new LocalRetrievalProvider(indexStore);
    expect(plain.search({ kbCode: 'KB-1', keyword: '上海', topK: 10 })).toEqual([]);
    expect(search(graph, '上海').map((hit) => hit.chunkCode)).toContain('CHK-1');
  });

  it('失效链接不参与扩展', () => {
    const { graph } = fixture();
    graph.upsertLinks('KB-1', [edge('LNK-1', 'OBJ-1', 'OBJ-2', { linkStatus: '失效' })]);
    expect(search(graph, 'ACME').map((hit) => hit.chunkCode)).toEqual(['CHK-1']);
  });

  it('失效对象不作为起点，也不作为邻居被扩展', () => {
    const { graph } = fixture();
    graph.upsertObjects('KB-1', [node('OBJ-2', 'Material', '螺栓', { objectStatus: '失效' })]);
    expect(search(graph, 'ACME').map((hit) => hit.chunkCode)).toEqual(['CHK-1']);
    expect(search(graph, '螺栓').map((hit) => hit.chunkCode)).toEqual(['CHK-2']);
  });

  it('同分按分块序号升序，topK 截断', () => {
    const { graph } = fixture();
    expect(search(graph, '物料').map((hit) => hit.chunkCode)).toEqual(['CHK-2', 'CHK-3']);
    expect(search(graph, 'ACME', 1).map((hit) => hit.chunkCode)).toEqual(['CHK-2']);
  });

  it('docType 过滤沿用普通 RAG 口径', () => {
    const indexStore = new LocalIndexStore();
    indexStore.upsert('DOC-1', 'idx_DOC-1', [chunk('DOC-1', 'CHK-P', 1, 'ACME 简介')]);
    indexStore.upsert('DOC-2', 'idx_DOC-2', [chunk('DOC-2', 'CHK-W', 1, 'ACME 说明')]);
    const graph = new LocalGraphStoreProvider(indexStore, (docCode) => DOC_TYPES[docCode]);
    graph.upsertObjects('KB-1', [node('OBJ-1', 'Supplier', 'acme')]);
    expect(search(graph, 'ACME', 10, 'PDF').map((hit) => hit.chunkCode)).toEqual(['CHK-P']);
    expect(search(graph, 'ACME', 10, 'WORD').map((hit) => hit.chunkCode)).toEqual(['CHK-W']);
    expect(search(graph, 'ACME', 10).map((hit) => hit.chunkCode)).toEqual(['CHK-P', 'CHK-W']);
  });

  it('空关键词或无命中词元返回空结果', () => {
    const { graph } = fixture();
    expect(search(graph, '')).toEqual([]);
    expect(search(graph, '   ')).toEqual([]);
    expect(search(graph, '！！！')).toEqual([]);
  });

  it('其他知识库的节点不参与本库增强', () => {
    const { graph } = fixture();
    graph.upsertObjects('KB-2', [node('OBJ-9', 'Supplier', 'acme', { kbCode: 'KB-2' })]);
    graph.upsertLinks('KB-2', [edge('LNK-9', 'OBJ-9', 'OBJ-2', { kbCode: 'KB-2' })]);
    expect(search(graph, 'ACME').map((hit) => hit.chunkCode)).toEqual(['CHK-2', 'CHK-1']);
  });
});

describe('projectToGraph 降级口径（B-09 步骤 4 / B-11 / B-12 共用）', () => {
  it('未装配图存储时跳过并记录原因，不抛错', () => {
    const outcome = projectToGraph(undefined, 'KB-1', [objectRecord()], [linkRecord()]);
    expect(outcome).toEqual({
      projected: false,
      objectCount: 0,
      linkCount: 0,
      skipReason: GRAPH_STORE_NOT_CONFIGURED_REASON,
    });
  });

  it('图存储不可用时跳过并取 provider 原因', () => {
    const { graph } = fixture();
    graph.setAvailable(false);
    const outcome = projectToGraph(graph, 'KB-1', [objectRecord()], [linkRecord()]);
    expect(outcome.projected).toBe(false);
    expect(outcome.skipReason).toBe(GRAPH_STORE_UNAVAILABLE_REASON);
  });

  it('投影写入抛错时降级为跳过，不把异常传播到主链路', () => {
    const broken: GraphStoreProvider = {
      name: 'broken-graph',
      available: () => true,
      unavailableReason: () => '不应被使用',
      search: () => [],
      upsertObjects: () => {
        throw new Error('图存储写入超时');
      },
      upsertLinks: () => undefined,
    };
    const outcome = projectToGraph(broken, 'KB-1', [objectRecord()], [linkRecord()]);
    expect(outcome).toEqual({
      projected: false,
      objectCount: 0,
      linkCount: 0,
      skipReason: '图存储写入超时',
    });
  });

  it('非 Error 异常也能归一化为原因文本', () => {
    const broken: GraphStoreProvider = {
      name: 'broken-graph',
      available: () => true,
      unavailableReason: () => '',
      search: () => [],
      upsertObjects: () => {
        throw '字符串异常';
      },
      upsertLinks: () => undefined,
    };
    expect(projectToGraph(broken, 'KB-1', [], []).skipReason).toBe('字符串异常');
  });

  it('投影成功时返回写入计数', () => {
    const { graph } = fixture();
    const outcome = projectToGraph(
      graph,
      'KB-1',
      [objectRecord(), objectRecord({ id: 'obj-2', objectInstanceCode: 'OBJ-2' })],
      [linkRecord()],
    );
    expect(outcome).toEqual({ projected: true, objectCount: 2, linkCount: 1 });
    expect(graph.listObjects('KB-1')).toHaveLength(3);
  });
});
