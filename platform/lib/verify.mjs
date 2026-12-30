import { readFileSync } from 'node:fs';
import { RUNTIME_VERSION } from './env.mjs';

/** 页面内嵌启动图：`<script>globalThis["__DSH_BOOT__"] = {...}</script>` */
export function parseBootGraph(html) {
  const match = /globalThis\[["']__DSH_BOOT__["']\]\s*=\s*([\s\S]*?)<\/script>/.exec(String(html));
  if (!match) return undefined;
  const raw = match[1].trim().replace(/;+$/, '');
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export function bootEntries(boot) {
  return Array.isArray(boot?.entries) ? boot.entries.filter((entry) => entry && typeof entry.id === 'string') : [];
}

export function findBootEntry(boot, id) {
  return bootEntries(boot).find((entry) => entry.id === id);
}

export function check(name, ok, detail) {
  return { name, ok, detail };
}

export function verifyIndexPage({ status, html }) {
  const ok = status === 200 && /<html/i.test(String(html));
  return check('http-index', ok, ok ? 'Web 首页 200 且返回 HTML' : `首页不可达或非 HTML（status=${status}）`);
}

export function verifyBootGraph(boot, clientPackage = RUNTIME_VERSION.clientPackage) {
  if (!boot) return check('client-composed', false, '页面未内嵌 __DSH_BOOT__ 启动图');
  const ids = bootEntries(boot).map((entry) => entry.id);
  const ok = ids.includes(clientPackage);
  return check(
    'client-composed',
    ok,
    ok ? `启动图含 ${clientPackage}（共 ${ids.length} 行）` : `启动图缺少 ${clientPackage}，实际行：${ids.join(', ') || '空'}`,
  );
}

export function verifyComboScript({ status, body, moduleId = RUNTIME_VERSION.clientPackage }) {
  const text = String(body);
  const ok =
    status === 200 &&
    text.includes('__ModuleLoader__') &&
    text.includes(moduleId) &&
    /loader\.load\(/.test(text);
  return check(
    'client-bundle',
    ok,
    ok
      ? `Client 入口产物可加载且按 __ModuleLoader__.load 注册（status=${status}）`
      : `Client 入口产物不合格（status=${status}，含加载器=${text.includes('__ModuleLoader__')}，含包名=${text.includes(moduleId)}）`,
  );
}

/** 上游 reportSkippedBundles 的 stderr 行：`dsh: skipping profile bundle "<name>": <reason>` */
export function findSkippedBundles(stderrText) {
  const found = [];
  for (const line of String(stderrText).split(/\r?\n/)) {
    const match = /dsh: skipping profile bundle "([^"]+)":\s*(.*)$/.exec(line);
    if (match) found.push({ name: match[1], reason: match[2].trim() });
  }
  return found;
}

export function verifyStartupLog(stderrText) {
  const skipped = findSkippedBundles(stderrText);
  return check(
    'no-skipped-bundles',
    skipped.length === 0,
    skipped.length === 0
      ? '启动日志无 skippedBundles'
      : skipped.map((item) => `${item.name}: ${item.reason}`).join('; '),
  );
}

/** 关键插件错误：同一行同时出现 plugin 与 error/failed 视为装载失败线索 */
export function findCriticalPluginErrors(text) {
  return String(text)
    .split(/\r?\n/)
    .filter((line) => /plugin/i.test(line) && /\b(error|failed|failure)\b/i.test(line));
}

export function verifyPluginErrors(text) {
  const errors = findCriticalPluginErrors(text);
  return check(
    'no-plugin-errors',
    errors.length === 0,
    errors.length === 0 ? '启动日志无插件装载错误' : errors.slice(0, 5).join(' | '),
  );
}

export function verifyToolRegistration(logText, expected = RUNTIME_VERSION.expectedTools) {
  const text = String(logText);
  const missing = expected.filter((name) => !text.includes(name));
  return check(
    'host-tools',
    missing.length === 0,
    missing.length === 0 ? `${expected.length} 个 ontology_* 工具均已注册` : `日志缺少工具：${missing.join(', ')}`,
  );
}

export function verifyDumpConfig(text, rows = [RUNTIME_VERSION.hostRowId, RUNTIME_VERSION.clientRowId]) {
  const content = String(text);
  const missing = rows.filter((row) => !content.includes(row));
  return check(
    'cordis-rows',
    missing.length === 0,
    missing.length === 0 ? `组合树含挂载行 ${rows.join(' / ')}` : `组合树缺少挂载行：${missing.join(', ')}`,
  );
}

function readOrEmpty(file, read) {
  try {
    return read(file, 'utf8');
  } catch {
    return '';
  }
}

/**
 * 真实 HTTP + 日志断言，不依赖浏览器：
 * 页面可达 → 启动图含本包 → combo 产物可加载 → 无 skippedBundles / 插件错误
 * → Host 工具注册清单 → 组合树挂载行。
 */
export async function runSmoke({
  baseUrl,
  token,
  platformEnv,
  fetchImpl = fetch,
  read = readFileSync,
  clientPackage = RUNTIME_VERSION.clientPackage,
}) {
  const checks = [];
  const pageUrl = new URL(baseUrl);
  if (token) pageUrl.searchParams.set('token', token);
  const page = await fetchImpl(pageUrl.href);
  const html = await page.text();
  checks.push(verifyIndexPage({ status: page.status, html }));

  const boot = parseBootGraph(html);
  checks.push(verifyBootGraph(boot, clientPackage));

  const entry = findBootEntry(boot, clientPackage);
  if (entry?.url) {
    const comboUrl = new URL(entry.url, pageUrl).href;
    const combo = await fetchImpl(comboUrl);
    checks.push(verifyComboScript({ status: combo.status, body: await combo.text(), moduleId: clientPackage }));
  } else {
    checks.push(check('client-bundle', false, `启动图未给出 ${clientPackage} 的产物地址`));
  }

  const stderr = readOrEmpty(platformEnv.stderrLog, read);
  const stdout = readOrEmpty(platformEnv.stdoutLog, read);
  checks.push(verifyStartupLog(stderr));
  checks.push(verifyPluginErrors(`${stdout}\n${stderr}`));
  checks.push(verifyToolRegistration(`${stdout}\n${stderr}`));
  checks.push(verifyDumpConfig(readOrEmpty(platformEnv.dumpConfigFile, read)));

  return { ok: checks.every((item) => item.ok), checks };
}