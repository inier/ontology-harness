import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  INVOCATION_POLICIES,
  REP03_EXPORT_FORMATS,
  SKILL_SOURCE_TYPES,
  SKILL_STATUSES,
  type ImportSkillView,
  type SkillCatalogExportView,
  type SkillCatalogQueryView,
  type SkillSourceView,
  type SkillView,
  type ToggleSkillView,
  type ToolDefinitionLike,
} from '@ontology-harness/contracts';
import { createSkillTools } from '../src/api/tools.js';
import {
  ACTOR,
  SKILL_BODY,
  StubSkillBindingQueryPort,
  binding,
  createHarness,
  createSkill,
  createSource,
  type Harness,
} from './helpers.js';

const EXPECTED_TOOLS: readonly [string, string][] = [
  ['skill_source_save', 'FUNC-12'],
  ['skill_source_toggle', 'FUNC-12'],
  ['skill_import', 'FUNC-13'],
  ['skill_policy_set', 'FUNC-14'],
  ['skill_toggle', 'FUNC-15'],
  ['skill_remove', 'FUNC-16'],
  ['skill_delete', 'FUNC-30'],
  ['skill_catalog_query', 'Q-03'],
  ['skill_catalog_export', 'Q-03'],
];

function registry(harness: Harness): Map<string, ToolDefinitionLike> {
  return new Map(createSkillTools(harness.api, ACTOR).map((tool) => [tool.name, tool]));
}

function tool(tools: Map<string, ToolDefinitionLike>, name: string): ToolDefinitionLike {
  const found = tools.get(name);
  if (!found) throw new Error(`工具未注册：${name}`);
  return found;
}

function manifestTools(): string[] {
  const path = fileURLToPath(new URL('../package.json', import.meta.url));
  const manifest = JSON.parse(readFileSync(path, 'utf8')) as { dsh: { plugin: { tools: string[] } } };
  return manifest.ontologyHarness.plugin.tools;
}

describe('skill_* 工具台账与 manifest 一致', () => {
  it('九个工具的名称与 behaviorRef 与 yaml/m2 一一对应', () => {
    const tools = registry(createHarness());
    expect([...tools.keys()]).toEqual(EXPECTED_TOOLS.map(([name]) => name));
    for (const [name, behaviorRef] of EXPECTED_TOOLS) {
      expect(tool(tools, name).behaviorRef, name).toBe(behaviorRef);
      expect(tool(tools, name).description.length).toBeGreaterThan(0);
      expect(tool(tools, name).parameters['type']).toBe('object');
    }
  });

  it('package.json ontologyHarness.plugin.tools 与运行时注册台账逐字一致', () => {
    expect(manifestTools()).toEqual(EXPECTED_TOOLS.map(([name]) => name));
  });

  it('枚举参数 schema 直接取自契约枚举，避免与模型漂移', () => {
    const tools = registry(createHarness());
    const properties = (name: string): Record<string, { enum?: string[]; items?: { enum?: string[] } }> =>
      tool(tools, name).parameters['properties'] as Record<string, { enum?: string[]; items?: { enum?: string[] } }>;
    expect(properties('skill_source_save')['sourceType']?.enum).toEqual([...SKILL_SOURCE_TYPES]);
    expect(properties('skill_policy_set')['invocationPolicy']?.enum).toEqual([
      '模型与用户均可调用',
      '仅模型调用',
      '仅用户调用',
      '均不可调用',
    ]);
    expect(properties('skill_catalog_query')['skillStatus']?.items?.enum).toEqual([...SKILL_STATUSES]);
    expect(properties('skill_catalog_query')['invocationPolicy']?.items?.enum).toEqual([...INVOCATION_POLICIES]);
    expect(properties('skill_catalog_export')['format']?.enum).toEqual(REP03_EXPORT_FORMATS.map((f) => f.format));
    expect(tool(tools, 'skill_catalog_export').parameters['required']).toEqual(['format']);
    expect(tool(tools, 'skill_import').parameters['required']).toEqual([
      'sourceCode',
      'skillKey',
      'displayName',
      'skillDescription',
      'versionNo',
      'instructionContent',
    ]);
  });
});

