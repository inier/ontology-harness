import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ERROR_CODES,
  PLUGIN_CAPABILITY_SETTLED,
  REP05_COLUMN_LABELS,
  REP05_RESULT_COLUMNS,
  type PluginCapabilitySettledEvent,
  type PluginDomainEvent,
} from '@ontology-harness/contracts';
import {
  PLUGIN_EXTENSION_PLUGIN_NAME,
  PLUGIN_EXTENSION_SERVICE_KEY,
  createPluginClientGateway,
  escapeXml,
  type ActorContext,
  type PluginApi,
} from '@ontology-harness/plugin-extension';
import {
  createPluginUiController,
  escapeHtml,
  failureOf,
  renderWorkspaceHtml,
  type PluginUiController,
  type ScreenRenderState,
  type UiActionResult,
} from '@ontology-harness/ui-plugin';
import { mountPluginHost, PLUGIN_DEMO_ACTOR } from './demo-host.js';
import { readZipParts, sheetRows, sheetXml } from './xlsx-inspect.js';
import {
  ABSENT_FUNCTIONAL_BLOCKS,
  EXISTING_FUNCTIONAL_BLOCK_SPECS,
  auditFunctionalBlocks,
  createFunctionalBlockSeed,
  type FunctionalBlockAuditReport,
} from './functional-blocks.js';

export interface PluginDemoStep {
  name: string;
  screenId: string;
  actionId: string;
  ok: boolean;
  passed: boolean;
  message: string;
  code?: string;
}

export interface PluginDemoReport {
  steps: PluginDemoStep[];
  passedCount: number;
  failedCount: number;
  exitCode: number;
  coveredActionIds: string[];
  functionalBlockAuditPassed: boolean;
  htmlPath: string;
  /** 功能块组合包装配核对（含 D4 Agent 缺失登记 D5-OPEN-05）离线 HTML */
  blocksHtmlPath: string;
  logPath: string;
  reportPath: string;
  exportPaths: string[];
}

type Expectation = { ok: true } | { ok: false; code: string; message?: string };

type StepRecorder = (
  name: string,
  screenId: string,
  result: UiActionResult,
  expect: Expectation,
) => void;

type LocalRecorder = (
  name: string,
  screenId: string,
  elementId: string,
  passed: boolean,
  detail: string,
) => void;

type Act = (
  name: string,
  screenId: string,
  actionId: string,
  form?: Readonly<Record<string, unknown>>,
  expect?: Expectation,
) => UiActionResult;

interface DemoLedger {
  lastMessage: Record<string, string>;
  record: StepRecorder;
  local: LocalRecorder;
}

const S18 = 'frmPluginManager';
const S19 = 'frmPluginQuery';

const AUDIT_ACTOR: ActorContext = {
  actorId: PLUGIN_DEMO_ACTOR.actorId,
  roles: PLUGIN_DEMO_ACTOR.roles,
  now: PLUGIN_DEMO_ACTOR.now,
};

const DEMO_BUNDLE = 'skill-suite';
const DEMO_BUNDLE_VERSION = '1.6.0';

/** 网关/端口层失败转成界面结果口径，便于与行动点同台账比对 */
function gatewayFailure(actionId: string, call: () => unknown): UiActionResult {
  try {
    call();
    return { actionId, ok: true, message: '预期被拒绝，但调用成功' };
  } catch (error) {
    return failureOf(actionId, error);
  }
}

function catchUi(actionId: string, work: () => unknown): UiActionResult {
  try {
    work();
    return { actionId, ok: true, message: '预期抛错但调用成功' };
  } catch (error) {
    return failureOf(actionId, error);
  }
}

/** 视图接口没有索引签名，渲染器按字段名取值，故转成开放记录 */
function rowRecords(rows: readonly object[]): Record<string, unknown>[] {
  return rows.map((row) => Object.fromEntries(Object.entries(row)));
}

/** 两屏渲染状态一律取自 Client 控制器当前态，避免离线 HTML 与真实 Host 状态脱节 */
function workspaceStates(
  ui: PluginUiController,
  permissions: readonly string[],
  messages: Readonly<Record<string, string>>,
): Record<string, ScreenRenderState> {
  const manager = ui.pluginManager.state();
  const query = ui.pluginQuery.state();
  return {
    [S18]: {
      permissions,
      rows: rowRecords(manager.rows),
      total: manager.total,
      page: manager.page,
      pageSize: manager.pageSize,
      totalPages: manager.totalPages,
      selectedKey: manager.selectedPluginName,
      dialogOpen: manager.installDialog !== undefined || manager.compatDetail !== undefined,
      values: {
        ...(manager.installDialog?.values ?? {}),
        ...(manager.compatDetail ? { configSummary: manager.compatDetail.configSummary } : {}),
      },
      message: messages[S18],
    },
    [S19]: {
      permissions,
      rows: rowRecords(query.rows),
      total: query.total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: query.totalPages,
      summary: { ...query.summary },
      values: { ...query.conditions, format: query.exportFormat },
      message: messages[S19],
    },
  };
}

/** 行动点执行器：Client 控制器出口即记录，成功/失败都进同一份步骤台账 */
function makeAct(ui: PluginUiController, record: StepRecorder): Act {
  return (name, screenId, actionId, form = {}, expect = { ok: true }) => {
    const result = ui.invoke(screenId, actionId, form);
    record(name, screenId, result, expect);
    return result;
  };
}

function composeClient(api: PluginApi, actor: ActorContext, record: StepRecorder) {
  const gateway = createPluginClientGateway(api, actor);
  const ui = createPluginUiController(gateway);
  return { gateway, ui, act: makeAct(ui, record) };
}

function expectThrown(
  local: LocalRecorder,
  name: string,
  screenId: string,
  elementId: string,
  actionId: string,
  work: () => unknown,
  code: string,
  message: string,
): void {
  const result = catchUi(actionId, work);
  const passed = !result.ok && result.code === code && result.message === message;
  local(name, screenId, elementId, passed, `${result.code ?? 'OK'} ${result.message}`);
}

