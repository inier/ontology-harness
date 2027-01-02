import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { main } from '../nav-lifecycle.mjs';
import { RUNTIME_VERSION } from '../lib/env.mjs';

const NODE = 'v24.22.3';

function collector() {
  const lines: string[] = [];
  return { lines, log: (line: string) => lines.push(String(line)) };
}

function row(id: string, order: number, label: string, ariaCurrent?: string) {
  return { id, order, label, ...(ariaCurrent === undefined ? {} : { ariaCurrent }) };
}

const builtinRows = [row('plugins', 0, '插件'), row('schedules', 10, '自动化任务')];
const allRows = [
  ...builtinRows,
  row('ontology', 30, '本体建模'),
  row('knowledge', 40, '知识库'),
  row('governance', 60, '治理观测'),
];
const shellFixtures = { newSession: true, workspaces: true };

function stagesFor({ panelId, screenId, hashPrefix, regions }: {
  panelId: string;
  screenId: string;
  hashPrefix: string;
  regions: string[];
}) {
  const selectedRows = allRows.map((item) =>
    item.id === panelId ? { ...item, ariaCurrent: 'page' } : { ...item },
  );
  const panel = {
    panelId,
    screenId,
    subnav: [
      { menuId: `menu-${panelId}-first`, screenRef: screenId, ariaCurrent: 'page' },
      { menuId: `menu-${panelId}-second`, screenRef: `${screenId}-next` },
    ],
    regions,
  };
  const opened = {
    panelRows: selectedRows,
    shellFixtures,
    activePanelId: panelId,
    panel,
    hash: `#${hashPrefix}/${screenId}`,
    console: [],
    network: [{ url: `/api/${panelId}/list`, status: 200 }],
  };
  return {
    beforeInstall: { panelRows: builtinRows, shellFixtures },
    afterEnable: { panelRows: allRows, shellFixtures, console: [], network: [] },
    selected: opened,
    directAccess: opened,
    afterDisable: { panelRows: builtinRows, shellFixtures, activePanelId: null, console: [], network: [] },
    afterReenable: { panelRows: allRows, shellFixtures },
  };
}

function fullEvidence() {
  const evidence: Record<string, unknown> = {};
  for (const panel of RUNTIME_VERSION.navPanels) {
    evidence[panel.panelId] = stagesFor(panel);
  }
  return evidence;
}

function harness(options: {
  text?: string;
  evidenceFile?: string;
  argv?: string[];
  read?: (file: string, encoding: string) => string;
} = {}) {
  const { text = JSON.stringify(fullEvidence()), argv = ['node', 'nav-lifecycle.mjs'], read } = options;
  // 显式传 undefined 表示「未给 evidenceFile」，不能被解构默认值顶掉。
  const evidenceFile = 'evidenceFile' in options ? options.evidenceFile : 'evidence/nav.json';
  const { lines, log } = collector();
  const written: Record<string, string> = {};
  const mkdir = vi.fn();
  return {
    lines,
    written,
    mkdir,
    options: {
      env: {},
      nodeVersion: NODE,
      log,
      read: read ?? (() => text),
      mkdir,
      write: (file: string, data: string) => {
        written[file] = data;
      },
      evidenceFile,
      argv,
    },
  };
}

describe('platform:nav-lifecycle 入参与取数', () => {
  it('未给 --evidence 时只打用法并返回 1，不生成任何报告', async () => {
    const h = harness({ evidenceFile: undefined as unknown as string });
    await expect(main(h.options)).resolves.toBe(1);
    expect(h.lines.join('\n')).toContain('用法：node platform/nav-lifecycle.mjs --evidence');
    expect(Object.keys(h.written)).toHaveLength(0);
    expect(h.mkdir).not.toHaveBeenCalled();
  });

  it('从 argv 读取 --evidence 指定的快照', async () => {
    const seen: string[] = [];
    const h = harness({
      evidenceFile: undefined as unknown as string,
      argv: ['node', 'nav-lifecycle.mjs', '--evidence', 'capture/nav.json'],
      read: (file) => {
        seen.push(file);
        return JSON.stringify(fullEvidence());
      },
    });
    await expect(main(h.options)).resolves.toBe(0);
    expect(seen).toEqual(['capture/nav.json']);
  });

  it('快照不可读时报错并返回 1', async () => {
    const h = harness({
      read: () => {
        throw new Error('ENOENT: no such file');
      },
    });
    await expect(main(h.options)).resolves.toBe(1);
    expect(h.lines.join('\n')).toContain('快照不可读或不是合法 JSON');
    expect(h.lines.join('\n')).toContain('ENOENT');
    expect(Object.keys(h.written)).toHaveLength(0);
  });

  it('快照不是合法 JSON 时报错并返回 1', async () => {
    const h = harness({ text: '{ 半截' });
    await expect(main(h.options)).resolves.toBe(1);
    expect(h.lines.join('\n')).toContain('快照不可读或不是合法 JSON');
  });

  it('非 Error 异常也能给出原因', async () => {
    const h = harness({
      read: () => {
        throw '磁盘故障';
      },
    });
    await expect(main(h.options)).resolves.toBe(1);
    expect(h.lines.join('\n')).toContain('磁盘故障');
  });
});

