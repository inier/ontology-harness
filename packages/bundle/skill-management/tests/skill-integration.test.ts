import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  DSH_SKILLS_CHANGE_EVENT,
  ERROR_CODES,
  ONTOLOGY_SKILL_PROVIDER_NAME,
  ONTOLOGY_SKILL_PROVIDER_RANK,
  REP03_FULL_COLUMN_LABELS,
  REP03_FULL_RESULT_COLUMNS,
  SKILL_DISABLED,
  isDomainError,
  type CordisContextLike,
  type SkillCandidateLike,
  type SkillDomainEvent,
  type SkillProviderControlLike,
  type SkillProviderLike,
  type ToolDefinitionLike,
} from '@ontology-harness/contracts';
import {
  SKILL_SERVICE_KEY,
  createSkillClientGateway,
  createSkillPlugin,
  type ActorContext,
  type SkillApi,
} from '@ontology-harness/skill-management';
import {
  SKILL_SCREENS,
  createSkillUiController,
  escapeHtml,
  renderWorkspaceHtml,
  type ScreenRenderState,
  type SkillUiController,
} from '@ontology-harness/ui-skill';
import {
  DemoSkillBindingPort,
  DemoSkillBindingQueryPort,
  DemoSkillRegistry,
  mountSkillHost,
  type MountedSkillHost,
} from '../src/index.js';

const ACTOR: ActorContext = { actorId: 'integration', roles: ['ROLE-03', 'ROLE-AUTO-03'] };
const S11 = 'frmSkillSourceList';
const S12 = 'frmSkillList';
const S13 = 'frmSkillQuery';

const tempDirs: string[] = [];

afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function uiOf(host: MountedSkillHost, actor: ActorContext = ACTOR): SkillUiController {
  return createSkillUiController(createSkillClientGateway(host.api, actor));
}

function seedSource(ui: SkillUiController, sourceName = '集成技能目录'): string {
  ui.invoke(S11, 'actSourceAdd');
  ui.skillSourceList.setDialogValue('sourceName', sourceName);
  ui.skillSourceList.setDialogValue('sourceType', '项目目录');
  ui.skillSourceList.setDialogValue('sourcePath', '.dsh/skills');
  const saved = ui.invoke(S11, 'actSourceSave');
  expect(saved.ok, saved.message).toBe(true);
  return (saved.data as { sourceCode: string }).sourceCode;
}

function importViaUi(
  ui: SkillUiController,
  sourceCode: string,
  skillKey: string,
  displayName: string,
  versionNo = '1.0.0',
): { skillCode: string } {
  ui.invoke(S12, 'actSkillImport');
  ui.skillList.setImportValue('sourceCode', sourceCode);
  ui.skillList.setImportValue('skillKey', skillKey);
  ui.skillList.setImportValue('displayName', displayName);
  ui.skillList.setImportValue('skillDescription', `${displayName}的技能描述`);
  ui.skillList.setImportValue('versionNo', versionNo);
  ui.skillList.setImportValue('instructionContent', `# ${displayName}\n\n${displayName}的指令正文。`);
  const imported = ui.invoke(S12, 'actSkillImportConfirm');
  expect(imported.ok, imported.message).toBe(true);
  return (imported.data as { skill: { skillCode: string } }).skill;
}

function toolOf(host: MountedSkillHost, name: string): ToolDefinitionLike {
  const tool = host.tools.find((item) => item.name === name);
  expect(tool, `缺少工具「${name}」`).toBeDefined();
  return tool as ToolDefinitionLike;
}

/** 三屏渲染状态取自 Client 控制器当前态，与 e2e 演示同一口径 */
function statesOf(ui: SkillUiController, permissions: readonly string[]): Record<string, ScreenRenderState> {
  const source = ui.skillSourceList.state();
  const list = ui.skillList.state();
  const query = ui.skillQuery.state();
  const rows = (items: readonly object[]): Record<string, unknown>[] =>
    items.map((item) => Object.fromEntries(Object.entries(item)));
  return {
    [S11]: {
      permissions,
      rows: rows(source.rows),
      total: source.total,
      selectedKey: source.selectedSourceCode,
      dialogOpen: source.dialog !== undefined,
      values: source.dialog?.values ?? {},
    },
    [S12]: {
      permissions,
      rows: rows(list.rows),
      total: list.total,
      selectedKey: list.selectedSkillCode,
      dialogOpen: list.importDialog !== undefined || list.policyDialog !== undefined,
      values: { ...(list.importDialog?.values ?? {}), skillConfirmMessage: list.skillConfirmMessage ?? '' },
    },
    [S13]: {
      permissions,
      rows: rows(query.rows),
      total: query.total,
      summary: { ...query.summary },
      values: { ...query.conditions, format: query.exportFormat },
    },
  };
}

