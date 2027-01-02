import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  EVAL_REPORT_FILES,
  formatSummaryLine,
  parseEvalCliArgs,
  runEvalCli,
  type EvalCase,
  type EvalReport,
} from '../src/index.js';

const tempDirs: string[] = [];

function makeTmpDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'ontology-evals-cli-'));
  tempDirs.push(dir);
  return dir;
}

function makeCase(patch: {
  readonly id: string;
  readonly run: EvalCase['run'];
  readonly expectedStatus?: EvalCase['expectedStatus'];
  readonly gapOwner?: string;
  readonly requiredEvidence?: readonly string[];
}): EvalCase {
  return {
    id: patch.id,
    category: '正常业务路径',
    question: 'CLI 探针用例',
    expect: '验证评测命令行入口写出报告与退出码',
    forbidden: '无',
    requiredEvidence: patch.requiredEvidence ?? [],
    sourceRef: 'cli.test.ts',
    expectedStatus: patch.expectedStatus ?? 'PASS',
    ...(patch.gapOwner === undefined ? {} : { gapOwner: patch.gapOwner }),
    run: patch.run,
  };
}

const cliCases: readonly EvalCase[] = [
  makeCase({
    id: 'CLI-PASS',
    requiredEvidence: ['ontologyReleaseId'],
    run(harness, probe) {
      const result = harness.call({ toolName: 'probe_trace', behaviorRef: 'FUNC-01' }, () => ({
        ontologyReleaseId: 'REL-CLI',
      })) as { ontologyReleaseId: string };
      probe.eq('返回发布版本', result.ontologyReleaseId, 'REL-CLI');
      return Promise.resolve();
    },
  }),
  makeCase({
    id: 'CLI-GAP',
    expectedStatus: 'FAIL_GAP',
    gapOwner: '10006',
    requiredEvidence: ['appVersionId'],
    run(_harness, probe) {
      probe.eq('缺口探针', 1, 2);
      return Promise.resolve();
    },
  }),
];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  }
});

describe('SUPP-EVAL-03 评测命令行参数解析', () => {
  it('解析 --out 与 --case 的分离/等号写法并合并去重', () => {
    expect(parseEvalCliArgs([])).toEqual({});
    expect(
      parseEvalCliArgs(['--out', 'custom-dir', '--case', 'CQ-01, CQ-13', '--case=CQ-18']),
    ).toEqual({ outDir: 'custom-dir', only: ['CQ-01', 'CQ-13', 'CQ-18'] });
    expect(parseEvalCliArgs(['--out=out/evidence', '--case= CQ-01 ,, CQ-01 '])).toEqual({
      outDir: 'out/evidence',
      only: ['CQ-01'],
    });
  });

  it('缺取值、空值、空编号、未知参数与位置参数均给出中文用法报错', () => {
    expect(() => parseEvalCliArgs(['--out'])).toThrow('参数 --out 缺少取值');
    expect(() => parseEvalCliArgs(['--out', '--case', 'CQ-01'])).toThrow('参数 --out 缺少取值');
    expect(() => parseEvalCliArgs(['--out=   '])).toThrow('参数 --out 缺少取值');
    expect(() => parseEvalCliArgs(['--case'])).toThrow('参数 --case 缺少取值');
    expect(() => parseEvalCliArgs(['--case', '--out', 'x'])).toThrow('参数 --case 缺少取值');
    expect(() => parseEvalCliArgs(['--case='])).toThrow('参数 --case 缺少取值');
    expect(() => parseEvalCliArgs(['--case', ',,'])).toThrow('参数 --case 需要至少一个用例编号');
    expect(() => parseEvalCliArgs(['--unknown'])).toThrow('未知参数：--unknown');
    expect(() => parseEvalCliArgs(['positional'])).toThrow('未知参数：positional');
    expect(() => parseEvalCliArgs(['--out'])).toThrow('用法：node scripts/eval.mjs');
  });
});