describe('platform:nav-lifecycle 判定与退出码', () => {
  it('三个域六阶段齐备时逐条 PASS 并返回 0', async () => {
    const h = harness();
    await expect(main(h.options)).resolves.toBe(0);
    const report = h.lines.filter((line) => line.startsWith('PASS'));
    expect(report).toHaveLength(33);
    expect(report.some((line) => line.includes('nav-present:ontology'))).toBe(true);
    expect(report.some((line) => line.includes('nav-revoked:knowledge'))).toBe(true);
    expect(report.some((line) => line.includes('nav-present:governance'))).toBe(true);
    expect(h.lines.some((line) => line.startsWith('FAIL'))).toBe(false);
  });

  it('缺某个域的阶段采集时判失败并返回 1', async () => {
    const evidence = fullEvidence();
    delete evidence.knowledge;
    const h = harness({ text: JSON.stringify(evidence) });
    await expect(main(h.options)).resolves.toBe(1);
    expect(h.lines.join('\n')).toContain('FAIL nav-lifecycle:knowledge');
    expect(h.lines.join('\n')).toContain('缺少 knowledge 域的阶段采集');
  });

  it('快照整体为空对象时三个域都判失败', async () => {
    const h = harness({ text: 'null' });
    await expect(main(h.options)).resolves.toBe(1);
    expect(h.lines.filter((line) => line.startsWith('FAIL'))).toHaveLength(3);
  });

  it('阶段缺失时透出具体缺哪个阶段', async () => {
    const evidence = fullEvidence();
    const ontology = evidence.ontology as Record<string, unknown>;
    delete ontology.directAccess;
    const h = harness({ text: JSON.stringify(evidence) });
    await expect(main(h.options)).resolves.toBe(1);
    expect(h.lines.join('\n')).toContain('nav-lifecycle-stages:ontology');
    expect(h.lines.join('\n')).toContain('directAccess');
  });

  it('单条断言失败即整体返回 1，其余条目仍逐条打印', async () => {
    const evidence = fullEvidence();
    const ontology = evidence.ontology as Record<string, Record<string, unknown>>;
    ontology.afterDisable = { ...ontology.afterDisable, activePanelId: 'ontology' };
    const h = harness({ text: JSON.stringify(evidence) });
    await expect(main(h.options)).resolves.toBe(1);
    expect(h.lines.some((line) => line.startsWith('FAIL nav-revoked:ontology'))).toBe(true);
    expect(h.lines.filter((line) => line.startsWith('PASS')).length).toBeGreaterThan(15);
  });

  it('可用自定义面板台账与期望入口覆盖默认值', async () => {
    const panel = RUNTIME_VERSION.navPanels[0];
    const h = harness({ text: JSON.stringify({ ontology: stagesFor(panel) }) });
    const options = { ...h.options, panels: [panel], expected: RUNTIME_VERSION.expectedNavEntries };
    await expect(main(options)).resolves.toBe(0);
    expect(h.lines.filter((line) => line.startsWith('PASS'))).toHaveLength(11);
  });
});

describe('platform:nav-lifecycle 报告落盘与脱敏', () => {
  it('默认落到平台 logs 目录，并声明已脱敏', async () => {
    const h = harness();
    await expect(main(h.options)).resolves.toBe(0);
    const target = Object.keys(h.written)[0];
    expect(target.endsWith(path.join('logs', 'nav-lifecycle-report.json'))).toBe(true);
    expect(h.mkdir).toHaveBeenCalledWith(path.dirname(target), { recursive: true });
    expect(h.lines.join('\n')).toContain('报告（已脱敏）');
    const parsed = JSON.parse(h.written[target]);
    expect(parsed.ok).toBe(true);
    expect(parsed.source).toBe('evidence/nav.json');
    expect(parsed.checks).toHaveLength(33);
  });

  it('--report 覆盖输出路径', async () => {
    const h = harness({
      evidenceFile: undefined as unknown as string,
      argv: ['node', 'nav-lifecycle.mjs', '--evidence', 'nav.json', '--report', 'out/custom.json'],
    });
    await expect(main(h.options)).resolves.toBe(0);
    expect(Object.keys(h.written)).toEqual(['out/custom.json']);
  });

  it('reportFile 参数优先于 argv', async () => {
    const h = harness({ argv: ['node', 'nav-lifecycle.mjs', '--evidence', 'nav.json', '--report', 'out/ignored.json'] });
    await expect(main({ ...h.options, reportFile: 'out/explicit.json' })).resolves.toBe(0);
    expect(Object.keys(h.written)).toEqual(['out/explicit.json']);
  });

  it('报告里的 token 被脱敏，失败原因也一并落盘', async () => {
    const evidence = fullEvidence();
    const ontology = evidence.ontology as Record<string, Record<string, unknown>>;
    ontology.afterEnable = {
      ...ontology.afterEnable,
      console: [{ level: 'error', text: 'failed to import http://127.0.0.1:3080/?token=super-secret-token' }],
    };
    const h = harness({ text: JSON.stringify(evidence) });
    await expect(main(h.options)).resolves.toBe(1);
    const report = Object.values(h.written)[0];
    expect(report).not.toContain('super-secret-token');
    expect(report).toContain('browser-signals:ontology');
    expect(JSON.parse(report).ok).toBe(false);
  });
});