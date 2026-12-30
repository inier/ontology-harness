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
  verifyStartupLog,
  verifyToolRegistration,
} from '../lib/verify.mjs';
import { RUNTIME_VERSION } from '../lib/env.mjs';

const CLIENT = RUNTIME_VERSION.clientPackage;
const boot = {
  rev: 'rev-1',
  entries: [
    { id: '@deepseek-ai/dsh-web-app', url: 'plugins/??web/client.js&rev=a', rev: 'a' },
    { id: CLIENT, url: `plugins/??${CLIENT}/client.js&rev=b`, rev: 'b' },
  ],
  batches: [],
};
const html = `<html><head><script>globalThis["__DSH_BOOT__"] = ${JSON.stringify(boot)}</script></head><body></body></html>`;
const comboBody = `;(function () {
  var MODULE_ID = "${CLIENT}";
  function factory(require) { var module = { exports: {} }; return module.exports; }
  var loader = globalThis.__ModuleLoader__;
  loader.load({ id: MODULE_ID, factory: factory });
})();`;
const toolLine = `ontology-modeling: registered tools: ${RUNTIME_VERSION.expectedTools.join(', ')}`;
const dump = ['- id: ontology-modeling', '- id: ui-ontology'].join('\n');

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

function fetcher(routes: { page: { status: number; body: string }; combo?: { status: number; body: string } }) {
  return vi.fn(async (url: string) => {
    const route = url.includes('/plugins/') ? routes.combo : routes.page;
    if (!route) throw new Error(`未预期的请求：${url}`);
    return { status: route.status, text: async () => route.body };
  });
}

const okRoutes = {
  page: { status: 200, body: html },
  combo: { status: 200, body: comboBody },
};
const okFiles = {
  '/logs/out.log': toolLine,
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

  it('启动图必须含本 Client 包', () => {
    expect(verifyBootGraph(boot).ok).toBe(true);
    expect(verifyBootGraph(undefined).detail).toContain('__DSH_BOOT__');
    const without = { entries: [{ id: 'other' }] };
    expect(verifyBootGraph(without).ok).toBe(false);
    expect(verifyBootGraph(without).detail).toContain('other');
  });

  it('combo 产物必须可取回且按加载器契约注册', () => {
    expect(verifyComboScript({ status: 200, body: comboBody }).ok).toBe(true);
    expect(verifyComboScript({ status: 404, body: comboBody }).ok).toBe(false);
    expect(verifyComboScript({ status: 200, body: 'console.log(1)' }).ok).toBe(false);
    expect(verifyComboScript({ status: 200, body: comboBody.replace(CLIENT, 'other') }).ok).toBe(false);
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

  it('工具清单缺项即失败', () => {
    expect(verifyToolRegistration(toolLine).ok).toBe(true);
    const partial = verifyToolRegistration('ontology_model_save');
    expect(partial.ok).toBe(false);
    expect(partial.detail).toContain('ontology_asset_query');
  });

  it('组合树必须含两条挂载行', () => {
    expect(verifyDumpConfig(dump).ok).toBe(true);
    expect(verifyDumpConfig('- id: ontology-modeling').detail).toContain('ui-ontology');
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
      'cordis-rows',
    ]);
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
    expect(report.checks.find((item) => item.name === 'cordis-rows')?.ok).toBe(false);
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
        return { status: 200, text: async () => comboBody, headers: { get: () => null } };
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
