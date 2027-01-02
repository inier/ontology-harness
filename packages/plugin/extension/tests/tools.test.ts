import { describe, expect, it } from 'vitest';
import {
  DomainError,
  ERROR_CODES,
  PLUGIN_CAPABILITY_SETTLED,
  REP05_COLUMN_LABELS,
  REP05_RESULT_COLUMNS,
  type PluginBundleView,
  type PluginCompatConfigView,
  type PluginListRowView,
  type PluginStatusExportView,
  type PluginStatusQueryView,
  type TogglePluginView,
  type ToolDefinitionLike,
} from '@ontology-harness/contracts';
import type { PagedView } from '@ontology-harness/contracts';
import { adaptPluginTool, PLUGIN_TOOL_OUTPUT_SCHEMA, renderPluginToolValue } from '../src/api/tool-adapter.js';
import { createPluginTools } from '../src/api/tools.js';
import { ACTOR, NO_ROLE, createHarness } from './helpers.js';
import { readZipParts, sheetRows, sheetXml } from './zip-reader.js';

const TOOL_NAMES = [
  'plugin_bundle_list',
  'plugin_bundle_refresh',
  'plugin_bundle_install',
  'plugin_bundle_uninstall',
  'plugin_toggle',
  'plugin_compat_config',
  'plugin_status_query',
  'plugin_status_export',
] as const;

const BEHAVIOR_REFS: Record<(typeof TOOL_NAMES)[number], string> = {
  plugin_bundle_list: 'FUNC-23',
  plugin_bundle_refresh: 'FUNC-23',
  plugin_bundle_install: 'FUNC-24',
  plugin_bundle_uninstall: 'FUNC-24',
  plugin_toggle: 'FUNC-25',
  plugin_compat_config: 'FUNC-26',
  plugin_status_query: 'Q-05',
  plugin_status_export: 'Q-05',
};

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

function expectLossless(name: string, value: unknown): void {
  expect(undefinedKeyPaths(value), `${name} 含 undefined 值键`).toEqual([]);
  expect(isLosslessJsonValue(value), `${name} 不是 lossless JSON`).toBe(true);
}

function toolOf(tools: Map<string, ToolDefinitionLike>, name: string): ToolDefinitionLike {
  const tool = tools.get(name);
  if (!tool) throw new Error(`工具未注册：${name}`);
  return tool;
}

async function expectToolError(
  tools: Map<string, ToolDefinitionLike>,
  name: string,
  input: Record<string, unknown>,
  messageContains: string,
  code?: string,
): Promise<void> {
  try {
    await toolOf(tools, name).execute(input);
    throw new Error(`工具 ${name} 应失败`);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('工具 ') && error.message.endsWith(' 应失败')) {
      throw error;
    }
    expect(error).toBeInstanceOf(DomainError);
    if (code) expect((error as DomainError).code).toBe(code);
    expect((error as DomainError).message).toContain(messageContains);
  }
}

