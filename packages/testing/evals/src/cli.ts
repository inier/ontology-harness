/**
 * SUPP-EVAL-03 能力评测命令行入口：
 *   node scripts/eval.mjs [--out <输出目录>] [--case CQ-01,CQ-13]
 * 默认把 JSON / Markdown / 缺口清单写入 artifacts/output/evidence/。
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { EvalCase } from './cases.js';
import {
  EVAL_REPORT_FILES,
  renderEvalGapsMarkdown,
  renderEvalMarkdown,
  runEvalSuite,
  type EvalReport,
} from './runner.js';

export const EVAL_CLI_USAGE = '用法：node scripts/eval.mjs [--out <输出目录>] [--case CQ-01,CQ-13]';

export interface EvalCliArgs {
  readonly outDir?: string;
  readonly only?: readonly string[];
}

export interface EvalCliRunOptions {
  readonly cwd?: string;
  readonly cases?: readonly EvalCase[];
}

export interface EvalCliResult {
  readonly outDir: string;
  readonly jsonPath: string;
  readonly markdownPath: string;
  readonly gapsPath: string;
  readonly exitCode: number;
  readonly report: EvalReport;
}

export function parseEvalCliArgs(argv: readonly string[]): EvalCliArgs {
  let outDir: string | undefined;
  const only: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] as string;
    if (arg === '--out' || arg.startsWith('--out=')) {
      const inline = arg.startsWith('--out=');
      const rawValue = inline ? arg.slice('--out='.length) : argv[index + 1];
      if (!inline) {
        if (rawValue === undefined || rawValue.startsWith('--')) {
          throw new Error(`参数 --out 缺少取值\n${EVAL_CLI_USAGE}`);
        }
        index += 1;
      }
      if (rawValue === undefined || rawValue.trim().length === 0) {
        throw new Error(`参数 --out 缺少取值\n${EVAL_CLI_USAGE}`);
      }
      outDir = rawValue;
      continue;
    }
    if (arg === '--case' || arg.startsWith('--case=')) {
      const inline = arg.startsWith('--case=');
      const rawValue = inline ? arg.slice('--case='.length) : argv[index + 1];
      if (!inline) {
        if (rawValue === undefined || rawValue.startsWith('--')) {
          throw new Error(`参数 --case 缺少取值\n${EVAL_CLI_USAGE}`);
        }
        index += 1;
      }
      if (rawValue === undefined || rawValue.trim().length === 0) {
        throw new Error(`参数 --case 缺少取值\n${EVAL_CLI_USAGE}`);
      }
      const ids = rawValue
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item.length > 0);
      if (ids.length === 0) {
        throw new Error(`参数 --case 需要至少一个用例编号\n${EVAL_CLI_USAGE}`);
      }
      for (const id of ids) {
        if (!only.includes(id)) only.push(id);
      }
      continue;
    }
    throw new Error(`未知参数：${arg}\n${EVAL_CLI_USAGE}`);
  }
  return {
    ...(outDir === undefined ? {} : { outDir }),
    ...(only.length === 0 ? {} : { only }),
  };
}

export function formatSummaryLine(report: EvalReport): string {
  const m = report.metrics;
  return `能力评测完成：共 ${m.total} 条，PASS ${m.pass}，FAIL ${m.fail}，FAIL_GAP ${m.failGap}；正确率 ${(
    m.accuracy * 100
  ).toFixed(1)}%，拒答正确率 ${(m.refusalAccuracy * 100).toFixed(1)}%，越权拦截率 ${(
    m.unauthorizedInterceptionRate * 100
  ).toFixed(1)}%，调用链追溯率 ${(m.traceabilityRate * 100).toFixed(1)}%`;
}

export async function runEvalCli(
  argv: readonly string[],
  options: EvalCliRunOptions = {},
): Promise<EvalCliResult> {
  const parsed = parseEvalCliArgs(argv);
  const cwd = options.cwd ?? process.cwd();
  const outDir = path.resolve(cwd, parsed.outDir ?? path.join('artifacts', 'output', 'evidence'));
  const evidenceReportPath = `${path.basename(outDir)}/${EVAL_REPORT_FILES.json}`;
  const report = await runEvalSuite({
    ...(options.cases === undefined ? {} : { cases: options.cases }),
    ...(parsed.only === undefined ? {} : { only: parsed.only }),
    evidenceReportPath,
  });
  mkdirSync(outDir, { recursive: true });
  const jsonPath = path.join(outDir, EVAL_REPORT_FILES.json);
  const markdownPath = path.join(outDir, EVAL_REPORT_FILES.markdown);
  const gapsPath = path.join(outDir, EVAL_REPORT_FILES.gaps);
  writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  writeFileSync(markdownPath, renderEvalMarkdown(report), 'utf8');
  writeFileSync(gapsPath, renderEvalGapsMarkdown(report), 'utf8');
  const exitCode = report.metrics.fail > 0 ? 1 : 0;
  console.log(formatSummaryLine(report));
  console.log(`评测报告（JSON）：${jsonPath}`);
  console.log(`评测报告（Markdown）：${markdownPath}`);
  console.log(`缺口清单：${gapsPath}`);
  return { outDir, jsonPath, markdownPath, gapsPath, exitCode, report };
}