describe('Client 控制器 ↔ 真实 Host 服务全链路（经组合包 ctx 贡献接线）', () => {
  it('界面导入并启用后，界面列表、skill_* 工具与 ctx.skills 目录三处同口径', async () => {
    const host = mountSkillHost();
    const ui = uiOf(host);
    const sourceCode = seedSource(ui);
    const skill = importViaUi(ui, sourceCode, 'weekly-digest', '周报摘要');
    expect(ui.invoke(S12, 'actSkillToggle').ok).toBe(true);

    const listed = ui.skillList.state().rows;
    expect(listed.map((row) => row.skillKey)).toEqual(['weekly-digest']);

    const queried = (await toolOf(host, 'skill_catalog_query').execute({})) as {
      rows: { skillKey: string; skillStatus: string }[];
      summary: { totalSkills: number; enabledSkills: number };
    };
    expect(queried.rows.map((row) => row.skillKey)).toEqual(['weekly-digest']);
    expect(queried.summary).toEqual({ totalSkills: 1, enabledSkills: 1, boundSkills: 0 });

    const catalog = await host.registry.list();
    expect(catalog.map((item) => item.name)).toEqual(['weekly-digest']);
    expect((await host.registry.get('weekly-digest'))?.content).toContain('周报摘要的指令正文。');
    expect(host.store.skills.list().map((record) => record.skillCode)).toEqual([skill.skillCode]);
  });

  it('工具入库的技能在界面列表与 provider 目录中同样可见', async () => {
    const host = mountSkillHost();
    const ui = uiOf(host);
    const sourceCode = seedSource(ui);
    const imported = (await toolOf(host, 'skill_import').execute({
      sourceCode,
      skillKey: 'tool-authored',
      displayName: '工具登记技能',
      skillDescription: '经 skill_import 工具登记',
      versionNo: '1.0.0',
      instructionContent: '# 工具登记技能',
    })) as { skill: { skillCode: string; skillStatus: string } };
    expect(imported.skill.skillStatus).toBe('已登记');

    ui.skillList.refresh();
    expect(ui.skillList.state().rows.map((row) => row.skillKey)).toEqual(['tool-authored']);
    expect(await host.registry.list()).toHaveLength(0);

    await toolOf(host, 'skill_toggle').execute({ skillCode: imported.skill.skillCode, action: '启用' });
    expect((await host.registry.list()).map((item) => item.name)).toEqual(['tool-authored']);
    ui.skillList.refresh();
    expect(ui.skillList.state().rows[0]?.skillStatus).toBe('已启用');
  });

  it('Host-only 字段 instructionPath / changeNote 经网关生效（Client 表单不透传）', () => {
    const host = mountSkillHost();
    const gateway = createSkillClientGateway(host.api, ACTOR);
    const source = gateway.saveSkillSource({
      sourceName: '单文件技能目录',
      sourceType: '项目目录',
      sourcePath: '.dsh/skills',
    });
    const imported = gateway.importSkill({
      sourceCode: source.sourceCode,
      skillKey: 'flat-skill',
      displayName: '单文件技能',
      skillDescription: '以 <技能标识>.md 形式存放',
      versionNo: '1.0.0',
      changeNote: '首次登记',
      instructionContent: '# 单文件技能',
      instructionPath: 'flat-skill.md',
    });
    expect(imported.skill.instructionPath).toBe('flat-skill.md');
    expect(imported.version.changeNote).toBe('首次登记');

    const appended = gateway.importSkill({
      sourceCode: source.sourceCode,
      skillKey: 'flat-skill',
      displayName: '单文件技能',
      skillDescription: '以 <技能标识>.md 形式存放',
      versionNo: '1.1.0',
      changeNote: '补充口径',
      instructionContent: '# 单文件技能 v1.1',
    });
    expect(appended.mode).toBe('追加版本');
    expect(appended.skill.instructionPath).toBe('flat-skill.md');
    const detail = gateway.getSkillDetail({ skillCode: imported.skill.skillCode });
    expect(detail.versions).toHaveLength(2);
    expect(new Set(detail.versions.map((version) => version.changeNote))).toEqual(
      new Set(['首次登记', '补充口径']),
    );
  });

  it('非法 instructionPath 由 Host 拒绝，中文原文透传到界面结果', () => {
    const host = mountSkillHost();
    const gateway = createSkillClientGateway(host.api, ACTOR);
    const source = gateway.saveSkillSource({
      sourceName: '路径校验目录',
      sourceType: '项目目录',
      sourcePath: '.dsh/skills',
    });
    expect(() =>
      gateway.importSkill({
        sourceCode: source.sourceCode,
        skillKey: 'bad-path',
        displayName: '非法路径技能',
        skillDescription: '路径不符合 DSH 技能格式',
        versionNo: '1.0.0',
        instructionContent: '# 非法路径技能',
        instructionPath: 'skills/bad-path/README.md',
      }),
    ).toThrowError('指令文件路径必须符合 DSH 技能格式（<技能标识>/SKILL.md 或 <技能标识>.md）');
    expect(host.store.skills.list()).toHaveLength(0);
  });
});

