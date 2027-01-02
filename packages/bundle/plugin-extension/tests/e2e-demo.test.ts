import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  PLUGIN_CAPABILITY_SETTLED,
  REP05_COLUMN_LABELS,
  REP05_RESULT_COLUMNS,
} from '@ontology-harness/contracts';
import { PLUGIN_SCREENS } from '@ontology-harness/ui-plugin';
import { runPluginDemo, type PluginDemoReport, type PluginDemoStep } from '../src/index.js';
import { readZipParts, sheetRows, sheetXml } from '../src/xlsx-inspect.js';

const outDir = mkdtempSync(join(tmpdir(), 'plugin-extension-demo-test-'));
let report: PluginDemoReport;

beforeAll(() => {
  report = runPluginDemo(outDir);
});

afterAll(() => {
  rmSync(outDir, { recursive: true, force: true });
});

function step(name: string): PluginDemoStep {
  const found = report.steps.find((item) => item.name === name);
  expect(found, `缺少步骤「${name}」`).toBeDefined();
  return found as PluginDemoStep;
}

describe('插件扩展域端到端演示（Client 控制器驱动真实 Host 服务）', () => {
  it('全部步骤通过并返回零退出码', () => {
    expect(
      report.steps.filter((item) => !item.passed).map((item) => `${item.name} :: ${item.message}`),
    ).toEqual([]);
    expect(report.failedCount).toBe(0);
    expect(report.exitCode).toBe(0);
    expect(report.passedCount).toBe(report.steps.length);
    expect(report.steps.length).toBeGreaterThan(90);
    expect(report.functionalBlockAuditPassed).toBe(true);
  });

  it('MU S18~S19 的 8 个行动点逐个被执行', () => {
    const declared = PLUGIN_SCREENS.flatMap((screen) =>
      screen.actions.map((action) => action.actionId),
    );
    expect(declared).toHaveLength(8);
    expect([...report.coveredActionIds].sort()).toEqual([...declared].sort());
    expect(step('MU 8 个行动点全覆盖').message).toBe('covered=8/8 missing=无');
  });

  it('关键异常与边界都被演示覆盖', () => {
    const codes = report.steps.filter((item) => !item.ok).map((item) => item.code);
    for (const code of [
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      ERROR_CODES.PRECONDITION_FAILED,
      ERROR_CODES.PLUGIN_INCOMPATIBLE,
      ERROR_CODES.PLUGIN_BUNDLE_INSTALL_FAILED,
      ERROR_CODES.PLUGIN_MANAGER_UNAVAILABLE,
    ]) {
      expect(codes).toContain(code);
    }
    expect(step('权限门禁拒绝浏览/启停/查询/导出并透传中文提示').passed).toBe(true);
    expect(step('权限门禁拒绝浏览/启停/查询/导出并透传中文提示').message).toContain(
      `refresh=${ERROR_CODES.PERMISSION_DENIED}`,
    );
    expect(step('S19 页码 0 拒绝').passed).toBe(true);
    expect(step('S19 每页条数 101 超上限拒绝').passed).toBe(true);
    expect(step('S19 未登记行动点返回操作点不存在').message).toBe(
      `${ERROR_CODES.NOT_FOUND} 操作点不存在于当前界面`,
    );
  });

  it('FUNC-23 浏览/刷新清单：投影 7 条并按组合包+插件排序', () => {
    expect(step('S18 浏览/刷新插件与组合包清单').message).toBe('清单已刷新：共 7 条');
    expect(step('S18 刷新后投影 7 个插件行且按组合包+插件排序').message).toBe(
      'rows=core-audit,core-graph,kb-indexer,kb-legacy,legacy-bridge-plugin,skill-lint,skill-runner',
    );
    expect(step('A 装载注册 8 个 plugin_* 工具').message).toBe(
      'tools=plugin_bundle_list,plugin_bundle_refresh,plugin_bundle_install,plugin_bundle_uninstall,plugin_toggle,plugin_compat_config,plugin_status_query,plugin_status_export',
    );
  });

  it('FUNC-24 安装组合包：失败落库 → 重试成功 → 重复安装拒绝', () => {
    expect(step('S18 未打开安装对话框确认安装拒绝').message).toBe('请先打开安装组合包对话框');
    expect(step('S18 组合包名称必填拒绝').message).toBe('组合包名称不能为空');
    expect(step('S18 安装组合包失败（端口异常）').message).toBe(
      '组合包安装失败：plugin-manager 安装通道不可用',
    );
    expect(step('S18 安装失败保留弹窗输入且投影落库安装失败').passed).toBe(true);
    expect(step('S18 重试安装组合包成功').message).toBe(
      '组合包已安装：skill-suite（1.6.0，插件 2 个，已安装/已启用）',
    );
    expect(step('S18 安装成功清空弹窗并刷新投影与组合包启用态').passed).toBe(true);
    expect(step('S18 重复安装已装组合包拒绝').message).toBe('组合包已安装，不允许重复安装');
    expect(step('S18 重复安装失败保留弹窗输入').passed).toBe(true);
  });

  it('FUNC-25 启用/停用插件项：前置拒绝、B-08 收敛失败、生效/撤销与事件', () => {
    expect(step('S18 未选行启停插件项拒绝').message).toBe('请先在列表中选择一行插件');
    expect(step('S18 所选插件不在当前列表页启停拒绝').message).toBe(
      '所选插件不在当前列表页，请先翻页或刷新',
    );
    expect(step('S18 不兼容插件项启用拒绝').message).toBe(
      '插件兼容状态不为「兼容」，不允许启用/停用插件项',
    );
    expect(step('S18 兼容状态未知插件项启用拒绝').message).toBe(
      '插件兼容状态不为「兼容」，不允许启用/停用插件项',
    );
    expect(step('S18 启用插件项能力收敛失败').message).toBe('插件能力生效未收敛');
    expect(step('S18 能力收敛失败不落库启用配置').message).toBe('pluginEnabledStatus=未配置');
    expect(step('S18 启用插件项（FUNC-25 → B-08 生效）').message).toBe(
      '插件项已启用：skill-runner（启用，插件能力生效）',
    );
    expect(step('S18 停用插件项（FUNC-25 → B-08 撤销）').message).toBe(
      '插件项已停用：skill-runner（禁用，插件能力撤销）',
    );
    expect(step('B-08 事件字段契约逐项自洽').passed).toBe(true);
    expect(step('B-08 事件字段契约逐项自洽').message).toBe(
      `events=skill-runner:启用:插件能力生效,skill-runner:禁用:插件能力撤销`,
    );
    expect(step('S18 端口调用覆盖安装/卸载/覆盖写回/能力收敛').passed).toBe(true);
    expect(step('S18 端口调用覆盖安装/卸载/覆盖写回/能力收敛').message).toContain('installBundle');
    expect(step('S18 端口调用覆盖安装/卸载/覆盖写回/能力收敛').message).toContain(
      'awaitCapabilitySettled',
    );
  });

  it('FUNC-26 查看兼容性与配置：已配置/未配置两种摘要口径', () => {
    expect(step('S18 查看已配置插件兼容性与配置').message).toBe(
      '插件 skill-runner（1.2.0）：兼容，插件 skill-runner（1.2.0）｜所属组合包 skill-suite｜兼容状态 兼容｜启用配置 禁用（用户覆盖）',
    );
    expect(step('S18 配置摘要包含插件/组合包/兼容/启用配置').passed).toBe(true);
    expect(step('S18 查看未配置插件兼容性与配置').message).toBe(
      '插件 core-audit（1.0.0）：兼容，插件 core-audit（1.0.0）｜所属组合包 harness-core｜兼容状态 兼容｜启用配置 未配置（默认组合包）',
    );
    expect(step('S18 未配置插件摘要为未配置（默认组合包）').passed).toBe(true);
  });

  it('FUNC-24 卸载组合包：独立卸载不影响 skill-suite 用户覆盖', () => {
    expect(step('S18 卸载组合包 harness-core').message).toBe(
      '组合包已卸载：harness-core（移除插件 2 个：core-audit、core-graph）',
    );
    expect(step('S18 卸载后组合包未安装/未启用且插件复位未配置').passed).toBe(true);
    expect(step('S18 所属组合包未安装启停插件项拒绝').message).toBe(
      '所属组合包未安装，不允许启用/停用插件项',
    );
    expect(step('S18 重复卸载未安装组合包拒绝').message).toBe('组合包未安装，不允许卸载');
  });

  it('Q-05 / REP-05 查询：14 列、汇总、枚举/关键词/AND 过滤', () => {
    expect(step('S19 全量查询插件与组合包启用状态').message).toBe(
      '查询完成：共 7 条，第 1/1 页；组合包总数 4、已安装 3、不兼容插件 2',
    );
    expect(step('S19 全量结果 7 行含组合包预聚合与启用配置 LEFT JOIN').passed).toBe(true);
    expect(step('S19 行字段逐列对齐 REP-05 口径').passed).toBe(true);
    expect(step('S19 结果列 14 列且标签含第 12 列插件项启用状态').message).toBe(
      'columns=14 c12=pluginEnabledStatus',
    );
    expect(step('S19 按兼容状态=不兼容筛选查询').message).toBe(
      '查询完成：共 2 条，第 1/1 页；组合包总数 2、已安装 2、不兼容插件 2',
    );
    expect(step('S19 不兼容筛选命中 skill-lint 与 legacy-bridge-plugin').message).toContain(
      'rows=legacy-bridge-plugin,skill-lint',
    );
    expect(step('S19 按安装状态=已安装筛选查询').message).toBe(
      '查询完成：共 5 条，第 1/1 页；组合包总数 3、已安装 3、不兼容插件 2',
    );
    expect(step('S19 按插件项启用状态=禁用筛选查询').message).toBe(
      '查询完成：共 1 条，第 1/1 页；组合包总数 1、已安装 1、不兼容插件 0',
    );
    expect(step('S19 组合包关键词去空格筛选查询').message).toBe(
      '查询完成：共 2 条，第 1/1 页；组合包总数 1、已安装 1、不兼容插件 1',
    );
    expect(step('S19 组合包与插件关键词双条件 AND 查询').message).toBe(
      '查询完成：共 1 条，第 1/1 页；组合包总数 1、已安装 1、不兼容插件 0',
    );
  });

  it('REP-05 条件/分页/导出边界全部拒绝或归一化', () => {
    expect(step('S19 非法安装状态取值拒绝').message).toContain('安装状态取值不在模型枚举范围内');
    expect(step('S19 非法组合包启用状态取值拒绝').message).toContain(
      '组合包启用状态取值不在模型枚举范围内',
    );
    expect(step('S19 非法插件兼容状态取值拒绝').message).toContain(
      '插件兼容状态取值不在模型枚举范围内',
    );
    expect(step('S19 非法插件项启用状态取值拒绝').message).toContain(
      '插件项启用状态取值不在模型枚举范围内',
    );
    expect(step('S19 组合包关键词非文本拒绝').message).toContain('「bundleKeyword」必须是文本');
    expect(step('S19 不支持的查询条件拒绝').message).toContain('不支持的查询条件');
    expect(step('S19 每页 3 条分页首屏且汇总不随分页变化').passed).toBe(true);
    expect(step('S19 翻到第 3 页仅剩 skill-runner').passed).toBe(true);
    expect(step('S19 恢复每页 20 条回到全量首屏').passed).toBe(true);
    expect(step('S19 导出默认 XLSX 全量结果').message).toBe(
      '已导出 7 行（XLSX）：REP-05-插件与组合包启用状态.xlsx',
    );
    expect(step('S19 XLSX 导出 ZIP/OOXML 结构、14 列表头与逐行对齐').passed).toBe(true);
    expect(step('S19 XLSX 导出 ZIP/OOXML 结构、14 列表头与逐行对齐').message).toBe(
      'format=XLSX rows=7 parts=5 xmlRows=8 error=无',
    );
    expect(step('S19 导出 CSV 全量结果').message).toBe(
      '已导出 7 行（CSV）：REP-05-插件与组合包启用状态.csv',
    );
    expect(step('S19 按不兼容筛选导出 CSV').message).toBe(
      '已导出 2 行（CSV）：REP-05-插件与组合包启用状态.csv',
    );
    expect(step('S19 导出格式 PDF 拒绝').message).toBe('导出格式仅支持 XLSX 与 CSV');
    expect(step('S19 导出格式非文本拒绝').message).toBe('「format」必须是文本');
    expect(step('S19 切换导出格式非法取值拒绝').message).toContain('导出格式仅支持 XLSX 与 CSV');
    expect(step('S19 最终全量查询（渲染态同步）').message).toBe(
      '查询完成：共 7 条，第 1/1 页；组合包总数 4、已安装 3、不兼容插件 2',
    );
  });

  it('功能块组合包装配核对与 D5-OPEN-05 缺失登记', () => {
    expect(step('功能块装配核对通过').message).toBe('issues=无');
    expect(step('三个既有功能块声明核对通过（本体建模/知识库/技能管理）').message).toBe(
      'blocks=ontology-modeling:7,knowledge-base:16,skill-management:9',
    );
    expect(step('插件扩展域组合包声明核对通过（Host 8 工具 + Client 2 屏幕）').message).toBe(
      'tools=plugin_bundle_list,plugin_bundle_refresh,plugin_bundle_install,plugin_bundle_uninstall,plugin_toggle,plugin_compat_config,plugin_status_query,plugin_status_export screens=frmPluginManager,frmPluginQuery',
    );
    expect(step('D4 Agent 应用功能块缺失登记 D5-OPEN-05 且不写入装配清单').message).toBe(
      'absent=agent:D5-OPEN-05',
    );
    expect(step('统一 profile 装配台账包含四个功能块与 40 个 Host 工具').message).toBe(
      'hostToolsCount=40 issues=无',
    );
    expect(step('功能块核对 HTML 含三个既有功能块、插件扩展域与 D5-OPEN-05 缺失登记').passed).toBe(
      true,
    );
  });

  it('功能块组合包契约桩：独立启用/停用/卸载互不影响，种子无 Agent 包', () => {
    expect(step('功能块契约桩种子仅含三个既有功能块与六个插件项（无 Agent 包）').passed).toBe(true);
    expect(step('功能块 刷新后展示 3 个组合包 6 个插件项').passed).toBe(true);
    expect(step('功能块 启用技能管理 Client 界面插件项').message).toBe(
      '插件项已启用：@ontology-harness/ui-skill（启用，插件能力生效）',
    );
    expect(step('功能块 启用技能管理插件项不影响其他功能块').passed).toBe(true);
    expect(step('功能块 停用技能管理 Client 界面插件项').message).toBe(
      '插件项已停用：@ontology-harness/ui-skill（禁用，插件能力撤销）',
    );
    expect(step('功能块 停用仅改本插件项状态').passed).toBe(true);
    expect(step('功能块 卸载知识库功能块组合包').message).toBe(
      '组合包已卸载：@ontology-harness/knowledge-base-bundle（移除插件 2 个：@ontology-harness/knowledge-base、@ontology-harness/ui-knowledge）',
    );
    expect(step('功能块 卸载知识库组合包不影响技能管理与其他功能块').passed).toBe(true);
    expect(step('功能块 已卸载组合包下插件启用拒绝').message).toBe(
      '所属组合包未安装，不允许启用/停用插件项',
    );
  });

  it('ctx.emit 宿主事件通道收到 B-08 事件', () => {
    expect(step('B/ctx.emit 事件通道收到 B-08 插件能力生效事件').passed).toBe(true);
    expect(step('B/ctx.emit 事件通道收到 B-08 插件能力生效事件').message).toBe(
      `events=${PLUGIN_CAPABILITY_SETTLED}:skill-runner:插件能力生效`,
    );
  });

  it('宿主作用域销毁通过 ctx.effect 清理并支持重复 dispose 幂等', () => {
    for (const name of ['B/ctx.emit 宿主作用域销毁幂等', '功能块 契约桩宿主作用域销毁幂等']) {
      const disposeStep = step(name);
      expect(disposeStep.passed).toBe(true);
      expect(disposeStep.message).toBe(
        'secondOk=true disposeCount=2 cleanup=1 tools=0 service=false unregistered=8 removed=pluginExtension',
      );
    }
  });

  it('产物完整：离线 HTML、功能块核对 HTML、日志、报告与导出文件', () => {
    expect(existsSync(report.htmlPath)).toBe(true);
    expect(existsSync(report.blocksHtmlPath)).toBe(true);
    expect(existsSync(report.logPath)).toBe(true);
    expect(existsSync(report.reportPath)).toBe(true);
    expect(report.exportPaths).toHaveLength(3);

    const html = readFileSync(report.htmlPath, 'utf8');
    expect(html).toContain('frmPluginManager');
    expect(html).toContain('frmPluginQuery');
    expect(html).toContain('skill-runner');
    expect(html).toContain('用户覆盖');
    expect(html).toContain('插件项启用状态');
    expect(html).toContain('actPluginRefresh');
    expect(html).toContain('actPluginQueryExport');

    const blocksHtml = readFileSync(report.blocksHtmlPath, 'utf8');
    for (const text of ['本体建模', '知识库', '技能管理', '插件扩展', 'Agent 应用', 'D5-OPEN-05']) {
      expect(blocksHtml).toContain(text);
    }
    expect(blocksHtml).toContain('data-open-item="D5-OPEN-05"');
    expect(blocksHtml).toContain('id="profile-assembly"');
    expect(blocksHtml).toContain('真实 DSH 运行时未真机验证');

    const log = readFileSync(report.logPath, 'utf8');
    expect(log).toContain('插件扩展端到端汇总：');
    expect(log).toContain('真实 DSH 运行时未真机验证');
    expect(log).not.toContain('FAIL ');

    const saved = JSON.parse(readFileSync(report.reportPath, 'utf8')) as PluginDemoReport;
    expect(saved.exitCode).toBe(0);
    expect(saved.coveredActionIds.sort()).toEqual([...report.coveredActionIds].sort());
    expect(saved.functionalBlockAuditPassed).toBe(true);

    const xlsx = readFileSync(report.exportPaths[0] as string);
    expect([xlsx[0], xlsx[1], xlsx[2], xlsx[3]]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    const xlsxParts = readZipParts(new Uint8Array(xlsx));
    expect(xlsxParts.names).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/worksheets/sheet1.xml',
    ]);
    const xlsxRows = sheetRows(sheetXml(xlsxParts));
    expect(xlsxRows[0]).toEqual(REP05_RESULT_COLUMNS.map((column) => REP05_COLUMN_LABELS[column]));
    expect(xlsxRows).toHaveLength(8);
    expect(xlsxRows.every((row) => row.length === 14)).toBe(true);
    expect(xlsxRows.slice(1).map((row) => row[7])).toEqual([
      'core-audit',
      'core-graph',
      'kb-indexer',
      'kb-legacy',
      'legacy-bridge-plugin',
      'skill-lint',
      'skill-runner',
    ]);
    const csv = readFileSync(report.exportPaths[1] as string);
    expect([csv[0], csv[1], csv[2]]).toEqual([0xef, 0xbb, 0xbf]);
    const csvText = csv.toString('utf8');
    const header = REP05_RESULT_COLUMNS.map((column) => REP05_COLUMN_LABELS[column]).join(',');
    expect(csvText).toContain(`${header}\r\n`);
    expect(csvText.split('\r\n').filter((line) => line.length > 0)).toHaveLength(8);
    const filteredCsv = readFileSync(report.exportPaths[2] as string, 'utf8');
    expect(filteredCsv.split('\r\n').filter((line) => line.length > 0)).toHaveLength(3);
    expect(filteredCsv).toContain('skill-lint');
    expect(filteredCsv).toContain('legacy-bridge-plugin');
    expect(report.exportPaths[2]).toContain('filtered-');
  });
});
