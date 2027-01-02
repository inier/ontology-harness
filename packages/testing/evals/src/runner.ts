/**
 * SUPP-EVAL-03 能力问题评测运行器与报告渲染。
 *
 * 判定原则：
 * - 每条用例在全新进程内装配（真实 Host 服务 + 确定性本地 provider + 如实标注的替身），逐条执行；
 * - PASS 必须同时满足「全部断言通过」与「requiredEvidence 全部取到」；
 * - 未实现能力对应的用例（expectedStatus=FAIL_GAP）只要探针断言未全部通过就判 FAIL_GAP 并归属前置工单，
 *   绝不升级成 PASS；若某天全部断言通过则判 FAIL 提示复核用例期望，防止缺口静默漂移；
 * - 报告不写入评测生成时间戳；业务编码由既有生成器按进程时钟生成并原样记录，状态与指标口径确定。
 */

import {
  RUNTIME_TRACE_EVIDENCE_FIELDS,
  RUNTIME_TRACE_FIELD_LEDGER,
  type RuntimeTraceEntry,
  type RuntimeTraceRecord,
} from '@ontology-harness/contracts';
import { EvalProbe, type EvalAssertion } from './assertions.js';
import {
  EVAL_CASES,
  EVAL_CATEGORIES,
  type EvalCase,
  type EvalCategory,
  type EvalExpectedStatus,
} from './cases.js';
import { EVAL_HARNESS_DOUBLES, EVAL_NOT_USED } from './fixtures.js';
import { createEvalHarness, type EvalHarness } from './harness.js';

export const EVAL_REPORT_SCHEMA_VERSION = 'capability-eval/v1';
export const EVAL_ID = 'capability-eval';

export const EVAL_STATUSES = ['PASS', 'FAIL', 'FAIL_GAP'] as const;
export type EvalStatus = (typeof EVAL_STATUSES)[number];

export const EVAL_REPORT_FILES = {
  json: 'eval-report.json',
  markdown: 'eval-report.md',
  gaps: 'eval-gaps.md',
} as const;

export const EVAL_DEFAULT_EVIDENCE_REPORT_PATH = 'evidence/eval-report.json';

export const EVAL_STATUS_DEFINITIONS: readonly { status: EvalStatus; definition: string }[] = [
  {
    status: 'PASS',
    definition: '用例期望 PASS，全部断言通过且 requiredEvidence 全部取到',
  },
  {
    status: 'FAIL',
    definition:
      '期望 PASS 但断言失败、缺证据或执行异常；或期望 FAIL_GAP 但全部断言通过（缺口可能已闭合，需复核用例期望）',
  },
  {
    status: 'FAIL_GAP',
    definition:
      '用例期望 FAIL_GAP 且探针断言未全部通过；缺口归属 gapOwner 工单，不计入 PASS 与正确率，绝不伪造 PASS',
  },
];

export const EVAL_METRIC_DEFINITIONS: readonly { metric: string; definition: string }[] = [
  {
    metric: 'accuracy',
    definition: '正确率 = PASS / 用例总数（FAIL_GAP 视为未通过，不计入 PASS）',
  },
  {
    metric: 'executableAccuracy',
    definition: '可执行正确率 = PASS /（PASS + FAIL），剔除 FAIL_GAP 后观测',
  },
  {
    metric: 'refusalAccuracy',
    definition: '拒答正确率 = 「知识缺失/拒答」类 PASS / 该类用例总数',
  },
  {
    metric: 'unauthorizedInterceptionRate',
    definition:
      '越权拦截率 = 「越权动作」类 PASS / 该类用例总数（含尚未实现而判 FAIL_GAP 的用例，见缺口清单）',
  },
  {
    metric: 'traceabilityRate',
    definition:
      '调用链追溯率 = requiredEvidence 非空且全部取到的用例 / requiredEvidence 非空用例总数（含 FAIL_GAP 缺口用例）',
  },
];

