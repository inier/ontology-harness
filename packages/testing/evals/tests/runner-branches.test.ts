import { describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  RUNTIME_TRACE_EVIDENCE_FIELDS,
  toolTraceEntry,
} from '@ontology-harness/contracts';
import {
  observedValues,
  renderEvalGapsMarkdown,
  renderEvalMarkdown,
  runEvalSuite,
  type EvalCase,
  type EvalExpectedStatus,
} from '../src/index.js';

interface CasePatch {
  readonly id: string;
  readonly run: EvalCase['run'];
  readonly category?: EvalCase['category'];
  readonly expectedStatus?: EvalExpectedStatus;
  readonly gapOwner?: string;
  readonly requiredEvidence?: readonly string[];
}

function makeCase(patch: CasePatch): EvalCase {
  return {
    id: patch.id,
    category: patch.category ?? '正常业务路径',
    question: '运行器分支探针用例',
    expect: '验证运行器判定、证据核对与调用链汇总口径',
    forbidden: '无',
    requiredEvidence: patch.requiredEvidence ?? [],
    sourceRef: 'runner-branches.test.ts',
    expectedStatus: patch.expectedStatus ?? 'PASS',
    ...(patch.gapOwner === undefined ? {} : { gapOwner: patch.gapOwner }),
    run: patch.run,
  };
}

