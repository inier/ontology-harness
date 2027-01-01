import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  InMemorySkillEventSink,
  ONTOLOGY_SKILL_PROVIDER_NAME,
  SKILL_DISABLED,
  type CordisContextLike,
  type SkillSourceView,
  type ToolDefinitionLike,
} from '@ontology-harness/contracts';
import { SkillApi } from '../src/api/skill-api.js';
import { DEFAULT_SKILL_DATA_FILE } from '../src/repository/json-file-store.js';
import { createMemorySkillStore } from '../src/repository/repository.js';
import * as nodeBarrel from '../src/index.js';
import skillPlugin, {
  DEFAULT_SKILL_PLUGIN_ACTOR,
  SKILL_PLUGIN_INJECT,
  SKILL_PLUGIN_NAME,
  SKILL_SERVICE_KEY,
  createSkillPlugin,
} from '../src/plugin.js';
import { FakeSkillRegistry } from './fake-skill-registry.js';
import { SKILL_BODY, StubSkillBindingPort, StubSkillBindingQueryPort, binding } from './helpers.js';

const PACKAGE_DIR = fileURLToPath(new URL('..', import.meta.url));
const packageJson = JSON.parse(readFileSync(join(PACKAGE_DIR, 'package.json'), 'utf8')) as {
  dsh: { plugin: { id: string; runtime: string; entry: string; provides: string[]; tools: string[] } };
};

interface FakeCtx {
  ctx: CordisContextLike;
  provided: Map<string, unknown>;
  tools: ToolDefinitionLike[];
  emitted: { eventName: string; payload: unknown }[];
  logs: string[];
  skills: FakeSkillRegistry;
  effects: { label: string | undefined; disposers: (() => unknown)[] }[];
  runEffects: () => void;
}

function fakeCtx(
  options: { emit?: boolean; tools?: boolean; logger?: boolean; skills?: boolean; effect?: boolean } = {},
): FakeCtx {
  const provided = new Map<string, unknown>();
  const tools: ToolDefinitionLike[] = [];
  const emitted: { eventName: string; payload: unknown }[] = [];
  const logs: string[] = [];
  const skills = new FakeSkillRegistry();
  const effects: { label: string | undefined; disposers: (() => unknown)[] }[] = [];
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
  if (options.skills !== false) {
    (ctx as { skills?: FakeSkillRegistry }).skills = skills;
  }
  if (options.effect !== false) {
    (ctx as { effect?: (callback: () => Iterator<() => unknown>, label?: string) => void }).effect = (callback, label) => {
      const disposers: (() => unknown)[] = [];
      const iterator = callback();
      let step = iterator.next();
      while (step.done !== true) {
        disposers.push(step.value);
        step = iterator.next();
      }
      effects.push({ label, disposers });
    };
  }
  return {
    ctx,
    provided,
    tools,
    emitted,
    logs,
    skills,
    effects,
    runEffects: () => {
      for (const effect of effects) for (const dispose of effect.disposers) dispose();
    },
  };
}

function apiOf(fake: FakeCtx): SkillApi {
  return fake.provided.get(SKILL_SERVICE_KEY) as SkillApi;
}

function toolOf(fake: FakeCtx, name: string): ToolDefinitionLike {
  const tool = fake.tools.find((item) => item.name === name);
  if (!tool) throw new Error(`工具未注册：${name}`);
  return tool;
}

function seedSourceAndSkill(fake: FakeCtx): { sourceCode: string; skillCode: string } {
  const source = toolOf(fake, 'skill_source_save').handler({
    sourceName: '项目技能目录',
    sourceType: '项目目录',
    sourcePath: '.dsh/skills',
  }) as SkillSourceView;
  const imported = toolOf(fake, 'skill_import').handler({
    sourceCode: source.sourceCode,
    skillKey: 'report-helper',
    displayName: '报表助手',
    skillDescription: '按口径生成周报的技能',
    versionNo: '1.0.0',
    instructionContent: SKILL_BODY,
  }) as { skill: { skillCode: string } };
  return { sourceCode: source.sourceCode, skillCode: imported.skill.skillCode };
}

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true });
});