describe('Host DomainError 中文原文透传到界面（yaml violationMessage）', () => {
  it('界面自身前置与 Host 业务守卫分层给出提示，失败都不改仓储', () => {
    const host = mountSkillHost();
    const ui = uiOf(host);
    const notSelected = ui.invoke(S12, 'actSkillToggle');
    expect(notSelected.code).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
    expect(notSelected.message).toBe('请先在列表中选择一行技能');

    const sourceCode = seedSource(ui);
    ui.invoke(S12, 'actSkillImport');
    const missing = ui.invoke(S12, 'actSkillImportConfirm');
    expect(missing.message).toBe('请选择技能来源');

    const skill = importViaUi(ui, sourceCode, 'guard-probe', '守卫技能');
    ui.invoke(S12, 'actSkillPolicy');
    ui.skillList.setPolicyValue('invocationPolicy', '不存在的策略');
    const badPolicy = ui.invoke(S12, 'actSkillPolicySave');
    expect(badPolicy.message).toBe('调用策略取值不在模型枚举范围内');
    expect(host.store.skills.list().find((item) => item.skillCode === skill.skillCode)?.invocationPolicy).toBe(
      '模型与用户均可调用',
    );
  });

  it('导入失败整批回滚：界面统计与 provider 目录都不变', async () => {
    const host = mountSkillHost();
    const ui = uiOf(host);
    const sourceCode = seedSource(ui);
    importViaUi(ui, sourceCode, 'stable-skill', '稳定技能');
    ui.invoke(S12, 'actSkillToggle');
    const before = ui.skillList.state().total;
    const revision = host.registry.invalidateCount;

    ui.invoke(S12, 'actSkillImport');
    ui.skillList.setImportValue('sourceCode', sourceCode);
    ui.skillList.setImportValue('skillKey', 'stable-skill');
    ui.skillList.setImportValue('displayName', '稳定技能');
    ui.skillList.setImportValue('skillDescription', '稳定技能的技能描述');
    ui.skillList.setImportValue('versionNo', '1.0.0');
    ui.skillList.setImportValue('instructionContent', '# 重复版本');
    const duplicated = ui.invoke(S12, 'actSkillImportConfirm');
    expect(duplicated.code).toBe(ERROR_CODES.INV_11);
    expect(duplicated.message).toBe('同一技能下版本号不可重复');
    expect(host.store.versions.list()).toHaveLength(1);
    expect(ui.skillList.state().total).toBe(before);
    expect(host.registry.invalidateCount).toBe(revision);
    expect((await host.registry.list()).map((item) => item.name)).toEqual(['stable-skill']);
  });

  it('DomainError 携带规则/行为引用，界面只取 message 不泄漏内部细节', () => {
    const host = mountSkillHost();
    const gateway = createSkillClientGateway(host.api, ACTOR);
    const source = gateway.saveSkillSource({
      sourceName: '引用核对目录',
      sourceType: '项目目录',
      sourcePath: '.dsh/skills',
    });
    try {
      gateway.importSkill({
        sourceCode: source.sourceCode,
        skillKey: 'x',
        displayName: '短标识',
        skillDescription: '标识过短',
        versionNo: '1.0.0',
        instructionContent: '# 短标识',
      });
      expect.unreachable('REF-10 应当拒绝');
    } catch (error) {
      expect(isDomainError(error)).toBe(true);
      const details = (error as { details: Record<string, unknown> }).details;
      expect(details['ruleRef']).toBe('REF-10');
      expect(details['behaviorRef']).toBe('FUNC-13');
    }
  });
});

