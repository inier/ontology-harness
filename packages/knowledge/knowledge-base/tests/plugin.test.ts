import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  InMemoryKnowledgeEventSink,
  KNOWLEDGE_BASE_DISABLED,
  KNOWLEDGE_BASE_VOIDED,
  KNOWLEDGE_DOCUMENT_VOIDED,
  ONTOLOGY_EXTRACTION_DEGRADED,
  ONTOLOGY_INSTANCES_INVALIDATED,
  UnavailableExtractionSchemaPort,
  type AgentAppBindingQueryPort,
  type CordisContextLike,
  type KnowledgeBaseBindingView,
  type OntologyModelQueryPort,
  type ParseDocumentView,
  type ToolDefinitionLike,
} from '@ontology-harness/contracts';
import { KnowledgeApi } from '../src/api/knowledge-api.js';
import {
  GRAPH_STORE_UNAVAILABLE_REASON,
  LocalGraphStoreProvider,
} from '../src/integrations/local-graph-store-provider.js';
import { LocalVectorIndexProvider } from '../src/integrations/local-index-provider.js';
import { LocalIndexStore } from '../src/integrations/local-index-store.js';
import { LocalRetrievalProvider } from '../src/integrations/local-retrieval-provider.js';
import {
  GRAPH_ENHANCEMENT_PENDING_REASON,
  UnavailableGraphRetrievalProvider,
} from '../src/integrations/unavailable-graph-provider.js';
import { createMemoryKnowledgeStore, type MemoryKnowledgeStore } from '../src/repository/repository.js';
import { GRAPH_STORE_NOT_CONFIGURED_REASON } from '../src/services/graph-projection.js';
import * as nodeBarrel from '../src/index.js';
import knowledgePlugin, {
  DEFAULT_KNOWLEDGE_PLUGIN_ACTOR,
  KNOWLEDGE_PLUGIN_INJECT,
  KNOWLEDGE_PLUGIN_NAME,
  KNOWLEDGE_SERVICE_KEY,
  createKnowledgePlugin,
  type KnowledgePluginConfig,
} from '../src/plugin.js';
import { ANNOTATED_CONTENT, MODEL_CODE, SCHEMA, StubExtractionSchemaPort } from './abox-helpers.js';

const PACKAGE_DIR = fileURLToPath(new URL('..', import.meta.url));
const packageJson = JSON.parse(readFileSync(join(PACKAGE_DIR, 'package.json'), 'utf8')) as {
  ontologyHarness: { plugin: { tools: string[] } };
};

interface FakeCtx {
  ctx: CordisContextLike;
  provided: Map<string, unknown>;
  tools: ToolDefinitionLike[];
  emitted: { eventName: string; payload: unknown }[];
  logs: string[];
}

function fakeCtx(options: { emit?: boolean; tools?: boolean; logger?: boolean } = {}): FakeCtx {
  const provided = new Map<string, unknown>();
  const tools: ToolDefinitionLike[] = [];
  const emitted: { eventName: string; payload: unknown }[] = [];
  const logs: string[] = [];
  const ctx: CordisContextLike = {
    provide: (name, service) => {
      provided.set(name, service);
    },
  };
  if (options.tools !== false) {
    (ctx as { tools?: { register(tool: ToolDefinitionLike): void } }).tools = {
      register: (tool) => {
        tools.push(tool);
      },
    };
  }
  if (options.logger !== false) {
    (ctx as { logger?: { info(message: string): void } }).logger = {
      info: (message) => {
        logs.push(message);
      },
    };
  }
  if (options.emit !== false) {
    (ctx as { emit?: (eventName: string, payload: unknown) => void }).emit = (eventName, payload) => {
      emitted.push({ eventName, payload });
    };
  }
  return { ctx, provided, tools, emitted, logs };
}

function apiOf(fake: FakeCtx): KnowledgeApi {
  return fake.provided.get(KNOWLEDGE_SERVICE_KEY) as KnowledgeApi;
}