describe('Host 插件入口', () => {
  it('贡献 skillsManagement 服务并注册 9 个 skill_* 工具', () => {
    const fake = fakeCtx();
    const plugin = createSkillPlugin({ store: createMemorySkillStore() });
    expect(plugin.name).toBe(SKILL_PLUGIN_NAME);
    expect(SKILL_PLUGIN_NAME).toBe('skill-management');
    expect(SKILL_SERVICE_KEY).toBe('skillsManagement');
    plugin.apply(fake.ctx);
    expect(apiOf(fake)).toBeInstanceOf(SkillApi);
    expect(fake.tools).toHaveLength(9);
    expect(fake.tools.every((tool) => tool.name.startsWith('skill_'))).toBe(true);
  });

  it('默认主体具备技能管理员与应用装配器角色，工具可直接执行', () => {
    const fake = fakeCtx();
    createSkillPlugin({ store: createMemorySkillStore() }).apply(fake.ctx);
    expect(DEFAULT_SKILL_PLUGIN_ACTOR.roles).toEqual(['ROLE-03', 'ROLE-AUTO-03']);
    const { skillCode } = seedSourceAndSkill(fake);
    expect(toolOf(fake, 'skill_toggle').handler({ skillCode, action: '启用' })).toMatchObject({ skillStatus: '已启用' });
  });

  it('停用技能经 ctx.emit 发出 SKILL_DISABLED（B-06 / LJ-08）', () => {
    const fake = fakeCtx();
    createSkillPlugin({ store: createMemorySkillStore() }).apply(fake.ctx);
    const { skillCode } = seedSourceAndSkill(fake);
    toolOf(fake, 'skill_toggle').handler({ skillCode, action: '启用' });
    toolOf(fake, 'skill_toggle').handler({ skillCode, action: '停用' });
    expect(fake.emitted).toHaveLength(1);
    expect(fake.emitted[0]?.eventName).toBe(SKILL_DISABLED);
    expect(fake.emitted[0]?.payload).toMatchObject({ behaviorRef: 'B-06', triggeredBy: 'FUNC-15', linkageRef: 'LJ-08' });
  });

  it('显式事件收集器优先于 ctx.emit；无 emit/tools/skills 的宿主也能装载', () => {
    const events = new InMemorySkillEventSink();
    const fake = fakeCtx();
    createSkillPlugin({ store: createMemorySkillStore(), events }).apply(fake.ctx);
    const { skillCode } = seedSourceAndSkill(fake);
    toolOf(fake, 'skill_toggle').handler({ skillCode, action: '启用' });
    toolOf(fake, 'skill_toggle').handler({ skillCode, action: '停用' });
    expect(events.events).toHaveLength(1);
    expect(fake.emitted).toHaveLength(0);

    const bare = fakeCtx({ emit: false, tools: false, skills: false, effect: false });
    expect(() => createSkillPlugin({ store: createMemorySkillStore() }).apply(bare.ctx)).not.toThrow();
    expect(apiOf(bare)).toBeInstanceOf(SkillApi);
    expect(bare.tools).toHaveLength(0);
    expect(bare.skills.providerNames()).toEqual([]);
  });

  it('注入 B-06 写侧端口后停用回传联动计数；只读端口驱动 R-02', () => {
    const bindingPort = new StubSkillBindingPort();
    const bindings = new StubSkillBindingQueryPort();
    const fake = fakeCtx();
    createSkillPlugin({ store: createMemorySkillStore(), bindingPort, skillBindingQueryPort: bindings }).apply(fake.ctx);
    const { skillCode } = seedSourceAndSkill(fake);
    toolOf(fake, 'skill_toggle').handler({ skillCode, action: '启用' });
    bindings.setBindings([binding(skillCode)]);
    expect(() => toolOf(fake, 'skill_remove').handler({ skillCode })).toThrowError(
      '请先解除应用能力绑定或重新发布应用后再下架技能',
    );
    expect(toolOf(fake, 'skill_toggle').handler({ skillCode, action: '停用' })).toMatchObject({
      invalidatedBindingCount: 2,
      markedAppCodes: ['APP-1', 'APP-2'],
    });
    expect(bindingPort.commands).toHaveLength(1);
    expect(toolOf(fake, 'skill_catalog_query').handler({})).toMatchObject({ total: 1 });
    bindings.setBindings([]);
    expect(toolOf(fake, 'skill_remove').handler({ skillCode })).toMatchObject({ skillStatus: '已下架' });
  });

  it('runtimeConfig 覆盖构造配置（主体与仓储）', () => {
    const fake = fakeCtx();
    const store = createMemorySkillStore();
    createSkillPlugin({ store: createMemorySkillStore(), actor: { actorId: 'constructor', roles: [] } }).apply(fake.ctx, {
      store,
      actor: { actorId: 'runtime', roles: ['ROLE-03'] },
    });
    seedSourceAndSkill(fake);
    expect(store.sources.list()[0]?.createdBy).toBe('runtime');
  });

  it('缺省 JSON 文件仓储按 dataFile 落盘并可跨实例复用', () => {
    const dir = mkdtempSync(join(tmpdir(), 'skill-plugin-'));
    dirs.push(dir);
    const dataFile = join(dir, 'skill.json');
    const first = fakeCtx();
    createSkillPlugin({ dataFile }).apply(first.ctx);
    const { skillCode } = seedSourceAndSkill(first);
    const second = fakeCtx();
    createSkillPlugin({ dataFile }).apply(second.ctx);
    expect(apiOf(second).listSkills(DEFAULT_SKILL_PLUGIN_ACTOR).total).toBe(1);
    expect(apiOf(second).getSkillDetail(DEFAULT_SKILL_PLUGIN_ACTOR, { skillCode }).skillKey).toBe('report-helper');
    expect(DEFAULT_SKILL_DATA_FILE).toBe('data/skill-management.json');
  });

  it('默认导出即单例插件', () => {
    expect(skillPlugin.name).toBe(SKILL_PLUGIN_NAME);
    const fake = fakeCtx();
    skillPlugin.apply(fake.ctx, { store: createMemorySkillStore() });
    expect(apiOf(fake)).toBeInstanceOf(SkillApi);
  });
});

