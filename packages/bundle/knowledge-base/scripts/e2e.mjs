// 知识库端到端入口：Node 的类型剥离无法把 .js 说明符改写为 .ts，故统一跑构建产物
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runKbDemo } from '../lib/types/e2e-demo.js';

const outDir = process.argv[2] ?? mkdtempSync(join(tmpdir(), 'knowledge-base-demo-'));
const report = await runKbDemo(outDir);
console.log(`产物目录：${outDir}`);
console.log(`HTML：${report.htmlPath}`);
console.log(`ABox HTML：${report.aboxHtmlPath}`);
console.log(`日志：${report.logPath}`);
console.log(`报告：${report.reportPath}`);
for (const path of report.exportPaths) {
  console.log(`导出：${path}`);
}
process.exitCode = report.exitCode;
