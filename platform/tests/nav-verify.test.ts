import { describe, expect, it } from 'vitest';
import { RUNTIME_VERSION } from '../lib/env.mjs';
import {
  panelRows,
  rowIds,
  verifyBrowserSignals,
  verifyNavAbsent,
  verifyNavLifecycle,
  verifyNavPresent,
  verifyNavRevoked,
  verifyNavSelection,
  verifyPanelContent,
} from '../lib/nav-verify.mjs';

const EXPECTED = RUNTIME_VERSION.expectedNavEntries;
const BUILTIN = RUNTIME_VERSION.builtinNavIds;

function row(id: string, order: number, label: string, ariaCurrent?: string) {
  return { id, order, label, ...(ariaCurrent === undefined ? {} : { ariaCurrent }) };
}

const builtinRows = [row('plugins', 0, '插件'), row('schedules', 10, '自动化任务')];
const ownRows = [
  row('ontology', 30, '本体建模'),
  row('knowledge', 40, '知识库'),
  row('governance', 60, '治理观测'),
];
const fixtures = { newSession: true, workspaces: true };

function snapshot(rows: unknown[], extra: Record<string, unknown> = {}) {
  return { panelRows: rows, shellFixtures: fixtures, ...extra };
}

const panel = {
  panelId: 'ontology',
  screenId: 'frmOntologyModelList',
  subnav: [
    { menuId: 'menu-onto-model', screenRef: 'frmOntologyModelList', ariaCurrent: 'page' },
    { menuId: 'menu-onto-element', screenRef: 'frmOntologyElementEdit' },
  ],
  regions: ['toolbar', 'grid', 'pagination'],
};

const contentArgs = {
  panelId: 'ontology',
  screenId: 'frmOntologyModelList',
  hashPrefix: '/ontology',
  regions: ['toolbar', 'grid', 'pagination'],
};

describe('导航快照归一', () => {
  it('过滤非法行并抽出 id 列表', () => {
    const rows = panelRows({ panelRows: [row('plugins', 0, '插件'), null, { label: '无 id' }, 'x'] });
    expect(rows).toHaveLength(1);
    expect(rowIds({ panelRows: builtinRows })).toEqual(['plugins', 'schedules']);
    expect(panelRows(undefined)).toEqual([]);
    expect(rowIds({})).toEqual([]);
  });
});

describe('verifyNavPresent', () => {
  it('五个入口齐备、标签与 order 与台账一致时通过', () => {
    const result = verifyNavPresent(snapshot([...builtinRows, ...ownRows]));
    expect(result.ok).toBe(true);
    expect(result.detail).toContain('本体建模');
  });

  it('缺入口时判失败并列出实际行', () => {
    const result = verifyNavPresent(snapshot(builtinRows));
    expect(result.ok).toBe(false);
    expect(result.detail).toContain('ontology');
    expect(result.detail).toContain('plugins');
  });

  it('标签不符时判失败', () => {
    const wrong = [
      row('plugins', 0, '插件'),
      row('schedules', 10, '自动化任务'),
      row('ontology', 30, '本体'),
      row('knowledge', 40, '知识库'),
      row('governance', 60, '治理观测'),
    ];
    const result = verifyNavPresent(snapshot(wrong));
    expect(result.ok).toBe(false);
    expect(result.detail).toContain('期望「本体建模」');
  });

  it('order 非升序时判失败', () => {
    const scrambled = [...builtinRows, row('ontology', 5, '本体建模'), row('knowledge', 40, '知识库'), row('governance', 60, '治理观测')];
    const result = verifyNavPresent(snapshot(scrambled));
    expect(result.ok).toBe(false);
    expect(result.detail).toContain('非升序');
  });

  it('行的数组顺序不影响判定，按台账 id 取 order', () => {
    const reordered = [
      row('governance', 60, '治理观测'),
      row('knowledge', 40, '知识库'),
      row('ontology', 30, '本体建模'),
      ...builtinRows,
    ];
    expect(verifyNavPresent(snapshot(reordered)).ok).toBe(true);
  });

  it('order 与台账不符时判失败', () => {
    const shifted = [...builtinRows, row('ontology', 31, '本体建模'), row('knowledge', 40, '知识库'), row('governance', 60, '治理观测')];
    const result = verifyNavPresent(snapshot(shifted));
    expect(result.ok).toBe(false);
    expect(result.detail).toContain('期望 30');
  });

  it('缺 order 字段时按 undefined 判不符，不静默放行', () => {
    const noOrder = [
      ...builtinRows,
      { id: 'ontology', label: '本体建模' },
      { id: 'knowledge', label: '知识库' },
      row('governance', 60, '治理观测'),
    ];
    expect(verifyNavPresent(snapshot(noOrder)).ok).toBe(false);
  });
});