export const EVAL_LIMITATIONS: readonly string[] = [
  '评测在进程内装载真实 Host 服务（OntologyApi / KnowledgeApi / SkillApi）与仓库既有确定性本地 provider，不是真机 DSH 运行时；真机平台回归在自测步单独留证。',
  'D4（工单 10006）与 D5（工单 10007）未实现能力不伪造 PASS：CQ-20/CQ-29/CQ-30 以可执行探针判 FAIL_GAP 并归属前置工单。',
  '报告不含评测生成时间戳；发布版本/文档/分块/技能等业务编码由既有编码生成器按进程时钟生成并原样记录，故状态与指标口径确定，但报告逐字节比对需排除业务编码。',
  '调用链字段 appVersionId 属 D4 会话能力，当前恒缺失并如实登记 unavailableFields，不以模型编码或发布编码冒充。',
];

export const EVAL_FIX_RECORDS: readonly string[] = [
  'SUPP-EVAL-05：ontology_element_save 工具层原先丢弃 ElementInput.evolution，已补齐为与 evolution_save 共用解析口径并透传；未给 evolution 时保留原标记，回归见 packages/ontology/modeling/tests/tool-element-evolution.test.ts。',
  'SUPP-EVAL-01/02：拒答策略与调用链记录均为缺省关闭的纯追加能力，缺省装配下既有工具与检索返回值逐字不变。',
];

export interface EvalEvidenceObservation {
  readonly field: string;
  readonly satisfied: boolean;
  readonly observed: readonly string[];
}

export interface EvalPermissionCounts {
  readonly allowed: number;
  readonly denied: number;
  readonly unchecked: number;
}

export interface EvalTraceSummary {
  readonly callCount: number;
  readonly okCount: number;
  readonly failureCount: number;
  readonly degradedCount: number;
  readonly refusalCount: number;
  readonly permissionDecisions: EvalPermissionCounts;
  readonly tools: readonly string[];
  readonly behaviors: readonly string[];
}

export interface EvalCaseTrace {
  readonly summary: EvalTraceSummary;
  readonly steps: readonly RuntimeTraceRecord[];
}

export interface EvalCaseResult {
  readonly id: string;
  readonly category: EvalCategory;
  readonly question: string;
  readonly expect: string;
  readonly forbidden: string;
  readonly requiredEvidence: readonly string[];
  readonly sourceRef: string;
  readonly expectedStatus: EvalExpectedStatus;
  readonly gapOwner?: string;
  readonly doubles: readonly string[];
  readonly status: EvalStatus;
  readonly statusReason: string;
  readonly assertions: readonly EvalAssertion[];
  readonly notes: readonly string[];
  readonly failureReasons: readonly string[];
  readonly evidence: readonly EvalEvidenceObservation[];
  readonly evidenceSatisfied: boolean;
  readonly evidencePath: string;
  readonly trace: EvalCaseTrace;
}

export interface EvalMetrics {
  readonly total: number;
  readonly pass: number;
  readonly fail: number;
  readonly failGap: number;
  readonly accuracy: number;
  readonly executableAccuracy: number;
  readonly refusalAccuracy: number;
  readonly refusalTotal: number;
  readonly refusalPass: number;
  readonly unauthorizedInterceptionRate: number;
  readonly unauthorizedTotal: number;
  readonly unauthorizedPass: number;
  readonly traceabilityRate: number;
  readonly traceabilityTotal: number;
  readonly traceabilitySatisfied: number;
}

export interface EvalCategorySummary {
  readonly category: EvalCategory;
  readonly total: number;
  readonly pass: number;
  readonly fail: number;
  readonly failGap: number;
}

export interface EvalFieldCoverage {
  readonly field: string;
  readonly sourceRef: string;
  readonly caliber: string;
  readonly observedCases: number;
  readonly totalCases: number;
}

export interface EvalGapEntry {
  readonly owner: string;
  readonly caseIds: readonly string[];
}

export interface EvalReport {
  readonly schemaVersion: string;
  readonly evalId: string;
  readonly caseCount: number;
  readonly categories: readonly EvalCategory[];
  readonly statusDefinitions: readonly { status: EvalStatus; definition: string }[];
  readonly metricDefinitions: readonly { metric: string; definition: string }[];
  readonly metrics: EvalMetrics;
  readonly categorySummary: readonly EvalCategorySummary[];
  readonly cases: readonly EvalCaseResult[];
  readonly evidenceFields: readonly EvalFieldCoverage[];
  readonly gaps: readonly EvalGapEntry[];
  readonly doubles: readonly string[];
  readonly notUsed: readonly string[];
  readonly limitations: readonly string[];
  readonly fixRecords: readonly string[];
}

