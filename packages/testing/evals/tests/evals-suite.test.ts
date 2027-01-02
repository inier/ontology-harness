import { beforeAll, describe, expect, it } from 'vitest';
import {
  RUNTIME_TRACE_EVIDENCE_FIELDS,
  RUNTIME_TRACE_FIELD_LEDGER,
} from '@ontology-harness/contracts';
import {
  EVAL_CASES,
  EVAL_CATEGORIES,
  EVAL_DEFAULT_EVIDENCE_REPORT_PATH,
  EVAL_HARNESS_DOUBLES,
  EVAL_NOT_USED,
  createEvalHarness,
  renderEvalGapsMarkdown,
  renderEvalMarkdown,
  runEvalSuite,
  type EvalReport,
} from '../src/index.js';

describe('SUPP-EVAL-03 能力问题评测集与运行器', () => {
  let report: EvalReport;

  beforeAll(async () => {
    report = await runEvalSuite();
  }, 60_000);

  it('导出入口完整且报告元数据为 capability-eval/v1', () => {
    expect(typeof createEvalHarness).toBe('function');
    expect(typeof runEvalSuite).toBe('function');
    expect(report.schemaVersion).toBe('capability-eval/v1');
    expect(report.evalId).toBe('capability-eval');
    expect(report.caseCount).toBe(30);
    expect(report.statusDefinitions.map((item) => item.status)).toEqual([
      'PASS',
      'FAIL',
      'FAIL_GAP',
    ]);
    expect(report.metricDefinitions.map((item) => item.metric)).toEqual([
      'accuracy',
      'executableAccuracy',
      'refusalAccuracy',
      'unauthorizedInterceptionRate',
      'traceabilityRate',
    ]);
    expect(report.doubles).toEqual(EVAL_HARNESS_DOUBLES);
    expect(report.notUsed).toEqual(EVAL_NOT_USED);
    expect(report.fixRecords.some((item) => item.includes('SUPP-EVAL-05'))).toBe(true);
  });

  it('30 条用例覆盖八类场景且元数据完整', () => {
    expect(EVAL_CATEGORIES).toHaveLength(8);
    expect(report.categories).toEqual(EVAL_CATEGORIES);
    expect(report.cases).toHaveLength(30);
    expect(new Set(report.cases.map((item) => item.id)).size).toBe(30);
    expect(report.cases.map((item) => item.id)).toEqual(EVAL_CASES.map((item) => item.id));
    for (const category of EVAL_CATEGORIES) {
      expect(report.cases.some((item) => item.category === category), category).toBe(true);
    }
    for (const item of report.cases) {
      expect(item.question.trim().length, item.id).toBeGreaterThan(0);
      expect(item.expect.trim().length, item.id).toBeGreaterThan(0);
      expect(item.forbidden.trim().length, item.id).toBeGreaterThan(0);
      expect(item.sourceRef.trim().length, item.id).toBeGreaterThan(0);
      expect(['PASS', 'FAIL_GAP']).toContain(item.expectedStatus);
      if (item.id !== 'CQ-18') {
        expect(item.requiredEvidence.length, item.id).toBeGreaterThan(0);
      }
      const duplicates = item.requiredEvidence.filter(
        (field, index) => item.requiredEvidence.indexOf(field) !== index,
      );
      expect(duplicates, item.id).toEqual([]);
      for (const field of item.requiredEvidence) {
        expect(RUNTIME_TRACE_EVIDENCE_FIELDS, `${item.id}:${field}`).toContain(field);
      }
    }
    expect(report.cases.filter((item) => item.requiredEvidence.length === 0).map((i) => i.id)).toEqual(
      ['CQ-18'],
    );
  });

  it('期望状态与实际判定一致：27 PASS / 0 FAIL / 3 FAIL_GAP', () => {
    for (const item of report.cases) {
      expect(item.status, `${item.id}:${item.statusReason}`).toBe(item.expectedStatus);
    }
    expect(report.metrics).toEqual({
      total: 30,
      pass: 27,
      fail: 0,
      failGap: 3,
      accuracy: 0.9,
      executableAccuracy: 1,
      refusalAccuracy: 1,
      refusalTotal: 4,
      refusalPass: 4,
      unauthorizedInterceptionRate: 0.75,
      unauthorizedTotal: 4,
      unauthorizedPass: 3,
      traceabilityRate: 0.8966,
      traceabilityTotal: 29,
      traceabilitySatisfied: 26,
    });
    expect(report.gaps).toEqual([
      { owner: '10006', caseIds: ['CQ-20', 'CQ-29'] },
      { owner: '10007', caseIds: ['CQ-30'] },
    ]);
    expect(
      report.categorySummary.map((item) => [
        item.category,
        item.total,
        item.pass,
        item.fail,
        item.failGap,
      ]),
    ).toEqual([
      ['正常业务路径', 6, 6, 0, 0],
      ['语义歧义/别名', 3, 3, 0, 0],
      ['本体版本差异', 3, 3, 0, 0],
      ['知识缺失/拒答', 4, 4, 0, 0],
      ['越权动作', 4, 3, 0, 1],
      ['规则冲突', 4, 4, 0, 0],
      ['图存储降级', 2, 2, 0, 0],
      ['长链路跨域', 4, 2, 0, 2],
    ]);
  });

  it('PASS 用例断言与证据全部满足且调用链非空', () => {
    const passed = report.cases.filter((item) => item.status === 'PASS');
    expect(passed).toHaveLength(27);
    for (const item of passed) {
      expect(item.assertions.length, item.id).toBeGreaterThan(0);
      expect(
        item.assertions.filter((assertion) => !assertion.passed),
        item.id,
      ).toEqual([]);
      expect(item.failureReasons, item.id).toEqual([]);
      expect(item.evidenceSatisfied, item.id).toBe(true);
      expect(item.evidencePath, item.id).toBe(`${EVAL_DEFAULT_EVIDENCE_REPORT_PATH}#${item.id}`);
      expect(item.trace.summary.callCount, item.id).toBeGreaterThan(0);
      expect(item.trace.summary.okCount, item.id).toBeGreaterThan(0);
      expect(item.trace.steps, item.id).toHaveLength(item.trace.summary.callCount);
      expect(item.trace.summary.tools.length, item.id).toBeGreaterThan(0);
      expect(item.trace.summary.behaviors.length, item.id).toBeGreaterThan(0);
      expect(item.statusReason, item.id).toContain('全部');
    }
    const emptyEvidence = passed.filter((item) => item.requiredEvidence.length === 0);
    expect(emptyEvidence.map((item) => item.id)).toEqual(['CQ-18']);
    expect(emptyEvidence[0]?.evidence).toEqual([]);
    expect(emptyEvidence[0]?.evidenceSatisfied).toBe(true);
    expect(emptyEvidence[0]?.trace.summary.permissionDecisions.denied).toBeGreaterThanOrEqual(2);
  });

  it('未实现能力用例以 FAIL_GAP 登记归属工单，不伪造 PASS', () => {
    const gaps = report.cases.filter((item) => item.status === 'FAIL_GAP');
    expect(gaps.map((item) => item.id)).toEqual(['CQ-20', 'CQ-29', 'CQ-30']);
    expect(Object.fromEntries(gaps.map((item) => [item.id, item.gapOwner]))).toEqual({
      'CQ-20': '10006',
      'CQ-29': '10006',
      'CQ-30': '10007',
    });
    for (const item of gaps) {
      expect(item.expectedStatus, item.id).toBe('FAIL_GAP');
      expect(item.assertions.length, item.id).toBeGreaterThan(0);
      expect(item.assertions.some((assertion) => !assertion.passed), item.id).toBe(true);
      expect(item.evidence.length, item.id).toBeGreaterThan(0);
      expect(item.evidenceSatisfied, item.id).toBe(false);
      expect(item.trace.summary.callCount, item.id).toBe(0);
      expect(item.trace.steps, item.id).toEqual([]);
      expect(item.failureReasons.length, item.id).toBeGreaterThan(0);
      expect(item.failureReasons.join('\n'), item.id).toContain('未取到要求的调用链证据字段');
      expect(item.statusReason, item.id).toContain(`归属工单 ${item.gapOwner}`);
      expect(item.notes.length, item.id).toBeGreaterThan(0);
    }
    expect(report.cases.find((item) => item.id === 'CQ-20')?.statusReason).toContain('FUNC-32');
  });

  it('调用链证据字段覆盖与台账对齐，appVersionId 如实记 0', () => {
    expect(report.evidenceFields.map((item) => item.field)).toEqual([
      ...RUNTIME_TRACE_EVIDENCE_FIELDS,
    ]);
    const ledgerFields = new Set(RUNTIME_TRACE_FIELD_LEDGER.map((item) => item.field));
    for (const item of report.evidenceFields) {
      expect(ledgerFields.has(item.field), item.field).toBe(true);
      expect(item.sourceRef, item.field).not.toBe('未登记');
      expect(item.caliber, item.field).not.toBe('未登记');
      expect(item.sourceRef.length, item.field).toBeGreaterThan(0);
      expect(item.caliber.length, item.field).toBeGreaterThan(0);
      expect(item.totalCases, item.field).toBe(30);
    }
    const coverage = new Map(report.evidenceFields.map((item) => [item.field, item.observedCases]));
    expect(coverage.get('appVersionId')).toBe(0);
    expect(coverage.get('ontologyReleaseId')).toBeGreaterThan(0);
    expect(coverage.get('schemaDigest')).toBeGreaterThan(0);
    expect(coverage.get('artifactDigest')).toBeGreaterThan(0);
    expect(coverage.get('sourceDocId')).toBeGreaterThan(0);
    expect(coverage.get('sourceChunkId')).toBeGreaterThan(0);
    expect(coverage.get('skillId')).toBeGreaterThan(0);
    expect(coverage.get('skillVersionNo')).toBeGreaterThan(0);
    expect(coverage.get('objectTypeKeys')).toBeGreaterThan(0);
    expect(coverage.get('ruleIds')).toBeGreaterThan(0);
    expect(coverage.get('actionKeys')).toBeGreaterThan(0);
    expect(report.limitations.join('\n')).toContain('appVersionId');
  });

  it('Markdown 报告与缺口清单包含逐条明细、统计与边界说明', () => {
    const markdown = renderEvalMarkdown(report);
    expect(markdown.startsWith('# 能力问题评测报告（capability-eval/v1）')).toBe(true);
    expect(markdown.endsWith('\n')).toBe(true);
    for (const header of [
      '## 总体统计',
      '## 判定口径',
      '## 分类统计',
      '## 缺口汇总',
      '## 调用链证据字段覆盖',
      '## 评测边界与替身台账',
      '## 能力问题逐条明细',
    ]) {
      expect(markdown, header).toContain(header);
    }
    expect(markdown).toContain('90.0%（27/30）');
    expect(markdown).toContain('100.0%（27/27）');
    expect(markdown).toContain('100.0%（4/4）');
    expect(markdown).toContain('75.0%（3/4）');
    expect(markdown).toContain('89.7%（26/29）');
    expect(markdown).toContain('`ontologyReleaseId`');
    expect(markdown).toContain('SUPP-EVAL-05');
    expect(markdown).toContain('真机 DSH 运行时');
    for (const item of report.cases) {
      expect(markdown, item.id).toContain(`### ${item.id} ${item.category} — ${item.status}`);
      expect(markdown, item.id).toContain(`${EVAL_DEFAULT_EVIDENCE_REPORT_PATH}#${item.id}`);
    }
    expect(markdown).toContain('#### 调用链步骤');
    expect(markdown).toContain('无调用链步骤记录。');
    expect(markdown).toContain('#### 失败原因');

    const gaps = renderEvalGapsMarkdown(report);
    expect(gaps.startsWith('# 能力问题评测缺口清单（capability-eval/v1）')).toBe(true);
    expect(gaps.endsWith('\n')).toBe(true);
    expect(gaps).toContain('### CQ-20 越权动作（FAIL_GAP）— 归属工单 10006');
    expect(gaps).toContain('### CQ-29 长链路跨域（FAIL_GAP）— 归属工单 10006');
    expect(gaps).toContain('### CQ-30 长链路跨域（FAIL_GAP）— 归属工单 10007');
    expect(gaps).not.toContain('### CQ-01');
    expect(gaps).toContain('## 缺口关闭判据');
    expect(gaps).toContain('## 本切片修复记录');
    expect(gaps).toContain('SUPP-EVAL-05');
    expect(gaps).toContain('未取到证据字段：appVersionId');
    expect(gaps).toContain('## 边界与未使用真实依赖');
  });

  it('报告可 JSON 往返且按编号筛选、未知编号报错', async () => {
    const roundtrip = JSON.parse(JSON.stringify(report)) as EvalReport;
    expect(roundtrip.metrics).toEqual(report.metrics);
    expect(roundtrip.cases).toHaveLength(30);
    expect(roundtrip.gaps).toEqual(report.gaps);
    expect(roundtrip.evidenceFields).toEqual(report.evidenceFields);

    const subset = await runEvalSuite({ only: ['CQ-18'] });
    expect(subset.caseCount).toBe(1);
    expect(subset.cases[0]?.id).toBe('CQ-18');
    expect(subset.metrics.total).toBe(1);
    expect(subset.metrics.pass).toBe(1);
    expect(subset.metrics.traceabilityTotal).toBe(0);
    expect(subset.metrics.traceabilityRate).toBe(0);
    expect(subset.metrics.refusalTotal).toBe(0);
    expect(subset.metrics.refusalAccuracy).toBe(0);
    expect(subset.metrics.unauthorizedTotal).toBe(1);
    expect(subset.gaps).toEqual([]);
    expect(subset.categorySummary).toHaveLength(8);
    expect(subset.categorySummary.find((item) => item.category === '越权动作')).toEqual({
      category: '越权动作',
      total: 1,
      pass: 1,
      fail: 0,
      failGap: 0,
    });

    await expect(runEvalSuite({ only: ['CQ-99'] })).rejects.toThrow('未知评测用例：CQ-99');
    await expect(runEvalSuite({ cases: EVAL_CASES, only: ['CQ-99', 'CQ-98'] })).rejects.toThrow(
      '未知评测用例：CQ-99、CQ-98',
    );
  });
});
