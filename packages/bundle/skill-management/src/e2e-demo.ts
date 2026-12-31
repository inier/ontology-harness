import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DSH_SKILLS_CHANGE_EVENT,
  ERROR_CODES,
  ONTOLOGY_SKILL_PROVIDER_NAME,
  ONTOLOGY_SKILL_PROVIDER_RANK,
  ONTOLOGY_SKILL_SOURCE,
  REP03_ID,
  SKILL_DISABLED,
  type ImportSkillView,
  type RemoveSkillView,
  type DeleteSkillView,
  type SkillBindingView,
  type SkillCatalogExportView,
  type SkillCatalogQueryView,
  type SkillDetailView,
  type SkillDomainEvent,
  type SkillDomainEventSink,
  type SkillSourceView,
  type ToggleSkillView,
} from '@ontology-harness/contracts';
import {
  createSkillClientGateway,
  type ActorContext,
  type SkillApi,
  type SkillStore,
} from '@ontology-harness/skill-management';
import {
  createSkillQueryController,
  createSkillUiController,
  failureOf,
  renderWorkspaceHtml,
  type ScreenRenderState,
  type SkillUiController,
  type UiActionResult,
} from '@ontology-harness/ui-skill';
import {
  DemoSkillBindingPort,
  DemoSkillBindingQueryPort,
  mountSkillHost,
  stubFilesystemProvider,
} from './demo-host.js';

export interface SkillDemoStep {
  name: string;
  screenId: string;
  actionId: string;
  ok: boolean;
  passed: boolean;
  message: string;
  code?: string;
}