function toolOf(fake: FakeCtx, name: string): ToolDefinitionLike {
  const tool = fake.tools.find((item) => item.name === name);
  if (!tool) throw new Error(`工具未注册：${name}`);
  return tool;
}

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true });
});

describe('Host 插件入口', () => {
  it('贡献 knowledgeBase 服务并注册 21 个 kb_* 工具', () => {
    const fake = fakeCtx();
    const plugin = createKnowledgePlugin({ store: createMemoryKnowledgeStore() });
    expect(plugin.name).toBe(KNOWLEDGE_PLUGIN_NAME);
    expect(KNOWLEDGE_PLUGIN_NAME).toBe('knowledge-base');
    expect(KNOWLEDGE_SERVICE_KEY).toBe('knowledgeBase');
    plugin.apply(fake.ctx);
    expect(apiOf(fake)).toBeInstanceOf(KnowledgeApi);
    expect(fake.tools).toHaveLength(21);
    expect(fake.tools.every((tool) => tool.name.startsWith('kb_'))).toBe(true);
  });

  it('默认主体具备知识库管理员与文档索引器角色，工具可直接执行', () => {
    const fake = fakeCtx();
    createKnowledgePlugin({ store: createMemoryKnowledgeStore() }).apply(fake.ctx);
    expect(DEFAULT_KNOWLEDGE_PLUGIN_ACTOR.roles).toEqual(['ROLE-02', 'ROLE-AUTO-02']);
    const kb = toolOf(fake, 'kb_save').handler({ kbName: '产品知识库' }) as { kbCode: string };
    expect(toolOf(fake, 'kb_toggle').handler({ kbCode: kb.kbCode, action: '启用' })).toMatchObject({ kbStatus: '已启用' });
  });

  it('停用知识库经 ctx.emit 发出 KNOWLEDGE_BASE_DISABLED 事件', () => {
    const fake = fakeCtx();
    createKnowledgePlugin({ store: createMemoryKnowledgeStore() }).apply(fake.ctx);
    const kb = toolOf(fake, 'kb_save').handler({ kbName: '产品知识库' }) as { kbCode: string };
    toolOf(fake, 'kb_toggle').handler({ kbCode: kb.kbCode, action: '启用' });
    toolOf(fake, 'kb_toggle').handler({ kbCode: kb.kbCode, action: '停用' });
    expect(fake.emitted).toHaveLength(1);
    expect(fake.emitted[0]?.eventName).toBe(KNOWLEDGE_BASE_DISABLED);
    expect(fake.emitted[0]?.payload).toMatchObject({ behaviorRef: 'B-06', triggeredBy: 'FUNC-09', linkageRef: 'LJ-07' });
  });

  it('显式事件收集器优先于 ctx.emit；无 emit 无 tools 的宿主也能装载', () => {
    const events = new InMemoryKnowledgeEventSink();
    const fake = fakeCtx();
    createKnowledgePlugin({ store: createMemoryKnowledgeStore(), events }).apply(fake.ctx);
    const kb = toolOf(fake, 'kb_save').handler({ kbName: '产品知识库' }) as { kbCode: string };
    toolOf(fake, 'kb_toggle').handler({ kbCode: kb.kbCode, action: '启用' });
    toolOf(fake, 'kb_toggle').handler({ kbCode: kb.kbCode, action: '停用' });
    expect(events.events).toHaveLength(1);
    expect(fake.emitted).toHaveLength(0);

    const bare = fakeCtx({ emit: false, tools: false });
    expect(() => createKnowledgePlugin({ store: createMemoryKnowledgeStore() }).apply(bare.ctx)).not.toThrow();
    expect(apiOf(bare)).toBeInstanceOf(KnowledgeApi);
    expect(bare.tools).toHaveLength(0);
  });

  it('runtimeConfig 覆盖构造配置（主体与分块参数）', () => {
    const fake = fakeCtx();
    const store = createMemoryKnowledgeStore();
    createKnowledgePlugin({ store, actor: { actorId: 'constructor', roles: [] } }).apply(fake.ctx, {
      actor: { actorId: 'runtime', roles: ['ROLE-02'] },
      chunkOptions: { chunkSize: 4 },
    });
    const kb = toolOf(fake, 'kb_save').handler({ kbName: '产品知识库' }) as { kbCode: string };
    expect(store.knowledgeBases.list()[0]?.createdBy).toBe('runtime');
    toolOf(fake, 'kb_toggle').handler({ kbCode: kb.kbCode, action: '启用' });
    const uploaded = toolOf(fake, 'kb_document_upload').handler({
      kbCode: kb.kbCode,
      docName: '说明.pdf',
      docType: 'PDF',
      fileSource: 'local/a.pdf',
      fileSizeKb: 1,
      content: 'abcdefgh',
    }) as { document: { docCode: string } };
    const triggered = toolOf(fake, 'kb_document_parse').handler({ docCode: uploaded.document.docCode }) as {
      task: { parseTaskId: string };
    };
    expect(toolOf(fake, 'kb_parse_task_run').handler({ parseTaskId: triggered.task.parseTaskId })).toMatchObject({
      chunkCount: 2,
    });
  });

  it('缺省 JSON 文件仓储按 dataFile 落盘并可跨实例复用', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kb-plugin-'));
    dirs.push(dir);
    const dataFile = join(dir, 'kb.json');
    const first = fakeCtx();
    createKnowledgePlugin({ dataFile }).apply(first.ctx);
    const kb = toolOf(first, 'kb_save').handler({ kbName: '产品知识库' }) as { kbCode: string };
    const second = fakeCtx();
    createKnowledgePlugin({ dataFile }).apply(second.ctx);
    expect(apiOf(second).listKnowledgeBases(DEFAULT_KNOWLEDGE_PLUGIN_ACTOR).total).toBe(1);
    expect(apiOf(second).getKnowledgeBase(DEFAULT_KNOWLEDGE_PLUGIN_ACTOR, { kbCode: kb.kbCode }).kbName).toBe('产品知识库');
  });

  it('注入的 provider 与凭据口令生效，检索链路共用同一索引存储', () => {
    const fake = fakeCtx();
    createKnowledgePlugin({ store: createMemoryKnowledgeStore(), credentialSecret: 'plugin-secret' }).apply(fake.ctx);
    const kb = toolOf(fake, 'kb_save').handler({ kbName: '产品知识库' }) as { kbCode: string };
    toolOf(fake, 'kb_toggle').handler({ kbCode: kb.kbCode, action: '启用' });
    const ds = toolOf(fake, 'kb_data_source_save').handler({
      kbCode: kb.kbCode,
      dataSourceName: '远端拉取',
      accessType: 'API 拉取',
      accessConfig: JSON.stringify({
        token: 'secret-token',
        documents: [{ docName: '远端.pdf', docType: 'PDF', fileSource: 'https://example.invalid/a', fileSizeKb: 2, content: '检索链路' }],
      }),
    }) as { dataSourceCode: string; accessConfigMasked: string };
    expect(ds.accessConfigMasked).not.toContain('secret-token');
    toolOf(fake, 'kb_data_source_sync').handler({ dataSourceCode: ds.dataSourceCode });
    const listed = apiOf(fake).listDocuments(DEFAULT_KNOWLEDGE_PLUGIN_ACTOR);
    const triggered = toolOf(fake, 'kb_document_parse').handler({ docCode: listed.rows[0]?.docCode as string }) as {
      task: { parseTaskId: string };
    };
    toolOf(fake, 'kb_parse_task_run').handler({ parseTaskId: triggered.task.parseTaskId });
    expect(toolOf(fake, 'kb_search').handler({ kbCode: kb.kbCode, keyword: '检索' })).toMatchObject({ totalHits: 1 });
  });

  it('默认导出即单例插件', () => {
    expect(knowledgePlugin.name).toBe(KNOWLEDGE_PLUGIN_NAME);
    const fake = fakeCtx();
    knowledgePlugin.apply(fake.ctx, { store: createMemoryKnowledgeStore() });
    expect(apiOf(fake)).toBeInstanceOf(KnowledgeApi);
  });
});

