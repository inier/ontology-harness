import { RUNTIME_VERSION } from './env.mjs';
import { check } from './verify.mjs';

/**
 * 一级导航生命周期断言。输入是**真机采集的快照**（浏览器 DOM/控制台/网络），
 * 本模块只做纯判定，不自己开浏览器、不构造 DOM、不臆造快照。
 *
 * 快照形状（每个阶段一份）：
 *   panelRows: [{ id, label, order, ariaCurrent }]   // sidebar.panellist 投影出的行，按 order 升序
 *   shellFixtures: { newSession: boolean, workspaces: boolean }  // 壳层自有区块，非 panellist 行
 *   activePanelId: string | null                     // null 表示回落会话页
 *   panel: { panelId, screenId, subnav: [{ menuId, screenRef, ariaCurrent }], regions: string[] }
 *   hash: string
 *   console: [{ level, text }]
 *   network: [{ url, status }]
 */

export function panelRows(snapshot) {
  const rows = Array.isArray(snapshot?.panelRows) ? snapshot.panelRows : [];
  return rows.filter((row) => row && typeof row.id === 'string');
}

export function rowIds(snapshot) {
  return panelRows(snapshot).map((row) => row.id);
}

/** 安装/启用后：我方入口出现、标签与 order 正确、DSH 原有行一个不少 */
export function verifyNavPresent(snapshot, expected = RUNTIME_VERSION.expectedNavEntries) {
  const rows = panelRows(snapshot);
  const ids = rows.map((row) => row.id);
  const missing = expected.filter((entry) => !ids.includes(entry.id));
  if (missing.length > 0) {
    return check('nav-present', false, `导航缺少入口：${missing.map((entry) => entry.id).join(', ')}；实际行：${ids.join(', ') || '空'}`);
  }
  const wrongLabel = expected.filter((entry) => {
    const row = rows.find((item) => item.id === entry.id);
    return row !== undefined && entry.label !== undefined && row.label !== entry.label;
  });
  if (wrongLabel.length > 0) {
    return check('nav-present', false, `入口标签不符：${wrongLabel.map((entry) => `${entry.id} 期望「${entry.label}」`).join('；')}`);
  }
  const orders = expected.map((entry) => rows.find((item) => item.id === entry.id)?.order);
  const sorted = orders.every((order, index) => index === 0 || Number(orders[index - 1]) <= Number(order));
  if (!sorted) {
    return check('nav-present', false, `入口 order 非升序：${expected.map((entry, index) => `${entry.id}=${orders[index]}`).join(', ')}`);
  }
  const declared = expected.map((entry) => rows.find((item) => item.id === entry.id)?.order);
  const mismatched = expected.filter((entry, index) => entry.order !== undefined && declared[index] !== entry.order);
  if (mismatched.length > 0) {
    return check('nav-present', false, `入口 order 与台账不符：${mismatched.map((entry) => `${entry.id} 期望 ${entry.order}`).join('；')}`);
  }
  return check('nav-present', true, `导航含 ${expected.map((entry) => `${entry.id}(${entry.label ?? entry.id})`).join(' / ')}`);
}

/** 我方入口尚未安装时必须缺席，且 DSH 原有行已经在（证明不是把原有导航整体替换掉） */
export function verifyNavAbsent(snapshot, ownIds, builtinIds = RUNTIME_VERSION.builtinNavIds) {
  const ids = rowIds(snapshot);
  const leaked = ownIds.filter((id) => ids.includes(id));
  if (leaked.length > 0) {
    return check('nav-absent', false, `我方入口仍在导航中：${leaked.join(', ')}`);
  }
  const lost = builtinIds.filter((id) => !ids.includes(id));
  if (lost.length > 0) {
    return check('nav-absent', false, `DSH 原有导航行丢失：${lost.join(', ')}（疑似整体替换了导航列）`);
  }
  const fixtures = snapshot?.shellFixtures ?? {};
  const missingFixtures = ['newSession', 'workspaces'].filter((key) => fixtures[key] !== true);
  if (missingFixtures.length > 0) {
    return check('nav-absent', false, `壳层自有区块丢失：${missingFixtures.join(', ')}`);
  }
  return check('nav-absent', true, `我方入口缺席且 DSH 原有导航（${builtinIds.join(' / ')} + 新会话/工作区）完好`);
}

/** 选中态：整列只能有一行 aria-current=page，且正是被点的那一行 */
export function verifyNavSelection(snapshot, panelId) {
  const rows = panelRows(snapshot);
  const current = rows.filter((row) => row.ariaCurrent === 'page');
  if (current.length !== 1) {
    return check('nav-selection', false, `aria-current=page 的行数应为 1，实际 ${current.length}：${current.map((row) => row.id).join(', ') || '无'}`);
  }
  if (current[0].id !== panelId) {
    return check('nav-selection', false, `选中行应为 ${panelId}，实际 ${current[0].id}`);
  }
  if (snapshot?.activePanelId !== panelId) {
    return check('nav-selection', false, `activePanelId 应为 ${panelId}，实际 ${String(snapshot?.activePanelId)}`);
  }
  return check('nav-selection', true, `${panelId} 行选中态由壳层给出且唯一`);
}

