import { describe, expect, it } from 'vitest';
import {
  DSH_BUNDLED_SKILL_RANK,
  DSH_CATALOG_DESCRIPTION_MAX_LENGTH,
  DSH_FILESYSTEM_SKILL_RANKS,
  DSH_SKILLS_CHANGE_EVENT,
  ONTOLOGY_SKILL_PROVIDER_NAME,
  ONTOLOGY_SKILL_PROVIDER_RANK,
  ONTOLOGY_SKILL_SOURCE,
  toDshInvocationPolicy,
  type SkillCandidateLike,
  type SkillProviderControlLike,
} from '@ontology-harness/contracts';
import {
  createOntologySkillProvider,
  registerOntologySkillProvider,
} from '../src/integrations/skill-provider.js';
import { createSkillCatalogSignal } from '../src/integrations/skill-catalog.js';
import { discoverableSkillEntries } from '../src/services/support.js';
import { FakeSkillRegistry, stubFilesystemProvider } from './fake-skill-registry.js';
import { ACTOR, SKILL_BODY, createHarness, createSkill, createSource, type Harness } from './helpers.js';

function control(): { control: SkillProviderControlLike; abort: () => void; invalidated: () => number } {
  const lifecycle = new AbortController();
  let count = 0;
  return {
    control: {
      signal: lifecycle.signal,
      invalidate: () => {
        count += 1;
      },
    },
    abort: () => lifecycle.abort(),
    invalidated: () => count,
  };
}

function enabledHarness(): { harness: Harness; sourceCode: string; skillCode: string } {
  const harness = createHarness();
  const source = createSource(harness);
  const skill = createSkill(harness, source.sourceCode);
  harness.api.toggleSkill(ACTOR, { skillCode: skill.skillCode, action: '启用' });
  return { harness, sourceCode: source.sourceCode, skillCode: skill.skillCode };
}

function attach(harness: Harness): { registry: FakeSkillRegistry; dispose: () => void } {
  const registry = new FakeSkillRegistry();
  const dispose = registerOntologySkillProvider(
    registry,
    () => discoverableSkillEntries(harness.store),
    harness.catalog,
  );
  return { registry, dispose };
}

describe('硬要求 B：唯一自定义 SkillProvider 注册', () => {
  it('只注册一次，名称为 ontology-harness-skills，不占用保留名 runtime', () => {
    const { harness } = enabledHarness();
    const { registry, dispose } = attach(harness);
    expect(registry.providerNames()).toEqual([ONTOLOGY_SKILL_PROVIDER_NAME]);
    expect(ONTOLOGY_SKILL_PROVIDER_NAME).not.toBe('runtime');
    harness.api.toggleSkill(ACTOR, { skillCode: discoverableSkillEntries(harness.store)[0]?.skillCode as string, action: '停用' });
    expect(registry.providerNames()).toEqual([ONTOLOGY_SKILL_PROVIDER_NAME]);
    dispose();
    expect(registry.providerNames()).toEqual([]);
  });

  it('list 观测被宿主校验通过（名称语法、描述、rank、provider 自洽、双布尔）', async () => {
    const { harness } = enabledHarness();
    const { registry } = attach(harness);
    const summaries = await registry.list();
    expect(summaries).toHaveLength(1);
    expect(summaries[0]).toMatchObject({
      name: 'report-helper',
      description: '按口径生成周报的技能',
      source: ONTOLOGY_SKILL_SOURCE,
      provider: ONTOLOGY_SKILL_PROVIDER_NAME,
      invocation: { modelInvocable: true, userInvocable: true },
    });
    expect(registry.collectCount).toBe(1);
    // 目录按 revision 缓存，无变更时不重复采集
    await registry.list();
    expect(registry.collectCount).toBe(1);
  });

  it('候选不填 path，改用 opaque 资源基址；locator 指向技能与当前版本', async () => {
    const { harness, skillCode } = enabledHarness();
    const provider = createOntologySkillProvider(control().control, () => discoverableSkillEntries(harness.store));
    const observation = await provider.list({});
    expect(observation.complete).toBe(true);
    const candidate = observation.candidates[0] as SkillCandidateLike;
    expect(Object.hasOwn(candidate, 'path')).toBe(false);
    expect(candidate.rank).toBe(ONTOLOGY_SKILL_PROVIDER_RANK);
    expect(candidate.resourceBase).toEqual({ kind: 'opaque', description: '本体技能库来源「项目技能目录」（项目目录）' });
    expect(candidate.locator).toMatchObject({ skillCode });
    expect(candidate.metadata).toMatchObject({
      skillStatus: '已启用',
      currentVersionNo: '1.0.0',
      instructionPath: 'report-helper/SKILL.md',
      invocationPolicy: '模型与用户均可调用',
    });
  });

  it('四种调用策略逐一映射 DSH 双布尔并进入宿主目录', async () => {
    const { harness, skillCode } = enabledHarness();
    const { registry } = attach(harness);
    for (const policy of ['模型与用户均可调用', '仅模型调用', '仅用户调用', '均不可调用'] as const) {
      harness.api.setSkillPolicy(ACTOR, { skillCode, invocationPolicy: policy });
      const summaries = await registry.list();
      expect(summaries[0]?.invocation, policy).toEqual(toDshInvocationPolicy(policy));
    }
  });

  it('whenToUse 取自技能文件 frontmatter', async () => {
    const harness = createHarness();
    const source = createSource(harness);
    const skill = createSkill(harness, source.sourceCode, 'report-helper', {
      instructionContent: ['---', 'name: report-helper', 'description: 按口径生成周报的技能', 'whenToUse: 需要周报时', '---', '', SKILL_BODY].join('\n'),
    });
    harness.api.toggleSkill(ACTOR, { skillCode: skill.skillCode, action: '启用' });
    const { registry } = attach(harness);
    expect((await registry.list())[0]?.whenToUse).toBe('需要周报时');
  });
});