describe('D4 端口经组合根注入（真实绑定落库属 Slice 6，此处只核对端口接线）', () => {
  it('注入只读端口后 REP-03 统计与 R-02 阻断同时生效', () => {
    const bindingQuery = new DemoSkillBindingQueryPort();
    const events: SkillDomainEvent[] = [];
    const sink = { publish: (event: SkillDomainEvent) => void events.push(event) };
    const host = mountSkillHost({
      config: {
        events: sink,
        bindingPort: new DemoSkillBindingPort(bindingQuery, sink),
        skillBindingQueryPort: bindingQuery,
      },
    });
    const ui = uiOf(host);
    const sourceCode = seedSource(ui);
    const skill = importViaUi(ui, sourceCode, 'bound-skill', '被绑定技能');
    ui.invoke(S12, 'actSkillToggle');
    bindingQuery.set([
      {
        bindingType: '技能',
        bindingTargetKey: skill.skillCode,
        bindingStatus: '有效',
        appCode: 'APP-9',
        appName: '装配应用',
        appStatus: '已发布',
        refHealthStatus: '正常',
      },
    ]);

    const query = ui.invoke(S13, 'actSkillQuery');
    expect((query.data as { summary: { boundSkills: number } }).summary.boundSkills).toBe(1);

    ui.invoke(S12, 'actSkillRemove');
    const blocked = ui.invoke(S12, 'actSkillRemove');
    expect(blocked.code).toBe(ERROR_CODES.R02);
    expect(blocked.message).toBe('请先解除应用能力绑定或重新发布应用后再下架技能');
    expect(ui.skillList.state().rows[0]?.skillStatus).toBe('已启用');

    const disabled = ui.invoke(S12, 'actSkillToggle');
    expect((disabled.data as { invalidatedBindingCount: number }).invalidatedBindingCount).toBe(1);
    expect(events.filter((event) => event.eventName === SKILL_DISABLED)).toHaveLength(1);

    bindingQuery.set([]);
    ui.invoke(S12, 'actSkillRemove');
    expect(ui.invoke(S12, 'actSkillRemove').ok).toBe(true);
    expect(ui.skillList.state().rows[0]?.skillStatus).toBe('已下架');
  });

  it('缺省组合不装配 D4 端口：绑定统计恒 0、R-02 恒通过、B-06 只发事件', async () => {
    const host = mountSkillHost();
    const ui = uiOf(host);
    const sourceCode = seedSource(ui);
    importViaUi(ui, sourceCode, 'unbound-skill', '未绑定技能');
    ui.invoke(S12, 'actSkillToggle');
    const query = ui.invoke(S13, 'actSkillQuery');
    expect((query.data as { summary: { boundSkills: number } }).summary.boundSkills).toBe(0);
    const disabled = ui.invoke(S12, 'actSkillToggle');
    expect((disabled.data as { invalidatedBindingCount: number }).invalidatedBindingCount).toBe(0);
    expect(host.events.map((event) => event.eventName)).toEqual([SKILL_DISABLED]);
    ui.invoke(S12, 'actSkillRemove');
    expect(ui.invoke(S12, 'actSkillRemove').ok).toBe(true);
    expect(await host.registry.list()).toHaveLength(0);
  });
});

