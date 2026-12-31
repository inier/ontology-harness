import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { runCli } from './lib/cli.mjs';
import { resolvePlatformEnv } from './lib/env.mjs';
import { readState } from './lib/process.mjs';
import { parseReadyLine } from './lib/ready.mjs';
import { redactEvidence } from './lib/redact.mjs';
import { runSmoke } from './lib/verify.mjs';

export async function main({
  env = process.env,
  nodeVersion = process.version,
  log = console.log,
  read = readFileSync,
  mkdir = mkdirSync,
  write = writeFileSync,
  fetchImpl = fetch,
  smoke = runSmoke,
  readState: readStateImpl = readState,
  reportFile,
} = {}) {
  const platformEnv = resolvePlatformEnv({ env, nodeVersion });
  const state = readStateImpl(platformEnv.stateFile, { read });
  if (!state) {
    log('平台未启动（无状态文件），请先执行 pnpm platform:start');
    return 1;
  }

  let stdout = '';
  try {
    stdout = read(platformEnv.stdoutLog, 'utf8');
  } catch {
    stdout = '';
  }
  const ready = parseReadyLine(stdout);
  const baseUrl = ready?.origin ?? state.url;
  const report = await smoke({
    baseUrl,
    token: ready?.token,
    platformEnv,
    fetchImpl,
    read,
  });

  for (const item of report.checks) {
    log(`${item.ok ? 'PASS' : 'FAIL'} ${item.name} — ${item.detail}`);
  }

  const target = reportFile ?? path.join(platformEnv.logsDir, 'smoke-report.json');
  mkdir(path.dirname(target), { recursive: true });
  write(
    target,
    `${redactEvidence(JSON.stringify({ ok: report.ok, baseUrl, checks: report.checks }, null, 2), [ready?.token])}\n`,
    'utf8',
  );
  log(`报告（已脱敏）：${target}`);
  return report.ok ? 0 : 1;
}

await runCli(import.meta.url, main);