describe('rank 与合并 precedence（显式 rank=350）', () => {
  it('项目/用户目录（100~300）压过本体库，用户 agents 与内置（400~600）让位本体库', async () => {
    const { harness } = enabledHarness();
    const { registry } = attach(harness);
    const same = [{ name: 'report-helper', description: '文件系统同名技能' }];
    expect(DSH_FILESYSTEM_SKILL_RANKS).toEqual({
      'project-dsh': 100,
      'project-agents': 200,
      custom: 300,
      'user-dsh': 400,
      'user-agents': 500,
      bundled: 600,
    });
    expect(DSH_BUNDLED_SKILL_RANK).toBe(600);
    expect(ONTOLOGY_SKILL_PROVIDER_RANK).toBe(350);

    for (const rank of [100, 200, 300]) {
      const dispose = registry.registerStubProvider(stubFilesystemProvider(rank, same));
      expect((await registry.list())[0]?.provider, `rank ${rank}`).toBe(`filesystem-${rank}`);
      dispose();
    }
    for (const rank of [400, 500, 600]) {
      const dispose = registry.registerStubProvider(stubFilesystemProvider(rank, same));
      expect((await registry.list())[0]?.provider, `rank ${rank}`).toBe(ONTOLOGY_SKILL_PROVIDER_NAME);
      dispose();
    }
  });

  it('同名技能只出现一次，get 命中的是胜出 provider 的正文', async () => {
    const { harness } = enabledHarness();
    const { registry } = attach(harness);
    registry.registerStubProvider(stubFilesystemProvider(100, [{ name: 'report-helper', description: '文件系统同名技能' }]));
    const summaries = await registry.list();
    expect(summaries).toHaveLength(1);
    expect((await registry.get('report-helper'))?.content).toContain('filesystem body');
  });

  it('无同名冲突时本体技能可被 get 取到当前版本正文', async () => {
    const { harness } = enabledHarness();
    const { registry } = attach(harness);
    const definition = await registry.get('report-helper');
    expect(definition?.content).toContain('name: "report-helper"');
    expect(definition?.provider).toBe(ONTOLOGY_SKILL_PROVIDER_NAME);
    expect(await registry.get('not-registered')).toBeUndefined();
  });
});