describe('verifyNavAbsent', () => {
  it('我方入口缺席且原有导航与壳层区块完好时通过', () => {
    const result = verifyNavAbsent(snapshot(builtinRows), ['ontology', 'knowledge']);
    expect(result.ok).toBe(true);
    expect(result.detail).toContain('新会话/工作区');
  });

  it('我方入口仍在时判失败', () => {
    const result = verifyNavAbsent(snapshot([...builtinRows, ownRows[0]]), ['ontology']);
    expect(result.ok).toBe(false);
    expect(result.detail).toContain('仍在导航中');
  });

  it('原有导航行丢失时判失败（疑似整体替换导航列）', () => {
    const result = verifyNavAbsent(snapshot([row('plugins', 0, '插件')]), ['ontology']);
    expect(result.ok).toBe(false);
    expect(result.detail).toContain('schedules');
    expect(result.detail).toContain('整体替换');
  });

  it('壳层自有区块丢失时判失败', () => {
    const result = verifyNavAbsent({ panelRows: builtinRows, shellFixtures: { newSession: true } }, ['ontology']);
    expect(result.ok).toBe(false);
    expect(result.detail).toContain('workspaces');
    expect(verifyNavAbsent({ panelRows: builtinRows }, ['ontology']).ok).toBe(false);
  });

  it('可自定义原有行清单', () => {
    expect(verifyNavAbsent(snapshot([]), ['ontology'], []).ok).toBe(true);
    expect(BUILTIN).toEqual(['plugins', 'schedules']);
  });
});

describe('verifyNavSelection', () => {
  it('唯一选中行且 activePanelId 一致时通过', () => {
    const rows = [...builtinRows, row('ontology', 30, '本体建模', 'page'), row('knowledge', 40, '知识库')];
    expect(verifyNavSelection(snapshot(rows, { activePanelId: 'ontology' }), 'ontology').ok).toBe(true);
  });

  it('无选中行时判失败', () => {
    const result = verifyNavSelection(snapshot([...builtinRows, ...ownRows], { activePanelId: 'ontology' }), 'ontology');
    expect(result.ok).toBe(false);
    expect(result.detail).toContain('实际 0');
  });

  it('多行同时选中时判失败', () => {
    const rows = [...builtinRows, row('ontology', 30, '本体建模', 'page'), row('knowledge', 40, '知识库', 'page')];
    const result = verifyNavSelection(snapshot(rows, { activePanelId: 'ontology' }), 'ontology');
    expect(result.ok).toBe(false);
    expect(result.detail).toContain('实际 2');
  });

  it('选中行不是目标面板时判失败', () => {
    const rows = [...builtinRows, row('knowledge', 40, '知识库', 'page')];
    const result = verifyNavSelection(snapshot(rows, { activePanelId: 'knowledge' }), 'ontology');
    expect(result.ok).toBe(false);
    expect(result.detail).toContain('实际 knowledge');
  });

  it('activePanelId 与选中行不一致时判失败', () => {
    const rows = [...builtinRows, row('ontology', 30, '本体建模', 'page')];
    const result = verifyNavSelection(snapshot(rows, { activePanelId: null }), 'ontology');
    expect(result.ok).toBe(false);
    expect(result.detail).toContain('activePanelId');
  });
});