describe('cordis 挂载入口（Node barrel）', () => {
  it('包根必须导出 default 插件对象，否则 registry.plugin 判 invalid plugin 且 entry 无 fiber', () => {
    expect(nodeBarrel.default).toBe(knowledgePlugin);
    expect(nodeBarrel.default.name).toBe(KNOWLEDGE_PLUGIN_NAME);
    expect(nodeBarrel.default.inject).toEqual(['tools']);
    expect(typeof nodeBarrel.default.apply).toBe('function');
  });

  it('包根与插件模块导出 inject=[tools]，宿主才会注入 ctx.tools', () => {
    expect(nodeBarrel.inject).toEqual(['tools']);
    expect(KNOWLEDGE_PLUGIN_INJECT).toEqual(['tools']);
    expect(createKnowledgePlugin().inject).toEqual(['tools']);
  });

  it('apply 输出注册回执，含 package.json 声明的全部 21 个 kb_* 工具名', () => {
    const fake = fakeCtx();
    createKnowledgePlugin({ store: createMemoryKnowledgeStore() }).apply(fake.ctx);
    expect(fake.logs).toHaveLength(1);
    const receipt = fake.logs[0] as string;
    expect(receipt).toContain(`${KNOWLEDGE_PLUGIN_NAME}: registered tools: `);
    expect(packageJson.ontologyHarness.plugin.tools).toHaveLength(21);
    for (const name of packageJson.ontologyHarness.plugin.tools) {
      expect(receipt).toContain(name);
    }
    expect(fake.tools.map((tool) => tool.name).sort()).toEqual([...packageJson.ontologyHarness.plugin.tools].sort());
  });

  it('宿主无 logger 时回执落 console；无 tools 时不注册也不回执且不抛错', () => {
    const spy = vi.spyOn(console, 'info').mockImplementation(() => {});
    try {
      const fake = fakeCtx({ logger: false });
      createKnowledgePlugin({ store: createMemoryKnowledgeStore() }).apply(fake.ctx);
      expect(fake.logs).toHaveLength(0);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(String(spy.mock.calls[0]?.[0])).toContain('kb_search');
    } finally {
      spy.mockRestore();
    }

    const bare = fakeCtx({ emit: false, tools: false });
    expect(() => createKnowledgePlugin({ store: createMemoryKnowledgeStore() }).apply(bare.ctx)).not.toThrow();
    expect(bare.tools).toHaveLength(0);
    expect(bare.logs).toHaveLength(0);
  });
});