describe('变更即 control.invalidate()（缓存失效与 skills/change）', () => {
  it('来源、导入、策略、启停、下架、删除每一步都失效宿主缓存', async () => {
    const harness = createHarness();
    const { registry } = attach(harness);
    await registry.list();
    const baseline = registry.invalidateCount;

    const source = createSource(harness);
    expect(registry.invalidateCount).toBe(baseline + 1);
    const skill = createSkill(harness, source.sourceCode);
    expect(registry.invalidateCount).toBe(baseline + 2);
    harness.api.setSkillPolicy(ACTOR, { skillCode: skill.skillCode, invocationPolicy: '仅用户调用' });
    expect(registry.invalidateCount).toBe(baseline + 3);
    harness.api.toggleSkill(ACTOR, { skillCode: skill.skillCode, action: '启用' });
    expect(registry.invalidateCount).toBe(baseline + 4);
    expect(await registry.list()).toHaveLength(1);
    harness.api.toggleSkill(ACTOR, { skillCode: skill.skillCode, action: '停用' });
    expect(registry.invalidateCount).toBe(baseline + 5);
    expect(await registry.list()).toHaveLength(0);
    harness.api.toggleSkill(ACTOR, { skillCode: skill.skillCode, action: '启用' });
    harness.api.removeSkill(ACTOR, { skillCode: skill.skillCode });
    expect(await registry.list()).toHaveLength(0);
    harness.api.deleteSkill(ACTOR, { skillCode: skill.skillCode });
    expect(registry.invalidateCount).toBe(baseline + 8);
    expect(registry.changeEvents.every((name) => name === DSH_SKILLS_CHANGE_EVENT)).toBe(true);
    expect(registry.changeEvents).toHaveLength(8);
  });

  it('失败事务不失效缓存（宿主目录不被误刷）', async () => {
    const { harness, sourceCode } = enabledHarness();
    const { registry } = attach(harness);
    await registry.list();
    const baseline = registry.invalidateCount;
    expect(() => createSkill(harness, sourceCode, 'report-helper')).toThrowError('同一技能下版本号不可重复');
    expect(registry.invalidateCount).toBe(baseline);
  });

  it('注销后目录信号不再触发 invalidate，provider 生命周期已 abort', async () => {
    const { harness } = enabledHarness();
    const { registry, dispose } = attach(harness);
    await registry.list();
    const baseline = registry.invalidateCount;
    dispose();
    createSource(harness, '第二个来源');
    expect(registry.invalidateCount).toBe(baseline);
    expect(await registry.list()).toHaveLength(0);
  });
});

describe('可发现口径（已启用技能 + 启用来源 + 当前版本）', () => {
  it('已登记/已停用/已下架与已删除技能不进入目录', async () => {
    const harness = createHarness();
    const { registry } = attach(harness);
    const source = createSource(harness);
    const skill = createSkill(harness, source.sourceCode);
    expect(await registry.list()).toHaveLength(0);
    harness.api.toggleSkill(ACTOR, { skillCode: skill.skillCode, action: '启用' });
    expect(await registry.list()).toHaveLength(1);
    harness.api.toggleSkill(ACTOR, { skillCode: skill.skillCode, action: '停用' });
    expect(await registry.list()).toHaveLength(0);
    harness.api.toggleSkill(ACTOR, { skillCode: skill.skillCode, action: '启用' });
    harness.api.removeSkill(ACTOR, { skillCode: skill.skillCode });
    expect(await registry.list()).toHaveLength(0);
  });

  it('来源停用等于切断该来源全部技能供给，重新启用即恢复', async () => {
    const { harness, sourceCode } = enabledHarness();
    const { registry } = attach(harness);
    expect(await registry.list()).toHaveLength(1);
    harness.api.toggleSkillSource(ACTOR, { sourceCode, action: '停用' });
    expect(await registry.list()).toHaveLength(0);
    harness.api.toggleSkillSource(ACTOR, { sourceCode, action: '启用' });
    expect(await registry.list()).toHaveLength(1);
  });

  it('缺少当前版本的技能被跳过（INV-12 兜底）', () => {
    const { harness } = enabledHarness();
    expect(discoverableSkillEntries(harness.store)).toHaveLength(1);
    const version = harness.store.versions.list()[0];
    harness.store.versions.update({ ...(version as NonNullable<typeof version>), isCurrentVersion: false });
    expect(discoverableSkillEntries(harness.store)).toHaveLength(0);
  });

  it('非法名称与超长描述的存量条目被挡下，不让宿主整个目录读取失败', async () => {
    const { harness } = enabledHarness();
    const { registry } = attach(harness);
    const skill = harness.store.skills.list()[0];
    harness.store.skills.update({ ...(skill as NonNullable<typeof skill>), skillKey: 'Bad_Name' });
    harness.catalog.notify();
    expect(await registry.list()).toHaveLength(0);
    harness.store.skills.update({
      ...(skill as NonNullable<typeof skill>),
      skillDescription: '长'.repeat(DSH_CATALOG_DESCRIPTION_MAX_LENGTH + 1),
    });
    harness.catalog.notify();
    expect(await registry.list()).toHaveLength(0);
    harness.store.skills.update({
      ...(skill as NonNullable<typeof skill>),
      skillDescription: '长'.repeat(DSH_CATALOG_DESCRIPTION_MAX_LENGTH),
    });
    harness.catalog.notify();
    expect(await registry.list()).toHaveLength(1);
  });
});