describe('cordis 挂载入口（Node barrel）', () => {
  it('包根导出 default 插件对象，否则 registry.plugin 判 invalid plugin 且 entry 无 fiber', () => {
    expect(nodeBarrel.default).toBe(skillPlugin);
    expect(nodeBarrel.default.name).toBe(SKILL_PLUGIN_NAME);
    expect(nodeBarrel.default.inject).toEqual(['tools', 'skills']);
    expect(typeof nodeBarrel.default.apply).toBe('function');
  });

  it('包根与插件模块导出 inject=[tools, skills]，宿主才会注入 ctx.tools 与 ctx.skills', () => {
    expect(nodeBarrel.inject).toEqual(['tools', 'skills']);
    expect(SKILL_PLUGIN_INJECT).toEqual(['tools', 'skills']);
    expect(createSkillPlugin().inject).toEqual(['tools', 'skills']);
  });

  it('package.json 插件声明与运行时注册台账逐字一致', () => {
    const fake = fakeCtx();
    createSkillPlugin({ store: createMemorySkillStore() }).apply(fake.ctx);
    expect(packageJson.ontologyHarness.plugin.id).toBe(SKILL_PLUGIN_NAME);
    expect(packageJson.ontologyHarness.plugin.runtime).toBe('host');
    expect(packageJson.ontologyHarness.plugin.entry).toBe('./lib/index.js');
    expect(packageJson.ontologyHarness.plugin.provides).toEqual([SKILL_SERVICE_KEY]);
    expect(packageJson.ontologyHarness.plugin.tools).toHaveLength(9);
    expect(fake.tools.map((tool) => tool.name).sort()).toEqual([...packageJson.ontologyHarness.plugin.tools].sort());
  });

  it('apply 输出工具与 provider 两条注册回执，含全部声明工具名', () => {
    const fake = fakeCtx();
    createSkillPlugin({ store: createMemorySkillStore() }).apply(fake.ctx);
    expect(fake.logs).toHaveLength(2);
    const toolReceipt = fake.logs[0] as string;
    expect(toolReceipt).toContain(`${SKILL_PLUGIN_NAME}: registered tools: `);
    for (const name of packageJson.ontologyHarness.plugin.tools) expect(toolReceipt).toContain(name);
    expect(fake.logs[1]).toBe(`${SKILL_PLUGIN_NAME}: registered skill provider: ${ONTOLOGY_SKILL_PROVIDER_NAME}`);
  });

  it('宿主无 logger 时回执落 console；无 tools/skills 时不注册也不回执且不抛错', () => {
    const spy = vi.spyOn(console, 'info').mockImplementation(() => {});
    try {
      const fake = fakeCtx({ logger: false });
      createSkillPlugin({ store: createMemorySkillStore() }).apply(fake.ctx);
      expect(fake.logs).toHaveLength(0);
      expect(spy).toHaveBeenCalledTimes(2);
      expect(String(spy.mock.calls[0]?.[0])).toContain('skill_catalog_export');
      expect(String(spy.mock.calls[1]?.[0])).toContain(ONTOLOGY_SKILL_PROVIDER_NAME);
    } finally {
      spy.mockRestore();
    }

    const bare = fakeCtx({ emit: false, tools: false, skills: false });
    expect(() => createSkillPlugin({ store: createMemorySkillStore() }).apply(bare.ctx)).not.toThrow();
    expect(bare.tools).toHaveLength(0);
    expect(bare.logs).toHaveLength(0);
    expect(bare.effects).toHaveLength(0);
  });
});