describe('Host plugin_* 工具声明', () => {
  it('注册 8 个工具：名称、behaviorRef、宿主必要形状（output.schema/render 与异步 execute）一致', () => {
    const harness = createHarness();
    const tools = createPluginTools(harness.api, ACTOR);
    expect(tools.map((tool) => tool.name)).toEqual([...TOOL_NAMES]);
    const map = new Map(tools.map((tool) => [tool.name, tool]));
    for (const tool of tools) {
      expect(tool.behaviorRef).toBe(BEHAVIOR_REFS[tool.name as (typeof TOOL_NAMES)[number]]);
      expect(tool.description.length).toBeGreaterThan(5);
      expect(tool.output.schema).toBe(PLUGIN_TOOL_OUTPUT_SCHEMA);
      expect(tool.output.schema).toEqual({ type: 'object', additionalProperties: true });
      expect(typeof tool.execute).toBe('function');
      expect(typeof tool.handler).toBe('function');
      expect(typeof tool.output.render).toBe('function');
      expect(tool.parameters).toMatchObject({ type: 'object' });
    }
    expect(toolOf(map, 'plugin_bundle_install').parameters).toMatchObject({ required: ['bundleName'] });
    expect(toolOf(map, 'plugin_bundle_uninstall').parameters).toMatchObject({ required: ['bundleName'] });
    expect(toolOf(map, 'plugin_toggle').parameters).toMatchObject({ required: ['pluginName', 'action'] });
    expect(toolOf(map, 'plugin_compat_config').parameters).toMatchObject({ required: ['pluginName'] });
    expect(toolOf(map, 'plugin_status_export').parameters).toMatchObject({ required: ['format'] });
    const exportParams = toolOf(map, 'plugin_status_export').parameters as {
      properties: { format: { enum: string[] }; compatStatus: { items: { enum: string[] } } };
    };
    expect(exportParams.properties.format.enum).toEqual(['XLSX', 'CSV']);
    expect(exportParams.properties.compatStatus.items.enum).toEqual(['兼容', '不兼容', '未知']);
  });

  it('render 输出文本块并把非 JSON 值降级为 null', () => {
    const blocks = renderPluginToolValue({}, { ok: true, items: [1] });
    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.type).toBe('text');
    expect(JSON.parse(blocks[0]?.text ?? '')).toEqual({ ok: true, items: [1] });
    expect(blocks[0]?.text).toContain('\n  "ok": true');
    expect(renderPluginToolValue({}, undefined)).toEqual([{ type: 'text', text: 'null' }]);
    expect(renderPluginToolValue({}, null)).toEqual([{ type: 'text', text: 'null' }]);
  });

  it('adaptPluginTool 出口规范化：剔除 undefined 键、Uint8Array 转普通数字数组、缺省入参按空对象处理', async () => {
    const tool = adaptPluginTool({
      name: 'probe',
      description: '探针',
      behaviorRef: 'FUNC-23',
      parameters: { type: 'object' },
      handler: (input) => ({
        received: input,
        optional: undefined,
        nested: [{ keep: 1, drop: undefined }],
        bytes: new Uint8Array([1, 2, 255]),
        scalar: 'ok',
        nil: null,
      }),
    });
    const output = (await tool.execute(undefined)) as Record<string, unknown>;
    expectLossless('probe', output);
    expect(output).toEqual({
      received: {},
      nested: [{ keep: 1 }],
      bytes: [1, 2, 255],
      scalar: 'ok',
      nil: null,
    });
    expect(Array.isArray(output.bytes)).toBe(true);
    const rendered = tool.output.render(undefined, { a: 1, optional: undefined });
    expect(rendered[0]?.text).not.toContain('optional');
    expect(tool.output.render(undefined, undefined)[0]?.text).toBe('null');
  });
});