describe('verifyPanelContent', () => {
  const selected = snapshot([...builtinRows, row('ontology', 30, '本体建模', 'page')], {
    activePanelId: 'ontology',
    panel,
    hash: '#/ontology/frmOntologyModelList',
  });

  it('面板根、二级屏、子导航选中态、分区与 hash 全部一致时通过', () => {
    expect(verifyPanelContent(selected, contentArgs).ok).toBe(true);
  });

  it('未采到面板内容时判失败', () => {
    expect(verifyPanelContent(snapshot([]), contentArgs).ok).toBe(false);
    expect(verifyPanelContent({ panel: { ...panel, panelId: 'knowledge' } }, contentArgs).detail).toContain('未采集到');
  });

  it('二级屏不符时判失败', () => {
    const result = verifyPanelContent({ ...selected, panel: { ...panel, screenId: 'frmOntologyQuery' } }, contentArgs);
    expect(result.ok).toBe(false);
    expect(result.detail).toContain('frmOntologyQuery');
  });

  it('子导航为空时判失败', () => {
    const result = verifyPanelContent({ ...selected, panel: { ...panel, subnav: [] } }, contentArgs);
    expect(result.ok).toBe(false);
    expect(result.detail).toContain('子导航为空');
    expect(verifyPanelContent({ ...selected, panel: { panelId: 'ontology', screenId: panel.screenId } }, contentArgs).ok).toBe(false);
  });

  it('子导航选中态缺失或不唯一时判失败', () => {
    const none = panel.subnav.map((leaf) => ({ menuId: leaf.menuId, screenRef: leaf.screenRef }));
    expect(verifyPanelContent({ ...selected, panel: { ...panel, subnav: none } }, contentArgs).ok).toBe(false);
    const both = panel.subnav.map((leaf) => ({ ...leaf, ariaCurrent: 'page' }));
    expect(verifyPanelContent({ ...selected, panel: { ...panel, subnav: both } }, contentArgs).ok).toBe(false);
  });

  it('缺布局分区时判失败', () => {
    const result = verifyPanelContent({ ...selected, panel: { ...panel, regions: ['toolbar'] } }, contentArgs);
    expect(result.ok).toBe(false);
    expect(result.detail).toContain('grid');
    expect(verifyPanelContent({ ...selected, panel: { panelId: 'ontology', screenId: panel.screenId, subnav: panel.subnav } }, contentArgs).ok).toBe(false);
  });

  it('hash 深链不符时判失败', () => {
    const result = verifyPanelContent({ ...selected, hash: '#/ontology/frmOntologyQuery' }, contentArgs);
    expect(result.ok).toBe(false);
    expect(result.detail).toContain('#/ontology/frmOntologyModelList');
  });

  it('未声明分区要求时只核对面板与 hash', () => {
    const { regions, ...withoutRegions } = contentArgs;
    expect(regions).toBeDefined();
    expect(verifyPanelContent({ ...selected, panel: { ...panel, regions: [] } }, withoutRegions).ok).toBe(true);
  });
});

describe('verifyNavRevoked', () => {
  it('入口撤收、原有导航完好、回落会话页时通过', () => {
    const result = verifyNavRevoked(snapshot(builtinRows, { activePanelId: null }), ['ontology', 'knowledge']);
    expect(result.ok).toBe(true);
    expect(result.detail).toContain('回落会话页');
  });

  it('未回落会话页时判失败', () => {
    const result = verifyNavRevoked(snapshot(builtinRows, { activePanelId: 'ontology' }), ['ontology']);
    expect(result.ok).toBe(false);
    expect(result.detail).toContain('activePanelId=null');
  });

  it('撤收不彻底时沿用缺席判定的失败原因', () => {
    const result = verifyNavRevoked(snapshot([...builtinRows, ownRows[0]], { activePanelId: null }), ['ontology']);
    expect(result.ok).toBe(false);
    expect(result.detail).toContain('仍在导航中');
  });

  it('未采集 activePanelId 时按回落处理（壳层无选中面板）', () => {
    expect(verifyNavRevoked(snapshot(builtinRows), ['ontology']).ok).toBe(true);
  });
});