describe('get 定位与生命周期边界', () => {
  it('版本切换后旧 locator 取不到定义，新 locator 取到新正文', async () => {
    const { harness, sourceCode, skillCode } = enabledHarness();
    const { registry } = attach(harness);
    expect((await registry.get('report-helper'))?.content).toContain('name: "report-helper"');
    const oldLocator = discoverableSkillEntries(harness.store)[0]?.versionRecordCode as string;
    harness.api.importSkill(ACTOR, {
      sourceCode,
      skillKey: 'report-helper',
      displayName: '报表助手',
      skillDescription: '按口径生成周报的技能',
      versionNo: '2.0.0',
      instructionContent: `${SKILL_BODY}\n\n新增口径说明。`,
    });
    const provider = createOntologySkillProvider(control().control, () => discoverableSkillEntries(harness.store));
    const candidate = (await provider.list({})).candidates[0] as SkillCandidateLike;
    expect(await provider.get({ ...candidate, locator: { skillCode, versionRecordCode: oldLocator } }, {})).toBeUndefined();
    const second = await registry.get('report-helper');
    expect(second?.content).toContain('新增口径说明。');
    expect(second?.metadata).toMatchObject({ currentVersionNo: '2.0.0' });
  });

  it('畸形或外部 locator 返回 undefined', async () => {
    const { harness } = enabledHarness();
    const provider = createOntologySkillProvider(control().control, () => discoverableSkillEntries(harness.store));
    const candidate = (await provider.list({})).candidates[0] as SkillCandidateLike;
    for (const locator of [undefined, null, 'x', {}, { skillCode: 'SKILL-1' }]) {
      expect(await provider.get({ ...candidate, locator }, {})).toBeUndefined();
    }
    expect(
      await provider.get({ ...candidate, locator: { skillCode: 'SKILL-OTHER', versionRecordCode: 'SKILLVER-OTHER' } }, {}),
    ).toBeUndefined();
  });

  it('control.signal abort 后 list 报不完整、get 返回 undefined', async () => {
    const { harness } = enabledHarness();
    const harnessControl = control();
    const provider = createOntologySkillProvider(harnessControl.control, () => discoverableSkillEntries(harness.store));
    expect((await provider.list({})).complete).toBe(true);
    harnessControl.abort();
    expect(await provider.list({})).toEqual({ candidates: [], complete: false });
    const candidate = { name: 'report-helper' } as unknown as SkillCandidateLike;
    expect(await provider.get(candidate, {})).toBeUndefined();
    expect(harnessControl.invalidated()).toBe(0);
  });

  it('调用方 signal 已 abort 时按上游口径抛出', async () => {
    const { harness } = enabledHarness();
    const provider = createOntologySkillProvider(control().control, () => discoverableSkillEntries(harness.store));
    const lifecycle = new AbortController();
    lifecycle.abort();
    await expect(provider.list({ signal: lifecycle.signal })).rejects.toThrow();
    const candidate = (await provider.list({})).candidates[0] as SkillCandidateLike;
    await expect(provider.get(candidate, { signal: lifecycle.signal })).rejects.toThrow();
  });

  it('读取函数抛错时 list 透传异常（不静默返回空目录）', async () => {
    const provider = createOntologySkillProvider(control().control, () => {
      throw new Error('库不可用');
    });
    await expect(provider.list({})).rejects.toThrowError('库不可用');
  });

  it('空库返回完整空观测，而不是不完整', async () => {
    const harness = createHarness();
    const provider = createOntologySkillProvider(control().control, () => discoverableSkillEntries(harness.store));
    expect(await provider.list({})).toEqual({ candidates: [], complete: true });
  });
});

describe('目录信号自身口径', () => {
  it('notify 递增 revision 并通知全部订阅者，退订后不再收到', () => {
    const signal = createSkillCatalogSignal();
    let first = 0;
    let second = 0;
    const unsubscribe = signal.subscribe(() => {
      first += 1;
    });
    signal.subscribe(() => {
      second += 1;
    });
    signal.notify();
    expect([first, second, signal.revision]).toEqual([1, 1, 1]);
    unsubscribe();
    signal.notify();
    expect([first, second, signal.revision]).toEqual([1, 2, 2]);
  });
});