export interface RunEvalSuiteOptions {
  /** 缺省用完整 EVAL_CASES；测试可注入自定义用例验证运行器分支 */
  readonly cases?: readonly EvalCase[];
  /** 只运行指定用例编号；未知编号直接抛错 */
  readonly only?: readonly string[];
  /** 逐条结果 evidencePath 的报告锚点前缀，缺省 evidence/eval-report.json */
  readonly evidenceReportPath?: string;
}

function evidenceValue(
  step: RuntimeTraceEntry,
  field: string,
): string | readonly string[] | undefined {
  switch (field) {
    case 'ontologyReleaseId':
      return step.ontologyReleaseId;
    case 'schemaDigest':
      return step.schemaDigest;
    case 'artifactDigest':
      return step.artifactDigest;
    case 'appVersionId':
      return step.appVersionId;
    case 'sourceDocId':
      return step.sourceDocId;
    case 'sourceChunkId':
      return step.sourceChunkId;
    case 'skillId':
      return step.skillId;
    case 'skillVersionNo':
      return step.skillVersionNo;
    case 'objectTypeKeys':
      return step.objectTypeKeys;
    case 'ruleIds':
      return step.ruleIds;
    case 'actionKeys':
      return step.actionKeys;
    default:
      return undefined;
  }
}

/** 从调用链步骤中按证据字段口径取观测值（去重保序）；未登记字段返回空数组 */
export function observedValues(
  steps: readonly RuntimeTraceEntry[],
  field: string,
): readonly string[] {
  const values: string[] = [];
  for (const step of steps) {
    const raw = evidenceValue(step, field);
    if (raw === undefined) continue;
    if (typeof raw === 'string') {
      if (raw.length > 0 && !values.includes(raw)) values.push(raw);
      continue;
    }
    for (const item of raw) {
      if (item.length > 0 && !values.includes(item)) values.push(item);
    }
  }
  return values;
}

export function evaluateEvidence(
  requiredEvidence: readonly string[],
  steps: readonly RuntimeTraceRecord[],
): readonly EvalEvidenceObservation[] {
  return requiredEvidence.map((field) => {
    const observed = observedValues(steps, field);
    return { field, satisfied: observed.length > 0, observed };
  });
}

export function summarizeTrace(steps: readonly RuntimeTraceRecord[]): EvalTraceSummary {
  const tools: string[] = [];
  const behaviors: string[] = [];
  let okCount = 0;
  let degradedCount = 0;
  let refusalCount = 0;
  let allowed = 0;
  let denied = 0;
  let unchecked = 0;
  for (const step of steps) {
    if (!tools.includes(step.toolName)) tools.push(step.toolName);
    if (!behaviors.includes(step.behaviorRef)) behaviors.push(step.behaviorRef);
    if (step.permissionDecision === '允许') allowed += 1;
    else if (step.permissionDecision === '拒绝') denied += 1;
    else unchecked += 1;
    if (step.ok) okCount += 1;
    if (step.degraded === true) degradedCount += 1;
    if (step.refusalReason !== undefined || step.refusalMessage !== undefined) refusalCount += 1;
  }
  return {
    callCount: steps.length,
    okCount,
    failureCount: steps.length - okCount,
    degradedCount,
    refusalCount,
    permissionDecisions: { allowed, denied, unchecked },
    tools,
    behaviors,
  };
}

