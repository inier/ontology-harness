import { describe, expect, it } from 'vitest';
import type {
  ImportSkillView,
  SkillCatalogExportView,
  SkillCatalogQueryView,
  SkillDetailView,
  SkillSourceView,
  SkillView,
  ToggleSkillView,
  ToolDefinitionLike,
} from '@ontology-harness/contracts';
import { adaptSkillTool } from '../src/api/tool-adapter.js';
import { createSkillTools } from '../src/api/tools.js';
import { ACTOR, SKILL_BODY, StubSkillBindingQueryPort, binding, createHarness, type Harness } from './helpers.js';

const TOOL_NAMES = [
  'skill_source_save',
  'skill_source_toggle',
  'skill_import',
  'skill_policy_set',
  'skill_toggle',
  'skill_remove',
  'skill_delete',
  'skill_catalog_query',
  'skill_catalog_export',
] as const;

/** 镜像宿主 dsh-util-values.walkJsonValue：undefined、非有限数字、-0、空洞数组与非普通原型均被拒绝 */
function isLosslessJsonValue(value: unknown): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value) && !Object.is(value, -0);
  if (Array.isArray(value)) {
    if (Object.getPrototypeOf(value) !== Array.prototype) return false;
    if (Object.keys(value).length !== value.length) return false;
    return value.every(isLosslessJsonValue);
  }
  if (typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return false;
  return Object.values(value).every(isLosslessJsonValue);
}

function undefinedKeyPaths(value: unknown, path = '$'): string[] {
  if (Array.isArray(value)) return value.flatMap((item, index) => undefinedKeyPaths(item, `${path}[${index}]`));
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, item]) =>
    item === undefined ? [`${path}.${key}`] : undefinedKeyPaths(item, `${path}.${key}`),
  );
}

function hasKey(value: unknown, key: string): boolean {
  return typeof value === 'object' && value !== null && Object.hasOwn(value, key);
}

function expectLossless(name: string, value: unknown): void {
  expect(undefinedKeyPaths(value), `${name} 含 undefined 值键`).toEqual([]);
  expect(isLosslessJsonValue(value), `${name} 不是 lossless JSON`).toBe(true);
}

function toolByName(tools: Map<string, ToolDefinitionLike>, name: string): ToolDefinitionLike {
  const tool = tools.get(name);
  if (!tool) throw new Error(`工具未注册：${name}`);
  return tool;
}

interface Fixture {
  harness: Harness;
  tools: Map<string, ToolDefinitionLike>;
  outputs: Map<string, unknown[]>;
  sourceCode: string;
  skillCode: string;
  draft: SkillView;
  imported: ImportSkillView;
  disabled: ToggleSkillView;
}

/** 全部调用一律经 execute（宿主真实取用的出口），不走 handler */
async function seedFixture(): Promise<Fixture> {
  const bindings = new StubSkillBindingQueryPort();
  const harness = createHarness({ bindingQueryPort: bindings });
  const tools = new Map(createSkillTools(harness.api, ACTOR).map((tool) => [tool.name, tool]));
  const outputs = new Map<string, unknown[]>();
  const run = async (name: string, input: Record<string, unknown> = {}): Promise<unknown> => {
    const value = await toolByName(tools, name).execute(input);
    outputs.set(name, [...(outputs.get(name) ?? []), value]);
    return value;
  };

  const source = (await run('skill_source_save', {
    sourceName: '项目技能目录',
    sourceType: '项目目录',
    sourcePath: '.dsh/skills',
  })) as SkillSourceView;
  await run('skill_source_save', {
    sourceCode: source.sourceCode,
    sourceName: '项目技能目录',
    sourceType: '项目目录',
    sourcePath: '.dsh/skills',
    remark: '随仓库分发',
  });
  const imported = (await run('skill_import', {
    sourceCode: source.sourceCode,
    skillKey: 'report-helper',
    displayName: '报表助手',
    skillDescription: '按口径生成周报的技能',
    versionNo: '1.0.0',
    instructionContent: SKILL_BODY,
  })) as ImportSkillView;
  const skillCode = imported.skill.skillCode;
  await run('skill_import', {
    sourceCode: source.sourceCode,
    skillKey: 'report-helper',
    displayName: '报表助手',
    skillDescription: '按口径生成周报的技能',
    versionNo: '1.1.0',
    changeNote: '补充口径说明',
    instructionContent: SKILL_BODY,
  });
  await run('skill_policy_set', { skillCode, invocationPolicy: '仅模型调用' });
  await run('skill_toggle', { skillCode, action: '启用' });
  bindings.setBindings([binding(skillCode), binding(skillCode, { appCode: 'APP-2', appName: '日报应用' })]);
  await run('skill_catalog_query', {});
  await run('skill_catalog_query', { skillStatus: ['已启用'], hasValidBinding: true, keyword: '报表' });
  await run('skill_catalog_query', { keyword: '不存在' });
  await run('skill_catalog_export', { format: 'CSV' });
  await run('skill_catalog_export', { format: 'XLSX' });
  const disabled = (await run('skill_toggle', { skillCode, action: '停用' })) as ToggleSkillView;
  bindings.setBindings([]);
  await run('skill_remove', { skillCode });
  await run('skill_delete', { skillCode });
  await run('skill_source_toggle', { sourceCode: source.sourceCode, action: '停用' });

  return {
    harness,
    tools,
    outputs,
    sourceCode: source.sourceCode,
    skillCode,
    draft: imported.skill,
    imported,
    disabled,
  };
}