describe('skill_* 工具主路径（经 execute 出口）', () => {
  it('来源→导入→策略→启用→查询→导出→停用→下架→删除全链贯通', async () => {
    const bindings = new StubSkillBindingQueryPort();
    const harness = createHarness({ bindingQueryPort: bindings });
    const tools = registry(harness);
    const source = (await tool(tools, 'skill_source_save').execute({
      sourceName: '项目技能目录',
      sourceType: '项目目录',
      sourcePath: '.dsh/skills',
    })) as SkillSourceView;
    const imported = (await tool(tools, 'skill_import').execute({
      sourceCode: source.sourceCode,
      skillKey: 'report-helper',
      displayName: '报表助手',
      skillDescription: '按口径生成周报的技能',
      versionNo: '1.0.0',
      instructionContent: SKILL_BODY,
    })) as ImportSkillView;
    expect(imported.mode).toBe('新建技能');
    expect(imported.skill.skillStatus).toBe('已登记');

    const policy = (await tool(tools, 'skill_policy_set').execute({
      skillCode: imported.skill.skillCode,
      invocationPolicy: '仅模型调用',
    })) as SkillView;
    expect(policy.invocationPolicy).toBe('仅模型调用');

    const enabled = (await tool(tools, 'skill_toggle').execute({
      skillCode: imported.skill.skillCode,
      action: '启用',
    })) as ToggleSkillView;
    expect(enabled.skillStatus).toBe('已启用');
    bindings.setBindings([binding(imported.skill.skillCode)]);

    const queried = (await tool(tools, 'skill_catalog_query').execute({ hasValidBinding: true })) as SkillCatalogQueryView;
    expect(queried.total).toBe(1);
    expect(queried.reportRef).toBe('REP-03');
    const exported = (await tool(tools, 'skill_catalog_export').execute({ format: 'CSV' })) as {
      rowCount: number;
      content: number[];
    };
    expect(exported.rowCount).toBe(1);
    expect(Array.isArray(exported.content)).toBe(true);

    const disabled = (await tool(tools, 'skill_toggle').execute({
      skillCode: imported.skill.skillCode,
      action: '停用',
    })) as ToggleSkillView;
    expect(disabled.skillStatus).toBe('已停用');
    expect(harness.events.events).toHaveLength(1);

    bindings.setBindings([binding(imported.skill.skillCode, { bindingStatus: '失效' })]);
    await expect(
      tool(tools, 'skill_remove').execute({ skillCode: imported.skill.skillCode }),
    ).resolves.toMatchObject({ skillStatus: '已下架' });
    await expect(
      tool(tools, 'skill_delete').execute({ skillCode: imported.skill.skillCode }),
    ).resolves.toMatchObject({ deletedVersionCount: 1 });
    await expect(tool(tools, 'skill_source_toggle').execute({ sourceCode: source.sourceCode, action: '停用' })).resolves.toMatchObject(
      { sourceStatus: '停用' },
    );
  });

  it('省略入参时按缺省口径查询，不抛错', async () => {
    const harness = createHarness();
    const tools = registry(harness);
    const view = (await tool(tools, 'skill_catalog_query').execute(undefined)) as SkillCatalogQueryView;
    expect(view.total).toBe(0);
    expect(view.page).toBe(1);
    expect(view.pageSize).toBe(20);
  });

  it('业务前置失败经 execute 抛出域错误码', async () => {
    const harness = createHarness();
    const tools = registry(harness);
    const source = (await tool(tools, 'skill_source_save').execute({
      sourceName: '项目技能目录',
      sourceType: '项目目录',
      sourcePath: '.dsh/skills',
    })) as SkillSourceView;
    const imported = (await tool(tools, 'skill_import').execute({
      sourceCode: source.sourceCode,
      skillKey: 'report-helper',
      displayName: '报表助手',
      skillDescription: '描述',
      versionNo: '1.0.0',
      instructionContent: SKILL_BODY,
    })) as ImportSkillView;
    await expect(
      tool(tools, 'skill_delete').execute({ skillCode: imported.skill.skillCode }),
    ).rejects.toThrowError('仅已下架的技能可以删除');
  });
});

