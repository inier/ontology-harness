// 插件扩展端到端入口：Node 的类型剥离无法把 .js 说明符改写为 .ts，故统一跑构建产物。
// runPluginDemo 为同步契约（Host 服务与端口均为同步），无需 await。
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runPluginDemo } from '../lib/types/e2e-demo.js';

const outDir = process.argv[2] ?? mkdtempSync(join(tmpdir(), 'plugin-extension-demo-'));
const report = runPluginDemo(outDir);
console.log(`产物目录：${outDir}`);
console.log(`HTML：${report.htmlPath}`);
console.log(`功能块核对 HTML：${report.blocksHtmlPath}`);
console.log(`日志：${report.logPath}`);
console.log(`报告：${report.reportPath}`);
for (const path of report.exportPaths) {
  console.log(`导出：${path}`);
}
process.exitCode = report.exitCode;