describe('SUPP-EVAL-03 评测命令行运行、报告落盘与退出码', () => {
  it('缺省输出到 artifacts/output/evidence 并写出 JSON / Markdown / 缺口清单', async () => {
    const cwd = makeTmpDir();
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    let logs = '';
    const result = await runEvalCli([], { cwd, cases: cliCases }).finally(() => {
      logs = logSpy.mock.calls.map((call) => String(call[0])).join('\n');
      logSpy.mockRestore();
    });
    const expectedOutDir = path.join(cwd, 'artifacts', 'output', 'evidence');
    expect(result.outDir).toBe(expectedOutDir);
    expect(result.exitCode).toBe(0);
    expect(result.jsonPath).toBe(path.join(expectedOutDir, EVAL_REPORT_FILES.json));
    expect(result.markdownPath).toBe(path.join(expectedOutDir, EVAL_REPORT_FILES.markdown));
    expect(result.gapsPath).toBe(path.join(expectedOutDir, EVAL_REPORT_FILES.gaps));
    expect(existsSync(result.jsonPath)).toBe(true);
    expect(existsSync(result.markdownPath)).toBe(true);
    expect(existsSync(result.gapsPath)).toBe(true);

    const rawJson = readFileSync(result.jsonPath, 'utf8');
    expect(rawJson.endsWith('\n')).toBe(true);
    const parsed = JSON.parse(rawJson) as EvalReport;
    expect(parsed.caseCount).toBe(2);
    expect(parsed.cases.map((item) => item.id)).toEqual(['CLI-PASS', 'CLI-GAP']);
    expect(parsed.cases[0]?.evidencePath).toBe('evidence/eval-report.json#CLI-PASS');
    expect(parsed.cases[1]?.evidencePath).toBe('evidence/eval-report.json#CLI-GAP');
    expect(parsed.metrics).toMatchObject({
      total: 2,
      pass: 1,
      fail: 0,
      failGap: 1,
      accuracy: 0.5,
      executableAccuracy: 1,
      refusalTotal: 0,
      refusalAccuracy: 0,
      unauthorizedTotal: 0,
      unauthorizedInterceptionRate: 0,
      traceabilityTotal: 2,
      traceabilitySatisfied: 1,
      traceabilityRate: 0.5,
    });
    expect(parsed.gaps).toEqual([{ owner: '10006', caseIds: ['CLI-GAP'] }]);
    expect(readFileSync(result.markdownPath, 'utf8')).toContain(
      '### CLI-PASS 正常业务路径 — PASS',
    );
    expect(readFileSync(result.gapsPath, 'utf8')).toContain(
      '### CLI-GAP 正常业务路径（FAIL_GAP）— 归属工单 10006',
    );

    expect(logs).toContain('能力评测完成：共 2 条，PASS 1，FAIL 0，FAIL_GAP 1');
    expect(logs).toContain('正确率 50.0%');
    expect(logs).toContain(`评测报告（JSON）：${result.jsonPath}`);
    expect(logs).toContain(`评测报告（Markdown）：${result.markdownPath}`);
    expect(logs).toContain(`缺口清单：${result.gapsPath}`);
    expect(formatSummaryLine(result.report)).toContain('能力评测完成：共 2 条');
  });

  it('支持 --out 与 --case 筛选，证据锚点跟随输出目录名', async () => {
    const cwd = makeTmpDir();
    const outDir = path.join(cwd, 'custom-out');
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const result = await runEvalCli(['--out', outDir, '--case', 'CLI-GAP'], {
      cases: cliCases,
    }).finally(() => logSpy.mockRestore());
    expect(result.outDir).toBe(outDir);
    expect(result.exitCode).toBe(0);
    expect(result.report.caseCount).toBe(1);
    expect(result.report.cases.map((item) => item.id)).toEqual(['CLI-GAP']);
    expect(result.report.cases[0]?.evidencePath).toBe('custom-out/eval-report.json#CLI-GAP');
    expect(result.report.categories).toHaveLength(8);
    for (const file of Object.values(EVAL_REPORT_FILES)) {
      expect(existsSync(path.join(outDir, file)), file).toBe(true);
    }
  });

  it('存在 FAIL 用例时退出码为 1，未知编号在落盘前抛错', async () => {
    const cwd = makeTmpDir();
    const failingCase = makeCase({
      id: 'CLI-FAIL',
      run(_harness, probe) {
        probe.eq('必失败断言', 1, 2);
        return Promise.resolve();
      },
    });
    const outDir = path.join(cwd, 'fail-out');
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const result = await runEvalCli(['--out', outDir, '--case=CLI-FAIL'], {
      cases: [failingCase],
    }).finally(() => logSpy.mockRestore());
    expect(result.exitCode).toBe(1);
    expect(result.report.metrics.fail).toBe(1);
    expect(result.report.cases[0]?.status).toBe('FAIL');
    expect(existsSync(result.gapsPath)).toBe(true);

    await expect(
      runEvalCli(['--out', path.join(cwd, 'never'), '--case', 'CQ-99'], { cases: cliCases }),
    ).rejects.toThrow('未知评测用例：CQ-99');
    expect(existsSync(path.join(cwd, 'never'))).toBe(false);
  });

  it('启动脚本薄封装指向构建产物 CLI', () => {
    const source = readFileSync(new URL('../scripts/eval.mjs', import.meta.url), 'utf8');
    expect(source).toContain("from '../lib/types/cli.js'");
    expect(source).toContain('runEvalCli(process.argv.slice(2))');
    expect(source).toContain('process.exitCode');
  });
});
