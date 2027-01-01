// UI 端到端入口：Node 的类型剥离无法把 .js 说明符改写为 .ts，故统一跑构建产物
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runUiDemo } from '../lib/types/ui-demo.js';

const outDir = process.argv[2] ?? mkdtempSync(join(tmpdir(), 'ontology-harness-ui-demo-'));
const report = await runUiDemo(outDir);
console.log(`产物目录：${outDir}`);
console.log(`HTML：${report.htmlPath}`);
console.log(`日志：${report.logPath}`);
console.log(`报告：${report.reportPath}`);
for (const path of report.exportPaths) {
  console.log(`导出：${path}`);
}
process.exitCode = report.exitCode;