import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { runCli } from './lib/cli.mjs';
import { RUNTIME_VERSION, resolvePlatformEnv } from './lib/env.mjs';
import { verifyNavLifecycle } from './lib/nav-verify.mjs';
import { redactEvidence } from './lib/redact.mjs';

/**
 * 一级导航生命周期验收：对**真机采集的快照**逐阶段判定。
 *
 * 本脚本不开浏览器、不自己造快照。采集在自测步用真实浏览器完成，按下面配方落一份 JSON：
 *   {
 *     "ontology": {
 *       "beforeInstall": { panelRows, shellFixtures },
 *       "afterEnable":   { panelRows, shellFixtures, console, network },
 *       "selected":      { panelRows, activePanelId, panel: { panelId, screenId, subnav, regions }, hash, console, network },
 *       "directAccess":  { 同 selected，但先带 hash 重新加载页面 },
 *       "afterDisable":  { panelRows, shellFixtures, activePanelId, console, network },
 *       "afterReenable": { panelRows, shellFixtures }
 *     },
 *     "knowledge": { 同上 }
 *   }
 * panelRows 取左侧主导航里 sidebar.panellist 投影出的行（id/label/order/ariaCurrent）；
 * 「新会话」「工作区」不是 panellist 行，落进 shellFixtures 的布尔位。
 * 缺任一阶段即判失败——没采到不等于通过。
 */
export async function main({
  env = process.env,
  nodeVersion = process.version,
  log = console.log,
  read = readFileSync,
  mkdir = mkdirSync,
  write = writeFileSync,
  evidenceFile,
  reportFile,
  panels = RUNTIME_VERSION.navPanels,
  expected = RUNTIME_VERSION.expectedNavEntries,
  argv = process.argv,
} = {}) {
  const source = evidenceFile ?? argv[argv.indexOf('--evidence') + 1];
  if (!evidenceFile && !argv.includes('--evidence')) {
    log('用法：node platform/nav-lifecycle.mjs --evidence <真机快照 JSON> [--report <输出路径>]');
    return 1;
  }
  let stagesByPanel;
  try {
    stagesByPanel = JSON.parse(String(read(source, 'utf8')));
  } catch (error) {
    log(`快照不可读或不是合法 JSON（${source}）：${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }

  const checks = [];
  for (const panel of panels) {
    const stages = stagesByPanel?.[panel.panelId];
    if (!stages) {
      checks.push({ name: `nav-lifecycle:${panel.panelId}`, ok: false, detail: `快照缺少 ${panel.panelId} 域的阶段采集` });
      continue;
    }
    for (const item of verifyNavLifecycle(stages, { ...panel, expected })) {
      checks.push({ ...item, name: `${item.name}:${panel.panelId}` });
    }
  }

  const ok = checks.every((item) => item.ok);
  for (const item of checks) {
    log(`${item.ok ? 'PASS' : 'FAIL'} ${item.name} — ${item.detail}`);
  }

  const platformEnv = resolvePlatformEnv({ env, nodeVersion });
  const reportIndex = argv.indexOf('--report');
  const target =
    reportFile ??
    (reportIndex >= 0 ? argv[reportIndex + 1] : path.join(platformEnv.logsDir, 'nav-lifecycle-report.json'));
  mkdir(path.dirname(target), { recursive: true });
  write(target, `${redactEvidence(JSON.stringify({ ok, source, checks }, null, 2))}\n`, 'utf8');
  log(`报告（已脱敏）：${target}`);
  return ok ? 0 : 1;
}

await runCli(import.meta.url, main);