describe('skill_* 工具入参校验', () => {
  it('必填字符串缺失/空白/类型错误', async () => {
    const tools = registry(createHarness());
    await expect(tool(tools, 'skill_source_save').execute({})).rejects.toThrowError('工具参数「sourceName」必须是非空字符串');
    await expect(
      tool(tools, 'skill_source_save').execute({ sourceName: '  ', sourceType: '项目目录', sourcePath: 'a' }),
    ).rejects.toThrowError('工具参数「sourceName」必须是非空字符串');
    await expect(
      tool(tools, 'skill_delete').execute({ skillCode: 1 }),
    ).rejects.toThrowError('工具参数「skillCode」必须是非空字符串');
    try {
      await tool(tools, 'skill_delete').execute({});
      throw new Error('应当抛出');
    } catch (error) {
      expect((error as { code: string }).code).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
      expect((error as { details: Record<string, unknown> }).details).toEqual({ attribute: 'skillCode' });
    }
  });

  it('可选字符串/数字/布尔类型校验，null 视为未提供', async () => {
    const harness = createHarness();
    const tools = registry(harness);
    await expect(tool(tools, 'skill_catalog_query').execute({ keyword: 1 })).rejects.toThrowError(
      '工具参数「keyword」必须是字符串',
    );
    await expect(tool(tools, 'skill_catalog_query').execute({ page: '1' })).rejects.toThrowError(
      '工具参数「page」必须是数字',
    );
    await expect(tool(tools, 'skill_catalog_query').execute({ pageSize: Number.NaN })).rejects.toThrowError(
      '工具参数「pageSize」必须是数字',
    );
    await expect(tool(tools, 'skill_catalog_query').execute({ hasValidBinding: 'true' })).rejects.toThrowError(
      '工具参数「hasValidBinding」必须是布尔值',
    );
    await expect(
      tool(tools, 'skill_catalog_query').execute({ keyword: null, page: null, hasValidBinding: null }),
    ).resolves.toMatchObject({ total: 0 });
    await expect(
      tool(tools, 'skill_source_save').execute({
        sourceName: '项目技能目录',
        sourceType: '项目目录',
        sourcePath: '.dsh/skills',
        remark: null,
        sourceStatus: null,
      }),
    ).resolves.toMatchObject({ sourceStatus: '启用' });
  });

  it('枚举取值越界给出统一中文提示', async () => {
    const tools = registry(createHarness());
    await expect(
      tool(tools, 'skill_source_save').execute({ sourceName: 'a', sourceType: '网络目录', sourcePath: 'a' }),
    ).rejects.toThrowError('工具参数「sourceType」取值不在模型枚举范围内');
    await expect(
      tool(tools, 'skill_source_save').execute({
        sourceName: 'a',
        sourceType: '项目目录',
        sourcePath: 'a',
        sourceStatus: '已启用',
      }),
    ).rejects.toThrowError('工具参数「sourceStatus」取值不在模型枚举范围内');
    await expect(tool(tools, 'skill_toggle').execute({ skillCode: 'SKILL-1', action: '上架' })).rejects.toThrowError(
      '工具参数「action」取值不在模型枚举范围内',
    );
    await expect(tool(tools, 'skill_catalog_export').execute({})).rejects.toThrowError(
      '工具参数「format」必须是非空字符串',
    );
    await expect(tool(tools, 'skill_catalog_export').execute({ format: 'PDF' })).rejects.toThrowError(
      '工具参数「format」取值不在模型枚举范围内',
    );
  });

  it('多值枚举参数必须是数组且逐项校验', async () => {
    const harness = createHarness();
    const tools = registry(harness);
    createSkill(harness, createSource(harness).sourceCode);
    await expect(tool(tools, 'skill_catalog_query').execute({ skillStatus: '已启用' })).rejects.toThrowError(
      '工具参数「skillStatus」必须是数组',
    );
    await expect(tool(tools, 'skill_catalog_query').execute({ skillStatus: ['已启用', '未知'] })).rejects.toThrowError(
      '工具参数「skillStatus」取值不在模型枚举范围内',
    );
    await expect(tool(tools, 'skill_catalog_query').execute({ invocationPolicy: [1] })).rejects.toThrowError(
      '工具参数「invocationPolicy」取值不在模型枚举范围内',
    );
    // 空多选按 yaml skipWhenParameterEmpty 跳过条件，等于不限
    await expect(tool(tools, 'skill_catalog_query').execute({ skillStatus: [] })).resolves.toMatchObject({ total: 1 });
    await expect(tool(tools, 'skill_catalog_query').execute({ invocationPolicy: [] })).resolves.toMatchObject({
      total: 1,
    });
  });

  it('导出工具复用查询条件校验，分页参数不参与导出', async () => {
    const harness = createHarness();
    const tools = registry(harness);
    createSkill(harness, createSource(harness).sourceCode);
    const exported = tool(tools, 'skill_catalog_export');
    await expect(exported.execute({ format: 'CSV', boundAppCode: 2 })).rejects.toThrowError(
      '工具参数「boundAppCode」必须是字符串',
    );
    await expect(exported.execute({ format: 'CSV', skillStatus: ['不存在'] })).rejects.toThrowError(
      '工具参数「skillStatus」取值不在模型枚举范围内',
    );
    const value = (await exported.execute({ format: 'XLSX', skillStatus: ['已登记'] })) as SkillCatalogExportView;
    expect(value.format).toBe('XLSX');
    expect(value.rowCount).toBe(1);
    // 导出取过滤后全量结果集（与 REP-02 一致），page/pageSize 不裁剪结果
    const paged = (await exported.execute({ format: 'CSV', page: 1, pageSize: 1 })) as SkillCatalogExportView;
    expect(paged.rowCount).toBe(1);
  });
});