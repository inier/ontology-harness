import { describe, expect, it, vi } from 'vitest';
import {
  bootEntries,
  fetchAuthenticatedIndex,
  parseSessionCookie,
  findBootEntry,
  findCriticalPluginErrors,
  findSkippedBundles,
  parseBootGraph,
  runSmoke,
  verifyBootGraph,
  verifyComboScript,
  verifyDumpConfig,
  verifyIndexPage,
  verifyPluginErrors,
  verifySkillProvider,
  verifyStartupLog,
  verifyToolRegistration,
} from '../lib/verify.mjs';
import { RUNTIME_VERSION } from '../lib/env.mjs';

const CLIENTS = RUNTIME_VERSION.clientPackages;
const CLIENT = CLIENTS[0];
const CLIENT_KB = CLIENTS[1];
const CLIENT_SKILL = CLIENTS[2];
const CLIENT_PLUGIN = CLIENTS[3];
const boot = {
  rev: 'rev-1',
  entries: [
    { id: '@deepseek-ai/dsh-web-app', url: 'plugins/??web/client.js&rev=a', rev: 'a' },
    ...CLIENTS.map((id, index) => ({ id, url: `plugins/??${id}/client.js&rev=${index}`, rev: String(index) })),
  ],
  batches: [],
};
const html = `<html><head><script>globalThis["__DSH_BOOT__"] = ${JSON.stringify(boot)}</script></head><body></body></html>`;
function comboBodyFor(moduleId: string) {
  return `;(function () {
  var MODULE_ID = "${moduleId}";
  function factory(require) { var module = { exports: {} }; return module.exports; }
  var loader = globalThis.__ModuleLoader__;
  loader.load({ id: MODULE_ID, factory: factory });
})();`;
}
const comboBody = comboBodyFor(CLIENT);
const toolLine = [
  `ontology-modeling: registered tools: ${RUNTIME_VERSION.expectedTools.filter((name) => name.startsWith('ontology_')).join(', ')}`,
  `knowledge-base: registered tools: ${RUNTIME_VERSION.expectedTools.filter((name) => name.startsWith('kb_')).join(', ')}`,
  `skill-management: registered tools: ${RUNTIME_VERSION.expectedTools.filter((name) => name.startsWith('skill_')).join(', ')}`,
  `plugin-extension: registered tools: ${RUNTIME_VERSION.expectedTools.filter((name) => name.startsWith('plugin_')).join(', ')}`,
].join('\n');
const providerLine = RUNTIME_VERSION.expectedSkillProviders
  .map((name) => `skill-management: registered skill provider: ${name}`)
  .join('\n');
const dump = [...RUNTIME_VERSION.hostRowIds, ...RUNTIME_VERSION.clientRowIds]
  .map((row) => `- id: ${row}`)
  .join('\n');

const platformEnv = {
  stdoutLog: '/logs/out.log',
  stderrLog: '/logs/err.log',
  dumpConfigFile: '/logs/dump.yml',
};

function reader(files: Record<string, string>) {
  return (file: string) => {
    const content = files[file];
    if (content === undefined) throw new Error('ENOENT');
    return content;
  };
}

function fetcher(routes: { page: { status: number; body: string }; combo?: { status: number; body?: string } }) {
  return vi.fn(async (url: string) => {
    if (!url.includes('/plugins/')) {
      return { status: routes.page.status, text: async () => routes.page.body };
    }
    if (!routes.combo) throw new Error(`未预期的请求：${url}`);
    const moduleId = CLIENTS.find((id) => url.includes(id)) ?? CLIENT;
    return { status: routes.combo.status, text: async () => routes.combo?.body ?? comboBodyFor(moduleId) };
  });
}

const okRoutes = {
  page: { status: 200, body: html },
  combo: { status: 200 },
};
const okFiles = {
  '/logs/out.log': `${toolLine}\n${providerLine}`,
  '/logs/err.log': 'dsh web: listening on 127.0.0.1 over plain HTTP',
  '/logs/dump.yml': dump,
};