/** D4 应用能力绑定只读端口 Stub（R-01 命中判定在规则侧） */
class StubBindingQueryPort implements AgentAppBindingQueryPort {
  constructor(private bindings: readonly KnowledgeBaseBindingView[] = []) {}

  listKnowledgeBaseBindings(): readonly KnowledgeBaseBindingView[] {
    return this.bindings;
  }

  setBindings(bindings: readonly KnowledgeBaseBindingView[]): void {
    this.bindings = bindings;
  }
}

/** D1 模型名称只读端口 Stub（REP-06 J02） */
class StubModelQueryPort implements OntologyModelQueryPort {
  findModelName(modelCode: string): string | undefined {
    return modelCode === MODEL_CODE ? SCHEMA.modelName : undefined;
  }
}

function binding(kbCode: string, overrides: Partial<KnowledgeBaseBindingView> = {}): KnowledgeBaseBindingView {
  return {
    bindingType: '知识库',
    bindingTargetKey: kbCode,
    bindingStatus: '有效',
    appCode: 'APP-1',
    appStatus: '已发布',
    refHealthStatus: '正常',
    ...overrides,
  };
}

interface OntologyFixture {
  fake: FakeCtx;
  store: MemoryKnowledgeStore;
  graph: LocalGraphStoreProvider;
  kbCode: string;
  docCode: string;
  parsed: ParseDocumentView;
}

