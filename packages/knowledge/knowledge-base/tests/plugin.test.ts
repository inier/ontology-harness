import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  InMemoryKnowledgeEventSink,
  KNOWLEDGE_BASE_DISABLED,
  type CordisContextLike,
  type ToolDefinitionLike,
} from '@ontology-harness/contracts';
import { KnowledgeApi } from '../src/api/knowledge-api.js';
import { createMemoryKnowledgeStore } from '../src/repository/repository.js';
import knowledgePlugin, {
  DEFAULT_KNOWLEDGE_PLUGIN_ACTOR,
  KNOWLEDGE_PLUGIN_NAME,
  KNOWLEDGE_SERVICE_KEY,
  createKnowledgePlugin,
} from '../src/plugin.js';

interface FakeCtx {
  ctx: CordisContextLike;
  provided: Map<string, unknown>;
  tools: ToolDefinitionLike[];
  emitted: { eventName: string; payload: unknown }[];
}

function fakeCtx(options: { emit?: boolean; tools?: boolean } = {}): FakeCtx {
  const provided = new Map<string, unknown>();
  const tools: ToolDefinitionLike[] = [];
  const emitted: { eventName: string; payload: unknown }[] = [];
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
  if (options.emit !== false) {
    (ctx as { emit?: (eventName: string, payload: unknown) => void }).emit = (eventName, payload) => {
      emitted.push({ eventName, payload });
    };
  }
  return { ctx, provided, tools, emitted };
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
  it('贡献 knowledgeBase 服务并注册 10 个 kb_* 工具', () => {
    const fake = fakeCtx();
    const plugin = createKnowledgePlugin({ store: createMemoryKnowledgeStore() });
    expect(plugin.name).toBe(KNOWLEDGE_PLUGIN_NAME);
    expect(KNOWLEDGE_PLUGIN_NAME).toBe('knowledge-base');
    expect(KNOWLEDGE_SERVICE_KEY).toBe('knowledgeBase');
    plugin.apply(fake.ctx);
    expect(apiOf(fake)).toBeInstanceOf(KnowledgeApi);
    expect(fake.tools).toHaveLength(10);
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