describe('ctx.skills 供料契约（组合包侧宿主替身核对，非真机装载）', () => {
  it('目录按 revision 缓存，写变更后 invalidate 触发 skills/change 并重新取数', async () => {
    const host = mountSkillHost();
    await host.registry.list();
    await host.registry.list();
    expect(host.registry.collectCount).toBe(1);

    const ui = uiOf(host);
    const sourceCode = seedSource(ui);
    expect(host.registry.invalidateCount).toBeGreaterThan(0);
    expect(host.registry.changeEvents.every((event) => event === DSH_SKILLS_CHANGE_EVENT)).toBe(true);
    importViaUi(ui, sourceCode, 'cache-probe', '缓存技能');
    ui.invoke(S12, 'actSkillToggle');
    expect((await host.registry.list()).map((item) => item.name)).toEqual(['cache-probe']);
    expect(host.registry.collectCount).toBeGreaterThan(1);
  });

  it('作用域销毁后既注销 provider，也退订目录信号', async () => {
    const host = mountSkillHost();
    const ui = uiOf(host);
    const sourceCode = seedSource(ui);
    importViaUi(ui, sourceCode, 'dispose-probe', '销毁技能');
    ui.invoke(S12, 'actSkillToggle');
    expect(await host.registry.list()).toHaveLength(1);

    host.dispose();
    const invalidateBefore = host.registry.invalidateCount;
    ui.skillList.refresh();
    ui.invoke(S12, 'actSkillToggle');
    expect(host.registry.invalidateCount).toBe(invalidateBefore);
    expect(host.registry.providerNames()).toEqual([]);
    expect(await host.registry.list()).toHaveLength(0);
  });

  it('保留名 runtime 被拒绝，注册失败即 abort 生命周期信号', () => {
    const registry = new DemoSkillRegistry();
    let signal: AbortSignal | undefined;
    const reserved: SkillProviderLike = {
      name: 'runtime',
      list: async () => [],
      get: async () => undefined,
    };
    expect(() =>
      registry.registerProvider((control) => {
        signal = control.signal;
        return reserved;
      }),
    ).toThrowError('"runtime" is reserved for runtime skill registrations');
    expect(signal?.aborted).toBe(true);
    expect(registry.providerNames()).toEqual([]);
  });

  it('非法候选被宿主拒绝：空描述、非有限 rank、provider 不自洽、非布尔调用开关', async () => {
    const base: SkillCandidateLike = {
      name: 'probe-skill',
      description: '合法描述',
      invocation: { modelInvocable: true, userInvocable: true },
      source: 'custom',
      provider: 'probe-provider',
      rank: ONTOLOGY_SKILL_PROVIDER_RANK,
      locator: { path: 'probe-skill/SKILL.md' },
    };
    const cases: [Partial<SkillCandidateLike>, string][] = [
      [{ description: '' }, 'has no description'],
      [{ rank: Number.NaN }, 'has an invalid rank'],
      [{ provider: 'other-provider' }, 'belongs to another provider'],
      [{ name: 'Not_Kebab' }, 'has an invalid name'],
    ];
    for (const [patch, reason] of cases) {
      const registry = new DemoSkillRegistry();
      const candidate = { ...base, ...patch } as SkillCandidateLike;
      registry.registerProvider(() => ({
        name: 'probe-provider',
        list: async () => [candidate],
        get: async () => undefined,
      }));
      await expect(registry.list()).rejects.toThrowError(reason);
    }

    const registry = new DemoSkillRegistry();
    registry.registerProvider(() => ({
      name: 'probe-provider',
      list: async () => [
        { ...base, invocation: { modelInvocable: true, userInvocable: 'yes' } } as unknown as SkillCandidateLike,
      ],
      get: async () => undefined,
    }));
    await expect(registry.list()).rejects.toThrowError('has a non-boolean invocation policy');
  });

  it('dispose 后 control.signal 被 abort，且该注册的 invalidate 不再广播', () => {
    const registry = new DemoSkillRegistry();
    let control: SkillProviderControlLike | undefined;
    const dispose = registry.registerProvider((instance) => {
      control = instance;
      return {
        name: 'probe-provider',
        list: async () => [],
        get: async () => undefined,
      };
    });
    control?.invalidate();
    expect(registry.changeEvents).toHaveLength(1);
    dispose();
    expect(control?.signal.aborted).toBe(true);
    control?.invalidate();
    expect(registry.changeEvents).toHaveLength(1);
  });

  it('provider 名称与 rank 常量取自 contracts，同名技能按 rank 升序取胜者', async () => {
    const registry = new DemoSkillRegistry();
    const winner = (rank: number, provider: string): SkillProviderLike => ({
      name: provider,
      list: async () => [
        {
          name: 'shared-skill',
          description: `${provider} 的同名技能`,
          invocation: { modelInvocable: true, userInvocable: true },
          source: 'custom',
          provider,
          rank,
          locator: { path: 'shared-skill/SKILL.md' },
        },
      ],
      get: async (candidate) => ({
        name: candidate.name,
        description: candidate.description,
        invocation: candidate.invocation,
        source: candidate.source,
        provider: candidate.provider,
        content: `# ${provider}`,
      }),
    });
    registry.registerProvider(() => winner(400, 'user-dsh-probe'));
    registry.registerProvider(() => winner(ONTOLOGY_SKILL_PROVIDER_RANK, ONTOLOGY_SKILL_PROVIDER_NAME));
    expect((await registry.get('shared-skill'))?.provider).toBe(ONTOLOGY_SKILL_PROVIDER_NAME);
    registry.registerProvider(() => winner(100, 'project-dsh-probe'));
    expect((await registry.get('shared-skill'))?.provider).toBe('project-dsh-probe');
    expect((await registry.list()).map((item) => item.name)).toEqual(['shared-skill']);
  });
});