/** 技能详情读接口不在 skill_* 工具台账内，用同一 seam 包裹做契约夹具 */
function detailTool(harness: Harness, skillCode: string): ToolDefinitionLike {
  return adaptSkillTool({
    name: 'fixture_skill_detail',
    description: '技能详情视图契约夹具',
    behaviorRef: 'FUNC-13',
    parameters: { type: 'object', properties: {}, required: [] },
    handler: () => harness.api.getSkillDetail(ACTOR, { skillCode }),
  });
}

describe('skill_* 工具输出 lossless-JSON 契约', () => {
  it('S1 九个工具的 execute 返回值全部可被宿主无损序列化，且全树无 undefined 值键', async () => {
    const fixture = await seedFixture();
    expect([...fixture.outputs.keys()].sort()).toEqual([...TOOL_NAMES].sort());
    for (const name of TOOL_NAMES) {
      const values = fixture.outputs.get(name) ?? [];
      expect(values.length).toBeGreaterThan(0);
      for (const value of values) expectLossless(name, value);
    }
    const empty = await toolByName(fixture.tools, 'skill_catalog_query').execute(undefined);
    expectLossless('skill_catalog_query', empty);
    expect(empty).toMatchObject({ total: 0, rows: [] });
  });

  it('S2 未设置的可选键在出口被剔除（来源备注、启用时间、版本变更说明）', async () => {
    const fixture = await seedFixture();
    const sources = fixture.outputs.get('skill_source_save') as SkillSourceView[];
    expect(hasKey(sources[0], 'remark')).toBe(false);
    expect(sources[1]?.remark).toBe('随仓库分发');
    expect(hasKey(fixture.draft, 'enabledAt')).toBe(false);
    expect(fixture.draft.instructionPath).toBe('report-helper/SKILL.md');
    expect(hasKey(fixture.imported.version, 'changeNote')).toBe(false);
    const appended = (fixture.outputs.get('skill_import') as ImportSkillView[])[1];
    expect(appended?.version.changeNote).toBe('补充口径说明');
    expect(appended?.mode).toBe('追加版本');
    expect(typeof fixture.disabled.enabledAt).toBe('string');
  });

  it('S3 已定义的 falsy 值与 null 哨兵逐字保留', async () => {
    const fixture = await seedFixture();
    const sources = fixture.outputs.get('skill_source_save') as SkillSourceView[];
    expect(sources[0]?.skillCount).toBe(0);
    expect(fixture.draft.versionCount).toBe(1);
    expect(fixture.disabled.invalidatedBindingCount).toBe(0);
    expect(fixture.disabled.markedAppCodes).toEqual([]);
    const empty = (fixture.outputs.get('skill_catalog_query') as SkillCatalogQueryView[])[2];
    expect(empty?.total).toBe(0);
    expect(empty?.rows).toEqual([]);
    expect(empty?.summary).toEqual({ totalSkills: 0, enabledSkills: 0, boundSkills: 0 });
    const queried = (fixture.outputs.get('skill_catalog_query') as SkillCatalogQueryView[])[0];
    expect(queried?.rows[0]?.enabledAt).not.toBeNull();
    expect(queried?.rows[0]?.boundAppNames).toHaveLength(2);
  });

  it('S4 详情视图嵌套版本同样无 undefined 值键，且当前版本唯一', async () => {
    const fixture = await seedFixture();
    const source = fixture.harness.api.saveSkillSource(ACTOR, {
      sourceName: '用户技能目录',
      sourceType: '用户目录',
      sourcePath: '~/.dsh/skills',
    });
    const created = fixture.harness.api.importSkill(ACTOR, {
      sourceCode: source.sourceCode,
      skillKey: 'data-cleaner',
      displayName: '数据清洗',
      skillDescription: '清洗数据',
      versionNo: '1.0.0',
      instructionContent: SKILL_BODY,
    });
    const detail = (await detailTool(fixture.harness, created.skill.skillCode).execute({})) as SkillDetailView;
    expectLossless('fixture_skill_detail', detail);
    expect(detail.versions).toHaveLength(1);
    expect(detail.versions.filter((version) => version.isCurrentVersion)).toHaveLength(1);
    expect(hasKey(detail, 'enabledAt')).toBe(false);
    const raw = detailTool(fixture.harness, created.skill.skillCode).handler({}) as SkillDetailView;
    expect(undefinedKeyPaths(raw).length).toBeGreaterThan(0);
  });

  it('S5 规范化不修改 handler 原始视图与仓储记录', async () => {
    const fixture = await seedFixture();
    const tool = toolByName(fixture.tools, 'skill_source_save');
    const raw = tool.handler({
      sourceName: '副作用观察来源',
      sourceType: '项目目录',
      sourcePath: '.dsh/skills',
    }) as Record<string, unknown>;
    expect(hasKey(raw, 'remark')).toBe(true);
    expect(raw['remark']).toBeUndefined();
    const before = fixture.harness.store.sources.list().length;
    const executed = (await tool.execute({
      sourceName: '副作用观察来源二号',
      sourceType: '项目目录',
      sourcePath: '.dsh/skills',
    })) as Record<string, unknown>;
    expect(hasKey(executed, 'remark')).toBe(false);
    expect(hasKey(raw, 'remark')).toBe(true);
    expect(fixture.harness.store.sources.list().length).toBe(before + 1);
    expect(fixture.harness.store.skills.listAll()).toHaveLength(1);
  });

  it('S6 REP-03 查询口径不回退，导出字节转普通数组后逐字一致', async () => {
    const fixture = await seedFixture();
    const queryTool = toolByName(fixture.tools, 'skill_catalog_query');
    const executed = (await queryTool.execute({})) as SkillCatalogQueryView;
    const raw = JSON.parse(JSON.stringify(queryTool.handler({}))) as SkillCatalogQueryView;
    expect(executed).toEqual(raw);
    expect(executed.reportRef).toBe('REP-03');
    expect(executed.behaviorRef).toBe('Q-03');

    const exportTool = toolByName(fixture.tools, 'skill_catalog_export');
    for (const format of ['CSV', 'XLSX'] as const) {
      const value = (await exportTool.execute({ format })) as { content: number[]; fileName: string; rowCount: number; mimeType: string };
      const rawExport = exportTool.handler({ format }) as SkillCatalogExportView;
      // 宿主拒绝非普通原型，故工具出口给普通数字数组；进程内 handler 仍是字节流，签名未变
      expect(rawExport.content).toBeInstanceOf(Uint8Array);
      expect(Array.isArray(value.content)).toBe(true);
      expect(value.content).toEqual([...rawExport.content]);
      expectLossless('skill_catalog_export', value);
      expect(value.fileName).toBe(rawExport.fileName);
      expect(value.rowCount).toBe(rawExport.rowCount);
      expect(value.mimeType).toBe(rawExport.mimeType);
      expect(exportTool.output.render({}, value)).toEqual([{ type: 'text', text: JSON.stringify(value, null, 2) }]);
    }
  });

  it('S7 B-06 联动计数经真实写侧端口回传时仍为 lossless JSON', async () => {
    const harness = createHarness();
    const tools = new Map(createSkillTools(harness.api, ACTOR).map((item) => [item.name, item]));
    const source = (await toolByName(tools, 'skill_source_save').execute({
      sourceName: '项目技能目录',
      sourceType: '项目目录',
      sourcePath: '.dsh/skills',
    })) as SkillSourceView;
    const imported = (await toolByName(tools, 'skill_import').execute({
      sourceCode: source.sourceCode,
      skillKey: 'report-helper',
      displayName: '报表助手',
      skillDescription: '描述',
      versionNo: '1.0.0',
      instructionContent: SKILL_BODY,
    })) as ImportSkillView;
    await toolByName(tools, 'skill_toggle').execute({ skillCode: imported.skill.skillCode, action: '启用' });
    const disabled = (await toolByName(tools, 'skill_toggle').execute({
      skillCode: imported.skill.skillCode,
      action: '停用',
    })) as ToggleSkillView;
    expectLossless('skill_toggle', disabled);
    expect(harness.events.events[0]).toMatchObject({ behaviorRef: 'B-06', triggeredBy: 'FUNC-15', linkageRef: 'LJ-08' });
  });
});