/** 整页内容：面板根、二级子导航选中态、屏幕布局分区 */
export function verifyPanelContent(snapshot, { panelId, screenId, hashPrefix, regions = [] }) {
  const panel = snapshot?.panel;
  if (!panel || panel.panelId !== panelId) {
    return check('panel-content', false, `未采集到面板 ${panelId} 的整页内容`);
  }
  if (panel.screenId !== screenId) {
    return check('panel-content', false, `当前二级屏应为 ${screenId}，实际 ${String(panel.screenId)}`);
  }
  const subnav = Array.isArray(panel.subnav) ? panel.subnav : [];
  if (subnav.length === 0) {
    return check('panel-content', false, '二级子导航为空');
  }
  const selected = subnav.filter((leaf) => leaf.ariaCurrent === 'page');
  if (selected.length !== 1 || selected[0].screenRef !== screenId) {
    return check('panel-content', false, `二级子导航选中态应唯一且指向 ${screenId}`);
  }
  const actualRegions = Array.isArray(panel.regions) ? panel.regions : [];
  const missingRegions = regions.filter((region) => !actualRegions.includes(region));
  if (missingRegions.length > 0) {
    return check('panel-content', false, `屏幕缺少布局分区：${missingRegions.join(', ')}`);
  }
  const expectedHash = `#${hashPrefix}/${screenId}`;
  if (snapshot.hash !== expectedHash) {
    return check('panel-content', false, `hash 应为 ${expectedHash}，实际 ${String(snapshot.hash)}`);
  }
  return check('panel-content', true, `${panelId} → ${screenId}，子导航选中态与 hash 深链一致`);
}

/** 停用/卸载后：我方入口撤收、原有导航完好、若正选中该面板则回落会话页 */
export function verifyNavRevoked(snapshot, ownIds, builtinIds = RUNTIME_VERSION.builtinNavIds) {
  const absent = verifyNavAbsent(snapshot, ownIds, builtinIds);
  if (!absent.ok) return check('nav-revoked', false, absent.detail);
  if (snapshot?.activePanelId !== null && snapshot?.activePanelId !== undefined) {
    return check('nav-revoked', false, `撤收后应回落会话页（activePanelId=null），实际 ${String(snapshot.activePanelId)}`);
  }
  return check('nav-revoked', true, '我方入口与整页贡献已撤收，原有导航完好，选中态回落会话页');
}

const CONSOLE_CRITICAL = [
  /failed to import/i,
  /\bentr(?:y|ies) did not activate\b/i,
  /invalid plugin/i,
  /is incompatible with dsh/i,
  /uncaught/i,
  /TypeError/,
  /ReferenceError/,
];

/** 浏览器控制台与网络：只放行明确的噪声，不放行装载失败与未捕获异常 */
export function verifyBrowserSignals(snapshot) {
  const messages = Array.isArray(snapshot?.console) ? snapshot.console : [];
  const critical = messages.filter(
    (message) =>
      (message?.level === 'error' || message?.level === 'warning') &&
      CONSOLE_CRITICAL.some((pattern) => pattern.test(String(message?.text ?? ''))),
  );
  if (critical.length > 0) {
    return check('browser-signals', false, `控制台关键错误：${critical.slice(0, 3).map((message) => String(message.text)).join(' | ')}`);
  }
  const requests = Array.isArray(snapshot?.network) ? snapshot.network : [];
  const failed = requests.filter((request) => Number(request?.status) >= 400);
  if (failed.length > 0) {
    return check('browser-signals', false, `网络请求失败：${failed.slice(0, 3).map((request) => `${request.status} ${request.url}`).join(' | ')}`);
  }
  return check('browser-signals', true, `控制台无关键错误，${requests.length} 个请求无 4xx/5xx`);
}

/**
 * 一个域的完整生命周期判定。stages 缺任一阶段即判失败——
 * 「没采到」不等于「通过」，避免用缺证据冒充验收。
 */
export function verifyNavLifecycle(stages, { panelId, ownIds, screenId, hashPrefix, regions, expected }) {
  const required = ['beforeInstall', 'afterEnable', 'selected', 'directAccess', 'afterDisable', 'afterReenable'];
  const missing = required.filter((stage) => !stages?.[stage]);
  if (missing.length > 0) {
    return [check('nav-lifecycle-stages', false, `缺少真机采集阶段：${missing.join(', ')}`)];
  }
  const content = { panelId, screenId, hashPrefix, ...(regions === undefined ? {} : { regions }) };
  return [
    verifyNavAbsent(stages.beforeInstall, ownIds),
    verifyNavPresent(stages.afterEnable, expected),
    verifyNavSelection(stages.selected, panelId),
    verifyPanelContent(stages.selected, content),
    verifyNavSelection(stages.directAccess, panelId),
    verifyPanelContent(stages.directAccess, content),
    verifyNavRevoked(stages.afterDisable, ownIds),
    verifyNavPresent(stages.afterReenable, expected),
    verifyBrowserSignals(stages.afterEnable),
    verifyBrowserSignals(stages.selected),
    verifyBrowserSignals(stages.afterDisable),
  ];
}