describe('JSON 文件仓储与渲染产物', () => {
  it('cordis.patch.yml 的 dataFile 落盘后重新装载，界面与 provider 仍读到同一批数据', async () => {
    const dataFile = join(tempDir('skill-management-store-'), 'skill-management.json');
    const mountWithFile = (): { ui: SkillUiController; registry: DemoSkillRegistry } => {
      const registry = new DemoSkillRegistry();
      const provided = new Map<string, unknown>();
      const ctx: CordisContextLike = {
        provide: (name, service) => provided.set(name, service),
        skills: registry,
      };
      createSkillPlugin().apply(ctx, { dataFile });
      const api = provided.get(SKILL_SERVICE_KEY) as SkillApi;
      return { ui: createSkillUiController(createSkillClientGateway(api, ACTOR)), registry };
    };

    const first = mountWithFile();
    const sourceCode = seedSource(first.ui, '落盘技能目录');
    importViaUi(first.ui, sourceCode, 'persisted-skill', '落盘技能');
    first.ui.invoke(S12, 'actSkillToggle');
    expect((await first.registry.list()).map((item) => item.name)).toEqual(['persisted-skill']);
    expect(JSON.parse(readFileSync(dataFile, 'utf8'))).toHaveProperty('skills');

    const second = mountWithFile();
    expect(second.ui.skillSourceList.state().rows.map((row) => row.sourceName)).toEqual(['落盘技能目录']);
    expect(second.ui.skillList.state().rows.map((row) => row.skillKey)).toEqual(['persisted-skill']);
    expect((await second.registry.list()).map((item) => item.name)).toEqual(['persisted-skill']);
  });

  it('三屏 HTML 取自真实 Host 状态，含逐字 MU 布局、全部行动点与 REP-03 中文列名', () => {
    const host = mountSkillHost();
    const gateway = createSkillClientGateway(host.api, ACTOR);
    const ui = createSkillUiController(gateway);
    const sourceCode = seedSource(ui, '渲染技能目录');
    importViaUi(ui, sourceCode, 'render-skill', '渲染技能');
    ui.invoke(S12, 'actSkillToggle');
    ui.invoke(S13, 'actSkillQuery');
    const html = renderWorkspaceHtml(SKILL_SCREENS, statesOf(ui, gateway.actor.permissions));

    for (const screen of SKILL_SCREENS) {
      expect(html).toContain(`data-screen-id="${screen.screenId}"`);
      expect(html).toContain(`data-prototype-ref="${screen.prototypeRef}"`);
      expect(html).toContain(escapeHtml(screen.layout));
      expect(html).toContain(screen.layoutSourceRef);
      for (const element of screen.elements) expect(html).toContain(element.id);
      for (const action of screen.actions) expect(html).toContain(`data-action-id="${action.actionId}"`);
    }
    expect(html).toContain('渲染技能目录');
    expect(html).toContain('渲染技能');
    for (const column of REP03_FULL_RESULT_COLUMNS) {
      expect(html).toContain(REP03_FULL_COLUMN_LABELS[column]);
    }
  });

  it('工具导出与界面导出字节一致，且工具出口是 lossless JSON', async () => {
    const host = mountSkillHost();
    const ui = uiOf(host);
    const sourceCode = seedSource(ui);
    importViaUi(ui, sourceCode, 'export-skill', '导出技能');
    ui.skillQuery.setExportFormat('CSV');
    const viaUi = ui.invoke(S13, 'actSkillQueryExport').data as { content: Uint8Array; fileName: string };
    const viaTool = (await toolOf(host, 'skill_catalog_export').execute({ format: 'CSV' })) as {
      content: number[];
      fileName: string;
    };
    expect(viaTool.fileName).toBe(viaUi.fileName);
    expect(Array.isArray(viaTool.content)).toBe(true);
    expect(viaTool.content).toEqual([...viaUi.content]);
    expect(JSON.stringify(viaTool)).not.toContain('undefined');
  });
});