/** 经工具 seam 走完「建库→启用→上传→解析」，图存储与向量索引共用同一索引仓储 */
function ontologyFixture(overrides: KnowledgePluginConfig = {}, graphAvailable = true): OntologyFixture {
  const fake = fakeCtx();
  const store = createMemoryKnowledgeStore();
  const indexStore = new LocalIndexStore();
  const resolveDocType = (docCode: string) =>
    store.documents.list().find((doc) => doc.docCode === docCode)?.docType;
  const graph = new LocalGraphStoreProvider(indexStore, resolveDocType);
  graph.setAvailable(graphAvailable);
  createKnowledgePlugin({
    store,
    indexProvider: new LocalVectorIndexProvider(indexStore),
    retrievalProvider: new LocalRetrievalProvider(indexStore, resolveDocType),
    graphStoreProvider: graph,
    extractionSchemaPort: new StubExtractionSchemaPort(),
    ...overrides,
  }).apply(fake.ctx);
  const kb = toolOf(fake, 'kb_save').handler({
    kbName: '供应链知识库',
    ontologyEnabled: '启用',
    ontologyModelCode: MODEL_CODE,
  }) as { kbCode: string };
  toolOf(fake, 'kb_toggle').handler({ kbCode: kb.kbCode, action: '启用' });
  const uploaded = toolOf(fake, 'kb_document_upload').handler({
    kbCode: kb.kbCode,
    docName: '供应链说明.pdf',
    docType: 'PDF',
    fileSource: 'local/a.pdf',
    fileSizeKb: 3,
    content: ANNOTATED_CONTENT,
  }) as { document: { docCode: string } };
  const triggered = toolOf(fake, 'kb_document_parse').handler({ docCode: uploaded.document.docCode }) as {
    task: { parseTaskId: string };
  };
  const parsed = toolOf(fake, 'kb_parse_task_run').handler({
    parseTaskId: triggered.task.parseTaskId,
  }) as ParseDocumentView;
  return { fake, store, graph, kbCode: kb.kbCode, docCode: uploaded.document.docCode, parsed };
}

function emittedNames(fake: FakeCtx): string[] {
  return fake.emitted.map((item) => item.eventName);
}