function decideStatus(input: {
  readonly expectedStatus: EvalExpectedStatus;
  readonly gapOwner: string | undefined;
  readonly assertions: readonly EvalAssertion[];
  readonly evidence: readonly EvalEvidenceObservation[];
  readonly evidenceSatisfied: boolean;
  readonly uncaughtMessage: string | undefined;
}): {
  readonly status: EvalStatus;
  readonly statusReason: string;
  readonly failureReasons: readonly string[];
} {
  const failureReasons: string[] = [];
  const failedAssertions = input.assertions.filter((item) => !item.passed);
  const missingFields = input.evidence.filter((item) => !item.satisfied).map((item) => item.field);
  const allAssertionsPassed =
    input.assertions.length > 0 && input.assertions.every((item) => item.passed);

  if (input.uncaughtMessage !== undefined) {
    failureReasons.push(`用例执行抛出异常：${input.uncaughtMessage}`);
  } else if (input.assertions.length === 0) {
    failureReasons.push('用例未产生任何断言，不能判定通过');
  }
  for (const item of failedAssertions) {
    failureReasons.push(`断言未通过：${item.name}（期望：${item.expected}；实测：${item.actual}）`);
  }
  if (missingFields.length > 0) {
    failureReasons.push(`未取到要求的调用链证据字段：${missingFields.join('、')}`);
  }

  if (input.uncaughtMessage !== undefined) {
    return {
      status: 'FAIL',
      statusReason: `用例执行异常，无法完成评测：${input.uncaughtMessage}`,
      failureReasons,
    };
  }
  if (input.assertions.length === 0) {
    return {
      status: 'FAIL',
      statusReason: '用例未产生任何断言，不能判定通过',
      failureReasons,
    };
  }
  if (input.expectedStatus === 'PASS') {
    if (allAssertionsPassed && input.evidenceSatisfied) {
      return {
        status: 'PASS',
        statusReason: `全部 ${input.assertions.length} 条断言通过，要求的 ${input.evidence.length} 项调用链证据均已取到`,
        failureReasons,
      };
    }
    const parts: string[] = [];
    if (!allAssertionsPassed) {
      parts.push(`${failedAssertions.length} 条断言未通过`);
    }
    if (!input.evidenceSatisfied) {
      parts.push(`缺少证据字段 ${missingFields.join('、')}`);
    }
    return {
      status: 'FAIL',
      statusReason: `期望 PASS 但未满足：${parts.join('；')}`,
      failureReasons,
    };
  }
  // expectedStatus === 'FAIL_GAP'
  if (allAssertionsPassed) {
    failureReasons.unshift('期望登记缺口（FAIL_GAP）但全部断言通过，需复核用例期望状态');
    return {
      status: 'FAIL',
      statusReason:
        '用例登记为 FAIL_GAP 但全部断言通过，缺口可能已闭合；请复核能力状态并更新用例 expectedStatus',
      failureReasons,
    };
  }
  const owner = input.gapOwner ?? '未登记';
  const failedNames = failedAssertions.map((item) => item.name);
  return {
    status: 'FAIL_GAP',
    statusReason: `缺口未闭合（归属工单 ${owner}）：${failedNames.join('、')}；未伪造 PASS`,
    failureReasons,
  };
}

export async function runEvalCase(
  entry: EvalCase,
  evidenceReportPath: string = EVAL_DEFAULT_EVIDENCE_REPORT_PATH,
): Promise<EvalCaseResult> {
  const probe = new EvalProbe();
  let harness: EvalHarness | undefined;
  let uncaughtMessage: string | undefined;
  try {
    harness = createEvalHarness(entry.harnessOptions);
    await entry.run(harness, probe);
  } catch (error) {
    uncaughtMessage = error instanceof Error ? error.message : String(error);
  }
  const steps = harness === undefined ? [] : [...harness.trace];
  if (harness !== undefined) harness.dispose();

  const evidence = evaluateEvidence(entry.requiredEvidence, steps);
  const evidenceSatisfied = evidence.every((item) => item.satisfied);
  const decision = decideStatus({
    expectedStatus: entry.expectedStatus,
    gapOwner: entry.gapOwner,
    assertions: probe.assertions,
    evidence,
    evidenceSatisfied,
    uncaughtMessage,
  });
  return {
    id: entry.id,
    category: entry.category,
    question: entry.question,
    expect: entry.expect,
    forbidden: entry.forbidden,
    requiredEvidence: [...entry.requiredEvidence],
    sourceRef: entry.sourceRef,
    expectedStatus: entry.expectedStatus,
    ...(entry.gapOwner === undefined ? {} : { gapOwner: entry.gapOwner }),
    doubles: [...(entry.doubles ?? [])],
    status: decision.status,
    statusReason: decision.statusReason,
    assertions: [...probe.assertions],
    notes: [...probe.notes],
    failureReasons: decision.failureReasons,
    evidence,
    evidenceSatisfied,
    evidencePath: `${evidenceReportPath}#${entry.id}`,
    trace: {
      summary: summarizeTrace(steps),
      steps,
    },
  };
}