export interface SkillDemoReport {
  steps: SkillDemoStep[];
  passedCount: number;
  failedCount: number;
  exitCode: number;
  coveredActionIds: string[];
  htmlPath: string;
  /** D4 端口注入组合（B-06 计数与 R-02 阻断）的三屏离线 HTML */
  bindingHtmlPath: string;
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

const S11 = 'frmSkillSourceList';
const S12 = 'frmSkillList';
const S13 = 'frmSkillQuery';

const SOURCE_NAME = '项目技能目录';
const SOURCE_PATH = '.dsh/skills';
const SKILL_KEY = 'report-helper';
const SKILL_NAME = '报表助手';
const SKILL_DESCRIPTION = '按用户口径生成周报的技能';
const WHEN_TO_USE = '用户要求生成周报时使用';
const SKILL_BODY = '按用户口径汇总本周数据并输出周报。';
/** 导入正文自带 frontmatter：核对 whenToUse 透传与 name/description 一致性校验 */
const INSTRUCTION = [
  '---',
  `name: ${SKILL_KEY}`,
  `description: ${SKILL_DESCRIPTION}`,
  `whenToUse: ${WHEN_TO_USE}`,
  '---',
  '',
  `# ${SKILL_NAME}`,
  '',
  SKILL_BODY,
].join('\n');

const EXPORT_BASE_NAME = `${REP03_ID}-技能目录与绑定情况`;
const R02_BLOCK_MESSAGE = '请先解除应用能力绑定或重新发布应用后再下架技能';

interface ImportSeed {
  readonly sourceCode: string;
  readonly skillKey: string;
  readonly displayName: string;
  readonly skillDescription: string;
  readonly versionNo: string;
  readonly instructionContent: string;
}

/** 网关层门禁拒绝转成界面结果口径，便于与 UI 行动点同台账比对 */
function gatewayFailure(actionId: string, call: () => unknown): UiActionResult {
  try {
    call();
    return { actionId, ok: true, message: '预期被权限门禁拒绝，但调用成功' };
  } catch (error) {
    return failureOf(actionId, error);
  }
}

function seedOf(sourceCode: string, skillKey: string, displayName: string): ImportSeed {
  return {
    sourceCode,
    skillKey,
    displayName,
    skillDescription: `${displayName}的技能描述`,
    versionNo: '1.0.0',
    instructionContent: `# ${displayName}\n\n${displayName}的指令正文。`,
  };
}

function reportSeed(sourceCode: string): ImportSeed {
  return {
    sourceCode,
    skillKey: SKILL_KEY,
    displayName: SKILL_NAME,
    skillDescription: SKILL_DESCRIPTION,
    versionNo: '1.0.0',
    instructionContent: INSTRUCTION,
  };
}

function setImportValues(ui: SkillUiController, seed: ImportSeed): void {
  ui.skillList.setImportValue('sourceCode', seed.sourceCode);
  ui.skillList.setImportValue('skillKey', seed.skillKey);
  ui.skillList.setImportValue('displayName', seed.displayName);
  ui.skillList.setImportValue('skillDescription', seed.skillDescription);
  ui.skillList.setImportValue('versionNo', seed.versionNo);
  ui.skillList.setImportValue('instructionContent', seed.instructionContent);
}

function demoBinding(
  skillCode: string,
  appCode: string,
  appName: string,
  overrides: Partial<SkillBindingView> = {},
): SkillBindingView {
  return {
    bindingType: '技能',
    bindingTargetKey: skillCode,
    bindingStatus: '有效',
    appCode,
    appName,
    appStatus: '已发布',
    refHealthStatus: '正常',
    ...overrides,
  };
}

function currentContent(store: SkillStore, skillCode: string): string {
  return (
    store.versions.list().find((version) => version.skillCode === skillCode && version.isCurrentVersion)
      ?.instructionContent ?? ''
  );
}

/** 视图接口没有索引签名，渲染器按字段名取值，故转成开放记录 */
function rowRecords(rows: readonly object[]): Record<string, unknown>[] {
  return rows.map((row) => Object.fromEntries(Object.entries(row)));
}

/** 三屏渲染状态一律取自 Client 控制器当前态，避免离线 HTML 与真实 Host 状态脱节 */
function workspaceStates(
  ui: SkillUiController,
  permissions: readonly string[],
  messages: Readonly<Record<string, string>>,
): Record<string, ScreenRenderState> {
  const source = ui.skillSourceList.state();
  const list = ui.skillList.state();
  const query = ui.skillQuery.state();
  return {
    [S11]: {
      permissions,
      rows: rowRecords(source.rows),
      total: source.total,
      page: source.page,
      pageSize: source.pageSize,
      totalPages: source.totalPages,
      selectedKey: source.selectedSourceCode,
      dialogOpen: source.dialog !== undefined,
      values: source.dialog?.values ?? {},
      message: messages[S11],
    },
    [S12]: {
      permissions,
      rows: rowRecords(list.rows),
      total: list.total,
      page: list.page,
      pageSize: list.pageSize,
      totalPages: list.totalPages,
      selectedKey: list.selectedSkillCode,
      dialogOpen: list.importDialog !== undefined || list.policyDialog !== undefined,
      values: {
        ...(list.importDialog?.values ?? {}),
        ...(list.policyDialog?.values ?? {}),
        skillConfirmMessage: list.skillConfirmMessage ?? '',
      },
      message: messages[S12],
    },
    [S13]: {
      permissions,
      rows: rowRecords(query.rows),
      total: query.total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: query.totalPages,
      summary: { ...query.summary },
      values: { ...query.conditions, format: query.exportFormat },
      message: messages[S13],
    },
  };
}

/** 行动点执行器：Client 控制器出口即记录，成功/失败都进同一份步骤台账 */
function makeAct(ui: SkillUiController, record: StepRecorder): Act {
  return (name, screenId, actionId, form = {}, expect = { ok: true }) => {
    const result = ui.invoke(screenId, actionId, form);
    record(name, screenId, result, expect);
    return result;
  };
}

/** Client 三件套装配：网关 → 控制器 → 台账执行器（两套组合各自独立 store） */
function composeClient(api: SkillApi, actor: ActorContext, record: StepRecorder) {
  const gateway = createSkillClientGateway(api, actor);
  const ui = createSkillUiController(gateway);
  return { gateway, ui, act: makeAct(ui, record) };
}

/** 经行动点导入技能：打开对话框 → 填值 → 确认导入，两步都进台账 */
function makeImportVia(ui: SkillUiController, act: Act) {
  return (name: string, seed: ImportSeed): ImportSkillView => {
    act(`${name} · 打开导入对话框`, S12, 'actSkillImport');
    setImportValues(ui, seed);
    return act(name, S12, 'actSkillImportConfirm').data as ImportSkillView;
  };
}

/**
 * 下架/删除行动点执行器（S-06 同一先例）：V9 FUNC-16 操作步骤3 / FUNC-30 操作步骤2 要求确认。
 * 首次触发只登记确认态、不进 Host，二次触发才提交；确认步以界面元素入台账，
 * 故行动点覆盖集仍只统计真实提交。
 */
function makeConfirmAct(ui: SkillUiController, act: Act, local: LocalRecorder) {
  return (name: string, actionId: string, expect: Expectation = { ok: true }): UiActionResult => {
    // 重选当前行撤销残留确认态（上一轮提交被守卫拒绝时会保留），保证每次提交都经过一次显式确认
    ui.skillList.select(ui.skillList.state().selectedSkillCode);
    const pending = ui.invoke(S12, actionId);
    const message = ui.skillList.state().skillConfirmMessage;
    local(
      `${name} · 未确认不提交`,
      S12,
      'txtaSkillConfirm',
      pending.ok && pending.data === undefined && message !== undefined,
      message ?? pending.message,
    );
    return act(name, S12, actionId, {}, expect);
  };
}

/**
 * 技能管理域端到端演示：Client 控制器经 in-process 网关驱动**真实 Host 服务**，
 * 逐个执行 MU S11~S13 的 13 个行动点，输出离线 HTML、逐步日志、JSON 报告与导出文件。
 *
 * 两套插件配置各跑一条链路（组合根隔离，各自独立 store）：
 * - 默认端口组合：来源登记/维护/启停、导入与版本切换、调用策略、启停、下架二次确认、
 *   删除已下架技能、REP-03 查询导出；B-06 走默认端口（只发事件、零计数），R-02 恒通过。
 * - D4 端口注入组合：注入演示用绑定只读端口与 B-06 写侧端口，核对 REP-03 绑定统计、
 *   B-06 计数回传与 R-02 两条阻断分支，并核对 provider rank 合并 precedence 与作用域销毁。
 *
 * 宿主侧以本地 DSH 契约替身装载（ctx.provide/tools/skills/logger/emit/effect），
 * 真实 DSH 运行时与浏览器渲染未验证，本演示只覆盖同进程接线。
 */
export async function runSkillDemo(outDir: string): Promise<SkillDemoReport> {
  mkdirSync(outDir, { recursive: true });

  const steps: SkillDemoStep[] = [];
  const lines: string[] = [];
  const covered = new Set<string>();

  const log = (line: string): void => {
    lines.push(line);
    console.log(line);
  };

  const push = (step: SkillDemoStep): void => {
    steps.push(step);
    log(`${step.passed ? 'PASS' : 'FAIL'} ${step.name} :: ${step.message}`);
  };

  /** 每套组合各留一份屏幕提示快照；步骤台账与行动点覆盖集两套共用 */
  const createLedger = () => {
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

  // ---- 组合 A：默认端口（D4 未落地：B-06 只发事件、R-02 恒通过、REP-03 绑定统计恒 0）----
  const ledgerA = createLedger();
  const { record, local } = ledgerA;
  const hostA = mountSkillHost();
  const actor: ActorContext = { actorId: 'skill-demo', roles: ['ROLE-03', 'ROLE-AUTO-03'] };
  const { gateway, ui, act } = composeClient(hostA.api, actor, record);
  const confirm = makeConfirmAct(ui, act, local);
  const importVia = makeImportVia(ui, act);

  local('A 装载注册 9 个 skill_* 工具', 'all', 'tools', hostA.tools.length === 9 && hostA.tools.every((tool) => tool.name.startsWith('skill_')), `tools=${hostA.tools.map((tool) => tool.name).join(',')}`);
  local('A 装载注册唯一自定义 provider', 'all', 'skills', hostA.registry.providerNames().join(',') === ONTOLOGY_SKILL_PROVIDER_NAME && hostA.logs.some((line) => line.includes(`registered skill provider: ${ONTOLOGY_SKILL_PROVIDER_NAME}`)), `providers=${hostA.registry.providerNames().join(',')}`);
  local('A 空库技能目录无候选', 'all', 'skills', (await hostA.registry.list()).length === 0, `candidates=${(await hostA.registry.list()).length}`);

  // ---- S11 技能来源（4 个行动点）----
  act('S11 打开新增来源对话框', S11, 'actSourceAdd');
  local('S11 新增来源默认启用', S11, 'cboSourceStatus', ui.skillSourceList.state().dialog?.values.sourceStatus === '启用', `sourceStatus=${ui.skillSourceList.state().dialog?.values.sourceStatus ?? 'null'}`);
  ui.skillSourceList.setDialogValue('sourceName', SOURCE_NAME);
  ui.skillSourceList.setDialogValue('sourceType', '项目目录');
  ui.skillSourceList.setDialogValue('sourcePath', SOURCE_PATH);
  ui.skillSourceList.setDialogValue('remark', '技能管理域端到端演示');
  const source = act('S11 保存新建技能来源', S11, 'actSourceSave').data as SkillSourceView;
  const sourceCode = source.sourceCode;
  local('S11 新建来源自动选中且技能数为 0', S11, 'grdList', sourceCode.startsWith('SKILLSRC_') && source.skillCount === 0 && ui.skillSourceList.state().selectedSourceCode === sourceCode, `sourceCode=${sourceCode} skillCount=${source.skillCount}`);

  act('S11 打开编辑来源对话框', S11, 'actSourceEdit');
  local('S11 编辑回填来源路径', S11, 'txtSourcePath', ui.skillSourceList.state().dialog?.values.sourcePath === SOURCE_PATH, `sourcePath=${ui.skillSourceList.state().dialog?.values.sourcePath ?? 'null'}`);
  ui.skillSourceList.setDialogValue('sourcePath', `${SOURCE_PATH}/project`);
  const editedSource = act('S11 保存编辑技能来源', S11, 'actSourceSave').data as SkillSourceView;
  local('S11 维护入口不改来源状态', S11, 'cboSourceStatus', editedSource.sourceStatus === '启用' && editedSource.sourcePath === `${SOURCE_PATH}/project`, `sourceStatus=${editedSource.sourceStatus} sourcePath=${editedSource.sourcePath}`);

  act('S11 再次打开新增对话框（校验用例）', S11, 'actSourceAdd');
  ui.skillSourceList.setDialogValue('sourceType', '项目目录');
  ui.skillSourceList.setDialogValue('sourcePath', SOURCE_PATH);
  act('S11 来源名称必填拒绝', S11, 'actSourceSave', {}, { ok: false, code: ERROR_CODES.REQUIRED_FIELD_MISSING, message: '来源名称不能为空' });
  ui.skillSourceList.setDialogValue('sourceName', SOURCE_NAME);
  act('S11 来源名称重复拒绝', S11, 'actSourceSave', {}, { ok: false, code: ERROR_CODES.DUPLICATE_CODE, message: '技能来源名称已存在' });
  ui.skillSourceList.setDialogValue('sourceName', '用户技能目录');
  ui.skillSourceList.setDialogValue('sourceType', '用户目录');
  ui.skillSourceList.setDialogValue('sourcePath', '~/.dsh/skills');
  const secondSource = act('S11 登记第二个来源（跨来源校验用）', S11, 'actSourceSave').data as SkillSourceView;

  ui.skillSourceList.select(sourceCode);
  const disabledSource = act('S11 停用技能来源', S11, 'actSourceToggle').data as SkillSourceView;
  local('S11 停用来源置停用态', S11, 'grdList', disabledSource.sourceStatus === '停用', `sourceStatus=${disabledSource.sourceStatus}`);

  // ---- S12 导入技能（7 个行动点）----
  act('S12 打开导入对话框（来源已停用）', S12, 'actSkillImport');
  setImportValues(ui, reportSeed(sourceCode));
  act('S12 来源停用拒绝导入', S12, 'actSkillImportConfirm', {}, { ok: false, code: ERROR_CODES.PRECONDITION_FAILED, message: '技能来源未启用，不允许导入技能' });
  ui.skillSourceList.select(sourceCode);
  act('S11 重新启用技能来源', S11, 'actSourceToggle');

  act('S12 打开导入技能对话框', S12, 'actSkillImport');
  local('S12 导入弹窗初始为空态', S12, 'btnImport', Object.keys(ui.skillList.state().importDialog?.values ?? {}).length === 0, `values=${JSON.stringify(ui.skillList.state().importDialog?.values ?? {})}`);
  act('S12 未选技能来源拒绝导入', S12, 'actSkillImportConfirm', {}, { ok: false, code: ERROR_CODES.REQUIRED_FIELD_MISSING, message: '请选择技能来源' });
  setImportValues(ui, { ...reportSeed(sourceCode), skillKey: 'x' });
  act('S12 REF-10 技能标识长度下限拒绝', S12, 'actSkillImportConfirm', {}, { ok: false, code: ERROR_CODES.REF_10, message: '技能标识长度必须为 2～64 个字符' });
  setImportValues(ui, { ...reportSeed(sourceCode), skillKey: 'Report_Helper' });
  act('S12 DSH kebab-case 命名拒绝', S12, 'actSkillImportConfirm', {}, { ok: false, code: ERROR_CODES.SKILL_NAME_INVALID, message: '技能标识必须是小写字母、数字与连字符组成的 kebab-case 名称' });
  setImportValues(ui, { ...reportSeed(sourceCode), skillDescription: '长'.repeat(501) });
  act('S12 技能描述超目录上限拒绝', S12, 'actSkillImportConfirm', {}, { ok: false, code: ERROR_CODES.SKILL_DESCRIPTION_TOO_LONG, message: '技能描述长度不得超过 500 个字符' });
  setImportValues(ui, { ...reportSeed(sourceCode), instructionContent: INSTRUCTION.replace(`name: ${SKILL_KEY}`, 'name: other-skill') });
  act('S12 frontmatter name 与技能标识不一致拒绝', S12, 'actSkillImportConfirm', {}, { ok: false, code: ERROR_CODES.INVALID_SKILL_FORMAT, message: '技能文件 frontmatter 的 name 与技能标识不一致' });
  setImportValues(ui, reportSeed(sourceCode));
  const imported = act('S12 确认导入新建技能', S12, 'actSkillImportConfirm').data as ImportSkillView;
  const skillCode = imported.skill.skillCode;
  local('S12 新建技能置已登记并自动选中', S12, 'grdList', imported.mode === '新建技能' && imported.skill.skillStatus === '已登记' && imported.skill.instructionPath === `${SKILL_KEY}/SKILL.md` && ui.skillList.state().selectedSkillCode === skillCode, `mode=${imported.mode} skillStatus=${imported.skill.skillStatus} path=${imported.skill.instructionPath ?? 'null'}`);
  local('S12 入库正文规范化为合法 DSH 技能文件', S12, 'txtaInstruction', imported.version.instructionContent.startsWith(`---\nname: "${SKILL_KEY}"`) && imported.version.instructionContent.includes(SKILL_BODY), `content=${imported.version.instructionContent.slice(0, 40)}`);

  act('S12 打开导入对话框（追加版本）', S12, 'actSkillImport');
  setImportValues(ui, { ...reportSeed(sourceCode), versionNo: '1.1.0' });
  const appended = act('S12 确认导入追加版本', S12, 'actSkillImportConfirm').data as ImportSkillView;
  local('INV-12 有且仅有一个当前版本', S12, 'grdList', appended.mode === '追加版本' && appended.skill.currentVersionNo === '1.1.0' && appended.skill.versionCount === 2 && hostA.store.versions.list().filter((version) => version.skillCode === skillCode && version.isCurrentVersion).length === 1, `mode=${appended.mode} currentVersionNo=${appended.skill.currentVersionNo} versionCount=${appended.skill.versionCount}`);
  act('S12 打开导入对话框（版本号重复）', S12, 'actSkillImport');
  setImportValues(ui, { ...reportSeed(sourceCode), versionNo: '1.1.0' });
  act('S12 INV-11 版本号重复拒绝', S12, 'actSkillImportConfirm', {}, { ok: false, code: ERROR_CODES.INV_11, message: '同一技能下版本号不可重复' });
  act('S12 打开导入对话框（跨来源追加）', S12, 'actSkillImport');
  setImportValues(ui, { ...reportSeed(secondSource.sourceCode), versionNo: '2.0.0' });
  act('S12 跨来源追加版本拒绝', S12, 'actSkillImportConfirm', {}, { ok: false, code: ERROR_CODES.PRECONDITION_FAILED, message: '技能标识已登记在其他来源下，不允许在该来源追加版本' });

  const weekly = importVia('S12 导入周报摘要技能', seedOf(sourceCode, 'weekly-digest', '周报摘要'));
  const monthly = importVia('S12 导入月报技能', seedOf(sourceCode, 'monthly-report', '月报技能'));

  // ---- S12 调用策略（FUNC-14）----
  ui.skillList.select(skillCode);
  const detail = act('S12 打开调用策略对话框', S12, 'actSkillPolicy').data as SkillDetailView;
  local('S12 策略弹窗回填当前策略与版本数', S12, 'cboInvocationPolicy', ui.skillList.state().policyDialog?.values.invocationPolicy === '模型与用户均可调用' && detail.versions.length === 2, `policy=${ui.skillList.state().policyDialog?.values.invocationPolicy ?? 'null'} versions=${detail.versions.length}`);
  ui.skillList.setPolicyValue('invocationPolicy', '仅模型调用');
  act('S12 保存调用策略', S12, 'actSkillPolicySave');
  local('S12 策略同步规范化技能文件调用开关', S12, 'txtaInstruction', currentContent(hostA.store, skillCode).includes('user-invocable: false'), `content=${currentContent(hostA.store, skillCode).slice(0, 80)}`);
  act('S12 打开调用策略对话框（非法取值）', S12, 'actSkillPolicy');
  ui.skillList.setPolicyValue('invocationPolicy', '随便调用');
  act('S12 非法调用策略拒绝', S12, 'actSkillPolicySave', {}, { ok: false, code: ERROR_CODES.REQUIRED_FIELD_MISSING, message: '调用策略取值不在模型枚举范围内' });
  ui.skillList.closeDialog();

  // ---- S12 启用/停用（FUNC-15 → B-06）与 ctx.skills 供料 ----
  const enabled = act('S12 启用技能', S12, 'actSkillToggle').data as ToggleSkillView;
  local('S12 启用回填启用时间且无联动', S12, 'grdList', enabled.skillStatus === '已启用' && enabled.enabledAt !== undefined && enabled.invalidatedBindingCount === 0, `skillStatus=${enabled.skillStatus} invalidated=${enabled.invalidatedBindingCount}`);
  const invalidateAfterEnable = hostA.registry.invalidateCount;
  local('B 每次写变更都失效宿主目录缓存', 'all', 'skills', invalidateAfterEnable > 0 && hostA.registry.changeEvents.every((event) => event === DSH_SKILLS_CHANGE_EVENT), `invalidate=${invalidateAfterEnable} events=${hostA.registry.changeEvents.length}`);
  const catalog = await hostA.registry.list();
  local('B provider 只贡献已启用技能', 'all', 'skills', catalog.map((item) => item.name).join(',') === SKILL_KEY, `names=${catalog.map((item) => item.name).join(',')}`);
  const candidate = (await hostA.registry.candidates())[0];
  local('B 候选 rank 350 与 source/provider 自洽', 'all', 'skills', candidate?.rank === ONTOLOGY_SKILL_PROVIDER_RANK && candidate?.provider === ONTOLOGY_SKILL_PROVIDER_NAME && candidate?.source === ONTOLOGY_SKILL_SOURCE, `rank=${candidate?.rank ?? 'null'} provider=${candidate?.provider ?? 'null'} source=${candidate?.source ?? 'null'}`);
  local('B 仅模型调用映射为双布尔', 'all', 'skills', candidate?.invocation.modelInvocable === true && candidate?.invocation.userInvocable === false, `invocation=${JSON.stringify(candidate?.invocation ?? {})}`);
  local('B 平台库内正文用 opaque 资源基址', 'all', 'skills', candidate?.resourceBase?.kind === 'opaque' && candidate?.path === undefined, `resourceBase=${JSON.stringify(candidate?.resourceBase ?? {})}`);
  const definition = await hostA.registry.get(SKILL_KEY);
  local('B get 返回当前版本正文与 whenToUse', 'all', 'skills', definition?.content === currentContent(hostA.store, skillCode) && definition?.whenToUse === WHEN_TO_USE, `whenToUse=${definition?.whenToUse ?? 'null'}`);

  const disabled = act('S12 停用技能（LJ-08 → B-06）', S12, 'actSkillToggle').data as ToggleSkillView;
  local('LJ-08 默认端口只发事件且零计数（D4 未落地）', S12, 'grdList', disabled.invalidatedBindingCount === 0 && disabled.markedAppCodes.length === 0 && hostA.events.some((event) => event.eventName === SKILL_DISABLED && event.skillCode === skillCode), `invalidated=${disabled.invalidatedBindingCount} events=${hostA.events.map((event) => event.eventName).join(',')}`);
  local('B 停用后目录不再贡献该技能', 'all', 'skills', (await hostA.registry.list()).length === 0 && hostA.registry.invalidateCount > invalidateAfterEnable, `invalidate=${hostA.registry.invalidateCount}`);

  // ---- S12 下架与删除（FUNC-16 / FUNC-30，二次确认）----
  act('S12 重新启用技能', S12, 'actSkillToggle');
  const removed = confirm('S12 下架技能（二次确认）', 'actSkillRemove').data as RemoveSkillView;
  local('S12 下架后置已下架并退出目录', S12, 'grdList', removed.skillStatus === '已下架' && (await hostA.registry.list()).length === 0, `skillStatus=${removed.skillStatus}`);
  confirm('S12 已下架技能不可重复下架', 'actSkillRemove', { ok: false, code: ERROR_CODES.PRECONDITION_FAILED, message: '已下架的技能不允许重复下架' });
  act('S12 已下架技能不可再启用', S12, 'actSkillToggle', {}, { ok: false, code: ERROR_CODES.PRECONDITION_FAILED, message: '仅已登记或已停用的技能可以启用' });

  ui.skillList.select(weekly.skill.skillCode);
  confirm('S12 未下架技能不可删除', 'actSkillDelete', { ok: false, code: ERROR_CODES.PRECONDITION_FAILED, message: '仅已下架的技能可以删除' });
  ui.skillList.select(skillCode);
  const deleted = confirm('S12 删除已下架技能（二次确认）', 'actSkillDelete').data as DeleteSkillView;
  local('FUNC-30 逻辑删除技能与全部版本', S12, 'grdList', deleted.deletedVersionCount === 2 && hostA.store.skills.list().every((skill) => skill.skillCode !== skillCode) && hostA.store.versions.list().every((version) => version.skillCode !== skillCode), `deletedVersionCount=${deleted.deletedVersionCount}`);

  ui.skillList.select(weekly.skill.skillCode);
  ui.invoke(S12, 'actSkillRemove');
  local('S12 下架首次触发不进 Host', S12, 'txtaSkillConfirm', ui.skillList.state().confirmActionId === 'actSkillRemove' && hostA.store.skills.list().find((skill) => skill.skillCode === weekly.skill.skillCode)?.skillStatus === '已登记', `confirmActionId=${ui.skillList.state().confirmActionId ?? 'null'}`);
  ui.skillList.select(monthly.skill.skillCode);
  local('S12 切换选中行撤销待确认态', S12, 'txtaSkillConfirm', ui.skillList.state().confirmActionId === undefined && ui.skillList.state().skillConfirmMessage === undefined, `confirmActionId=${ui.skillList.state().confirmActionId ?? 'null'}`);

  ui.skillList.select(weekly.skill.skillCode);
  act('S12 启用周报摘要技能', S12, 'actSkillToggle');
  ui.skillSourceList.select(sourceCode);
  act('S11 有技能后停用来源', S11, 'actSourceToggle');
  local('S11 来源停用不级联变更已登记技能', S11, 'grdList', hostA.store.skills.list().find((skill) => skill.skillCode === monthly.skill.skillCode)?.skillStatus === '已登记', `skillStatus=${hostA.store.skills.list().find((skill) => skill.skillCode === monthly.skill.skillCode)?.skillStatus ?? 'null'}`);
  local('B 来源停用后目录不贡献该来源技能', 'all', 'skills', (await hostA.registry.list()).length === 0, `candidates=${(await hostA.registry.list()).length}`);
  act('S11 恢复启用技能来源', S11, 'actSourceToggle');
  local('B 来源恢复后目录重新贡献技能', 'all', 'skills', (await hostA.registry.list()).map((item) => item.name).join(',') === 'weekly-digest', `names=${(await hostA.registry.list()).map((item) => item.name).join(',')}`);

  // ---- S13 查询与导出（Q-03 / REP-03，2 个行动点）----
  local('S13 初始态不自动查询', S13, 'grdResult', ui.skillQuery.state().total === 0 && ui.skillQuery.state().rows.length === 0, `total=${ui.skillQuery.state().total}`);
  const queryA = act('S13 查询技能目录与绑定情况', S13, 'actSkillQuery').data as SkillCatalogQueryView;
  local('REP-03 报表编号、11 列与三项汇总', S13, 'grdResult', queryA.reportRef === REP03_ID && queryA.columns.length === 11 && queryA.summary.totalSkills === 2 && queryA.summary.enabledSkills === 1 && queryA.summary.boundSkills === 0, `reportRef=${queryA.reportRef} columns=${queryA.columns.length} summary=${JSON.stringify(queryA.summary)}`);
  local('REP-03 默认端口下绑定统计恒为 0', S13, 'grdResult', queryA.rows.every((row) => row.validAppCount === 0 && row.invalidAppCount === 0 && row.boundAppNames.length === 0), `rows=${queryA.rows.length}`);
  ui.skillQuery.setCondition('skillStatus', ['已启用']);
  const enabledOnly = act('S13 按技能状态筛选', S13, 'actSkillQuery').data as SkillCatalogQueryView;
  local('S13 汇总按过滤后全量重算', S13, 'cboSkillStatus', enabledOnly.total === 1 && enabledOnly.summary.totalSkills === 1 && enabledOnly.rows[0]?.skillKey === 'weekly-digest', `total=${enabledOnly.total} summary=${JSON.stringify(enabledOnly.summary)}`);
  ui.skillQuery.setCondition('skillStatus', undefined);
  ui.skillQuery.setCondition('keyword', '  MONTHLY  ');
  const keywordHit = act('S13 关键词覆盖技能标识', S13, 'actSkillQuery').data as SkillCatalogQueryView;
  local('§5.2.3 关键词覆盖技能标识与显示名称', S13, 'txtKeyword', keywordHit.total === 1 && keywordHit.rows[0]?.skillKey === 'monthly-report', `total=${keywordHit.total}`);
  ui.skillQuery.setCondition('keyword', undefined);
  act('S13 回到全量查询（导出取数）', S13, 'actSkillQuery');
  const xlsx = act('S13 导出 REP-03 XLSX', S13, 'actSkillQueryExport').data as SkillCatalogExportView;
  ui.skillQuery.setExportFormat('CSV');
  const csv = act('S13 导出 REP-03 CSV', S13, 'actSkillQueryExport').data as SkillCatalogExportView;
  act('S13 非法导出格式拒绝', S13, 'actSkillQueryExport', { format: 'PDF' }, { ok: false, code: ERROR_CODES.REQUIRED_FIELD_MISSING, message: '导出格式仅支持 XLSX 与 CSV' });
  local('REP-03 导出行数为过滤后全量且文件名取报表口径', S13, 'cboExportFormat', xlsx.rowCount === 2 && csv.rowCount === 2 && xlsx.fileName === `${EXPORT_BASE_NAME}.xlsx` && csv.fileName === `${EXPORT_BASE_NAME}.csv`, `xlsx=${xlsx.rowCount}/${xlsx.fileName} csv=${csv.rowCount}/${csv.fileName}`);
  const csvHeader = Buffer.from(csv.content).toString('utf8').split('\n')[0] ?? '';
  local('REP-03 导出表头含第 11 列绑定应用', S13, 'cboExportFormat', csvHeader.includes('绑定应用') && csvHeader.includes('所属技能来源'), `header=${csvHeader.slice(0, 60)}`);

  /** 权限拒绝步不进渲染快照，避免覆盖演示链路的屏幕提示 */
  const messagesA = { ...ledgerA.lastMessage };
  // S11/S12 装载即取数，缺 FUNC-12/FUNC-13 权限的主体装不起这两屏，故写操作门禁在网关层核对
  const deniedGateway = createSkillClientGateway(hostA.api, { actorId: 'skill-demo-denied', roles: [] });
  record(
    '权限拒绝：无角色导入技能',
    S12,
    gatewayFailure('actSkillImport', () => deniedGateway.importSkill(seedOf(sourceCode, 'denied-skill', '无角色技能'))),
    { ok: false, code: ERROR_CODES.PERMISSION_DENIED, message: '缺少执行「导入/安装技能」所需的权限' },
  );
  const readerGateway = createSkillClientGateway(hostA.api, { actorId: 'skill-demo-reader', roles: ['ROLE-04'] });
  const readerQuery = createSkillQueryController(readerGateway);
  record('ROLE-04 只读角色可查询技能目录', S13, readerQuery.invoke('actSkillQuery'), { ok: true });
  record(
    '权限拒绝：只读角色不可停用技能',
    S12,
    gatewayFailure('actSkillToggle', () =>
      readerGateway.toggleSkill({ skillCode: weekly.skill.skillCode, action: '停用' }),
    ),
    { ok: false, code: ERROR_CODES.PERMISSION_DENIED, message: '缺少执行「启用/停用技能」所需的权限' },
  );

  // ---- 组合 B：注入 D4 演示端口（B-06 计数回传 + R-02 阻断 + REP-03 绑定统计）----
  const ledgerB = createLedger();
  const { record: recordB, local: localB } = ledgerB;
  const bindingQuery = new DemoSkillBindingQueryPort();
  const bindingEvents: SkillDomainEvent[] = [];
  const bindingSink: SkillDomainEventSink = { publish: (event) => void bindingEvents.push(event) };
  const hostB = mountSkillHost({
    config: {
      events: bindingSink,
      bindingPort: new DemoSkillBindingPort(bindingQuery, bindingSink),
      skillBindingQueryPort: bindingQuery,
    },
  });
  const actorB: ActorContext = { actorId: 'skill-demo-binding', roles: ['ROLE-03', 'ROLE-AUTO-03'] };
  const { gateway: gatewayB, ui: uiB, act: actB } = composeClient(hostB.api, actorB, recordB);
  const confirmB = makeConfirmAct(uiB, actB, localB);
  const importViaB = makeImportVia(uiB, actB);

  actB('B/S11 打开新增来源对话框', S11, 'actSourceAdd');
  uiB.skillSourceList.setDialogValue('sourceName', SOURCE_NAME);
  uiB.skillSourceList.setDialogValue('sourceType', '项目目录');
  uiB.skillSourceList.setDialogValue('sourcePath', SOURCE_PATH);
  const sourceB = actB('B/S11 保存技能来源', S11, 'actSourceSave').data as SkillSourceView;
  const reportB = importViaB('B/S12 导入报表助手', reportSeed(sourceB.sourceCode));
  const weeklyB = importViaB('B/S12 导入周报摘要', seedOf(sourceB.sourceCode, 'weekly-digest', '周报摘要'));
  uiB.skillList.select(reportB.skill.skillCode);
  actB('B/S12 启用报表助手', S12, 'actSkillToggle');
  uiB.skillList.select(weeklyB.skill.skillCode);
  actB('B/S12 启用周报摘要', S12, 'actSkillToggle');
  bindingQuery.set([
    demoBinding(reportB.skill.skillCode, 'APP-1', '周报应用'),
    demoBinding(reportB.skill.skillCode, 'APP-2', '月报应用'),
    demoBinding(reportB.skill.skillCode, 'APP-3', '归档应用', { bindingStatus: '失效' }),
    demoBinding(weeklyB.skill.skillCode, 'APP-1', '周报应用'),
  ]);

  const queryB = actB('B/S13 查询绑定统计', S13, 'actSkillQuery').data as SkillCatalogQueryView;
  const reportRow = queryB.rows.find((row) => row.skillCode === reportB.skill.skillCode);
  localB('REP-03 有效/失效应用数按 appCode 去重', S13, 'grdResult', reportRow?.validAppCount === 2 && reportRow?.invalidAppCount === 1 && reportRow?.boundAppNames.join(',') === '月报应用,周报应用', `valid=${reportRow?.validAppCount ?? 'null'} invalid=${reportRow?.invalidAppCount ?? 'null'} apps=${reportRow?.boundAppNames.join(',') ?? 'null'}`);
  localB('REP-03 排序按有效绑定应用数降序', S13, 'grdResult', queryB.rows.map((row) => row.skillKey).join(',') === 'report-helper,weekly-digest', `order=${queryB.rows.map((row) => row.skillKey).join(',')}`);
  localB('REP-03 汇总被有效绑定技能数', S13, 'grdResult', queryB.summary.boundSkills === 2 && queryB.summary.enabledSkills === 2 && queryB.summary.totalSkills === 2, `summary=${JSON.stringify(queryB.summary)}`);
  uiB.skillQuery.setCondition('hasValidBinding', '否');
  const unbound = actB('B/S13 筛选未被有效绑定', S13, 'actSkillQuery').data as SkillCatalogQueryView;
  localB('§5.2.3 C05 是/否在界面层转布尔', S13, 'cboHasValidBinding', unbound.total === 0 && uiB.skillQuery.state().conditions.hasValidBinding === false, `total=${unbound.total}`);
  uiB.skillQuery.setCondition('hasValidBinding', undefined);
  uiB.skillQuery.setCondition('boundAppCode', 'APP-2');
  const byApp = actB('B/S13 按绑定应用筛选', S13, 'actSkillQuery').data as SkillCatalogQueryView;
  localB('§5.2.3 C06 绑定应用编码筛选', S13, 'pslBoundApp', byApp.total === 1 && byApp.rows[0]?.skillKey === SKILL_KEY, `total=${byApp.total}`);
  uiB.skillQuery.setCondition('boundAppCode', undefined);
  actB('B/S13 回到全量查询（渲染与导出取数）', S13, 'actSkillQuery');
  const csvB = actB('B/S13 导出带绑定统计的 CSV', S13, 'actSkillQueryExport', { format: 'CSV' }).data as SkillCatalogExportView;
  localB('REP-03 导出含绑定应用名称', S13, 'cboExportFormat', Buffer.from(csvB.content).toString('utf8').includes('月报应用,周报应用'), `rowCount=${csvB.rowCount}`);

  uiB.skillList.select(reportB.skill.skillCode);
  const disabledB = actB('B/S12 停用技能触发 B-06（端口注入）', S12, 'actSkillToggle').data as ToggleSkillView;
  localB('LJ-08 端口回传失效绑定数与需重新发布应用', S12, 'grdList', disabledB.invalidatedBindingCount === 2 && disabledB.markedAppCodes.join(',') === 'APP-1,APP-2', `invalidated=${disabledB.invalidatedBindingCount} apps=${disabledB.markedAppCodes.join(',')}`);
  localB('B-06 事件经组合根事件通道发出', S12, 'grdList', bindingEvents.some((event) => event.eventName === SKILL_DISABLED && event.behaviorRef === 'B-06' && event.linkageRef === 'LJ-08' && event.skillCode === reportB.skill.skillCode), `events=${bindingEvents.map((event) => event.eventName).join(',')}`);
  localB('B-06 演示桩不落库绑定（D4 属 Slice 6）', S12, 'grdList', bindingQuery.listSkillBindings(reportB.skill.skillCode).filter((binding) => binding.bindingStatus === '有效').length === 2, `valid=${bindingQuery.listSkillBindings(reportB.skill.skillCode).filter((binding) => binding.bindingStatus === '有效').length}`);

  confirmB('B/S12 R-02 有效绑定阻断下架', 'actSkillRemove', { ok: false, code: ERROR_CODES.R02, message: R02_BLOCK_MESSAGE });
  localB('R-02 拒绝后技能状态不变', S12, 'grdList', uiB.skillList.state().rows.find((row) => row.skillCode === reportB.skill.skillCode)?.skillStatus === '已停用', `skillStatus=${uiB.skillList.state().rows.find((row) => row.skillCode === reportB.skill.skillCode)?.skillStatus ?? 'null'}`);
  bindingQuery.set([
    demoBinding(reportB.skill.skillCode, 'APP-1', '周报应用', { bindingStatus: '失效', refHealthStatus: '需重新发布' }),
  ]);
  confirmB('B/S12 R-02 已发布应用需重新发布同样阻断', 'actSkillRemove', { ok: false, code: ERROR_CODES.R02, message: R02_BLOCK_MESSAGE });
  bindingQuery.set([demoBinding(reportB.skill.skillCode, 'APP-1', '周报应用', { bindingStatus: '失效' })]);
  const removedB = confirmB('B/S12 解绑后下架技能', 'actSkillRemove').data as RemoveSkillView;
  localB('R-02 通过后技能置已下架', S12, 'grdList', removedB.skillStatus === '已下架', `skillStatus=${removedB.skillStatus}`);
  const deletedB = confirmB('B/S12 删除已下架技能', 'actSkillDelete').data as DeleteSkillView;
  localB('FUNC-30 删除回传技能版本数', S12, 'grdList', deletedB.deletedVersionCount === 1 && hostB.store.skills.list().every((skill) => skill.skillCode !== reportB.skill.skillCode), `deletedVersionCount=${deletedB.deletedVersionCount}`);

  const disposeLower = hostB.registry.registerStubProvider(stubFilesystemProvider(300, [{ name: 'weekly-digest', description: '项目目录同名技能' }]));
  const lowerWinner = await hostB.registry.get('weekly-digest');
  localB('B rank 300 项目目录技能覆盖平台 350', 'all', 'skills', lowerWinner?.provider === 'filesystem-300' && lowerWinner?.content.includes('filesystem body') === true, `provider=${lowerWinner?.provider ?? 'null'}`);
  disposeLower();
  const disposeHigher = hostB.registry.registerStubProvider(stubFilesystemProvider(400, [{ name: 'weekly-digest', description: '用户目录同名技能' }]));
  const higherWinner = await hostB.registry.get('weekly-digest');
  localB('B 平台 350 覆盖 rank 400 用户目录技能', 'all', 'skills', higherWinner?.provider === ONTOLOGY_SKILL_PROVIDER_NAME, `provider=${higherWinner?.provider ?? 'null'}`);
  disposeHigher();

  hostB.dispose();
  localB('B 作用域销毁注销 provider 注册', 'all', 'skills', hostB.registry.providerNames().length === 0 && (await hostB.registry.list()).length === 0, `providers=${hostB.registry.providerNames().join(',') || '无'}`);
  const messagesB = { ...ledgerB.lastMessage };

  // ---- 行动点覆盖与渲染产物 ----
  const allActionIds = ui.screens.flatMap((screen) => screen.actions.map((action) => action.actionId));
  const missing = allActionIds.filter((actionId) => !covered.has(actionId));
  local('MU 13 个行动点全覆盖', 'all', 'actions', missing.length === 0 && allActionIds.length === 13, `covered=${covered.size}/${allActionIds.length} missing=${missing.join(',') || '无'}`);

  const declaredIds = ui.screens.flatMap((screen) => [
    ...screen.elements.map((element) => element.id),
    ...screen.actions.map((action) => action.actionId),
  ]);
  const html = renderWorkspaceHtml(ui.screens, workspaceStates(ui, gateway.actor.permissions, messagesA));
  local('渲染产物含全部屏幕元素与行动点', 'all', 'render', declaredIds.every((id) => html.includes(id)), `missing=${declaredIds.filter((id) => !html.includes(id)).join(',') || '无'}`);
  const bindingHtml = renderWorkspaceHtml(
    uiB.screens,
    workspaceStates(uiB, gatewayB.actor.permissions, messagesB),
    '本体驱动 Harness 管理台 · 技能管理域（D4 端口注入）',
  );
  local('端口注入组合渲染产物含绑定应用列值', 'all', 'render', declaredIds.every((id) => bindingHtml.includes(id)) && bindingHtml.includes('周报应用'), `missing=${declaredIds.filter((id) => !bindingHtml.includes(id)).join(',') || '无'}`);

  const htmlPath = join(outDir, 'skill-demo.html');
  const bindingHtmlPath = join(outDir, 'skill-demo-binding.html');
  const logPath = join(outDir, 'skill-demo.log');
  const reportPath = join(outDir, 'skill-demo-report.json');
  writeFileSync(htmlPath, html, 'utf8');
  writeFileSync(bindingHtmlPath, bindingHtml, 'utf8');
  const exportPaths = [xlsx, csv, csvB].map((view, index) => {
    const path = join(outDir, index === 2 ? `binding-${view.fileName}` : view.fileName);
    writeFileSync(path, view.content);
    return path;
  });

  const passedCount = steps.filter((step) => step.passed).length;
  const failedCount = steps.length - passedCount;
  const exitCode = failedCount === 0 ? 0 : 1;
  log(`技能管理端到端汇总：${passedCount}/${steps.length} 通过，行动点 ${covered.size}/${allActionIds.length}，exitCode=${exitCode}`);
  writeFileSync(logPath, `${lines.join('\n')}\n`, 'utf8');

  const report: SkillDemoReport = {
    steps,
    passedCount,
    failedCount,
    exitCode,
    coveredActionIds: [...covered],
    htmlPath,
    bindingHtmlPath,
    logPath,
    reportPath,
    exportPaths,
  };
  writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  return report;
}