describe('plugin_* 工具主路径（一律经 execute 出口）', () => {
  it('浏览/刷新/安装/启停/兼容配置/卸载/查询/导出全链路输出均为 lossless JSON', async () => {
    const harness = createHarness();
    const tools = new Map(createPluginTools(harness.api, ACTOR).map((tool) => [tool.name, tool]));
    const run = async (name: string, input: Record<string, unknown> = {}): Promise<unknown> => {
      const value = await toolOf(tools, name).execute(input);
      expectLossless(name, value);
      return value;
    };

    const listed = (await run('plugin_bundle_list', {})) as PagedView<PluginListRowView>;
    expect(listed.total).toBe(7);
    expect(listed.rows[0]?.pluginName).toBe('core-audit');
    expect(Object.hasOwn(listed.rows[0] as object, 'pluginDescription')).toBe(false);

    const refreshed = (await run('plugin_bundle_refresh', {
      bundleKeyword: 'SKILL',
      page: 1,
      pageSize: 1,
    })) as PagedView<PluginListRowView>;
    expect(refreshed.total).toBe(2);
    expect(refreshed.totalPages).toBe(2);
    expect(refreshed.rows.map((row) => row.pluginName)).toEqual(['skill-lint']);
    expect(harness.port.calls.filter((call) => call.method === 'listBundles').length).toBeGreaterThanOrEqual(2);

    const installed = (await run('plugin_bundle_install', {
      bundleName: 'skill-suite',
      bundleVersion: ' 1.5.0 ',
    })) as PluginBundleView & { bundle: PluginBundleView; plugins: { pluginName: string }[] };
    expect(installed.bundle).toMatchObject({
      bundleName: 'skill-suite',
      bundleVersion: '1.5.0',
      installStatus: '已安装',
      enableStatus: '已启用',
      pluginCount: 2,
      compatibleCount: 1,
      incompatibleCount: 1,
    });
    expect(Object.hasOwn(installed.bundle, 'bundleDescription')).toBe(false);
    expect(installed.plugins.map((item) => item.pluginName)).toEqual(['skill-lint', 'skill-runner']);

    const toggled = (await run('plugin_toggle', { pluginName: 'skill-runner', action: '启用' })) as TogglePluginView;
    expect(toggled).toMatchObject({
      pluginName: 'skill-runner',
      enabledStatus: '启用',
      configSource: '用户覆盖',
      capabilityStatus: '插件能力生效',
      settled: true,
    });
    expect(harness.events.events).toHaveLength(1);
    expect(harness.events.events[0]?.eventName).toBe(PLUGIN_CAPABILITY_SETTLED);

    const compat = (await run('plugin_compat_config', { pluginName: 'skill-runner' })) as PluginCompatConfigView;
    expect(compat.pluginEnabledStatus).toBe('启用');
    expect(compat.configSummary).toContain('启用配置 启用（用户覆盖）');
    expect(compat.lastModifiedTime).toBe(ACTOR.now);

    const disabled = (await run('plugin_toggle', { pluginName: 'skill-runner', action: '停用' })) as TogglePluginView;
    expect(disabled.capabilityStatus).toBe('插件能力撤销');

    const removed = (await run('plugin_bundle_uninstall', { bundleName: 'skill-suite' })) as {
      bundleName: string;
      removedPluginCount: number;
      removedPluginNames: string[];
    };
    expect(removed).toEqual({
      bundleName: 'skill-suite',
      installStatus: '未安装',
      removedPluginCount: 2,
      removedPluginNames: ['skill-lint', 'skill-runner'],
    });

    const queried = (await run('plugin_status_query', {
      compatStatus: ['不兼容'],
      bundleKeyword: '  ',
      pluginEnabledStatus: null,
      pageSize: 50,
    })) as PluginStatusQueryView;
    expect(queried.reportRef).toBe('REP-05');
    expect(queried.columns).toHaveLength(14);
    expect(queried.total).toBe(2);
    expect(queried.pageSize).toBe(50);
    expect(queried.summary).toEqual({ totalBundles: 2, installedBundles: 1, incompatiblePlugins: 2 });

    const csv = (await run('plugin_status_export', {
      format: 'CSV',
      compatStatus: ['不兼容'],
    })) as PluginStatusExportView & { content: number[] };
    expect(csv.fileName).toBe('REP-05-插件与组合包启用状态.csv');
    expect(csv.rowCount).toBe(2);
    expect(Array.isArray(csv.content)).toBe(true);
    expect(csv.content.slice(0, 3)).toEqual([0xef, 0xbb, 0xbf]);
    expect(csv.mimeType).toBe('text/csv;charset=utf-8');
    const renderedCsv = toolOf(tools, 'plugin_status_export').output.render({}, csv);
    expect(JSON.parse(renderedCsv[0]?.text ?? '{}')).toMatchObject({ format: 'CSV', rowCount: 2 });

    const xlsx = (await run('plugin_status_export', { format: 'XLSX' })) as PluginStatusExportView & {
      content: number[];
    };
    expect(xlsx.fileName).toBe('REP-05-插件与组合包启用状态.xlsx');
    expect(xlsx.rowCount).toBe(7);
    expect(xlsx.content.slice(0, 4)).toEqual([0x50, 0x4b, 0x03, 0x04]);
    const xlsxXml = sheetXml(readZipParts(new Uint8Array(xlsx.content)));
    const xlsxRows = sheetRows(xlsxXml);
    const labels = REP05_RESULT_COLUMNS.map((column) => REP05_COLUMN_LABELS[column]);
    expect(xlsxRows[0]).toEqual(labels);
    expect(xlsxRows).toHaveLength(xlsx.rowCount + 1);
    expect(xlsxRows.slice(1).map((row) => row[7])).toEqual([
      'core-audit',
      'core-graph',
      'kb-indexer',
      'kb-legacy',
      'legacy-bridge-plugin',
      'skill-lint',
      'skill-runner',
    ]);
    expect(xlsxRows.slice(1).map((row) => row[0])).toEqual([
      'harness-core',
      'harness-core',
      'knowledge-suite',
      'knowledge-suite',
      'legacy-bridge',
      'skill-suite',
      'skill-suite',
    ]);
    expect(xlsxRows.every((row) => row.length === REP05_RESULT_COLUMNS.length)).toBe(true);
    expect(xlsxXml).toContain('<c r="H2" t="inlineStr"><is><t>core-audit</t></is></c>');
    expect(xlsxXml).toContain('<c r="E2"><v>2</v></c>');
  });

  it('工具沿用 PluginApi 权限守卫与业务异常（不吞 DomainError）', async () => {
    const harness = createHarness();
    const deniedTools = new Map(createPluginTools(harness.api, NO_ROLE).map((tool) => [tool.name, tool]));
    await expectToolError(deniedTools, 'plugin_bundle_list', {}, '缺少执行', ERROR_CODES.PERMISSION_DENIED);
    await expectToolError(deniedTools, 'plugin_status_export', { format: 'CSV' }, '缺少执行', ERROR_CODES.PERMISSION_DENIED);

    const tools = new Map(createPluginTools(harness.api, ACTOR).map((tool) => [tool.name, tool]));
    await expectToolError(
      tools,
      'plugin_bundle_install',
      { bundleName: 'harness-core' },
      '组合包已安装，不允许重复安装',
      ERROR_CODES.PRECONDITION_FAILED,
    );
    harness.port.failNext('installBundle', '下载中断');
    await expectToolError(
      tools,
      'plugin_bundle_install',
      { bundleName: 'skill-suite' },
      '组合包安装失败：下载中断',
      ERROR_CODES.PLUGIN_BUNDLE_INSTALL_FAILED,
    );
  });
});