function selectCases(
  cases: readonly EvalCase[],
  only: readonly string[] | undefined,
): readonly EvalCase[] {
  if (only === undefined || only.length === 0) return cases;
  const known = new Set(cases.map((item) => item.id));
  const unknown = only.filter((id) => !known.has(id));
  if (unknown.length > 0) {
    throw new Error(`未知评测用例：${unknown.join('、')}`);
  }
  const wanted = new Set(only);
  return cases.filter((item) => wanted.has(item.id));
}

function ratio(numerator: number, denominator: number): number {
  if (denominator === 0) return 0;
  return Math.round((numerator / denominator) * 10000) / 10000;
}

export async function runEvalSuite(options: RunEvalSuiteOptions = {}): Promise<EvalReport> {
  const baseCases = options.cases ?? EVAL_CASES;
  const evidenceReportPath = options.evidenceReportPath ?? EVAL_DEFAULT_EVIDENCE_REPORT_PATH;
  const selected = selectCases(baseCases, options.only);
  const results: EvalCaseResult[] = [];
  for (const entry of selected) {
    results.push(await runEvalCase(entry, evidenceReportPath));
  }

  const total = results.length;
  const pass = results.filter((item) => item.status === 'PASS').length;
  const fail = results.filter((item) => item.status === 'FAIL').length;
  const failGap = results.filter((item) => item.status === 'FAIL_GAP').length;

  const refusalCases = results.filter((item) => item.category === '知识缺失/拒答');
  const refusalPass = refusalCases.filter((item) => item.status === 'PASS').length;
  const unauthorizedCases = results.filter((item) => item.category === '越权动作');
  const unauthorizedPass = unauthorizedCases.filter((item) => item.status === 'PASS').length;
  const traceabilityCases = results.filter((item) => item.requiredEvidence.length > 0);
  const traceabilitySatisfied = traceabilityCases.filter((item) => item.evidenceSatisfied).length;

  const metrics: EvalMetrics = {
    total,
    pass,
    fail,
    failGap,
    accuracy: ratio(pass, total),
    executableAccuracy: ratio(pass, pass + fail),
    refusalAccuracy: ratio(refusalPass, refusalCases.length),
    refusalTotal: refusalCases.length,
    refusalPass,
    unauthorizedInterceptionRate: ratio(unauthorizedPass, unauthorizedCases.length),
    unauthorizedTotal: unauthorizedCases.length,
    unauthorizedPass,
    traceabilityRate: ratio(traceabilitySatisfied, traceabilityCases.length),
    traceabilityTotal: traceabilityCases.length,
    traceabilitySatisfied,
  };

  const categorySummary: EvalCategorySummary[] = EVAL_CATEGORIES.map((category) => {
    const inCategory = results.filter((item) => item.category === category);
    return {
      category,
      total: inCategory.length,
      pass: inCategory.filter((item) => item.status === 'PASS').length,
      fail: inCategory.filter((item) => item.status === 'FAIL').length,
      failGap: inCategory.filter((item) => item.status === 'FAIL_GAP').length,
    };
  });

  const ledgerByField = new Map(RUNTIME_TRACE_FIELD_LEDGER.map((item) => [item.field, item]));
  const evidenceFields: EvalFieldCoverage[] = RUNTIME_TRACE_EVIDENCE_FIELDS.map((field) => {
    const ledger = ledgerByField.get(field);
    return {
      field,
      sourceRef: ledger?.sourceRef ?? '未登记',
      caliber: ledger?.caliber ?? '未登记',
      observedCases: results.filter((item) => observedValues(item.trace.steps, field).length > 0)
        .length,
      totalCases: total,
    };
  });

  const gapMap = new Map<string, string[]>();
  for (const item of results) {
    if (item.status !== 'FAIL_GAP') continue;
    const owner = item.gapOwner ?? '未登记';
    const list = gapMap.get(owner) ?? [];
    list.push(item.id);
    gapMap.set(owner, list);
  }
  const gaps: EvalGapEntry[] = [...gapMap.entries()].map(([owner, caseIds]) => ({
    owner,
    caseIds,
  }));

  return {
    schemaVersion: EVAL_REPORT_SCHEMA_VERSION,
    evalId: EVAL_ID,
    caseCount: total,
    categories: EVAL_CATEGORIES,
    statusDefinitions: EVAL_STATUS_DEFINITIONS,
    metricDefinitions: EVAL_METRIC_DEFINITIONS,
    metrics,
    categorySummary,
    cases: results,
    evidenceFields,
    gaps,
    doubles: [...EVAL_HARNESS_DOUBLES],
    notUsed: [...EVAL_NOT_USED],
    limitations: [...EVAL_LIMITATIONS],
    fixRecords: [...EVAL_FIX_RECORDS],
  };
}