describe('SUPP-EVAL-03 运行器判定分支与调用链汇总', () => {
  it('PASS：断言通过且全部证据取到，调用链权限/降级/拒答/失败汇总正确', async () => {
    const traceCase = makeCase({
      id: 'PROBE-TRACE',
      requiredEvidence: [...RUNTIME_TRACE_EVIDENCE_FIELDS],
      async run(harness, probe) {
        const result = harness.call({ toolName: 'probe_trace', behaviorRef: 'FUNC-01' }, () => ({
          ontologyReleaseId: 'REL-PROBE',
          schemaDigest: 'SCHEMA-PROBE',
          artifactDigest: 'ARTIFACT-PROBE',
          appVersionId: 'APPVER-PROBE',
          sourceDocId: 'DOC-PROBE',
          sourceChunkId: 'CHUNK-PROBE',
          skillId: 'SKILL-PROBE',
          skillVersionNo: '9.9.9',
          objectTypeKey: 'Supplier',
          ruleId: 'R-PROBE',
          actionKey: 'ACT-PROBE',
          degraded: true,
          degradeReason: '探针图降级',
          refusal: { reason: 'NO_EVIDENCE', message: '探针拒答' },
        })) as { ontologyReleaseId: string };
        probe.eq('探针返回发布版本', result.ontologyReleaseId, 'REL-PROBE');
        await probe.denied(
          '无角色主体越权写被拒',
          () =>
            harness.invoke(
              'ontology_model_save',
              { modelName: '越权本体', businessDomain: '供应链' },
              harness.actors.guest,
            ),
          { code: ERROR_CODES.PERMISSION_DENIED },
        );
        harness.call({ toolName: 'probe_unchecked', behaviorRef: 'FUNC-99' }, () => ({
          note: '未登记行为记未校验',
        }));
      },
    });

    const report = await runEvalSuite({
      cases: [traceCase],
      evidenceReportPath: 'custom/eval-report.json',
    });
    const item = report.cases[0];
    expect(item?.status).toBe('PASS');
    expect(item?.evidencePath).toBe('custom/eval-report.json#PROBE-TRACE');
    expect(item?.evidence.map((entry) => entry.field)).toEqual([
      ...RUNTIME_TRACE_EVIDENCE_FIELDS,
    ]);
    expect(item?.evidence.every((entry) => entry.satisfied)).toBe(true);
    expect(item?.evidenceSatisfied).toBe(true);
    expect(
      Object.fromEntries(
        item?.evidence.map((entry) => [entry.field, [...entry.observed]]) ?? [],
      ),
    ).toEqual({
      ontologyReleaseId: ['REL-PROBE'],
      schemaDigest: ['SCHEMA-PROBE'],
      artifactDigest: ['ARTIFACT-PROBE'],
      appVersionId: ['APPVER-PROBE'],
      sourceDocId: ['DOC-PROBE'],
      sourceChunkId: ['CHUNK-PROBE'],
      skillId: ['SKILL-PROBE'],
      skillVersionNo: ['9.9.9'],
      objectTypeKeys: ['Supplier'],
      ruleIds: ['R-PROBE'],
      actionKeys: ['ACT-PROBE'],
    });
    expect(item?.trace.summary).toMatchObject({
      callCount: 3,
      okCount: 2,
      failureCount: 1,
      degradedCount: 1,
      refusalCount: 1,
      permissionDecisions: { allowed: 1, denied: 1, unchecked: 1 },
    });
    expect(item?.trace.summary.tools).toEqual([
      'probe_trace',
      'ontology_model_save',
      'probe_unchecked',
    ]);
    expect(item?.trace.summary.behaviors).toContain('FUNC-01');
    expect(item?.trace.summary.behaviors).toContain('FUNC-99');
    expect(item?.failureReasons).toEqual([]);
    expect(report.metrics).toMatchObject({
      total: 1,
      pass: 1,
      fail: 0,
      failGap: 0,
      accuracy: 1,
      executableAccuracy: 1,
      traceabilityTotal: 1,
      traceabilitySatisfied: 1,
      traceabilityRate: 1,
    });

    const markdown = renderEvalMarkdown(report);
    expect(markdown).toContain('权限=允许');
    expect(markdown).toContain('权限=拒绝');
    expect(markdown).toContain('权限=未校验');
    expect(markdown).toContain('降级=探针图降级');
    expect(markdown).toContain('拒答=NO_EVIDENCE（探针拒答）');
    expect(markdown).toContain('错误=PERMISSION_DENIED');
    expect(markdown).toContain('APPVER-PROBE');
  });

  it('observedValues 只取登记字段、去重保序，未登记字段与空串忽略', () => {
    const record = toolTraceEntry({
      toolName: 'probe_record',
      behaviorRef: 'FUNC-01',
      result: {
        ontologyReleaseId: 'REL-1',
        sourceDocId: '',
        ruleId: 'R-1',
        ruleRef: 'R-1',
        actionKey: 'ACT-1',
      },
    });
    expect(observedValues([record], 'ruleIds')).toEqual(['R-1']);
    expect(observedValues([record], 'actionKeys')).toEqual(['ACT-1']);
    expect(observedValues([record], 'ontologyReleaseId')).toEqual(['REL-1']);
    expect(observedValues([record], 'sourceDocId')).toEqual([]);
    expect(observedValues([record], 'appVersionId')).toEqual([]);
    expect(observedValues([record], 'unknownField')).toEqual([]);
    expect(observedValues([], 'ontologyReleaseId')).toEqual([]);
  });

  it('FAIL：断言失败、缺证据、断言与缺证据并存均判 FAIL 并留原文', async () => {
    const assertionReport = await runEvalSuite({
      cases: [
        makeCase({
          id: 'PROBE-FAIL',
          async run(_harness, probe) {
            probe.eq('探针断言', '实际值', '期望值');
          },
        }),
      ],
    });
    const assertionItem = assertionReport.cases[0];
    expect(assertionItem?.status).toBe('FAIL');
    expect(assertionItem?.statusReason).toBe('期望 PASS 但未满足：1 条断言未通过');
    expect(assertionItem?.failureReasons).toEqual([
      '断言未通过：探针断言（期望：期望值；实测：实际值）',
    ]);
    expect(assertionReport.metrics).toMatchObject({
      total: 1,
      pass: 0,
      fail: 1,
      failGap: 0,
      accuracy: 0,
      executableAccuracy: 0,
    });
    expect(renderEvalMarkdown(assertionReport)).toContain('#### 失败原因');

    const missingReport = await runEvalSuite({
      cases: [
        makeCase({
          id: 'PROBE-MISSING',
          requiredEvidence: ['appVersionId'],
          async run(_harness, probe) {
            probe.eq('通过断言', 1, 1);
          },
        }),
      ],
    });
    const missingItem = missingReport.cases[0];
    expect(missingItem?.status).toBe('FAIL');
    expect(missingItem?.statusReason).toBe('期望 PASS 但未满足：缺少证据字段 appVersionId');
    expect(missingItem?.failureReasons).toEqual(['未取到要求的调用链证据字段：appVersionId']);
    expect(missingItem?.evidence).toEqual([
      { field: 'appVersionId', satisfied: false, observed: [] },
    ]);
    expect(missingItem?.evidenceSatisfied).toBe(false);

    const bothReport = await runEvalSuite({
      cases: [
        makeCase({
          id: 'PROBE-BOTH',
          requiredEvidence: ['appVersionId'],
          async run(_harness, probe) {
            probe.eq('双失败断言', 1, 2);
          },
        }),
      ],
    });
    expect(bothReport.cases[0]?.status).toBe('FAIL');
    expect(bothReport.cases[0]?.statusReason).toBe(
      '期望 PASS 但未满足：1 条断言未通过；缺少证据字段 appVersionId',
    );
    expect(bothReport.cases[0]?.failureReasons).toHaveLength(2);
  });

  it('FAIL：执行异常与零断言均不能判定通过', async () => {
    const thrownReport = await runEvalSuite({
      cases: [
        makeCase({
          id: 'PROBE-THROW',
          async run() {
            throw new Error('探针执行炸了');
          },
        }),
        makeCase({
          id: 'PROBE-THROW-STRING',
          async run() {
            throw '字符串异常';
          },
        }),
      ],
    });
    const [thrown, thrownString] = thrownReport.cases;
    expect(thrown?.status).toBe('FAIL');
    expect(thrown?.statusReason).toBe('用例执行异常，无法完成评测：探针执行炸了');
    expect(thrown?.failureReasons).toEqual(['用例执行抛出异常：探针执行炸了']);
    expect(thrown?.trace.summary.callCount).toBe(0);
    expect(thrownString?.status).toBe('FAIL');
    expect(thrownString?.statusReason).toBe('用例执行异常，无法完成评测：字符串异常');
    expect(thrownString?.failureReasons).toEqual(['用例执行抛出异常：字符串异常']);

    const emptyReport = await runEvalSuite({
      cases: [
        makeCase({
          id: 'PROBE-EMPTY',
          async run() {
            // 不产生任何断言
          },
        }),
      ],
    });
    const empty = emptyReport.cases[0];
    expect(empty?.status).toBe('FAIL');
    expect(empty?.statusReason).toBe('用例未产生任何断言，不能判定通过');
    expect(empty?.failureReasons).toEqual(['用例未产生任何断言，不能判定通过']);
    expect(empty?.assertions).toEqual([]);
  });

  it('FAIL_GAP：缺口未闭合按归属登记；无归属记未登记；断言全过或异常判 FAIL', async () => {
    const report = await runEvalSuite({
      cases: [
        makeCase({
          id: 'GAP-OWNER',
          expectedStatus: 'FAIL_GAP',
          gapOwner: '10006',
          requiredEvidence: ['appVersionId'],
          async run(_harness, probe) {
            probe.eq('缺口断言', '未实现', '已实现');
          },
        }),
        makeCase({
          id: 'GAP-NOOWNER',
          expectedStatus: 'FAIL_GAP',
          async run(_harness, probe) {
            probe.eq('无归属断言', true, false);
          },
        }),
        makeCase({
          id: 'GAP-CLOSED',
          expectedStatus: 'FAIL_GAP',
          gapOwner: '10006',
          async run(_harness, probe) {
            probe.eq('看似通过', 1, 1);
          },
        }),
        makeCase({
          id: 'GAP-THROW',
          expectedStatus: 'FAIL_GAP',
          gapOwner: '10007',
          async run() {
            throw new Error('缺口探针异常');
          },
        }),
      ],
    });
    const byId = new Map(report.cases.map((item) => [item.id, item]));

    const owned = byId.get('GAP-OWNER');
    expect(owned?.status).toBe('FAIL_GAP');
    expect(owned?.gapOwner).toBe('10006');
    expect(owned?.statusReason).toBe(
      '缺口未闭合（归属工单 10006）：缺口断言；未伪造 PASS',
    );
    expect(owned?.failureReasons).toEqual([
      '断言未通过：缺口断言（期望：已实现；实测：未实现）',
      '未取到要求的调用链证据字段：appVersionId',
    ]);
    expect(owned?.evidenceSatisfied).toBe(false);

    const unowned = byId.get('GAP-NOOWNER');
    expect(unowned?.status).toBe('FAIL_GAP');
    expect(unowned?.statusReason).toContain('归属工单 未登记');
    expect(unowned?.gapOwner).toBeUndefined();

    const closed = byId.get('GAP-CLOSED');
    expect(closed?.status).toBe('FAIL');
    expect(closed?.statusReason).toContain('缺口可能已闭合');
    expect(closed?.failureReasons[0]).toBe(
      '期望登记缺口（FAIL_GAP）但全部断言通过，需复核用例期望状态',
    );

    const thrownGap = byId.get('GAP-THROW');
    expect(thrownGap?.status).toBe('FAIL');
    expect(thrownGap?.statusReason).toBe('用例执行异常，无法完成评测：缺口探针异常');
    expect(thrownGap?.failureReasons).toEqual(['用例执行抛出异常：缺口探针异常']);

    expect(report.metrics).toMatchObject({
      total: 4,
      pass: 0,
      fail: 2,
      failGap: 2,
      accuracy: 0,
      executableAccuracy: 0,
      traceabilityTotal: 1,
      traceabilitySatisfied: 0,
      traceabilityRate: 0,
    });
    expect(report.gaps).toEqual([
      { owner: '10006', caseIds: ['GAP-OWNER'] },
      { owner: '未登记', caseIds: ['GAP-NOOWNER'] },
    ]);
    const gapsMarkdown = renderEvalGapsMarkdown(report);
    expect(gapsMarkdown).toContain('### GAP-OWNER 正常业务路径（FAIL_GAP）— 归属工单 10006');
    expect(gapsMarkdown).toContain('### GAP-NOOWNER 正常业务路径（FAIL_GAP）— 归属工单 未登记');
    expect(gapsMarkdown).not.toContain('### GAP-CLOSED');
    expect(gapsMarkdown).not.toContain('### GAP-THROW');
    expect(gapsMarkdown).toContain('| 10006 | GAP-OWNER | 1 |');
    expect(gapsMarkdown).toContain('| 未登记 | GAP-NOOWNER | 1 |');
  });

  it('缺口清单在无缺口时给出明确文案', async () => {
    const report = await runEvalSuite({
      cases: [
        makeCase({
          id: 'NO-GAP',
          async run(_harness, probe) {
            probe.eq('通过', 1, 1);
          },
        }),
      ],
    });
    expect(report.gaps).toEqual([]);
    const gapsMarkdown = renderEvalGapsMarkdown(report);
    expect(gapsMarkdown).toContain('当前评测未登记 FAIL_GAP 缺口。');
    expect(gapsMarkdown).not.toContain('## 缺口明细');
    expect(renderEvalMarkdown(report)).toContain('当前评测未登记 FAIL_GAP 缺口。');
  });
});