describe('启动图解析', () => {
  it('从页面内嵌脚本解析 entries', () => {
    const parsed = parseBootGraph(html);
    expect(bootEntries(parsed).map((entry) => entry.id)).toContain(CLIENT);
    expect(findBootEntry(parsed, CLIENT)?.url).toContain('plugins/??');
    expect(findBootEntry(parsed, 'missing')).toBeUndefined();
  });

  it('缺失/损坏/非对象都返回 undefined', () => {
    expect(parseBootGraph('<html></html>')).toBeUndefined();
    expect(parseBootGraph('<script>globalThis["__DSH_BOOT__"] = {bad}</script>')).toBeUndefined();
    expect(parseBootGraph('<script>globalThis["__DSH_BOOT__"] = 42</script>')).toBeUndefined();
    expect(bootEntries(undefined)).toEqual([]);
    expect(bootEntries({ entries: [null, { id: 1 }, { id: 'ok' }] }).map((e) => e.id)).toEqual(['ok']);
  });

  it('容忍尾随分号与单引号写法', () => {
    const variant = `<script>globalThis['__DSH_BOOT__'] = ${JSON.stringify(boot)};</script>`;
    expect(parseBootGraph(variant)).toMatchObject({ rev: 'rev-1' });
  });
});

describe('单项断言', () => {
  it('首页 200 且 HTML 才通过', () => {
    expect(verifyIndexPage({ status: 200, html }).ok).toBe(true);
    expect(verifyIndexPage({ status: 500, html }).ok).toBe(false);
    expect(verifyIndexPage({ status: 200, html: 'not html' }).ok).toBe(false);
  });

  it('启动图必须含全部 Client 包（D1+D2+D3+D5）', () => {
    expect(verifyBootGraph(boot).ok).toBe(true);
    expect(verifyBootGraph(undefined).detail).toContain('__DSH_BOOT__');
    const without = { entries: [{ id: 'other' }] };
    expect(verifyBootGraph(without).ok).toBe(false);
    expect(verifyBootGraph(without).detail).toContain('other');
    const onlyOntology = verifyBootGraph({ entries: [{ id: CLIENT }] });
    expect(onlyOntology.ok).toBe(false);
    expect(onlyOntology.detail).toContain(CLIENT_KB);
    expect(onlyOntology.detail).toContain(CLIENT_SKILL);
    expect(onlyOntology.detail).toContain(CLIENT_PLUGIN);
  });

  it('combo 产物必须可取回且按加载器契约注册', () => {
    expect(verifyComboScript({ status: 200, body: comboBody, moduleId: CLIENT }).ok).toBe(true);
    expect(verifyComboScript({ status: 404, body: comboBody, moduleId: CLIENT }).ok).toBe(false);
    expect(verifyComboScript({ status: 200, body: 'console.log(1)', moduleId: CLIENT }).ok).toBe(false);
    expect(verifyComboScript({ status: 200, body: comboBody.replace(CLIENT, 'other'), moduleId: CLIENT }).ok).toBe(false);
    expect(verifyComboScript({ status: 200, body: comboBody, moduleId: CLIENT_KB }).ok).toBe(false);
    expect(verifyComboScript({ status: 200, body: comboBodyFor(CLIENT_KB), moduleId: CLIENT_KB }).ok).toBe(true);
  });

  it('skippedBundles 行被逐条提取', () => {
    const stderr = [
      'noise',
      'dsh: skipping profile bundle "@ontology-harness/ontology-harness-bundle": peer mismatch',
      'dsh: skipping profile bundle "x": broken',
    ].join('\n');
    const skipped = findSkippedBundles(stderr);
    expect(skipped).toHaveLength(2);
    expect(skipped[0]).toEqual({ name: '@ontology-harness/ontology-harness-bundle', reason: 'peer mismatch' });
    expect(verifyStartupLog(stderr).ok).toBe(false);
    expect(verifyStartupLog('clean').ok).toBe(true);
  });

  it('插件错误线索按同行共现判定', () => {
    expect(findCriticalPluginErrors('plugin "x" failed to load')).toHaveLength(1);
    expect(findCriticalPluginErrors('plugin "x" loaded')).toHaveLength(0);
    expect(verifyPluginErrors('plugin error').ok).toBe(false);
    expect(verifyPluginErrors('all good').ok).toBe(true);
  });

  it('上游 inactiveEntries 的真实 stderr 不含 plugin 字样，也必须判失败', () => {
    const real = [
      'dsh: warning: 1 entry did not activate',
      'ui-ontology (@ontology-harness/ui-ontology): failed to import',
    ].join('\n');
    expect(findCriticalPluginErrors(real)).toHaveLength(2);
    const verdict = verifyPluginErrors(real);
    expect(verdict.ok).toBe(false);
    expect(verdict.detail).toContain('failed to import');
    expect(findCriticalPluginErrors('dsh: warning: 2 entries did not activate')).toHaveLength(1);
    expect(findCriticalPluginErrors('invalid plugin, expect function or object with an "apply" method')).toHaveLength(1);
    expect(findCriticalPluginErrors('disabled expression failed')).toHaveLength(1);
    expect(verifyPluginErrors('dsh web: listening on 127.0.0.1 over plain HTTP').ok).toBe(true);
  });

  it('0.4 版本不兼容告警不含 error/failed 字样，也必须判失败', () => {
    const warning =
      'Plugin @ontology-harness/ui-knowledge@0.1.0 is incompatible with dsh 0.4.0-rc.2: requirements {"@deepseek-ai/dsh":"^0.2.0"}. '
      + 'Running it may cause crashes or data loss. Exact-version exemption: not active.';
    expect(findCriticalPluginErrors(warning)).toHaveLength(1);
    const verdict = verifyPluginErrors(warning);
    expect(verdict.ok).toBe(false);
    expect(verdict.detail).toContain('incompatible');
    expect(findCriticalPluginErrors('Plugin x@1.0.0 loaded on dsh 0.4.0-rc.2')).toHaveLength(0);
  });

  it('0.4 浏览器端 boot 审计的 required-throw 与 warning 两种文案都命中', () => {
    for (const line of [
      'web boot: 1 required entry did not activate',
      'web boot: 2 required entries did not activate',
      'web boot: warning: 1 entry did not activate',
      'web boot: warning: 3 entries did not activate',
    ]) {
      expect(findCriticalPluginErrors(line)).toHaveLength(1);
      expect(verifyPluginErrors(line).ok).toBe(false);
    }
  });

  it('工具清单缺项即失败（ontology_* / kb_* / skill_* / plugin_* 都要齐）', () => {
    expect(verifyToolRegistration(toolLine).ok).toBe(true);
    const partial = verifyToolRegistration('ontology_model_save');
    expect(partial.ok).toBe(false);
    expect(partial.detail).toContain('ontology_asset_query');
    expect(partial.detail).toContain('kb_search');
    expect(partial.detail).toContain('skill_catalog_export');
    expect(partial.detail).toContain('plugin_status_export');
    const ontologyOnly = verifyToolRegistration(toolLine.split('\n')[0]);
    expect(ontologyOnly.ok).toBe(false);
    expect(ontologyOnly.detail).toContain('kb_save');
    expect(ontologyOnly.detail).toContain('skill_import');
    expect(ontologyOnly.detail).toContain('plugin_bundle_list');
    expect(verifyToolRegistration(toolLine).detail).toContain(String(RUNTIME_VERSION.expectedTools.length));
  });

  it('工具齐备但 provider 注册回执缺失时，skill-provider 仍判失败', () => {
    expect(verifySkillProvider(providerLine).ok).toBe(true);
    expect(verifySkillProvider(providerLine).detail).toContain(RUNTIME_VERSION.expectedSkillProviders[0]);
    const toolsOnly = verifySkillProvider(toolLine);
    expect(toolsOnly.ok).toBe(false);
    expect(toolsOnly.detail).toContain('ontology-harness-skills');
    expect(verifySkillProvider('skill-management: registered skill provider: other').ok).toBe(false);
    expect(verifySkillProvider('').ok).toBe(false);
  });

  it('组合树必须含 D1+D2+D3+D5 八条挂载行', () => {
    expect(verifyDumpConfig(dump).ok).toBe(true);
    expect(verifyDumpConfig('- id: ontology-modeling').detail).toContain('ui-ontology');
    const d1Only = verifyDumpConfig(['- id: ontology-modeling', '- id: ui-ontology'].join('\n'));
    expect(d1Only.ok).toBe(false);
    expect(d1Only.detail).toContain('knowledge-base');
    expect(d1Only.detail).toContain('ui-knowledge');
    expect(d1Only.detail).toContain('skill-management');
    expect(d1Only.detail).toContain('ui-skill');
    expect(d1Only.detail).toContain('plugin-extension');
    expect(d1Only.detail).toContain('ui-plugin');
    const withoutSkill = verifyDumpConfig(
      [...RUNTIME_VERSION.hostRowIds, ...RUNTIME_VERSION.clientRowIds]
        .filter((row) => row !== 'skill-management' && row !== 'ui-skill')
        .map((row) => `- id: ${row}`)
        .join('\n'),
    );
    expect(withoutSkill.ok).toBe(false);
    expect(withoutSkill.detail).toBe('组合树缺少挂载行：skill-management, ui-skill');
    const withoutPlugin = verifyDumpConfig(
      [...RUNTIME_VERSION.hostRowIds, ...RUNTIME_VERSION.clientRowIds]
        .filter((row) => row !== 'plugin-extension' && row !== 'ui-plugin')
        .map((row) => `- id: ${row}`)
        .join('\n'),
    );
    expect(withoutPlugin.ok).toBe(false);
    expect(withoutPlugin.detail).toBe('组合树缺少挂载行：plugin-extension, ui-plugin');
  });
});