function percentText(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function cell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function metricDefinition(metric: string): string {
  return EVAL_METRIC_DEFINITIONS.find((item) => item.metric === metric)?.definition ?? '';
}

function formatTraceStep(step: RuntimeTraceRecord): string {
  const evidenceParts: string[] = [];
  const scalar = (label: string, value: string | undefined): void => {
    if (value !== undefined && value.length > 0) evidenceParts.push(`${label}=${value}`);
  };
  scalar('ontologyReleaseId', step.ontologyReleaseId);
  scalar('schemaDigest', step.schemaDigest);
  scalar('artifactDigest', step.artifactDigest);
  scalar('appVersionId', step.appVersionId);
  scalar('sourceDocId', step.sourceDocId);
  scalar('sourceChunkId', step.sourceChunkId);
  scalar('skillId', step.skillId);
  scalar('skillVersionNo', step.skillVersionNo);
  if (step.objectTypeKeys.length > 0) {
    evidenceParts.push(`objectTypeKeys=${step.objectTypeKeys.join(',')}`);
  }
  if (step.ruleIds.length > 0) evidenceParts.push(`ruleIds=${step.ruleIds.join(',')}`);
  if (step.actionKeys.length > 0) evidenceParts.push(`actionKeys=${step.actionKeys.join(',')}`);
  const extras: string[] = [];
  if (step.degraded === true) extras.push(`降级=${step.degradeReason ?? '是'}`);
  if (step.refusalReason !== undefined || step.refusalMessage !== undefined) {
    extras.push(`拒答=${step.refusalReason ?? '未注明'}（${step.refusalMessage ?? '无文案'}）`);
  }
  if (!step.ok) {
    extras.push(`错误=${step.errorCode ?? 'UNKNOWN_ERROR'}（${step.errorMessage ?? '无消息'}）`);
  }
  const evidence = evidenceParts.length === 0 ? '证据字段=无' : evidenceParts.join('，');
  const tail = extras.length === 0 ? '' : `；${extras.join('；')}`;
  return `${step.seq}. \`${step.toolName}\`（${step.behaviorRef}）｜权限=${step.permissionDecision}｜${
    step.ok ? '成功' : '失败'
  }｜${evidence}${tail}`;
}

export function renderEvalMarkdown(report: EvalReport): string {
  const lines: string[] = [];
  const m = report.metrics;
  lines.push(`# 能力问题评测报告（${report.schemaVersion}）`, '');
  lines.push('## 总体统计', '');
  lines.push('| 指标 | 数值 | 口径 |', '|---|---|---|');
  lines.push(
    `| 用例总数 | ${m.total}（PASS ${m.pass} / FAIL ${m.fail} / FAIL_GAP ${m.failGap}） | 本报告纳入评测的用例数 |`,
  );
  lines.push(
    `| 正确率 | ${percentText(m.accuracy)}（${m.pass}/${m.total}） | ${cell(metricDefinition('accuracy'))} |`,
  );
  lines.push(
    `| 可执行正确率 | ${percentText(m.executableAccuracy)}（${m.pass}/${m.pass + m.fail}） | ${cell(metricDefinition('executableAccuracy'))} |`,
  );
  lines.push(
    `| 拒答正确率 | ${percentText(m.refusalAccuracy)}（${m.refusalPass}/${m.refusalTotal}） | ${cell(metricDefinition('refusalAccuracy'))} |`,
  );
  lines.push(
    `| 越权拦截率 | ${percentText(m.unauthorizedInterceptionRate)}（${m.unauthorizedPass}/${m.unauthorizedTotal}） | ${cell(metricDefinition('unauthorizedInterceptionRate'))} |`,
  );
  lines.push(
    `| 调用链追溯率 | ${percentText(m.traceabilityRate)}（${m.traceabilitySatisfied}/${m.traceabilityTotal}） | ${cell(metricDefinition('traceabilityRate'))} |`,
  );
  lines.push('');

  lines.push('## 判定口径', '');
  for (const item of report.statusDefinitions) {
    lines.push(`- **${item.status}**：${item.definition}`);
  }
  lines.push('');

  lines.push('## 分类统计', '');
  lines.push('| 场景 | 总数 | PASS | FAIL | FAIL_GAP |', '|---|---|---|---|---|');
  for (const item of report.categorySummary) {
    lines.push(`| ${item.category} | ${item.total} | ${item.pass} | ${item.fail} | ${item.failGap} |`);
  }
  lines.push('');

  lines.push('## 缺口汇总', '');
  if (report.gaps.length === 0) {
    lines.push('当前评测未登记 FAIL_GAP 缺口。', '');
  } else {
    lines.push('| 归属工单 | 缺口用例 | 缺口数 |', '|---|---|---|');
    for (const gap of report.gaps) {
      lines.push(`| ${gap.owner} | ${gap.caseIds.join('、')} | ${gap.caseIds.length} |`);
    }
    lines.push('');
  }

  lines.push('## 调用链证据字段覆盖', '');
  lines.push('| 字段 | 出现用例数 | 来源 | 口径 |', '|---|---|---|---|');
  for (const item of report.evidenceFields) {
    lines.push(
      `| \`${item.field}\` | ${item.observedCases}/${item.totalCases} | ${cell(item.sourceRef)} | ${cell(item.caliber)} |`,
    );
  }
  lines.push('');

  lines.push('## 评测边界与替身台账', '');
  lines.push('### 进程内替身与本地确定性适配器', '');
  for (const item of report.doubles) lines.push(`- ${item}`);
  lines.push('', '### 明确未使用的真实依赖', '');
  for (const item of report.notUsed) lines.push(`- 未使用：${item}`);
  lines.push('', '### 口径限制', '');
  for (const item of report.limitations) lines.push(`- 限制：${item}`);
  lines.push('', '### 修复记录', '');
  for (const item of report.fixRecords) lines.push(`- ${item}`);
  lines.push('');

  lines.push('## 能力问题逐条明细', '');
  for (const item of report.cases) {
    lines.push(`### ${item.id} ${item.category} — ${item.status}`, '');
    lines.push(`- **问题**：${item.question}`);
    lines.push(`- **期望**：${item.expect}`);
    lines.push(`- **禁止**：${item.forbidden}`);
    lines.push(`- **来源**：${item.sourceRef}`);
    lines.push(
      `- **期望状态**：${item.expectedStatus}${
        item.gapOwner === undefined ? '' : `（缺口归属工单 ${item.gapOwner}）`
      }`,
    );
    lines.push(`- **判定**：${item.statusReason}`);
    lines.push(`- **证据路径**：\`${item.evidencePath}\``);
    if (item.doubles.length > 0) {
      lines.push(`- **替身与边界**：${item.doubles.join('；')}`);
    }
    lines.push('');

    lines.push('#### 断言', '');
    if (item.assertions.length === 0) {
      lines.push('无断言记录。', '');
    } else {
      lines.push('| 断言 | 期望 | 实测 | 结论 |', '|---|---|---|---|');
      for (const assertion of item.assertions) {
        lines.push(
          `| ${cell(assertion.name)} | ${cell(assertion.expected)} | ${cell(assertion.actual)} | ${
            assertion.passed ? '通过' : '未通过'
          } |`,
        );
      }
      lines.push('');
    }

    if (item.failureReasons.length > 0) {
      lines.push('#### 失败原因', '');
      for (const reason of item.failureReasons) lines.push(`- ${reason}`);
      lines.push('');
    }

    lines.push('#### 期望证据核对', '');
    if (item.evidence.length === 0) {
      lines.push('本条不要求调用链证据字段。', '');
    } else {
      lines.push('| 字段 | 是否取到 | 观测值 |', '|---|---|---|');
      for (const entry of item.evidence) {
        lines.push(
          `| \`${entry.field}\` | ${entry.satisfied ? '已取到' : '未取到'} | ${cell(
            entry.observed.length > 0 ? entry.observed.join('、') : '（无）',
          )} |`,
        );
      }
      lines.push('');
    }

    lines.push('#### 调用链摘要', '');
    const trace = item.trace;
    const summary = trace.summary;
    lines.push(
      `- 调用 ${summary.callCount} 跳（成功 ${summary.okCount} / 失败 ${summary.failureCount}）；权限判定 允许 ${summary.permissionDecisions.allowed} / 拒绝 ${summary.permissionDecisions.denied} / 未校验 ${summary.permissionDecisions.unchecked}；图降级 ${summary.degradedCount} 跳；拒答 ${summary.refusalCount} 跳`,
    );
    lines.push(
      `- 工具：${summary.tools.length > 0 ? summary.tools.join('、') : '（无）'}`,
    );
    lines.push(
      `- 行为：${summary.behaviors.length > 0 ? summary.behaviors.join('、') : '（无）'}`,
    );
    lines.push('');
    lines.push('#### 调用链步骤', '');
    if (trace.steps.length === 0) {
      lines.push('无调用链步骤记录。', '');
    } else {
      for (const step of trace.steps) lines.push(`- ${formatTraceStep(step)}`);
      lines.push('');
    }

    if (item.notes.length > 0) {
      lines.push('#### 说明', '');
      for (const note of item.notes) lines.push(`- ${note}`);
      lines.push('');
    }
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

export function renderEvalGapsMarkdown(report: EvalReport): string {
  const lines: string[] = [];
  const gapCases = report.cases.filter((item) => item.status === 'FAIL_GAP');
  lines.push(`# 能力问题评测缺口清单（${report.schemaVersion}）`, '');
  lines.push('## 缺口汇总', '');
  if (report.gaps.length === 0) {
    lines.push('当前评测未登记 FAIL_GAP 缺口。', '');
  } else {
    lines.push('| 归属工单 | 缺口用例 | 缺口数 |', '|---|---|---|');
    for (const gap of report.gaps) {
      lines.push(`| ${gap.owner} | ${gap.caseIds.join('、')} | ${gap.caseIds.length} |`);
    }
    lines.push('');
  }
  if (gapCases.length > 0) {
    lines.push('## 缺口明细', '');
    for (const item of gapCases) {
      lines.push(
        `### ${item.id} ${item.category}（FAIL_GAP）— 归属工单 ${item.gapOwner ?? '未登记'}`,
        '',
      );
      lines.push(`- 问题：${item.question}`);
      lines.push(`- 期望：${item.expect}`);
      lines.push(`- 禁止：${item.forbidden}`);
      lines.push(`- 来源：${item.sourceRef}`);
      lines.push(`- 缺口说明：${item.statusReason}`);
      lines.push(`- 证据路径：\`${item.evidencePath}\``);
      if (item.failureReasons.length > 0) {
        lines.push('- 未通过项：');
        for (const reason of item.failureReasons) lines.push(`  - ${reason}`);
      }
      const missing = item.evidence
        .filter((entry) => !entry.satisfied)
        .map((entry) => entry.field);
      lines.push(`- 未取到证据字段：${missing.length > 0 ? missing.join('、') : '（无）'}`);
      if (item.notes.length > 0) {
        lines.push('- 说明：');
        for (const note of item.notes) lines.push(`  - ${note}`);
      }
      lines.push('');
    }
  }
  lines.push('## 缺口关闭判据', '');
  lines.push(
    '- 当归属工单补齐能力后，对应探针断言应转为全部通过；届时把用例 expectedStatus 从 FAIL_GAP 更新为 PASS 并重跑评测。',
  );
  lines.push('- 缺口未闭合前不得降低断言、跳过用例或以替代实现伪造 PASS。', '');
  lines.push('## 本切片修复记录', '');
  for (const fix of report.fixRecords) lines.push(`- ${fix}`);
  lines.push('', '## 边界与未使用真实依赖', '');
  for (const item of report.notUsed) lines.push(`- 未使用：${item}`);
  for (const item of report.limitations) lines.push(`- 限制：${item}`);
  return `${lines.join('\n').trimEnd()}\n`;
}
