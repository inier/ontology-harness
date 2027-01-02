import { describe, expect, it, vi } from 'vitest';
import {
  ERROR_CODES,
  type CordisContextLike,
  type ToolDefinitionLike,
} from '@ontology-harness/contracts';
import {
  DEFAULT_GOVERNANCE_PLUGIN_ACTOR,
  GOVERNANCE_PLUGIN_INJECT,
  GOVERNANCE_PLUGIN_NAME,
  GOVERNANCE_SERVICE_KEY,
  createGovernancePlugin,
  governancePlugin,
  inject,
} from '../src/plugin.js';
import defaultPlugin from '../src/plugin.js';
import { GovernanceApi } from '../src/api/governance-api.js';
import { GovernanceRemoteController } from '../src/api/remote.js';
import {
  NO_ROLE,
  ROLE_ADMIN,
  codeOf,
  createRecordingFreshnessPort,
  memoryRecord,
  storeWithMemories,
} from './helpers.js';

const TOOL_NAMES = [
  'gov_dashboard_query',
  'gov_freshness_list',
  'gov_report_export',
  'gov_correction_save',
  'gov_correction_query',
  'gov_correction_reuse',
];

interface FakeContextOptions {
  readonly tools?: boolean;
  readonly logger?: boolean;
}

function fakeContext(options: FakeContextOptions = {}) {
  const provided = new Map<string, unknown>();
  const registered: ToolDefinitionLike[] = [];
  const logs: string[] = [];
  const plugins: { plugin: unknown; config: unknown }[] = [];
  const ctx: Record<string, unknown> = {
    provide(name: string, service: unknown) {
      provided.set(name, service);
    },
    plugin(plugin: unknown, config?: unknown) {
      plugins.push({ plugin, config });
    },
  };
  if (options.tools !== false) {
    ctx.tools = {
      register(tool: ToolDefinitionLike) {
        registered.push(tool);
      },
    };
  }
  if (options.logger === true) {
    ctx.logger = {
      info(message: string) {
        logs.push(message);
      },
    };
  }
  return { ctx: ctx as unknown as CordisContextLike, provided, registered, logs, plugins };
}

describe('createGovernancePlugin 插件声明', () => {
  it('导出插件名、注入依赖与默认导出实例', () => {
    const plugin = createGovernancePlugin();
    expect(plugin.name).toBe(GOVERNANCE_PLUGIN_NAME);
    expect(plugin.name).toBe('governance-observability');
    expect(plugin.inject).toEqual(['tools']);
    expect(inject).toEqual(['tools']);
    expect(GOVERNANCE_PLUGIN_INJECT).toEqual(['tools']);
    expect(GOVERNANCE_SERVICE_KEY).toBe('governanceObservability');
    expect(governancePlugin.name).toBe(GOVERNANCE_PLUGIN_NAME);
    expect(defaultPlugin).toBe(governancePlugin);
  });
});