describe('plugin_* 工具入参校验', () => {
  it('必填字符串缺失或空白、类型不符均报 REQUIRED_FIELD_MISSING', async () => {
    const harness = createHarness();
    const tools = new Map(createPluginTools(harness.api, ACTOR).map((tool) => [tool.name, tool]));

    await expectToolError(tools, 'plugin_bundle_install', {}, '必须是非空字符串', ERROR_CODES.REQUIRED_FIELD_MISSING);
    await expectToolError(tools, 'plugin_bundle_install', { bundleName: '   ' }, '必须是非空字符串');
    await expectToolError(tools, 'plugin_bundle_install', { bundleName: 123 }, '必须是非空字符串');
    await expectToolError(tools, 'plugin_bundle_install', { bundleName: 'skill-suite', bundleVersion: 2 }, '必须是字符串');

    await expectToolError(tools, 'plugin_bundle_uninstall', {}, '必须是非空字符串');
    await expectToolError(tools, 'plugin_bundle_uninstall', { bundleName: null }, '必须是非空字符串');

    await expectToolError(tools, 'plugin_toggle', { action: '启用' }, '必须是非空字符串');
    await expectToolError(tools, 'plugin_toggle', { pluginName: 'core-graph' }, '必须是非空字符串');
    await expectToolError(tools, 'plugin_toggle', { pluginName: 'core-graph', action: '切换' }, '取值不在模型枚举范围内');

    await expectToolError(tools, 'plugin_compat_config', {}, '必须是非空字符串');
    await expectToolError(tools, 'plugin_compat_config', { pluginName: '' }, '必须是非空字符串');

    await expectToolError(tools, 'plugin_status_export', {}, '必须是非空字符串');
    await expectToolError(tools, 'plugin_status_export', { format: 'PDF' }, '取值不在模型枚举范围内');
  });

  it('查询工具校验数组/数字/字符串类型与枚举范围，并透传合法空值', async () => {
    const harness = createHarness();
    const tools = new Map(createPluginTools(harness.api, ACTOR).map((tool) => [tool.name, tool]));

    await expectToolError(tools, 'plugin_status_query', { compatStatus: '已安装' }, '必须是数组');
    await expectToolError(tools, 'plugin_status_query', { compatStatus: ['坏'] }, '取值不在模型枚举范围内');
    await expectToolError(tools, 'plugin_status_query', { installStatus: ['坏'] }, '取值不在模型枚举范围内');
    await expectToolError(tools, 'plugin_status_query', { bundleEnableStatus: ['坏'] }, '取值不在模型枚举范围内');
    await expectToolError(tools, 'plugin_status_query', { pluginEnabledStatus: ['坏'] }, '取值不在模型枚举范围内');
    await expectToolError(tools, 'plugin_status_query', { pluginEnabledStatus: [1] }, '取值不在模型枚举范围内');
    await expectToolError(tools, 'plugin_status_query', { page: '1' }, '必须是数字');
    await expectToolError(tools, 'plugin_status_query', { pageSize: Number.NaN }, '必须是数字');
    await expectToolError(tools, 'plugin_status_query', { bundleKeyword: 9 }, '必须是字符串');
    await expectToolError(tools, 'plugin_status_query', { pluginKeyword: {} }, '必须是字符串');
    await expectToolError(tools, 'plugin_status_query', { page: 0 }, '页码必须是大于等于 1 的整数', ERROR_CODES.INVALID_QUERY_PARAM);
    await expectToolError(tools, 'plugin_status_query', { pageSize: 101 }, '每页条数不得超过 100');

    const query = toolOf(tools, 'plugin_status_query');
    const wildcard = (await query.execute({
      installStatus: null,
      bundleEnableStatus: [],
      compatStatus: undefined,
      bundleKeyword: null,
      pluginKeyword: '',
      page: 2,
      pageSize: 2,
    })) as PluginStatusQueryView;
    expect(wildcard.total).toBe(7);
    expect(wildcard.page).toBe(2);
    expect(wildcard.rows.map((row) => row.pluginName)).toEqual(['kb-indexer', 'kb-legacy']);

    const list = toolOf(tools, 'plugin_bundle_list');
    const listed = (await list.execute({
      installStatus: ['已安装'],
      bundleEnableStatus: ['已启用'],
      compatStatus: ['兼容'],
      pluginEnabledStatus: ['未配置'],
      page: 1,
    })) as PagedView<PluginListRowView>;
    expect(listed.total).toBe(3);
  });
});
