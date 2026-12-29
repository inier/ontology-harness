import { mkdtempSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ONTOLOGY_RELEASE_INVALIDATED,
  type CordisContextLike,
  type ToolDefinitionLike,
} from '@ontology-harness/contracts';
import { OntologyApi } from '../src/api/ontology-api.js';
import { DEFAULT_DATA_FILE } from '../src/repository/json-file-store.js';
import { createMemoryStore } from '../src/repository/repository.js';
import {
  DEFAULT_PLUGIN_ACTOR,
  ONTOLOGY_PLUGIN_NAME,
  ONTOLOGY_SERVICE_KEY,
  createOntologyPlugin,
  ontologyPlugin,
} from '../src/plugin.js';
import { VALID_ELEMENTS } from './helpers.js';

interface StubContext extends CordisContextLike {
  provided: Map<string, unknown>;
  registered: ToolDefinitionLike[];
  emitted: { eventName: string; payload: unknown }[];
}

function stubContext(options: { emit?: boolean; tools?: boolean } = {}): StubContext {
  const provided = new Map<string, unknown>();
  const registered: ToolDefinitionLike[] = [];
  const emitted: { eventName: string; payload: unknown }[] = [];
  const ctx: StubContext = {
    provided,
    registered,
    emitted,
    provide(name, service) {
      provided.set(name, service);
    },
  };
  if (options.tools !== false) {
    (ctx as { tools?: unknown }).tools = { register: (tool: ToolDefinitionLike) => registered.push(tool) };
  }
  if (options.emit) {
    (ctx as { emit?: unknown }).emit = (eventName: string, payload: unknown) => {
      emitted.push({ eventName, payload });
    };
  }
  return ctx;
}

const tempDirs: string[] = [];

function tempFile(): string {
  const dir = mkdtempSync(join(tmpdir(), 'ontology-plugin-'));
  tempDirs.push(dir);
  return join(dir, 'nested', 'ontology-harness.json');
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop() as string, { recursive: true, force: true });
  }
});

describe('Host 插件入口', () => {
  it('插件名与服务键固定，默认导出即插件实例', () => {
    expect(ONTOLOGY_PLUGIN_NAME).toBe('ontology-modeling');
    expect(ONTOLOGY_SERVICE_KEY).toBe('ontology');
    expect(ontologyPlugin.name).toBe(ONTOLOGY_PLUGIN_NAME);
    expect(DEFAULT_PLUGIN_ACTOR).toEqual({ actorId: 'dsh-host', roles: ['ROLE-01'] });
  });

  it('向 ctx 贡献 ontology 应用服务并注册 7 个工具', () => {
    const store = createMemoryStore();
    const ctx = stubContext();
    createOntologyPlugin({ store }).apply(ctx);
    expect(ctx.provided.get('ontology')).toBeInstanceOf(OntologyApi);
    expect(ctx.registered).toHaveLength(7);
    expect(ctx.registered.map((tool) => tool.name)).toContain('ontology_asset_query');
  });

  it('ctx 无工具注册表时只贡献服务，不抛错', () => {
    const ctx = stubContext({ tools: false });
    createOntologyPlugin({ store: createMemoryStore() }).apply(ctx);
    expect(ctx.provided.has('ontology')).toBe(true);
    expect(ctx.registered).toEqual([]);
  });

  it('默认主体为 ROLE-01，注册的工具可直接完成建模', () => {
    const store = createMemoryStore();
    const ctx = stubContext();
    createOntologyPlugin({ store }).apply(ctx);
    const created = ctx.registered[0]!.handler({ modelName: '供应链本体', businessDomain: '供应链' }) as {
      modelCode: string;
      createdBy: string;
    };
    expect(created.createdBy).toBe('dsh-host');
    ctx.registered[1]!.handler({ modelCode: created.modelCode, elementDefinitions: VALID_ELEMENTS });
    const report = ctx.registered[6]!.handler({}) as { total: number };
    expect(report.total).toBe(1);
  });

  it('自定义主体决定权限边界', () => {
    const ctx = stubContext();
    createOntologyPlugin({ store: createMemoryStore(), actor: { actorId: 'guest', roles: [] } }).apply(ctx);
    expect(() => ctx.registered[0]!.handler({ modelName: '越权本体', businessDomain: '供应链' })).toThrowError(
      '所需的权限',
    );
  });

  it('ctx.emit 存在时领域事件转发到事件总线', () => {
    const store = createMemoryStore();
    const ctx = stubContext({ emit: true });
    createOntologyPlugin({ store }).apply(ctx);
    const api = ctx.provided.get('ontology') as OntologyApi;
    const model = api.createModel(DEFAULT_PLUGIN_ACTOR, {
      modelName: '供应链本体',
      businessDomain: '供应链',
      elementDefinitions: VALID_ELEMENTS,
    });
    api.validateModel(DEFAULT_PLUGIN_ACTOR, { modelCode: model.modelCode });
    const { release } = api.publishModel(DEFAULT_PLUGIN_ACTOR, { modelCode: model.modelCode, releaseVersionNo: 'v1.0' });
    api.transitionRelease(DEFAULT_PLUGIN_ACTOR, { releaseCode: release.releaseCode, action: '下线' });
    expect(ctx.emitted).toHaveLength(1);
    expect(ctx.emitted[0]?.eventName).toBe(ONTOLOGY_RELEASE_INVALIDATED);
    expect(ctx.emitted[0]?.payload).toMatchObject({ behaviorRef: 'B-06', releaseCode: release.releaseCode });
  });

  it('显式 events 优先于 ctx.emit', () => {
    const store = createMemoryStore();
    const ctx = stubContext({ emit: true });
    createOntologyPlugin({ store }).apply(ctx);
    const configured = ctx.provided.get('ontology') as OntologyApi;
    const events: unknown[] = [];
    createOntologyPlugin({ store, events: { publish: (event) => events.push(event) } }).apply(ctx);
    const api = ctx.provided.get('ontology') as OntologyApi;
    expect(api).not.toBe(configured);
    const model = api.createModel(DEFAULT_PLUGIN_ACTOR, {
      modelName: '供应链本体',
      businessDomain: '供应链',
      elementDefinitions: VALID_ELEMENTS,
    });
    api.validateModel(DEFAULT_PLUGIN_ACTOR, { modelCode: model.modelCode });
    const { release } = api.publishModel(DEFAULT_PLUGIN_ACTOR, { modelCode: model.modelCode, releaseVersionNo: 'v1.0' });
    api.transitionRelease(DEFAULT_PLUGIN_ACTOR, { releaseCode: release.releaseCode, action: '归档' });
    expect(events).toHaveLength(1);
    expect(ctx.emitted).toEqual([]);
  });

  it('缺省使用 JSON 文件仓储，运行期配置可覆盖 dataFile', () => {
    const dataFile = tempFile();
    const ctx = stubContext();
    createOntologyPlugin().apply(ctx, { dataFile });
    const api = ctx.provided.get('ontology') as OntologyApi;
    api.createModel(DEFAULT_PLUGIN_ACTOR, { modelName: '落盘本体', businessDomain: '供应链' });
    expect(existsSync(dataFile)).toBe(true);
    expect(JSON.parse(readFileSync(dataFile, 'utf8')).models).toHaveLength(1);
    expect(DEFAULT_DATA_FILE).toBe('data/ontology-harness.json');
  });
});