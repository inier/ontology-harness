// 技能管理端到端入口：Node 的类型剥离无法把 .js 说明符改写为 .ts，故统一跑构建产物。
// ctx.skills 的 list/get 是异步契约，故 runSkillDemo 返回 Promise，必须 await。
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runSkillDemo } from '../lib/types/e2e-demo.js';

const outDir = process.argv[2] ?? mkdtempSync(join(tmpdir(), 'skill-management-demo-'));
const report = await runSkillDemo(outDir);
console.log(`产物目录：${outDir}`);
console.log(`HTML：${report.htmlPath}`);
console.log(`端口注入组合 HTML：${report.bindingHtmlPath}`);
console.log(`日志：${report.logPath}`);
console.log(`报告：${report.reportPath}`);
for (const path of report.exportPaths) {
  console.log(`导出：${path}`);
}
process.exitCode = report.exitCode;