describe('ctx.skills provider 装载与生命周期', () => {
  it('apply 内同步注册唯一 provider，工具写入即失效宿主目录缓存', async () => {
    const fake = fakeCtx();
    createSkillPlugin({ store: createMemorySkillStore() }).apply(fake.ctx);
    expect(fake.skills.providerNames()).toEqual([ONTOLOGY_SKILL_PROVIDER_NAME]);
    expect(await fake.skills.list()).toHaveLength(0);
    const { skillCode } = seedSourceAndSkill(fake);
    expect(await fake.skills.list()).toHaveLength(0);
    toolOf(fake, 'skill_toggle').handler({ skillCode, action: '启用' });
    expect(await fake.skills.list()).toHaveLength(1);
    expect(fake.skills.changeEvents.length).toBeGreaterThan(0);
    toolOf(fake, 'skill_toggle').handler({ skillCode, action: '停用' });
    expect(await fake.skills.list()).toHaveLength(0);
  });

  it('ctx.effect 登记 disposer，作用域销毁后注销注册并退订目录信号', async () => {
    const fake = fakeCtx();
    createSkillPlugin({ store: createMemorySkillStore() }).apply(fake.ctx);
    const { skillCode } = seedSourceAndSkill(fake);
    toolOf(fake, 'skill_toggle').handler({ skillCode, action: '启用' });
    expect(fake.effects).toHaveLength(1);
    expect(fake.effects[0]?.label).toBe(`${SKILL_PLUGIN_NAME} skill provider`);
    expect(fake.effects[0]?.disposers).toHaveLength(1);
    const baseline = fake.skills.invalidateCount;
    fake.runEffects();
    expect(fake.skills.providerNames()).toEqual([]);
    toolOf(fake, 'skill_toggle').handler({ skillCode, action: '停用' });
    expect(fake.skills.invalidateCount).toBe(baseline);
    expect(await fake.skills.list()).toHaveLength(0);
  });

  it('宿主未提供 ctx.effect 时仍完成注册（provider 自身按 control.signal 自清）', async () => {
    const fake = fakeCtx({ effect: false });
    createSkillPlugin({ store: createMemorySkillStore() }).apply(fake.ctx);
    expect(fake.effects).toHaveLength(0);
    expect(fake.skills.providerNames()).toEqual([ONTOLOGY_SKILL_PROVIDER_NAME]);
    const { skillCode } = seedSourceAndSkill(fake);
    toolOf(fake, 'skill_toggle').handler({ skillCode, action: '启用' });
    expect(await fake.skills.list()).toHaveLength(1);
  });

  it('两次装载互不串扰：各自 provider 与目录独立', async () => {
    const first = fakeCtx();
    const second = fakeCtx();
    createSkillPlugin({ store: createMemorySkillStore() }).apply(first.ctx);
    createSkillPlugin({ store: createMemorySkillStore() }).apply(second.ctx);
    const { skillCode } = seedSourceAndSkill(first);
    toolOf(first, 'skill_toggle').handler({ skillCode, action: '启用' });
    expect(await first.skills.list()).toHaveLength(1);
    expect(await second.skills.list()).toHaveLength(0);
    first.runEffects();
    expect(await first.skills.list()).toHaveLength(0);
    expect(second.skills.providerNames()).toEqual([ONTOLOGY_SKILL_PROVIDER_NAME]);
  });
});