describe('createGovernancePlugin apply', () => {
  it('提供 governanceObservability 服务、贡献 Remote 门面并注册 6 个工具与日志', () => {
    const store = storeWithMemories(memoryRecord({ memoryId: 'CM-0042' }));
    const plugin = createGovernancePlugin({ store, actor: ROLE_ADMIN });
    const { ctx, provided, registered, logs, plugins } = fakeContext({ logger: true });
    plugin.apply(ctx);
    const api = provided.get(GOVERNANCE_SERVICE_KEY);
    expect(api).toBeInstanceOf(GovernanceApi);
    expect((api as GovernanceApi).listCorrectionMemories(ROLE_ADMIN).rows[0]?.memoryId).toBe('CM-0042');
    expect(registered.map((tool) => tool.name)).toEqual(TOOL_NAMES);
    expect(logs).toEqual([
      'governance-observability: registered tools: gov_dashboard_query, gov_freshness_list, gov_report_export, gov_correction_save, gov_correction_query, gov_correction_reuse',
    ]);
    expect(plugins).toHaveLength(1);
    expect(plugins[0]?.plugin).toBe(GovernanceRemoteController);
    expect((plugins[0]?.config as { api: unknown }).api).toBe(api);
  });

  it('runtimeConfig 合并覆盖 config 的 store / actor / 端口', () => {
    const configStore = storeWithMemories(memoryRecord({ memoryId: 'CM-0001' }));
    const runtimeStore = storeWithMemories(
      memoryRecord({ memoryId: 'CM-0002', question: '另一条纠错问题' }),
    );
    const freshness = createRecordingFreshnessPort();
    freshness.pageResponder = () => ({
      rows: [],
      total: 0,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });
    const plugin = createGovernancePlugin({
      store: configStore,
      actor: NO_ROLE,
      dataFile: 'should-not-be-used.json',
    });
    const { ctx, provided, registered } = fakeContext();
    plugin.apply(ctx, { store: runtimeStore, actor: ROLE_ADMIN, freshnessPort: freshness });
    const api = provided.get(GOVERNANCE_SERVICE_KEY) as GovernanceApi;
    const listed = api.listCorrectionMemories(ROLE_ADMIN);
    expect(listed.rows.map((row) => row.memoryId)).toEqual(['CM-0002']);
    const save = registered.find((tool) => tool.name === 'gov_correction_save');
    const saved = save?.handler({
      question: '新问题',
      wrongAnswer: '错',
      correction: '对',
      memoryType: '纠错',
    }) as { memoryId: string };
    expect(saved.memoryId).toBe('CM-0003');
    const freshnessTool = registered.find((tool) => tool.name === 'gov_freshness_list');
    expect(freshnessTool?.handler({ status: '未标注' })).toEqual({
      rows: [],
      total: 0,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });
    expect(freshness.calls.listAssets).toEqual([{ status: '未标注' }]);
  });

  it('runtimeConfig 未覆盖 actor 时沿用 config actor，权限按主体生效', () => {
    const plugin = createGovernancePlugin({ store: storeWithMemories(), actor: NO_ROLE });
    const { ctx, registered } = fakeContext();
    plugin.apply(ctx, {});
    const save = registered.find((tool) => tool.name === 'gov_correction_save');
    expect(
      codeOf(() =>
        save?.handler({
          question: '问题',
          wrongAnswer: '错',
          correction: '对',
          memoryType: '纠错',
        }),
      ),
    ).toBe(ERROR_CODES.PERMISSION_DENIED);
  });

  it('无 ctx.tools 时仅提供服务与 Remote 贡献，不注册工具也不报错', () => {
    const plugin = createGovernancePlugin({ store: storeWithMemories() });
    const { ctx, provided, plugins } = fakeContext({ tools: false });
    expect(() => plugin.apply(ctx)).not.toThrow();
    expect(provided.get(GOVERNANCE_SERVICE_KEY)).toBeInstanceOf(GovernanceApi);
    expect(plugins).toHaveLength(1);
  });

  it('缺省使用默认数据文件路径与默认主体，不注入自定义 store 也可装载', () => {
    const { ctx, provided, registered, logs } = fakeContext({ logger: true });
    createGovernancePlugin().apply(ctx);
    const api = provided.get(GOVERNANCE_SERVICE_KEY) as GovernanceApi;
    expect(api).toBeInstanceOf(GovernanceApi);
    expect(registered.map((tool) => tool.name)).toEqual(TOOL_NAMES);
    expect(logs).toHaveLength(1);
    const query = registered.find((tool) => tool.name === 'gov_correction_query');
    expect(() => query?.handler({})).not.toThrow();
    expect(DEFAULT_GOVERNANCE_PLUGIN_ACTOR.roles).toEqual(['ROLE-02']);
  });

  it('ctx.logger 缺席时回退 console 输出注册日志', () => {
    const spy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    try {
      const plugin = createGovernancePlugin({ store: storeWithMemories(), actor: ROLE_ADMIN });
      const { ctx, registered } = fakeContext();
      plugin.apply(ctx);
      expect(registered).toHaveLength(6);
      expect(spy).toHaveBeenCalledWith(
        'governance-observability: registered tools: gov_dashboard_query, gov_freshness_list, gov_report_export, gov_correction_save, gov_correction_query, gov_correction_reuse',
      );
    } finally {
      spy.mockRestore();
    }
  });
});