describe('smoke 编排', () => {
  it('全部断言通过', async () => {
    const report = await runSmoke({
      baseUrl: 'http://127.0.0.1:3080/',
      token: 'secret',
      platformEnv,
      fetchImpl: fetcher(okRoutes),
      read: reader(okFiles),
    });
    expect(report.ok).toBe(true);
    expect(report.checks.map((item) => item.name)).toEqual([
      'http-index',
      'client-composed',
      'client-bundle',
      'no-skipped-bundles',
      'no-plugin-errors',
      'host-tools',
      'skill-provider',
      'cordis-rows',
    ]);
  });

  it('四个 Client 入口各自取回 combo 产物', async () => {
    const impl = fetcher(okRoutes);
    const report = await runSmoke({
      baseUrl: 'http://127.0.0.1:3080/',
      token: 'secret',
      platformEnv,
      fetchImpl: impl,
      read: reader(okFiles),
    });
    expect(report.ok).toBe(true);
    const comboUrls = impl.mock.calls.map(([url]) => String(url)).filter((url) => url.includes('/plugins/'));
    expect(comboUrls).toHaveLength(CLIENTS.length);
    for (const id of CLIENTS) {
      expect(comboUrls.some((url) => url.includes(id))).toBe(true);
    }
    expect(report.checks.find((item) => item.name === 'client-bundle')?.detail).toContain(CLIENT_KB);
    expect(report.checks.find((item) => item.name === 'client-bundle')?.detail).toContain(CLIENT_PLUGIN);
  });

  it('任一 Client 产物不可取回即整体失败', async () => {
    const impl = vi.fn(async (url: string) => {
      if (url.includes('/plugins/')) {
        const moduleId = CLIENTS.find((id) => url.includes(id)) ?? CLIENT;
        return {
          status: moduleId === CLIENT_KB ? 404 : 200,
          text: async () => comboBodyFor(moduleId),
        };
      }
      return { status: 200, text: async () => html };
    });
    const report = await runSmoke({
      baseUrl: 'http://127.0.0.1:3080/',
      platformEnv,
      fetchImpl: impl,
      read: reader(okFiles),
    });
    expect(report.ok).toBe(false);
    const combo = report.checks.find((item) => item.name === 'client-bundle');
    expect(combo?.ok).toBe(false);
    expect(combo?.detail).toContain(CLIENT_KB);
  });

  it('启动图缺本包时 combo 断言也失败', async () => {
    const otherHtml = '<html><script>globalThis["__DSH_BOOT__"] = {"entries":[]}</script></html>';
    const report = await runSmoke({
      baseUrl: 'http://127.0.0.1:3080/',
      platformEnv,
      fetchImpl: fetcher({ page: { status: 200, body: otherHtml } }),
      read: reader(okFiles),
    });
    expect(report.ok).toBe(false);
    expect(report.checks.find((item) => item.name === 'client-bundle')?.detail).toContain('产物地址');
  });

  it('首页不可达 / 日志缺失都会失败', async () => {
    const report = await runSmoke({
      baseUrl: 'http://127.0.0.1:3080/',
      platformEnv,
      fetchImpl: fetcher({
        page: { status: 503, body: 'down' },
        combo: { status: 200, body: comboBody },
      }),
      read: reader({}),
    });
    expect(report.ok).toBe(false);
    expect(report.checks.find((item) => item.name === 'http-index')?.ok).toBe(false);
    expect(report.checks.find((item) => item.name === 'host-tools')?.ok).toBe(false);
    expect(report.checks.find((item) => item.name === 'skill-provider')?.ok).toBe(false);
    expect(report.checks.find((item) => item.name === 'cordis-rows')?.ok).toBe(false);
  });

  it('ctx.skills 供料静默失效时 smoke 整体失败（工具断言仍通过）', async () => {
    const report = await runSmoke({
      baseUrl: 'http://127.0.0.1:3080/',
      platformEnv,
      fetchImpl: fetcher(okRoutes),
      read: reader({ ...okFiles, '/logs/out.log': toolLine }),
    });
    expect(report.ok).toBe(false);
    expect(report.checks.find((item) => item.name === 'host-tools')?.ok).toBe(true);
    expect(report.checks.find((item) => item.name === 'skill-provider')?.ok).toBe(false);
  });

  it('skippedBundles 存在即整体失败', async () => {
    const report = await runSmoke({
      baseUrl: 'http://127.0.0.1:3080/',
      platformEnv,
      fetchImpl: fetcher(okRoutes),
      read: reader({ ...okFiles, '/logs/err.log': 'dsh: skipping profile bundle "x": reason' }),
    });
    expect(report.ok).toBe(false);
    expect(report.checks.find((item) => item.name === 'no-skipped-bundles')?.ok).toBe(false);
  });
});
describe('Web 鉴权握手（上游 browser-auth.authorizeIndex）', () => {
  const COOKIE = 'dsh-auth-abc=payload';

  it('set-cookie 只取首个 name=value 对', () => {
    expect(parseSessionCookie(`${COOKIE}; HttpOnly; SameSite=Strict; Path=/`)).toBe(COOKIE);
    expect(parseSessionCookie(`${COOKIE}; Expires=Wed, 21 Oct 2026 07:28:00 GMT`)).toBe(COOKIE);
    expect(parseSessionCookie(undefined)).toBeUndefined();
    expect(parseSessionCookie('')).toBeUndefined();
    expect(parseSessionCookie('novalue')).toBeUndefined();
  });

  function authFetcher({ minted }: { minted: boolean }) {
    const calls: { url: string; init: Record<string, unknown> }[] = [];
    const impl = vi.fn(async (url: string, init: Record<string, unknown> = {}) => {
      calls.push({ url, init });
      if (url.includes('/plugins/')) {
        const moduleId = CLIENTS.find((id) => url.includes(id)) ?? CLIENT;
        return { status: 200, text: async () => comboBodyFor(moduleId), headers: { get: () => null } };
      }
      if (new URL(url).searchParams.has('token')) {
        return {
          status: minted ? 303 : 401,
          text: async () => '',
          headers: {
            get: (name: string) =>
              name === 'set-cookie' && minted ? `${COOKIE}; HttpOnly; Path=/` : name === 'location' && minted ? './' : null,
          },
        };
      }
      const cookie = (init.headers as Record<string, string> | undefined)?.cookie;
      return {
        status: cookie === COOKIE ? 200 : 401,
        text: async () => (cookie === COOKIE ? html : 'dsh web authentication required'),
        headers: { get: () => null },
      };
    });
    return { impl, calls };
  }

  it('token 换 cookie 后带 cookie 重取清洁地址', async () => {
    const { impl, calls } = authFetcher({ minted: true });
    const result = await fetchAuthenticatedIndex({
      baseUrl: 'http://127.0.0.1:3080/',
      token: 'launch-token',
      fetchImpl: impl,
    });
    expect(result.cookie).toBe(COOKIE);
    expect(result.url).toBe('http://127.0.0.1:3080/');
    expect(result.response.status).toBe(200);
    expect(calls[0].url).toContain('token=launch-token');
    expect(calls[0].init.redirect).toBe('manual');
    expect(calls[1].init).toMatchObject({ redirect: 'manual', headers: { cookie: COOKIE } });
  });

  it('未铸出 cookie 时原样返回 401，不伪造通过', async () => {
    const { impl, calls } = authFetcher({ minted: false });
    const result = await fetchAuthenticatedIndex({
      baseUrl: 'http://127.0.0.1:3080/',
      token: 'wrong',
      fetchImpl: impl,
    });
    expect(result.cookie).toBeUndefined();
    expect(result.response.status).toBe(401);
    expect(calls).toHaveLength(1);
  });

  it('runSmoke 用握手后的 cookie 取 combo 产物', async () => {
    const { impl, calls } = authFetcher({ minted: true });
    const report = await runSmoke({
      baseUrl: 'http://127.0.0.1:3080/',
      token: 'launch-token',
      platformEnv,
      fetchImpl: impl,
      read: reader(okFiles),
    });
    expect(report.ok).toBe(true);
    const combo = calls.find((call) => call.url.includes('/plugins/'));
    expect(combo?.init).toMatchObject({ headers: { cookie: COOKIE } });
  });

  it('token 无效时 smoke 的首页与产物断言都失败', async () => {
    const { impl } = authFetcher({ minted: false });
    const report = await runSmoke({
      baseUrl: 'http://127.0.0.1:3080/',
      token: 'wrong',
      platformEnv,
      fetchImpl: impl,
      read: reader(okFiles),
    });
    expect(report.ok).toBe(false);
    expect(report.checks.find((item) => item.name === 'http-index')?.detail).toContain('401');
  });
});