function blockAuditHtml(report: FunctionalBlockAuditReport): string {
  const rows = [report.pluginExtension, ...report.blocks]
    .map(
      (block) =>
        `<tr data-block-id="${escapeHtml(block.blockId)}"><td>${escapeHtml(block.name)}</td><td>${escapeHtml(block.blockId)}</td><td>${escapeHtml(block.bundlePackage)}</td><td>${escapeHtml(block.hostPackage)}</td><td>${escapeHtml(block.clientPackage)}</td><td>${escapeHtml(block.hostTools.join(', '))}（${block.hostTools.length}）</td><td>${escapeHtml(block.clientScreens.join(', '))}</td><td>${block.passed ? '通过' : `未通过：${escapeHtml(block.issues.join('；'))}`}</td></tr>`,
    )
    .join('\n');
  const absent = ABSENT_FUNCTIONAL_BLOCKS.map(
    (block) =>
      `<li data-open-item="${escapeHtml(block.openItem)}">${escapeHtml(block.name)}（${escapeHtml(block.blockId)}）：${escapeHtml(block.openItem)} — ${escapeHtml(block.note)}</li>`,
  ).join('\n');
  const profile = report.profile;
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head><meta charset="utf-8"/><title>插件扩展域功能块组合包装配核对</title></head>
<body>
<h1>插件扩展域 D5 功能块组合包装配核对</h1>
<p id="audit-status" data-passed="${report.passed ? 'true' : 'false'}">核对结论：${report.passed ? '通过' : `未通过（${escapeHtml(report.issues.join('；'))}）`}</p>
<p>说明：三个已存在功能块（本体建模 / 知识库 / 技能管理）只核对既有声明，不改动其实现；插件扩展域作为第四个组合包纳入统一 profile 装配台账。D4 Agent 应用功能块在仓库所有分支均不存在，登记 D5-OPEN-05，不虚构包名、不写入装配清单。真实 DSH 运行时装载未验证。</p>
<h2>功能块声明</h2>
<table id="functional-blocks" border="1" cellspacing="0" cellpadding="4">
<thead><tr><th>功能块</th><th>blockId</th><th>组合包</th><th>Host 插件</th><th>Client 界面插件</th><th>Host 工具</th><th>Client 屏幕</th><th>结论</th></tr></thead>
<tbody>${rows}</tbody>
</table>
<h2>缺失功能块登记</h2>
<ul id="absent-blocks">${absent}</ul>
<h2>统一 profile 装配台账</h2>
<table id="profile-assembly" border="1" cellspacing="0" cellpadding="4">
<tbody>
<tr><td>组合包清单</td><td>${profile.bundlePackagesIncluded ? '已包含' : '缺失'}</td></tr>
<tr><td>Client 包清单</td><td>${profile.clientPackagesIncluded ? '已包含' : '缺失'}</td></tr>
<tr><td>Host 挂载行</td><td>${profile.hostRowIdsIncluded ? '已包含' : '缺失'}</td></tr>
<tr><td>Client 挂载行</td><td>${profile.clientRowIdsIncluded ? '已包含' : '缺失'}</td></tr>
<tr><td>link 包清单</td><td>${profile.linkedPackagesIncluded ? '已包含' : '缺失'}</td></tr>
<tr><td>工具清单</td><td>${profile.expectedToolsIncluded ? '已包含' : '缺失'}（${profile.hostToolsCount} 个）</td></tr>
<tr><td>核对问题</td><td>${escapeHtml(profile.issues.join('；') || '无')}</td></tr>
</tbody>
</table>
<h2>切片决定与增补</h2>
<ul id="slice-decisions">
<li>D5-OPEN-01：工单口径优先于规格 1.2.4 冲突项</li>
<li>D5-OPEN-02：组合包关键词与插件关键词双条件 AND</li>
<li>D5-OPEN-03：查询结果第 12 列标签为「插件项启用状态」</li>
<li>D5-OPEN-04：组合包启用状态由 profile 推导，不新增独立动作</li>
<li>D5-OPEN-05：D4 Agent 应用功能块缺失，不虚构包名、不写入装配清单</li>
<li>D5-SUP-01 / D5-SUP-02：REP-05 顶部汇总、导出与每页条数按增补口径落地</li>
</ul>
<p>真实 DSH 运行时未真机验证：仅本地 mock / 契约桩装载证据；编译、测试与装载冒烟由下一步统一执行。</p>
</body>
</html>
`;
}

/**
 * 插件扩展域端到端演示：Client 控制器经 in-process 网关驱动真实 Host 服务，
 * 覆盖 S18（6 个行动点）与 S19（2 个行动点）全部行动点、主路径与关键异常/边界。
 *
 * 另含：
 * - 功能块声明核对（三个既有功能块 + 插件扩展域 + 统一 profile 台账 + D4 Agent 缺失 D5-OPEN-05）；
 * - 功能块组合包契约桩独立启用/停用/卸载互不影响验证（非真实 DSH 安装）；
 * - ctx.emit 宿主事件通道校验（B-08 插件能力收敛事件）；
 * - 离线 HTML、功能块核对 HTML、逐步日志、JSON 报告与 REP-05 导出文件。
 *
 * 真实 DSH 运行时不可用（@deepseek-ai/dsh 要求 Node ≥ 24.22.3，本胶囊 Node 版本不满足），
 * 本演示只覆盖同进程契约级接线，不冒充真机装载结论。
 */
export function runPluginDemo(outDir: string): PluginDemoReport {
  mkdirSync(outDir, { recursive: true });

  const steps: PluginDemoStep[] = [];
  const lines: string[] = [];
  const covered = new Set<string>();

  const log = (line: string): void => {
    lines.push(line);
    console.log(line);
  };

  const push = (step: PluginDemoStep): void => {
    steps.push(step);
    log(`${step.passed ? 'PASS' : 'FAIL'} ${step.name} :: ${step.message}`);
  };

  const createLedger = (): DemoLedger => {
    const lastMessage: Record<string, string> = {};
    const record: StepRecorder = (name, screenId, result, expect) => {
      const passed = expect.ok
        ? result.ok
        : !result.ok &&
          result.code === expect.code &&
          (expect.message === undefined || result.message === expect.message);
      covered.add(result.actionId);
      lastMessage[screenId] = result.message;
      push({
        name,
        screenId,
        actionId: result.actionId,
        ok: result.ok,
        passed,
        message: result.message,
        code: result.code,
      });
    };
    const local: LocalRecorder = (name, screenId, elementId, passed, detail) => {
      push({ name, screenId, actionId: elementId, ok: passed, passed, message: detail });
    };
    return { lastMessage, record, local };
  };

  // ---- 组合 A：默认 Host 装配（插件扩展域完整链路）----
  const ledgerA = createLedger();
  const { record, local } = ledgerA;
  const hostA = mountPluginHost();
  const { gateway, ui, act } = composeClient(hostA.api, AUDIT_ACTOR, record);

  local(
    'A 装载注册 8 个 plugin_* 工具',
    'all',
    'tools',
    hostA.tools.length === 8 && hostA.tools.every((tool) => tool.name.startsWith('plugin_')),
    `tools=${hostA.tools.map((tool) => tool.name).join(',')}`,
  );
  local(
    'A 装载提供 pluginExtension 服务并输出注册日志',
    'all',
    'services',
    hostA.services.has(PLUGIN_EXTENSION_SERVICE_KEY) &&
      hostA.logs.some((line) => line.startsWith(`${PLUGIN_EXTENSION_PLUGIN_NAME}: registered tools:`)),
    `service=${hostA.services.has(PLUGIN_EXTENSION_SERVICE_KEY)} logs=${hostA.logs.join(' | ')}`,
  );
  local(
    'A 初始未刷新清单为空',
    S18,
    'grdList',
    ui.pluginManager.state().total === 0 && ui.pluginManager.state().rows.length === 0,
    `total=${ui.pluginManager.state().total}`,
  );
  local(
    'A 初始无 B-08 事件',
    'all',
    'events',
    hostA.events.length === 0,
    `events=${hostA.events.length}`,
  );

  // ---- 功能块声明核对与统一 profile 装配台账 ----
  const blockAudit = auditFunctionalBlocks();
  local(
    '功能块装配核对通过',
    'blocks',
    'declarations',
    blockAudit.passed,
    `issues=${blockAudit.issues.join('；') || '无'}`,
  );
  local(
    '三个既有功能块声明核对通过（本体建模/知识库/技能管理）',
    'blocks',
    'existing-blocks',
    blockAudit.blocks.length === 3 &&
      blockAudit.blocks.every((block) => block.passed) &&
      blockAudit.blocks.map((block) => block.blockId).join(',') ===
        'ontology-modeling,knowledge-base,skill-management' &&
      blockAudit.blocks.map((block) => block.hostTools.length).join(',') === '7,16,9',
    `blocks=${blockAudit.blocks.map((block) => `${block.blockId}:${block.hostTools.length}`).join(',')}`,
  );
  local(
    '插件扩展域组合包声明核对通过（Host 8 工具 + Client 2 屏幕）',
    'blocks',
    'plugin-extension-block',
    blockAudit.pluginExtension.passed &&
      blockAudit.pluginExtension.hostTools.length === 8 &&
      blockAudit.pluginExtension.hostTools.every((tool) => tool.startsWith('plugin_')) &&
      blockAudit.pluginExtension.clientScreens.join(',') === 'frmPluginManager,frmPluginQuery',
    `tools=${blockAudit.pluginExtension.hostTools.join(',')} screens=${blockAudit.pluginExtension.clientScreens.join(',')}`,
  );
  local(
    'D4 Agent 应用功能块缺失登记 D5-OPEN-05 且不写入装配清单',
    'blocks',
    'absent-blocks',
    blockAudit.absentBlocks.length === 1 &&
      blockAudit.absentBlocks[0]?.blockId === 'agent' &&
      blockAudit.absentBlocks[0]?.openItem === 'D5-OPEN-05' &&
      blockAudit.absentBlocks[0]?.name === 'Agent 应用' &&
      EXISTING_FUNCTIONAL_BLOCK_SPECS.every((spec) => spec.blockId !== 'agent'),
    `absent=${blockAudit.absentBlocks.map((block) => `${block.blockId}:${block.openItem}`).join(',')}`,
  );
  local(
    '统一 profile 装配台账包含四个功能块与 40 个 Host 工具',
    'blocks',
    'profile-assembly',
    blockAudit.profile.bundlePackagesIncluded &&
      blockAudit.profile.clientPackagesIncluded &&
      blockAudit.profile.hostRowIdsIncluded &&
      blockAudit.profile.clientRowIdsIncluded &&
      blockAudit.profile.linkedPackagesIncluded &&
      blockAudit.profile.expectedToolsIncluded &&
      blockAudit.profile.hostToolsCount === 40 &&
      blockAudit.profile.issues.length === 0,
    `hostToolsCount=${blockAudit.profile.hostToolsCount} issues=${blockAudit.profile.issues.join('；') || '无'}`,
  );

  // ---- S18 组合包与插件：浏览 → 安装（失败/重试/重复）→ 启停（拒绝/未收敛/生效/撤销）→ 兼容性 → 卸载 ----
  act('S18 浏览/刷新插件与组合包清单', S18, 'actPluginRefresh');
  local(
    'S18 刷新后投影 7 个插件行且按组合包+插件排序',
    S18,
    'grdList',
    ui.pluginManager.state().rows.map((row) => row.pluginName).join(',') ===
      'core-audit,core-graph,kb-indexer,kb-legacy,legacy-bridge-plugin,skill-lint,skill-runner' &&
      ui.pluginManager.state().rows.every(
        (row) => row.pluginEnabledStatus === '未配置' && row.configSource === '默认组合包',
      ),
    `rows=${ui.pluginManager.state().rows.map((row) => row.pluginName).join(',')}`,
  );

  act('S18 未选行启停插件项拒绝', S18, 'actPluginToggle', {}, {
    ok: false,
    code: ERROR_CODES.REQUIRED_FIELD_MISSING,
    message: '请先在列表中选择一行插件',
  });
  ui.pluginManager.select('not-exist-plugin');
  act('S18 所选插件不在当前列表页启停拒绝', S18, 'actPluginToggle', {}, {
    ok: false,
    code: ERROR_CODES.REQUIRED_FIELD_MISSING,
    message: '所选插件不在当前列表页，请先翻页或刷新',
  });
  ui.pluginManager.select(undefined);

  act('S18 未打开安装对话框确认安装拒绝', S18, 'actPluginInstallConfirm', {}, {
    ok: false,
    code: ERROR_CODES.REQUIRED_FIELD_MISSING,
    message: '请先打开安装组合包对话框',
  });
  expectThrown(
    local,
    'S18 未打开对话框写安装表单值拒绝',
    S18,
    'txtBundleName',
    'setInstallValue',
    () => ui.pluginManager.setInstallValue('bundleName', DEMO_BUNDLE),
    ERROR_CODES.REQUIRED_FIELD_MISSING,
    '请先打开安装组合包对话框',
  );

  act('S18 打开安装组合包对话框', S18, 'actPluginInstall');
  local(
    'S18 安装弹窗初始为空态',
    S18,
    'txtBundleName',
    ui.pluginManager.state().installDialog !== undefined &&
      Object.keys(ui.pluginManager.state().installDialog?.values ?? {}).length === 0,
    `values=${JSON.stringify(ui.pluginManager.state().installDialog?.values ?? {})}`,
  );
  act('S18 组合包名称必填拒绝', S18, 'actPluginInstallConfirm', {}, {
    ok: false,
    code: ERROR_CODES.REQUIRED_FIELD_MISSING,
    message: '组合包名称不能为空',
  });
  ui.pluginManager.setInstallValue('bundleName', DEMO_BUNDLE);
  ui.pluginManager.setInstallValue('bundleVersion', DEMO_BUNDLE_VERSION);

  hostA.port.failNext('installBundle', 'plugin-manager 安装通道不可用');
  act('S18 安装组合包失败（端口异常）', S18, 'actPluginInstallConfirm', {}, {
    ok: false,
    code: ERROR_CODES.PLUGIN_BUNDLE_INSTALL_FAILED,
    message: '组合包安装失败：plugin-manager 安装通道不可用',
  });
  local(
    'S18 安装失败保留弹窗输入且投影落库安装失败',
    S18,
    'grdList',
    ui.pluginManager.state().installDialog?.values.bundleName === DEMO_BUNDLE &&
      hostA.api.listPlugins(AUDIT_ACTOR).rows.find((row) => row.pluginName === 'skill-runner')
        ?.installStatus === '安装失败' &&
      hostA.api.listPlugins(AUDIT_ACTOR).rows.find((row) => row.pluginName === 'skill-runner')
        ?.enableStatus === '未启用',
    `dialog=${JSON.stringify(ui.pluginManager.state().installDialog?.values ?? {})}`,
  );

  const installed = act('S18 重试安装组合包成功', S18, 'actPluginInstallConfirm').data as {
    bundle: { bundleName: string; bundleVersion: string; installStatus: string; enableStatus: string };
    plugins: readonly { pluginName: string }[];
    projectionRefreshCount: number;
  };
  local(
    'S18 安装成功清空弹窗并刷新投影与组合包启用态',
    S18,
    'grdList',
    ui.pluginManager.state().installDialog === undefined &&
      installed.projectionRefreshCount === 2 &&
      installed.bundle.installStatus === '已安装' &&
      installed.bundle.enableStatus === '已启用' &&
      ui.pluginManager.state().rows
        .filter((row) => row.bundleName === DEMO_BUNDLE)
        .every((row) => row.installStatus === '已安装' && row.enableStatus === '已启用'),
    `refresh=${installed.projectionRefreshCount} rows=${ui.pluginManager.state().rows.filter((row) => row.bundleName === DEMO_BUNDLE).map((row) => `${row.pluginName}:${row.installStatus}/${row.enableStatus}`).join(',')}`,
  );

  act('S18 打开安装组合包对话框（重复安装校验）', S18, 'actPluginInstall');
  ui.pluginManager.setInstallValue('bundleName', DEMO_BUNDLE);
  act('S18 重复安装已装组合包拒绝', S18, 'actPluginInstallConfirm', {}, {
    ok: false,
    code: ERROR_CODES.PRECONDITION_FAILED,
    message: '组合包已安装，不允许重复安装',
  });
  local(
    'S18 重复安装失败保留弹窗输入',
    S18,
    'txtBundleName',
    ui.pluginManager.state().installDialog?.values.bundleName === DEMO_BUNDLE,
    `bundleName=${ui.pluginManager.state().installDialog?.values.bundleName ?? 'null'}`,
  );
  ui.pluginManager.closeDialog();

  // 启停前置与 B-08 能力收敛
  ui.pluginManager.select('skill-lint');
  act('S18 不兼容插件项启用拒绝', S18, 'actPluginToggle', {}, {
    ok: false,
    code: ERROR_CODES.PLUGIN_INCOMPATIBLE,
    message: '插件兼容状态不为「兼容」，不允许启用/停用插件项',
  });
  ui.pluginManager.select('kb-legacy');
  act('S18 兼容状态未知插件项启用拒绝', S18, 'actPluginToggle', {}, {
    ok: false,
    code: ERROR_CODES.PLUGIN_INCOMPATIBLE,
    message: '插件兼容状态不为「兼容」，不允许启用/停用插件项',
  });

  ui.pluginManager.select('skill-runner');
  hostA.port.overrideNextSettle({ settled: false });
  act('S18 启用插件项能力收敛失败', S18, 'actPluginToggle', {}, {
    ok: false,
    code: ERROR_CODES.PLUGIN_MANAGER_UNAVAILABLE,
    message: '插件能力生效未收敛',
  });
  local(
    'S18 能力收敛失败不落库启用配置',
    S18,
    'grdList',
    ui.pluginManager.state().rows.find((row) => row.pluginName === 'skill-runner')
      ?.pluginEnabledStatus === '未配置',
    `pluginEnabledStatus=${ui.pluginManager.state().rows.find((row) => row.pluginName === 'skill-runner')?.pluginEnabledStatus ?? 'null'}`,
  );

  const enabled = act('S18 启用插件项（FUNC-25 → B-08 生效）', S18, 'actPluginToggle').data as {
    enabledStatus: string;
    configSource: string;
    capabilityStatus: string;
    settled: boolean;
  };
  local(
    'S18 启用写入用户覆盖且事件为插件能力生效',
    S18,
    'grdList',
    enabled.enabledStatus === '启用' &&
      enabled.configSource === '用户覆盖' &&
      enabled.capabilityStatus === '插件能力生效' &&
      enabled.settled &&
      hostA.events.length === 1 &&
      (hostA.events[0] as PluginCapabilitySettledEvent | undefined)?.eventName ===
        PLUGIN_CAPABILITY_SETTLED,
    `enabled=${enabled.enabledStatus}/${enabled.configSource}/${enabled.capabilityStatus} events=${hostA.events.length}`,
  );
  const runningRow = ui.pluginManager.state().rows.find((row) => row.pluginName === 'skill-runner');
  local(
    'S18 启用后行显示启用/用户覆盖/修改时间',
    S18,
    'grdList',
    runningRow?.pluginEnabledStatus === '启用' &&
      runningRow?.configSource === '用户覆盖' &&
      runningRow?.lastModifiedTime === AUDIT_ACTOR.now,
    `row=${runningRow?.pluginEnabledStatus ?? 'null'}/${runningRow?.configSource ?? 'null'}/${runningRow?.lastModifiedTime ?? 'null'}`,
  );

  const disabled = act('S18 停用插件项（FUNC-25 → B-08 撤销）', S18, 'actPluginToggle').data as {
    enabledStatus: string;
    configSource: string;
    capabilityStatus: string;
  };
  local(
    'S18 停用写入用户覆盖且事件为插件能力撤销',
    S18,
    'grdList',
    disabled.enabledStatus === '禁用' &&
      disabled.configSource === '用户覆盖' &&
      disabled.capabilityStatus === '插件能力撤销' &&
      hostA.events.length === 2 &&
      (hostA.events[1] as PluginCapabilitySettledEvent | undefined)?.capabilityStatus ===
        '插件能力撤销',
    `disabled=${disabled.enabledStatus}/${disabled.capabilityStatus} events=${hostA.events.length}`,
  );
  const b08Events = hostA.events.filter(
    (event): event is PluginCapabilitySettledEvent =>
      (event as PluginDomainEvent).eventName === PLUGIN_CAPABILITY_SETTLED,
  );
  local(
    'B-08 事件字段契约逐项自洽',
    'all',
    'events',
    b08Events.length === 2 &&
      b08Events.every(
        (event) =>
          event.behaviorRef === 'B-08' &&
          event.triggeredBy === 'FUNC-25' &&
          event.pluginName === 'skill-runner' &&
          event.configSource === '用户覆盖' &&
          event.occurredAt === AUDIT_ACTOR.now,
      ) &&
      b08Events.map((event) => event.capabilityStatus).join(',') === '插件能力生效,插件能力撤销',
    `events=${b08Events.map((event) => `${event.pluginName}:${event.enabledStatus}:${event.capabilityStatus}`).join(',')}`,
  );

  // 兼容性与配置只读详情
  ui.pluginManager.select('skill-runner');
  act('S18 查看已配置插件兼容性与配置', S18, 'actPluginViewCompat');
  const runnerDetail = ui.pluginManager.state().compatDetail;
  local(
    'S18 配置摘要包含插件/组合包/兼容/启用配置',
    S18,
    'txtCompatDetail',
    runnerDetail?.compatStatus === '兼容' &&
      runnerDetail?.pluginEnabledStatus === '禁用' &&
      runnerDetail?.configSource === '用户覆盖' &&
      runnerDetail?.lastModifiedTime === AUDIT_ACTOR.now &&
      runnerDetail?.activationCode !== undefined &&
      runnerDetail?.configSummary ===
        '插件 skill-runner（1.2.0）｜所属组合包 skill-suite｜兼容状态 兼容｜启用配置 禁用（用户覆盖）',
    `summary=${runnerDetail?.configSummary ?? 'null'}`,
  );
  ui.pluginManager.closeDialog();
  ui.pluginManager.select('core-audit');
  act('S18 查看未配置插件兼容性与配置', S18, 'actPluginViewCompat');
  const auditDetail = ui.pluginManager.state().compatDetail;
  local(
    'S18 未配置插件摘要为未配置（默认组合包）',
    S18,
    'txtCompatDetail',
    auditDetail?.compatStatus === '兼容' &&
      auditDetail?.pluginEnabledStatus === '未配置' &&
      auditDetail?.configSource === '默认组合包' &&
      auditDetail?.lastModifiedTime === undefined &&
      auditDetail?.configSummary ===
        '插件 core-audit（1.0.0）｜所属组合包 harness-core｜兼容状态 兼容｜启用配置 未配置（默认组合包）',
    `summary=${auditDetail?.configSummary ?? 'null'}`,
  );
  ui.pluginManager.closeDialog();

  // 卸载组合包（独立卸载契约：仅影响本组合包，不动 skill-suite 用户覆盖）
  ui.pluginManager.select('core-graph');
  const uninstalled = act('S18 卸载组合包 harness-core', S18, 'actPluginUninstall').data as {
    bundleName: string;
    removedPluginNames: readonly string[];
  };
  local(
    'S18 卸载后组合包未安装/未启用且插件复位未配置',
    S18,
    'grdList',
    uninstalled.removedPluginNames.join(',') === 'core-audit,core-graph' &&
      ui.pluginManager.state().rows
        .filter((row) => row.bundleName === 'harness-core')
        .every(
          (row) =>
            row.installStatus === '未安装' &&
            row.enableStatus === '未启用' &&
            row.pluginEnabledStatus === '未配置' &&
            row.configSource === '默认组合包' &&
            row.lastModifiedTime === undefined,
        ) &&
      ui.pluginManager.state().rows
        .filter((row) => row.bundleName === DEMO_BUNDLE)
        .some(
          (row) =>
            row.pluginName === 'skill-runner' &&
            row.installStatus === '已安装' &&
            row.pluginEnabledStatus === '禁用' &&
            row.configSource === '用户覆盖',
        ),
    `removed=${uninstalled.removedPluginNames.join(',')} harness=${ui.pluginManager.state().rows.filter((row) => row.bundleName === 'harness-core').map((row) => `${row.pluginName}:${row.installStatus}/${row.enableStatus}/${row.pluginEnabledStatus}/${row.configSource}`).join(';')}`,
  );
  act('S18 所属组合包未安装启停插件项拒绝', S18, 'actPluginToggle', {}, {
    ok: false,
    code: ERROR_CODES.PRECONDITION_FAILED,
    message: '所属组合包未安装，不允许启用/停用插件项',
  });
  act('S18 重复卸载未安装组合包拒绝', S18, 'actPluginUninstall', {}, {
    ok: false,
    code: ERROR_CODES.PRECONDITION_FAILED,
    message: '组合包未安装，不允许卸载',
  });

  local(
    'S18 端口调用覆盖安装/卸载/覆盖写回/能力收敛',
    'gateway',
    'port-calls',
    ['listBundles', 'listPlugins', 'readProfileEnablement', 'listActivations', 'installBundle', 'uninstallBundle', 'writeActivationOverride', 'awaitCapabilitySettled'].every(
      (method) => hostA.port.calls.some((call) => call.method === method),
    ) &&
      hostA.port.calls.some((call) => call.method === 'installBundle' && !call.ok),
    `methods=${[...new Set(hostA.port.calls.map((call) => call.method))].join(',')}`,
  );

  // 权限门禁（无角色主体经同一真实 Host API 被拒绝）
  const deniedGateway = createPluginClientGateway(hostA.api, {
    actorId: 'plugin-demo-denied',
    roles: [],
  });
  const deniedRefresh = gatewayFailure('refreshPluginList', () => deniedGateway.refreshPluginList({}));
  const deniedToggle = gatewayFailure('togglePlugin', () =>
    deniedGateway.togglePlugin({ pluginName: 'skill-runner', action: '启用' }),
  );
  const deniedQuery = gatewayFailure('queryPluginStatus', () => deniedGateway.queryPluginStatus({}));
  const deniedExport = gatewayFailure('exportPluginStatus', () =>
    deniedGateway.exportPluginStatus({ format: 'CSV' }),
  );
  local(
    '权限门禁拒绝浏览/启停/查询/导出并透传中文提示',
    'gateway',
    'permission-guard',
    !deniedRefresh.ok &&
      deniedRefresh.code === ERROR_CODES.PERMISSION_DENIED &&
      deniedRefresh.message === '缺少执行「浏览插件/组合包清单」所需的权限' &&
      !deniedToggle.ok &&
      deniedToggle.code === ERROR_CODES.PERMISSION_DENIED &&
      deniedToggle.message === '缺少执行「启用/停用插件项」所需的权限' &&
      !deniedQuery.ok &&
      deniedQuery.code === ERROR_CODES.PERMISSION_DENIED &&
      deniedQuery.message === '缺少执行「查询插件与组合包启用状态」所需的权限' &&
      !deniedExport.ok &&
      deniedExport.code === ERROR_CODES.PERMISSION_DENIED &&
      deniedExport.message === '缺少执行「查询插件与组合包启用状态」所需的权限',
    `refresh=${deniedRefresh.code ?? 'OK'} toggle=${deniedToggle.code ?? 'OK'} query=${deniedQuery.code ?? 'OK'} export=${deniedExport.code ?? 'OK'}`,
  );

  // ---- S19 插件状态查询与导出（Q-05 / REP-05）----
  act('S19 全量查询插件与组合包启用状态', S19, 'actPluginQuery');
  const fullQuery = ui.pluginQuery.state();
  local(
    'S19 全量结果 7 行含组合包预聚合与启用配置 LEFT JOIN',
    S19,
    'grdResult',
    fullQuery.total === 7 &&
      fullQuery.totalPages === 1 &&
      fullQuery.page === 1 &&
      fullQuery.pageSize === 20 &&
      fullQuery.rows.map((row) => row.pluginName).join(',') ===
        'core-audit,core-graph,kb-indexer,kb-legacy,legacy-bridge-plugin,skill-lint,skill-runner' &&
      fullQuery.summary.totalBundles === 4 &&
      fullQuery.summary.installedBundles === 3 &&
      fullQuery.summary.incompatiblePlugins === 2,
    `total=${fullQuery.total} summary=${JSON.stringify(fullQuery.summary)}`,
  );
  const auditRow = fullQuery.rows.find((row) => row.pluginName === 'core-audit');
  const runnerRow = fullQuery.rows.find((row) => row.pluginName === 'skill-runner');
  local(
    'S19 行字段逐列对齐 REP-05 口径',
    S19,
    'grdResult',
    auditRow?.bundleVersion === '1.0.0' &&
      auditRow?.pluginDescription === null &&
      auditRow?.pluginEnabledStatus === '未配置' &&
      auditRow?.configSource === '默认组合包' &&
      auditRow?.lastModifiedTime === null &&
      auditRow?.pluginCount === 2 &&
      auditRow?.compatibleCount === 2 &&
      auditRow?.incompatibleCount === 0 &&
      runnerRow?.bundleVersion === DEMO_BUNDLE_VERSION &&
      runnerRow?.pluginEnabledStatus === '禁用' &&
      runnerRow?.configSource === '用户覆盖' &&
      runnerRow?.lastModifiedTime === AUDIT_ACTOR.now &&
      runnerRow?.pluginCount === 2 &&
      runnerRow?.compatibleCount === 1 &&
      runnerRow?.incompatibleCount === 1,
    `audit=${auditRow?.pluginEnabledStatus ?? 'null'}/${auditRow?.configSource ?? 'null'} runner=${runnerRow?.pluginEnabledStatus ?? 'null'}/${runnerRow?.configSource ?? 'null'}`,
  );
  local(
    'S19 结果列 14 列且标签含第 12 列插件项启用状态',
    S19,
    'grdResult',
    fullQuery.columns.length === 14 &&
      fullQuery.columns.join(',') === REP05_RESULT_COLUMNS.join(',') &&
      fullQuery.columns[11] === 'pluginEnabledStatus' &&
      REP05_COLUMN_LABELS.pluginEnabledStatus === '插件项启用状态',
    `columns=${fullQuery.columns.length} c12=${fullQuery.columns[11] ?? 'null'}`,
  );

  ui.pluginQuery.setCondition('compatStatus', ['不兼容']);
  act('S19 按兼容状态=不兼容筛选查询', S19, 'actPluginQuery');
  local(
    'S19 不兼容筛选命中 skill-lint 与 legacy-bridge-plugin',
    S19,
    'grdResult',
    ui.pluginQuery.state().rows.map((row) => row.pluginName).join(',') ===
      'legacy-bridge-plugin,skill-lint' &&
      ui.pluginQuery.state().summary.totalBundles === 2 &&
      ui.pluginQuery.state().summary.installedBundles === 2 &&
      ui.pluginQuery.state().summary.incompatiblePlugins === 2,
    `rows=${ui.pluginQuery.state().rows.map((row) => row.pluginName).join(',')} summary=${JSON.stringify(ui.pluginQuery.state().summary)}`,
  );
  ui.pluginQuery.setCondition('compatStatus', []);
  ui.pluginQuery.setCondition('installStatus', ['已安装']);
  act('S19 按安装状态=已安装筛选查询', S19, 'actPluginQuery');
  local(
    'S19 已安装筛选命中 5 行且汇总按过滤后全量',
    S19,
    'grdResult',
    ui.pluginQuery.state().rows.map((row) => row.pluginName).join(',') ===
      'kb-indexer,kb-legacy,legacy-bridge-plugin,skill-lint,skill-runner' &&
      ui.pluginQuery.state().summary.totalBundles === 3 &&
      ui.pluginQuery.state().summary.installedBundles === 3 &&
      ui.pluginQuery.state().summary.incompatiblePlugins === 2,
    `rows=${ui.pluginQuery.state().rows.length} summary=${JSON.stringify(ui.pluginQuery.state().summary)}`,
  );
  ui.pluginQuery.setCondition('installStatus', []);
  ui.pluginQuery.setCondition('pluginEnabledStatus', ['禁用']);
  act('S19 按插件项启用状态=禁用筛选查询', S19, 'actPluginQuery');
  local(
    'S19 禁用筛选命中 skill-runner 且汇总 1/1/0',
    S19,
    'grdResult',
    ui.pluginQuery.state().rows.length === 1 &&
      ui.pluginQuery.state().rows[0]?.pluginName === 'skill-runner' &&
      ui.pluginQuery.state().summary.totalBundles === 1 &&
      ui.pluginQuery.state().summary.installedBundles === 1 &&
      ui.pluginQuery.state().summary.incompatiblePlugins === 0,
    `rows=${ui.pluginQuery.state().rows.map((row) => row.pluginName).join(',')} summary=${JSON.stringify(ui.pluginQuery.state().summary)}`,
  );
  ui.pluginQuery.setCondition('pluginEnabledStatus', []);
  ui.pluginQuery.setCondition('bundleKeyword', '  SKILL ');
  act('S19 组合包关键词去空格筛选查询', S19, 'actPluginQuery');
  local(
    'S19 组合包关键词命中 skill-suite 两行',
    S19,
    'grdResult',
    ui.pluginQuery.state().rows.map((row) => row.pluginName).join(',') === 'skill-lint,skill-runner' &&
      ui.pluginQuery.state().summary.incompatiblePlugins === 1,
    `rows=${ui.pluginQuery.state().rows.map((row) => row.pluginName).join(',')} summary=${JSON.stringify(ui.pluginQuery.state().summary)}`,
  );
  ui.pluginQuery.setCondition('pluginKeyword', 'runner');
  act('S19 组合包与插件关键词双条件 AND 查询', S19, 'actPluginQuery');
  local(
    'S19 双关键词 AND 命中 skill-runner',
    S19,
    'grdResult',
    ui.pluginQuery.state().rows.length === 1 &&
      ui.pluginQuery.state().rows[0]?.pluginName === 'skill-runner' &&
      ui.pluginQuery.state().summary.totalBundles === 1 &&
      ui.pluginQuery.state().summary.installedBundles === 1 &&
      ui.pluginQuery.state().summary.incompatiblePlugins === 0,
    `rows=${ui.pluginQuery.state().rows.map((row) => row.pluginName).join(',')}`,
  );
  ui.pluginQuery.setCondition('bundleKeyword', '');
  ui.pluginQuery.setCondition('pluginKeyword', '   ');

  // 非法条件边界（控制器前置校验）
  expectThrown(
    local,
    'S19 非法安装状态取值拒绝',
    S19,
    'cboInstallStatus',
    'setCondition:installStatus',
    () => ui.pluginQuery.setCondition('installStatus', ['作废']),
    ERROR_CODES.REQUIRED_FIELD_MISSING,
    '安装状态取值不在模型枚举范围内',
  );
  expectThrown(
    local,
    'S19 非法组合包启用状态取值拒绝',
    S19,
    'cboBundleEnableStatus',
    'setCondition:bundleEnableStatus',
    () => ui.pluginQuery.setCondition('bundleEnableStatus', ['启用']),
    ERROR_CODES.REQUIRED_FIELD_MISSING,
    '组合包启用状态取值不在模型枚举范围内',
  );
  expectThrown(
    local,
    'S19 非法插件兼容状态取值拒绝',
    S19,
    'cboCompatStatus',
    'setCondition:compatStatus',
    () => ui.pluginQuery.setCondition('compatStatus', ['未知状态']),
    ERROR_CODES.REQUIRED_FIELD_MISSING,
    '插件兼容状态取值不在模型枚举范围内',
  );
  expectThrown(
    local,
    'S19 非法插件项启用状态取值拒绝',
    S19,
    'cboPluginEnabledStatus',
    'setCondition:pluginEnabledStatus',
    () => ui.pluginQuery.setCondition('pluginEnabledStatus', ['停用']),
    ERROR_CODES.REQUIRED_FIELD_MISSING,
    '插件项启用状态取值不在模型枚举范围内',
  );
  expectThrown(
    local,
    'S19 组合包关键词非文本拒绝',
    S19,
    'txtBundleKeyword',
    'setCondition:bundleKeyword',
    () => ui.pluginQuery.setCondition('bundleKeyword', 123),
    ERROR_CODES.REQUIRED_FIELD_MISSING,
    '「bundleKeyword」必须是文本',
  );
  expectThrown(
    local,
    'S19 不支持的查询条件拒绝',
    S19,
    'grdResult',
    'setCondition:badField',
    () =>
      (ui.pluginQuery.setCondition as (field: string, value: unknown) => void)('badField', 'x'),
    ERROR_CODES.REQUIRED_FIELD_MISSING,
    '不支持的查询条件',
  );

  // 分页主路径与边界
  ui.pluginQuery.setPageSize(3);
  local(
    'S19 每页 3 条分页首屏且汇总不随分页变化',
    S19,
    'grdResult',
    ui.pluginQuery.state().page === 1 &&
      ui.pluginQuery.state().pageSize === 3 &&
      ui.pluginQuery.state().total === 7 &&
      ui.pluginQuery.state().totalPages === 3 &&
      ui.pluginQuery.state().rows.map((row) => row.pluginName).join(',') ===
        'core-audit,core-graph,kb-indexer' &&
      ui.pluginQuery.state().summary.totalBundles === 4 &&
      ui.pluginQuery.state().summary.installedBundles === 3 &&
      ui.pluginQuery.state().summary.incompatiblePlugins === 2,
    `page=${ui.pluginQuery.state().page}/${ui.pluginQuery.state().totalPages} rows=${ui.pluginQuery.state().rows.map((row) => row.pluginName).join(',')}`,
  );
  ui.pluginQuery.gotoPage(3);
  local(
    'S19 翻到第 3 页仅剩 skill-runner',
    S19,
    'grdResult',
    ui.pluginQuery.state().page === 3 &&
      ui.pluginQuery.state().rows.length === 1 &&
      ui.pluginQuery.state().rows[0]?.pluginName === 'skill-runner',
    `page=${ui.pluginQuery.state().page} rows=${ui.pluginQuery.state().rows.map((row) => row.pluginName).join(',')}`,
  );
  expectThrown(
    local,
    'S19 页码 0 拒绝',
    S19,
    'grdResult',
    'gotoPage',
    () => ui.pluginQuery.gotoPage(0),
    ERROR_CODES.INVALID_QUERY_PARAM,
    '页码必须是大于等于 1 的整数',
  );
  expectThrown(
    local,
    'S19 每页条数 101 超上限拒绝',
    S19,
    'grdResult',
    'setPageSize:101',
    () => ui.pluginQuery.setPageSize(101),
    ERROR_CODES.INVALID_QUERY_PARAM,
    '每页条数不得超过 100',
  );
  expectThrown(
    local,
    'S19 每页条数 0 拒绝',
    S19,
    'grdResult',
    'setPageSize:0',
    () => ui.pluginQuery.setPageSize(0),
    ERROR_CODES.INVALID_QUERY_PARAM,
    '每页条数必须是大于等于 1 的整数',
  );
  ui.pluginQuery.setPageSize(20);
  local(
    'S19 恢复每页 20 条回到全量首屏',
    S19,
    'grdResult',
    ui.pluginQuery.state().page === 1 &&
      ui.pluginQuery.state().pageSize === 20 &&
      ui.pluginQuery.state().rows.length === 7 &&
      ui.pluginQuery.state().totalPages === 1,
    `page=${ui.pluginQuery.state().page} size=${ui.pluginQuery.state().pageSize} rows=${ui.pluginQuery.state().rows.length}`,
  );

  // 导出主路径：XLSX 默认格式 → CSV → 过滤后 CSV → 非法格式/表单边界
  const xlsxResult = act('S19 导出默认 XLSX 全量结果', S19, 'actPluginQueryExport');
  const xlsxView = ui.pluginQuery.state().lastExport;
  const xlsxQueryRows = ui.pluginQuery.state().rows;
  const expectedXlsxLabels = REP05_RESULT_COLUMNS.map(
    (column) => REP05_COLUMN_LABELS[column],
  );
  const expectedXlsxRows = xlsxQueryRows.map((row) =>
    REP05_RESULT_COLUMNS.map((column) => {
      const value = row[column] as string | number | null;
      if (value === null) return '';
      return typeof value === 'number' ? String(value) : escapeXml(value);
    }),
  );
  let xlsxPartNames: string[] = [];
  let xlsxWorkbook = '';
  let xlsxSheetXml = '';
  let xlsxRows: string[][] = [];
  let xlsxParseError: string | null = null;
  try {
    const parts = readZipParts(new Uint8Array(xlsxView?.content ?? []));
    xlsxPartNames = parts.names;
    xlsxWorkbook = parts.parts.get('xl/workbook.xml') ?? '';
    xlsxSheetXml = sheetXml(parts);
    xlsxRows = sheetRows(xlsxSheetXml);
  } catch (error) {
    xlsxParseError = error instanceof Error ? error.message : String(error);
  }
  const expectedXlsxParts = [
    '[Content_Types].xml',
    '_rels/.rels',
    'xl/workbook.xml',
    'xl/_rels/workbook.xml.rels',
    'xl/worksheets/sheet1.xml',
  ];
  local(
    'S19 XLSX 导出 ZIP/OOXML 结构、14 列表头与逐行对齐',
    S19,
    'btnExport',
    xlsxResult.ok &&
      xlsxView?.format === 'XLSX' &&
      xlsxView?.fileName === 'REP-05-插件与组合包启用状态.xlsx' &&
      xlsxView?.rowCount === 7 &&
      xlsxView?.content[0] === 0x50 &&
      xlsxView?.content[1] === 0x4b &&
      xlsxView?.content[2] === 0x03 &&
      xlsxView?.content[3] === 0x04 &&
      xlsxParseError === null &&
      xlsxPartNames.join(',') === expectedXlsxParts.join(',') &&
      !xlsxPartNames.includes('xl/sharedStrings.xml') &&
      xlsxWorkbook.includes('name="插件与组合包启用状态"') &&
      xlsxRows.length === xlsxView.rowCount + 1 &&
      xlsxRows[0]?.join('|') === expectedXlsxLabels.join('|') &&
      xlsxRows.every((row) => row.length === REP05_RESULT_COLUMNS.length) &&
      xlsxRows
        .slice(1)
        .every(
          (row, rowIndex) =>
            row.join('|') === (expectedXlsxRows[rowIndex] ?? []).join('|'),
        ) &&
      xlsxSheetXml.includes('<c r="E2"><v>2</v></c>') &&
      xlsxSheetXml.includes('<c r="H2" t="inlineStr"><is><t>core-audit</t></is></c>') &&
      !xlsxSheetXml.includes('<c r="J2"') &&
      !xlsxSheetXml.includes('<c r="N2"'),
    `format=${xlsxView?.format ?? 'null'} rows=${xlsxView?.rowCount ?? 0} parts=${xlsxPartNames.length} xmlRows=${xlsxRows.length} error=${xlsxParseError ?? '无'}`,
  );
  ui.pluginQuery.setExportFormat('CSV');
  local(
    'S19 导出格式切换 CSV',
    S19,
    'cboExportFormat',
    ui.pluginQuery.state().exportFormat === 'CSV',
    `exportFormat=${ui.pluginQuery.state().exportFormat}`,
  );
  const csvResult = act('S19 导出 CSV 全量结果', S19, 'actPluginQueryExport');
  const csvView = ui.pluginQuery.state().lastExport;
  const csvText = csvView ? new TextDecoder('utf-8').decode(csvView.content) : '';
  const csvHeader = REP05_RESULT_COLUMNS.map((column) => REP05_COLUMN_LABELS[column]).join(',');
  local(
    'S19 CSV 导出带 BOM/CRLF 与 14 列标签',
    S19,
    'btnExport',
    csvResult.ok &&
      csvView?.format === 'CSV' &&
      csvView?.fileName === 'REP-05-插件与组合包启用状态.csv' &&
      csvView?.rowCount === 7 &&
      csvView?.content[0] === 0xef &&
      csvView?.content[1] === 0xbb &&
      csvView?.content[2] === 0xbf &&
      csvText.split('\r\n').filter((line) => line.length > 0).length === 8 &&
      csvText.includes(`${csvHeader}\r\n`),
    `format=${csvView?.format ?? 'null'} rows=${csvView?.rowCount ?? 0} lines=${csvText.split('\r\n').filter((line) => line.length > 0).length}`,
  );
  ui.pluginQuery.setCondition('compatStatus', ['不兼容']);
  const filteredCsvResult = act('S19 按不兼容筛选导出 CSV', S19, 'actPluginQueryExport', {
    format: 'CSV',
  });
  const filteredCsvView = ui.pluginQuery.state().lastExport;
  const filteredCsvText = filteredCsvView
    ? new TextDecoder('utf-8').decode(filteredCsvView.content)
    : '';
  local(
    'S19 导出过滤后全量 2 行不受分页影响',
    S19,
    'btnExport',
    filteredCsvResult.ok &&
      filteredCsvView?.rowCount === 2 &&
      filteredCsvText.split('\r\n').filter((line) => line.length > 0).length === 3 &&
      filteredCsvText.includes('skill-lint') &&
      filteredCsvText.includes('legacy-bridge-plugin'),
    `rows=${filteredCsvView?.rowCount ?? 0} lines=${filteredCsvText.split('\r\n').filter((line) => line.length > 0).length}`,
  );
  ui.pluginQuery.setCondition('compatStatus', []);

  act('S19 导出格式 PDF 拒绝', S19, 'actPluginQueryExport', { format: 'PDF' }, {
    ok: false,
    code: ERROR_CODES.REQUIRED_FIELD_MISSING,
    message: '导出格式仅支持 XLSX 与 CSV',
  });
  act('S19 导出格式非文本拒绝', S19, 'actPluginQueryExport', { format: 123 }, {
    ok: false,
    code: ERROR_CODES.REQUIRED_FIELD_MISSING,
    message: '「format」必须是文本',
  });
  expectThrown(
    local,
    'S19 切换导出格式非法取值拒绝',
    S19,
    'cboExportFormat',
    'setExportFormat:PDF',
    () => ui.pluginQuery.setExportFormat('PDF'),
    ERROR_CODES.REQUIRED_FIELD_MISSING,
    '导出格式仅支持 XLSX 与 CSV',
  );
  const unknownScreen = ui.invoke('frmUnknown', 'actPluginQuery', {});
  local(
    'S19 未登记界面调用返回界面不存在',
    S19,
    'all',
    !unknownScreen.ok &&
      unknownScreen.code === ERROR_CODES.NOT_FOUND &&
      unknownScreen.message === '界面不存在于插件扩展域',
    `${unknownScreen.code ?? 'OK'} ${unknownScreen.message}`,
  );
  const unknownAction = ui.invoke(S19, 'actPluginMissing', {});
  local(
    'S19 未登记行动点返回操作点不存在',
    S19,
    'all',
    !unknownAction.ok &&
      unknownAction.code === ERROR_CODES.NOT_FOUND &&
      unknownAction.message === '操作点不存在于当前界面',
    `${unknownAction.code ?? 'OK'} ${unknownAction.message}`,
  );
  act('S19 最终全量查询（渲染态同步）', S19, 'actPluginQuery');
  local(
    'S19 最终查询态与渲染输入一致',
    S19,
    'grdResult',
    ui.pluginQuery.state().total === 7 &&
      ui.pluginQuery.state().rows.length === 7 &&
      ui.pluginQuery.state().page === 1 &&
      ui.pluginQuery.state().pageSize === 20 &&
      ui.pluginQuery.state().conditions.compatStatus === undefined &&
      ui.pluginQuery.state().summary.totalBundles === 4 &&
      ui.pluginQuery.state().summary.installedBundles === 3 &&
      ui.pluginQuery.state().summary.incompatiblePlugins === 2,
    `total=${ui.pluginQuery.state().total} summary=${JSON.stringify(ui.pluginQuery.state().summary)}`,
  );

  // ---- 组合 B：ctx.emit 宿主事件通道（配置不注入 events 时走 host emit 适配）----
  const ledgerB = createLedger();
  const hostB = mountPluginHost({ useContextEmit: true });
  const clientB = composeClient(hostB.api, AUDIT_ACTOR, ledgerB.record);
  clientB.act('B/ctx.emit 刷新清单', S18, 'actPluginRefresh');
  clientB.act('B/ctx.emit 打开安装对话框', S18, 'actPluginInstall');
  clientB.ui.pluginManager.setInstallValue('bundleName', DEMO_BUNDLE);
  clientB.act('B/ctx.emit 安装组合包', S18, 'actPluginInstallConfirm');
  clientB.ui.pluginManager.select('skill-runner');
  clientB.act('B/ctx.emit 启用插件项', S18, 'actPluginToggle');
  const emittedEvents = hostB.events.filter(
    (event): event is PluginCapabilitySettledEvent =>
      (event as PluginDomainEvent).eventName === PLUGIN_CAPABILITY_SETTLED,
  );
  ledgerB.local(
    'B/ctx.emit 事件通道收到 B-08 插件能力生效事件',
    'events',
    'ctx-emit',
    emittedEvents.length === 1 &&
      emittedEvents[0]?.pluginName === 'skill-runner' &&
      emittedEvents[0]?.enabledStatus === '启用' &&
      emittedEvents[0]?.capabilityStatus === '插件能力生效' &&
      emittedEvents[0]?.behaviorRef === 'B-08' &&
      emittedEvents[0]?.triggeredBy === 'FUNC-25',
    `events=${emittedEvents.map((event) => `${event.eventName}:${event.pluginName}:${event.capabilityStatus}`).join(',')}`,
  );
  hostB.dispose();
  let secondDisposeBOk = true;
  try {
    hostB.dispose();
  } catch {
    secondDisposeBOk = false;
  }
  ledgerB.local(
    'B/ctx.emit 宿主作用域销毁幂等',
    'all',
    'dispose',
    secondDisposeBOk &&
      hostB.disposeCount === 2 &&
      hostB.cleanupRunCount === 1 &&
      hostB.tools.length === 0 &&
      !hostB.services.has(PLUGIN_EXTENSION_SERVICE_KEY) &&
      hostB.unregisteredTools.length === 8 &&
      hostB.unregisteredTools.every((name) => name.startsWith('plugin_')) &&
      hostB.removedServices.join(',') === PLUGIN_EXTENSION_SERVICE_KEY,
    `secondOk=${secondDisposeBOk} disposeCount=${hostB.disposeCount} cleanup=${hostB.cleanupRunCount} tools=${hostB.tools.length} service=${hostB.services.has(PLUGIN_EXTENSION_SERVICE_KEY)} unregistered=${hostB.unregisteredTools.length} removed=${hostB.removedServices.join(',')}`,
  );

  // ---- 组合 C：功能块组合包契约桩独立启用/停用/卸载互不影响（D5-OPEN-05 不虚构 Agent 包）----
  const blockSeed = createFunctionalBlockSeed(blockAudit);
  const ledgerC = createLedger();
  const hostC = mountPluginHost({ seed: blockSeed });
  const clientC = composeClient(hostC.api, AUDIT_ACTOR, ledgerC.record);
  ledgerC.local(
    '功能块契约桩种子仅含三个既有功能块与六个插件项（无 Agent 包）',
    'blocks',
    'contract-seed',
    (blockSeed.bundles?.length ?? 0) === 3 &&
      (blockSeed.plugins?.length ?? 0) === 6 &&
      (blockSeed.bundles ?? []).every((bundle) => !bundle.bundleName.includes('agent')) &&
      (blockSeed.plugins ?? []).every((plugin) => !plugin.pluginName.includes('agent')),
    `bundles=${(blockSeed.bundles ?? []).map((bundle) => bundle.bundleName).join(',')}`,
  );
  clientC.act('功能块 刷新组合包契约桩清单', S18, 'actPluginRefresh');
  ledgerC.local(
    '功能块 刷新后展示 3 个组合包 6 个插件项',
    S18,
    'grdList',
    clientC.ui.pluginManager.state().total === 6 &&
      clientC.ui.pluginManager.state().rows.every(
        (row) => row.installStatus === '已安装' && row.enableStatus === '已启用',
      ),
    `total=${clientC.ui.pluginManager.state().total} rows=${clientC.ui.pluginManager.state().rows.map((row) => row.pluginName).join(',')}`,
  );
  clientC.ui.pluginManager.select('@ontology-harness/ui-skill');
  clientC.act('功能块 启用技能管理 Client 界面插件项', S18, 'actPluginToggle');
  ledgerC.local(
    '功能块 启用技能管理插件项不影响其他功能块',
    S18,
    'grdList',
    clientC.ui.pluginManager.state().rows
      .filter((row) => row.pluginName === '@ontology-harness/ui-skill')
      .every((row) => row.pluginEnabledStatus === '启用' && row.configSource === '用户覆盖') &&
      clientC.ui.pluginManager.state().rows
        .filter((row) => row.pluginName !== '@ontology-harness/ui-skill')
        .every((row) => row.pluginEnabledStatus === '未配置'),
    `ui-skill=${clientC.ui.pluginManager.state().rows.find((row) => row.pluginName === '@ontology-harness/ui-skill')?.pluginEnabledStatus ?? 'null'}`,
  );
  clientC.ui.pluginManager.select('@ontology-harness/ui-skill');
  clientC.act('功能块 停用技能管理 Client 界面插件项', S18, 'actPluginToggle');
  ledgerC.local(
    '功能块 停用仅改本插件项状态',
    S18,
    'grdList',
    clientC.ui.pluginManager.state().rows
      .filter((row) => row.pluginName === '@ontology-harness/ui-skill')
      .every((row) => row.pluginEnabledStatus === '禁用' && row.configSource === '用户覆盖') &&
      clientC.ui.pluginManager.state().rows
        .filter((row) => row.pluginName !== '@ontology-harness/ui-skill')
        .every((row) => row.pluginEnabledStatus === '未配置'),
    `ui-skill=${clientC.ui.pluginManager.state().rows.find((row) => row.pluginName === '@ontology-harness/ui-skill')?.pluginEnabledStatus ?? 'null'}`,
  );
  clientC.ui.pluginManager.select('@ontology-harness/knowledge-base');
  const blockUninstalled = clientC.act('功能块 卸载知识库功能块组合包', S18, 'actPluginUninstall').data as {
    bundleName: string;
    removedPluginNames: readonly string[];
  };
  ledgerC.local(
    '功能块 卸载知识库组合包不影响技能管理与其他功能块',
    S18,
    'grdList',
    blockUninstalled.bundleName === '@ontology-harness/knowledge-base-bundle' &&
      blockUninstalled.removedPluginNames.join(',') ===
        '@ontology-harness/knowledge-base,@ontology-harness/ui-knowledge' &&
      clientC.ui.pluginManager.state().rows
        .filter((row) => row.bundleName === '@ontology-harness/knowledge-base-bundle')
        .every(
          (row) =>
            row.installStatus === '未安装' &&
            row.enableStatus === '未启用' &&
            row.pluginEnabledStatus === '未配置',
        ) &&
      clientC.ui.pluginManager.state().rows
        .filter((row) => row.bundleName === '@ontology-harness/skill-management-bundle')
        .every((row) => row.installStatus === '已安装' && row.enableStatus === '已启用') &&
      clientC.ui.pluginManager.state().rows
        .filter((row) => row.pluginName === '@ontology-harness/ui-skill')
        .every((row) => row.pluginEnabledStatus === '禁用' && row.configSource === '用户覆盖') &&
      clientC.ui.pluginManager.state().rows
        .filter((row) => row.bundleName === '@ontology-harness/ontology-harness-bundle')
        .every((row) => row.installStatus === '已安装' && row.enableStatus === '已启用'),
    `removed=${blockUninstalled.removedPluginNames.join(',')}`,
  );
  clientC.act('功能块 已卸载组合包下插件启用拒绝', S18, 'actPluginToggle', {}, {
    ok: false,
    code: ERROR_CODES.PRECONDITION_FAILED,
    message: '所属组合包未安装，不允许启用/停用插件项',
  });
  hostC.dispose();
  let secondDisposeCOk = true;
  try {
    hostC.dispose();
  } catch {
    secondDisposeCOk = false;
  }
  ledgerC.local(
    '功能块 契约桩宿主作用域销毁幂等',
    'all',
    'dispose',
    secondDisposeCOk &&
      hostC.disposeCount === 2 &&
      hostC.cleanupRunCount === 1 &&
      hostC.tools.length === 0 &&
      !hostC.services.has(PLUGIN_EXTENSION_SERVICE_KEY) &&
      hostC.unregisteredTools.length === 8 &&
      hostC.unregisteredTools.every((name) => name.startsWith('plugin_')) &&
      hostC.removedServices.join(',') === PLUGIN_EXTENSION_SERVICE_KEY,
    `secondOk=${secondDisposeCOk} disposeCount=${hostC.disposeCount} cleanup=${hostC.cleanupRunCount} tools=${hostC.tools.length} service=${hostC.services.has(PLUGIN_EXTENSION_SERVICE_KEY)} unregistered=${hostC.unregisteredTools.length} removed=${hostC.removedServices.join(',')}`,
  );

  // ---- 行动点覆盖与渲染产物 ----
  const allActionIds = ui.screens.flatMap((screen) => screen.actions.map((action) => action.actionId));
  const missing = allActionIds.filter((actionId) => !covered.has(actionId));
  local(
    'MU 8 个行动点全覆盖',
    'all',
    'actions',
    missing.length === 0 && allActionIds.length === 8,
    `covered=${covered.size}/${allActionIds.length} missing=${missing.join(',') || '无'}`,
  );

  const declaredIds = ui.screens.flatMap((screen) => [
    ...screen.elements.map((element) => element.id),
    ...screen.actions.map((action) => action.actionId),
  ]);
  const messagesA = { ...ledgerA.lastMessage };
  const html = renderWorkspaceHtml(ui.screens, workspaceStates(ui, gateway.actor.permissions, messagesA));
  local(
    '渲染产物含全部屏幕元素、行动点与关键业务值',
    'all',
    'render',
    declaredIds.every((id) => html.includes(id)) &&
      html.includes('frmPluginManager') &&
      html.includes('frmPluginQuery') &&
      html.includes('skill-runner') &&
      html.includes('用户覆盖') &&
      html.includes('插件项启用状态'),
    `missing=${declaredIds.filter((id) => !html.includes(id)).join(',') || '无'}`,
  );

  const blocksHtml = blockAuditHtml(blockAudit);
  local(
    '功能块核对 HTML 含三个既有功能块、插件扩展域与 D5-OPEN-05 缺失登记',
    'blocks',
    'render',
    blocksHtml.includes('本体建模') &&
      blocksHtml.includes('知识库') &&
      blocksHtml.includes('技能管理') &&
      blocksHtml.includes('插件扩展') &&
      blocksHtml.includes('Agent 应用') &&
      blocksHtml.includes('D5-OPEN-05') &&
      blocksHtml.includes('data-open-item="D5-OPEN-05"') &&
      blocksHtml.includes('data-block-id="plugin-extension"'),
    `length=${blocksHtml.length}`,
  );

  const htmlPath = join(outDir, 'plugin-demo.html');
  const blocksHtmlPath = join(outDir, 'plugin-demo-blocks.html');
  const logPath = join(outDir, 'plugin-demo.log');
  const reportPath = join(outDir, 'plugin-demo-report.json');
  writeFileSync(htmlPath, html, 'utf8');
  writeFileSync(blocksHtmlPath, blocksHtml, 'utf8');
  const exportViews = [xlsxView, csvView, filteredCsvView].filter(
    (view): view is NonNullable<typeof view> => view !== undefined,
  );
  const exportPaths = exportViews.map((view, index) => {
    const path = join(outDir, index === 2 ? `filtered-${view.fileName}` : view.fileName);
    writeFileSync(path, view.content);
    return path;
  });

  const passedCount = steps.filter((step) => step.passed).length;
  const failedCount = steps.length - passedCount;
  const exitCode = failedCount === 0 ? 0 : 1;
  log(
    `插件扩展端到端汇总：${passedCount}/${steps.length} 通过，行动点 ${covered.size}/${allActionIds.length}，exitCode=${exitCode}；真实 DSH 运行时未真机验证`,
  );
  writeFileSync(logPath, `${lines.join('\n')}\n`, 'utf8');

  const report: PluginDemoReport = {
    steps,
    passedCount,
    failedCount,
    exitCode,
    coveredActionIds: [...covered],
    functionalBlockAuditPassed: blockAudit.passed,
    htmlPath,
    blocksHtmlPath,
    logPath,
    reportPath,
    exportPaths,
  };
  writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  return report;
}