describe('Slice 4 插件配置接线', () => {
  it('缺省抽取 Schema 端口不可用时 R-05 跳过，解析索引与启用不受影响', () => {
    const { store, parsed } = ontologyFixture({
      extractionSchemaPort: new UnavailableExtractionSchemaPort(),
    });
    expect(parsed.document.docStatus).toBe('已索引');
    expect(parsed.extractionTask).toBeUndefined();
    expect(store.extractionTasks.list()[0]?.skipReason).toContain('知识库本体抽取条件校验不通过');
    expect(store.objectInstances.list()).toEqual([]);
    expect(store.linkInstances.list()).toEqual([]);
  });

  it('注入 Schema 端口与图存储后 LJ-09 自动建链，图谱增强检索命中', () => {
    const { fake, graph, kbCode, parsed } = ontologyFixture();
    expect(parsed.extractionTask).toMatchObject({ taskStatus: '成功', objectCount: 2, linkCount: 1 });
    expect(graph.listObjects(kbCode)).toHaveLength(2);
    expect(graph.listLinks(kbCode)).toHaveLength(1);
    expect(toolOf(fake, 'kb_search').handler({ kbCode, keyword: 'acme', graphEnhanced: true })).toMatchObject({
      retrievalMode: '本体图谱增强',
      degraded: false,
      totalHits: 1,
    });
    expect(toolOf(fake, 'kb_graph_query').handler({ kbCode })).toMatchObject({ reportRef: 'REP-06', total: 2 });
    expect(emittedNames(fake)).not.toContain(ONTOLOGY_EXTRACTION_DEGRADED);
  });

  it('图存储不可用时抽取降级：ctx.emit 收到 LJ-09 降级事件，检索回落普通 RAG', () => {
    const { fake, store, kbCode, parsed } = ontologyFixture({}, false);
    expect(parsed.document.docStatus).toBe('已索引');
    expect(parsed.extractionTask).toMatchObject({ taskStatus: '成功', objectCount: 2, linkCount: 1 });
    expect(parsed.extractionTask?.skipReason).toBe(GRAPH_STORE_UNAVAILABLE_REASON);
    expect(store.objectInstances.list()).toHaveLength(2);
    const degraded = fake.emitted.find((item) => item.eventName === ONTOLOGY_EXTRACTION_DEGRADED);
    expect(degraded?.payload).toMatchObject({
      behaviorRef: 'B-09',
      triggeredBy: 'B-07',
      linkageRef: 'LJ-09',
      kbCode,
      degradeReason: GRAPH_STORE_UNAVAILABLE_REASON,
    });
    expect(toolOf(fake, 'kb_search').handler({ kbCode, keyword: 'acme', graphEnhanced: true })).toMatchObject({
      retrievalMode: '普通 RAG',
      degraded: true,
      degradeReason: GRAPH_STORE_UNAVAILABLE_REASON,
      totalHits: 1,
    });
  });

  it('图存储不可用不阻塞作废：B-11/B-12 事件仍经 ctx.emit 发出', () => {
    const { fake, store, kbCode, docCode } = ontologyFixture({}, false);
    const voided = toolOf(fake, 'kb_document_void').handler({ docCode }) as {
      document: { docStatus: string };
      task: { voidTaskId: string };
    };
    expect(voided.document.docStatus).toBe('作废中');
    const cleaned = toolOf(fake, 'kb_void_task_run').handler({ voidTaskId: voided.task.voidTaskId }) as {
      document: { docStatus: string };
      task: { skipReason?: string };
      invalidatedObjectCount: number;
    };
    expect(cleaned.document.docStatus).toBe('已作废');
    expect(cleaned.invalidatedObjectCount).toBe(2);
    expect(cleaned.task.skipReason).toBe(GRAPH_STORE_UNAVAILABLE_REASON);
    expect(store.objectInstances.list().every((item) => item.objectStatus === '失效')).toBe(true);
    expect(emittedNames(fake)).toEqual(
      expect.arrayContaining([ONTOLOGY_INSTANCES_INVALIDATED, KNOWLEDGE_DOCUMENT_VOIDED]),
    );
    const invalidated = fake.emitted.find((item) => item.eventName === ONTOLOGY_INSTANCES_INVALIDATED);
    expect(invalidated?.payload).toMatchObject({ behaviorRef: 'B-11', triggeredBy: 'B-12', linkageRef: 'LJ-12' });
  });

  it('未装配图存储时投影跳过，检索降级原因取自缺省扩展点', () => {
    const { fake, kbCode, parsed } = ontologyFixture({ graphStoreProvider: undefined });
    expect(parsed.extractionTask?.skipReason).toBe(GRAPH_STORE_NOT_CONFIGURED_REASON);
    expect(toolOf(fake, 'kb_search').handler({ kbCode, keyword: 'acme', graphEnhanced: true })).toMatchObject({
      degraded: true,
      degradeReason: GRAPH_ENHANCEMENT_PENDING_REASON,
    });
  });

  it('显式 graphProvider 优先于 graphStoreProvider，投影与检索可分别装配', () => {
    const { fake, graph, kbCode } = ontologyFixture({
      graphProvider: new UnavailableGraphRetrievalProvider(),
    });
    expect(graph.listObjects(kbCode)).toHaveLength(2);
    expect(toolOf(fake, 'kb_search').handler({ kbCode, keyword: 'acme', graphEnhanced: true })).toMatchObject({
      retrievalMode: '普通 RAG',
      degraded: true,
      degradeReason: GRAPH_ENHANCEMENT_PENDING_REASON,
    });
  });

  it('注入绑定端口后 R-01 阻塞 kb_void，解除绑定后可作废并发 LJ-11 事件', () => {
    const bindings = new StubBindingQueryPort();
    const { fake, kbCode } = ontologyFixture({ agentAppBindingQueryPort: bindings });
    toolOf(fake, 'kb_toggle').handler({ kbCode, action: '停用' });
    bindings.setBindings([binding(kbCode)]);
    expect(() => toolOf(fake, 'kb_void').handler({ kbCode })).toThrowError(
      '请先解除应用能力绑定或重新发布应用后再作废知识库',
    );
    bindings.setBindings([binding(kbCode, { bindingStatus: '失效' })]);
    expect(toolOf(fake, 'kb_void').handler({ kbCode })).toMatchObject({
      kbStatus: '已作废',
      voidedDocumentCount: 1,
      invalidatedObjectCount: 2,
      invalidatedLinkCount: 1,
    });
    const voided = fake.emitted.find((item) => item.eventName === KNOWLEDGE_BASE_VOIDED);
    expect(voided?.payload).toMatchObject({ behaviorRef: 'B-11', triggeredBy: 'FUNC-10', linkageRef: 'LJ-11' });
  });

  it('注入模型端口后 REP-06 模型名称列取数，缺省落 null', () => {
    const injected = ontologyFixture({ ontologyModelQueryPort: new StubModelQueryPort() });
    const withModel = toolOf(injected.fake, 'kb_graph_query').handler({ kbCode: injected.kbCode }) as {
      rows: { modelName: string | null }[];
    };
    expect(withModel.rows.every((row) => row.modelName === SCHEMA.modelName)).toBe(true);
    const plain = ontologyFixture();
    const withoutModel = toolOf(plain.fake, 'kb_graph_query').handler({ kbCode: plain.kbCode }) as {
      rows: { modelName: string | null }[];
    };
    expect(withoutModel.rows.every((row) => row.modelName === null)).toBe(true);
  });

  it('runtimeConfig 覆盖新增配置项（抽取 Schema 端口与图存储）', () => {
    const fake = fakeCtx();
    const store = createMemoryKnowledgeStore();
    const graph = new LocalGraphStoreProvider();
    createKnowledgePlugin({ store, extractionSchemaPort: new UnavailableExtractionSchemaPort() }).apply(fake.ctx, {
      extractionSchemaPort: new StubExtractionSchemaPort(),
      graphStoreProvider: graph,
    });
    const kb = toolOf(fake, 'kb_save').handler({
      kbName: '供应链知识库',
      ontologyEnabled: '启用',
      ontologyModelCode: MODEL_CODE,
    }) as { kbCode: string };
    toolOf(fake, 'kb_toggle').handler({ kbCode: kb.kbCode, action: '启用' });
    const uploaded = toolOf(fake, 'kb_document_upload').handler({
      kbCode: kb.kbCode,
      docName: '供应链说明.pdf',
      docType: 'PDF',
      fileSource: 'local/a.pdf',
      fileSizeKb: 3,
      content: ANNOTATED_CONTENT,
    }) as { document: { docCode: string } };
    const triggered = toolOf(fake, 'kb_document_parse').handler({ docCode: uploaded.document.docCode }) as {
      task: { parseTaskId: string };
    };
    const parsed = toolOf(fake, 'kb_parse_task_run').handler({
      parseTaskId: triggered.task.parseTaskId,
    }) as ParseDocumentView;
    expect(parsed.extractionTask).toMatchObject({ taskStatus: '成功', objectCount: 2, linkCount: 1 });
    expect(graph.listObjects(kb.kbCode)).toHaveLength(2);
  });

  it('显式事件收集器优先于 ctx.emit，Slice 4 事件同样只落收集器', () => {
    const events = new InMemoryKnowledgeEventSink();
    const { fake, docCode } = ontologyFixture({ events });
    toolOf(fake, 'kb_document_void').handler({ docCode });
    toolOf(fake, 'kb_void_task_run').handler({});
    expect(events.events.map((item) => item.eventName)).toEqual(
      expect.arrayContaining([ONTOLOGY_INSTANCES_INVALIDATED, KNOWLEDGE_DOCUMENT_VOIDED]),
    );
    expect(fake.emitted).toHaveLength(0);
  });
});
