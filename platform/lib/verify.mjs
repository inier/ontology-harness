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

export function verifyBootGraph(boot, clientPackages = RUNTIME_VERSION.clientPackages) {
  if (!boot) return check('client-composed', false, '页面未内嵌 __DSH_BOOT__ 启动图');
  const ids = bootEntries(boot).map((entry) => entry.id);
  const missing = clientPackages.filter((id) => !ids.includes(id));
  const ok = missing.length === 0;
  return check(
    'client-composed',
    ok,
    ok
      ? `启动图含 ${clientPackages.join(' / ')}（共 ${ids.length} 行）`
      : `启动图缺少 ${missing.join(', ')}，实际行：${ids.join(', ') || '空'}`,
  );
}

export function verifyComboScript({ status, body, moduleId }) {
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
      ? `${moduleId} 入口产物可加载且按 __ModuleLoader__.load 注册（status=${status}）`
      : `${moduleId} 入口产物不合格（status=${status}，含加载器=${text.includes('__ModuleLoader__')}，含包名=${text.includes(moduleId)}）`,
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

/**
 * 关键装载错误。上游 inactiveEntries 的 stderr 行不含 "plugin" 字样
 * （`<id> (<name>): failed to import` / `dsh: warning: N entry did not activate`），
 * 只按 plugin+error 匹配会把真实装载失败判成通过。
 * 0.4 的 pluginCompatibilityWarning 同样不含 error/failed 字样，须单独匹配。
 */
const CRITICAL_PATTERNS = [
  /failed to import/i,
  /\bentr(?:y|ies) did not activate\b/i,
  /invalid plugin/i,
  /disabled expression failed/i,
  /is incompatible with dsh/i,
];

export function findCriticalPluginErrors(text) {
  return String(text)
    .split(/\r?\n/)
    .filter(
      (line) =>
        CRITICAL_PATTERNS.some((pattern) => pattern.test(line)) ||
        (/plugin/i.test(line) && /\b(error|failed|failure)\b/i.test(line)),
    );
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
    missing.length === 0 ? `${expected.length} 个 Host 工具（ontology_* / kb_* / skill_* / plugin_*）均已注册` : `日志缺少工具：${missing.join(', ')}`,
  );
}

/**
 * 硬性要求 B：工具注册成功不代表 ctx.skills 供料成功——inject 少了 'skills' 时
 * provider 注册会静默失效，故单独核对 Host 的 provider 注册回执。
 */
export function verifySkillProvider(logText, expected = RUNTIME_VERSION.expectedSkillProviders) {
  const text = String(logText);
  const missing = expected.filter((name) => !text.includes(`registered skill provider: ${name}`));
  return check(
    'skill-provider',
    missing.length === 0,
    missing.length === 0
      ? `自定义 SkillProvider ${expected.join(' / ')} 已注册`
      : `日志缺少 SkillProvider 注册回执：${missing.join(', ')}`,
  );
}

export function verifyDumpConfig(
  text,
  rows = [...RUNTIME_VERSION.hostRowIds, ...RUNTIME_VERSION.clientRowIds],
) {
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

/** set-cookie 首个 name=value 对；上游 browser-auth 只铸一个会话 cookie */
export function parseSessionCookie(setCookie) {
  const pair = String(setCookie ?? '').split(',')[0].split(';')[0].trim();
  return /^[^=\s]+=/.test(pair) ? pair : undefined;
}

/**
 * 上游 authorizeIndex（packages/client/connection/src/browser-auth.ts）用
 * `GET /?token=<launchToken>` → 303 + set-cookie → 带 cookie 重取 `./` 的握手。
 * fetch 默认跟随重定向会丢掉 Set-Cookie，必须 redirect:'manual' 手动两步。
 */
export async function fetchAuthenticatedIndex({ baseUrl, token, fetchImpl = fetch }) {
  const pageUrl = new URL(baseUrl);
  if (token) pageUrl.searchParams.set('token', token);
  const probe = await fetchImpl(pageUrl.href, { redirect: 'manual' });
  const cookie = parseSessionCookie(probe.headers?.get?.('set-cookie'));
  if (!cookie) return { response: probe, url: pageUrl.href, cookie: undefined };
  const url = new URL(probe.headers?.get?.('location') || './', pageUrl).href;
  const response = await fetchImpl(url, { redirect: 'manual', headers: { cookie } });
  return { response, url, cookie };
}

/**
 * 真实 HTTP + 日志断言，不依赖浏览器：
 * 页面可达 → 启动图含全部 Client 包 → 各 combo 产物可加载 → 无 skippedBundles / 插件错误
 * → Host 工具注册清单 → 自定义 SkillProvider 注册回执 → 组合树挂载行。
 */
export async function runSmoke({
  baseUrl,
  token,
  platformEnv,
  fetchImpl = fetch,
  read = readFileSync,
  clientPackages = RUNTIME_VERSION.clientPackages,
}) {
  const checks = [];
  const index = await fetchAuthenticatedIndex({ baseUrl, token, fetchImpl });
  const html = await index.response.text();
  checks.push(verifyIndexPage({ status: index.response.status, html }));

  const boot = parseBootGraph(html);
  checks.push(verifyBootGraph(boot, clientPackages));

  const combos = [];
  for (const clientPackage of clientPackages) {
    const entry = findBootEntry(boot, clientPackage);
    if (!entry?.url) {
      combos.push(check('client-bundle', false, `启动图未给出 ${clientPackage} 的产物地址`));
      continue;
    }
    const comboUrl = new URL(entry.url, index.url).href;
    const combo = await fetchImpl(comboUrl, index.cookie ? { headers: { cookie: index.cookie } } : {});
    combos.push(verifyComboScript({ status: combo.status, body: await combo.text(), moduleId: clientPackage }));
  }
  checks.push(
    check(
      'client-bundle',
      combos.every((item) => item.ok),
      combos.map((item) => item.detail).join(' | '),
    ),
  );

  const stderr = readOrEmpty(platformEnv.stderrLog, read);
  const stdout = readOrEmpty(platformEnv.stdoutLog, read);
  checks.push(verifyStartupLog(stderr));
  checks.push(verifyPluginErrors(`${stdout}\n${stderr}`));
  checks.push(verifyToolRegistration(`${stdout}\n${stderr}`));
  checks.push(verifySkillProvider(`${stdout}\n${stderr}`));
  checks.push(verifyDumpConfig(readOrEmpty(platformEnv.dumpConfigFile, read)));

  return { ok: checks.every((item) => item.ok), checks };
}