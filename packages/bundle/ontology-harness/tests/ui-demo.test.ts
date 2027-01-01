import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ERROR_CODES } from '@ontology-harness/contracts';
import { ONTOLOGY_SCREENS } from '@ontology-harness/ui-ontology';
import { runUiDemo, type UiDemoReport } from '../src/index.js';

const outDir = mkdtempSync(join(tmpdir(), 'ontology-harness-ui-demo-test-'));
let report: UiDemoReport;

beforeAll(async () => {
  report = await runUiDemo(outDir);
});

afterAll(() => {
  rmSync(outDir, { recursive: true, force: true });
});

describe('UI 端到端演示（Client 控制器驱动真实 Host 服务）', () => {
  it('全部步骤通过并返回零退出码', () => {
    expect(report.steps.filter((step) => !step.passed).map((step) => `${step.name} :: ${step.message}`)).toEqual([]);
    expect(report.failedCount).toBe(0);
    expect(report.exitCode).toBe(0);
    expect(report.passedCount).toBe(report.steps.length);
    expect(report.steps.length).toBeGreaterThan(40);
  });

  it('MU 21 个行动点逐个被执行', () => {
    const declared = ONTOLOGY_SCREENS.flatMap((screen) => screen.actions.map((action) => action.actionId));
    expect(declared).toHaveLength(21);
    expect([...report.coveredActionIds].sort()).toEqual([...declared].sort());
  });

  it('关键异常与边界都被演示覆盖', () => {
    const codes = report.steps.filter((step) => !step.ok).map((step) => step.code);
    expect(codes).toContain(ERROR_CODES.R06);
    expect(codes).toContain(ERROR_CODES.REF_01);
    expect(codes).toContain(ERROR_CODES.DUPLICATE_CODE);
    expect(codes).toContain(ERROR_CODES.INV_16);
    expect(codes).toContain(ERROR_CODES.INV_04);
    expect(codes).toContain(ERROR_CODES.INVALID_STATE_TRANSITION);
    expect(codes).toContain(ERROR_CODES.PERMISSION_DENIED);
    expect(codes).toContain(ERROR_CODES.REQUIRED_FIELD_MISSING);
    const names = report.steps.map((step) => step.name);
    expect(names).toContain('S02 增加行/删除行本地编辑');
    expect(names).toContain('S04 重置清空条件');
    expect(names).toContain('S04 分页控件回到首页');
    expect(names).toContain('MU 21 个行动点全覆盖');
  });

  it('输出离线 HTML，含四屏、真实数据与全部行动点', () => {
    expect(report.htmlPath).toBe(join(outDir, 'ui-demo.html'));
    expect(existsSync(report.htmlPath)).toBe(true);
    const html = readFileSync(report.htmlPath, 'utf8');
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('供应链本体');
    expect(html).toContain('v1.1');
    for (const screen of ONTOLOGY_SCREENS) {
      expect(html).toContain(`data-screen-id="${screen.screenId}"`);
      for (const action of screen.actions) {
        expect(html).toContain(`data-action-id="${action.actionId}"`);
      }
      for (const element of screen.elements) {
        expect(html).toContain(element.id);
      }
    }
  });

  it('输出逐步日志、JSON 报告与 CSV/XLSX 导出文件', () => {
    const log = readFileSync(report.logPath, 'utf8');
    expect(log).toContain('PASS S01 保存新建本体模型');
    expect(log.trimEnd().endsWith('exitCode=0')).toBe(true);

    const parsed = JSON.parse(readFileSync(report.reportPath, 'utf8')) as UiDemoReport;
    expect(parsed.exitCode).toBe(0);
    expect(parsed.steps).toHaveLength(report.steps.length);
    expect(parsed.coveredActionIds).toEqual(report.coveredActionIds);

    expect(report.exportPaths).toEqual([
      join(outDir, 'ontology-asset-list.csv'),
      join(outDir, 'ontology-asset-list.xlsx'),
    ]);
    const csv = readFileSync(report.exportPaths[0] as string);
    expect([...csv.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(csv.toString('utf8')).toContain('供应链本体');
    const xlsx = readFileSync(report.exportPaths[1] as string);
    expect([...xlsx.subarray(0, 2)]).toEqual([0x50, 0x4b]);
  });
});