describe('verifyBrowserSignals', () => {
  it('无关键错误且请求全 2xx 时通过', () => {
    const result = verifyBrowserSignals({ console: [{ level: 'log', text: 'ok' }], network: [{ url: '/api/ontology/listModels', status: 200 }] });
    expect(result.ok).toBe(true);
    expect(result.detail).toContain('1 个请求');
  });

  it('控制台装载失败与未捕获异常判失败', () => {
    for (const text of [
      'ui-ontology (@ontology-harness/ui-ontology): failed to import',
      'web boot: 1 required entry did not activate',
      'invalid plugin',
      'Plugin x@1 is incompatible with dsh 0.4.0-rc.2',
      'Uncaught TypeError: cannot read properties of undefined',
      'ReferenceError: ctx is not defined',
    ]) {
      const result = verifyBrowserSignals({ console: [{ level: 'error', text }] });
      expect(result.ok, text).toBe(false);
      expect(result.detail).toContain('控制台关键错误');
    }
  });

  it('warning 级的装载失败同样判失败，普通 log 不误判', () => {
    expect(verifyBrowserSignals({ console: [{ level: 'warning', text: '1 entry did not activate' }] }).ok).toBe(false);
    expect(verifyBrowserSignals({ console: [{ level: 'log', text: 'failed to import' }] }).ok).toBe(true);
    expect(verifyBrowserSignals({}).ok).toBe(true);
  });

  it('网络 4xx/5xx 判失败', () => {
    const result = verifyBrowserSignals({ network: [{ url: '/api/ontology/listModels', status: 401 }] });
    expect(result.ok).toBe(false);
    expect(result.detail).toContain('401');
  });
});

describe('verifyNavLifecycle', () => {
  const stages = {
    beforeInstall: snapshot(builtinRows),
    afterEnable: snapshot([...builtinRows, ...ownRows], { console: [], network: [] }),
    selected: snapshot([...builtinRows, row('ontology', 30, '本体建模', 'page'), row('knowledge', 40, '知识库'), row('governance', 60, '治理观测')], {
      activePanelId: 'ontology',
      panel,
      hash: '#/ontology/frmOntologyModelList',
      console: [],
      network: [],
    }),
    directAccess: snapshot([...builtinRows, row('ontology', 30, '本体建模', 'page'), row('knowledge', 40, '知识库'), row('governance', 60, '治理观测')], {
      activePanelId: 'ontology',
      panel,
      hash: '#/ontology/frmOntologyModelList',
    }),
    afterDisable: snapshot(builtinRows, { activePanelId: null, console: [], network: [] }),
    afterReenable: snapshot([...builtinRows, ...ownRows]),
  };

  it('六个阶段齐备且全部断言通过', () => {
    const checks = verifyNavLifecycle(stages, { ...contentArgs, ownIds: ['ontology', 'knowledge'], expected: EXPECTED });
    expect(checks).toHaveLength(11);
    expect(checks.every((item) => item.ok)).toBe(true);
  });

  it('缺任一阶段即判失败，不用缺证据冒充验收', () => {
    const { directAccess, ...partial } = stages;
    expect(directAccess).toBeDefined();
    const checks = verifyNavLifecycle(partial, { ...contentArgs, ownIds: ['ontology'], expected: EXPECTED });
    expect(checks).toHaveLength(1);
    expect(checks[0].ok).toBe(false);
    expect(checks[0].detail).toContain('directAccess');
    expect(verifyNavLifecycle(undefined, { ...contentArgs, ownIds: ['ontology'] })[0].ok).toBe(false);
  });

  it('刷新直达与点击选中走同一套断言，直达失败会被抓出', () => {
    const broken = { ...stages, directAccess: { ...stages.directAccess, hash: '#/ontology' } };
    const checks = verifyNavLifecycle(broken, { ...contentArgs, ownIds: ['ontology'], expected: EXPECTED });
    expect(checks.some((item) => !item.ok && item.name === 'panel-content')).toBe(true);
  });
});