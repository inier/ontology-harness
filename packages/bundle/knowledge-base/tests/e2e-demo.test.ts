import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ERROR_CODES } from '@ontology-harness/contracts';
import { GRAPH_ENHANCEMENT_PENDING_REASON } from '@ontology-harness/knowledge-base';
import { KNOWLEDGE_SCREENS } from '@ontology-harness/ui-knowledge';
import { runKbDemo, type KbDemoReport } from '../src/index.js';

const outDir = mkdtempSync(join(tmpdir(), 'knowledge-base-demo-test-'));
let report: KbDemoReport;

beforeAll(() => {
  report = runKbDemo(outDir);
});

afterAll(() => {
  rmSync(outDir, { recursive: true, force: true });
});

describe('知识库端到端演示（Client 控制器驱动真实 Host 服务）', () => {
  it('全部步骤通过并返回零退出码', () => {
    expect(report.steps.filter((step) => !step.passed).map((step) => `${step.name} :: ${step.message}`)).toEqual([]);
    expect(report.failedCount).toBe(0);
    expect(report.exitCode).toBe(0);
    expect(report.passedCount).toBe(report.steps.length);
    expect(report.steps.length).toBeGreaterThan(50);
  });

  it('MU 17 个行动点逐个被执行', () => {
    const declared = KNOWLEDGE_SCREENS.flatMap((screen) => screen.actions.map((action) => action.actionId));
    expect(declared).toHaveLength(17);
    expect([...report.coveredActionIds].sort()).toEqual([...declared].sort());
  });

  it('关键异常与边界都被演示覆盖', () => {
    const codes = report.steps.filter((step) => !step.ok).map((step) => step.code);
    expect(codes).toContain(ERROR_CODES.REF_04);
    expect(codes).toContain(ERROR_CODES.REF_07);
    expect(codes).toContain(ERROR_CODES.DUPLICATE_CODE);
    expect(codes).toContain(ERROR_CODES.INV_20);
    expect(codes).toContain(ERROR_CODES.ACCESS_TYPE_UNSUPPORTED);
    expect(codes).toContain(ERROR_CODES.REQUIRED_FIELD_MISSING);
    expect(codes).toContain(ERROR_CODES.PRECONDITION_FAILED);
    expect(codes).toContain(ERROR_CODES.PERMISSION_DENIED);
    const names = report.steps.map((step) => step.name);
    for (const name of [
      'S06 未改配置保留原密文',
      'S07 解析失败置状态并记录原因',
      'S07 重新解析累加尝试次数',
      'S08 汇总按过滤后全量重算',
      'S08 分页控件回到首页',
      'S09 命中结果本地分页不再请求 Host',
      'LJ-07 只发事件且零计数（D4 未落地）',
      'MU 17 个行动点全覆盖',
    ]) {
      expect(names).toContain(name);
    }
  });

  it('Slice 4 非目标行动点被如实拒绝而非静默跳过', () => {
    const deferred = report.steps.filter((step) => ['actKbVoid', 'actDocVoid'].includes(step.actionId));
    expect(deferred).toHaveLength(2);
    for (const step of deferred) {
      expect(step.ok).toBe(false);
      expect(step.passed).toBe(true);
      expect(step.code).toBe(ERROR_CODES.PRECONDITION_FAILED);
      expect(step.message).toContain('属 Slice 4 非目标，本切片未实现');
    }
  });

  it('图谱增强降级原因与 Host 扩展点逐字一致', () => {
    const degraded = report.steps.find((step) => step.name === 'S09 降级原因逐字取自扩展点');
    expect(degraded?.passed).toBe(true);
    expect(degraded?.message).toBe(`degradeReason=${GRAPH_ENHANCEMENT_PENDING_REASON}`);
  });

  it('输出离线 HTML，含五屏、真实数据与全部行动点，且不泄漏接入凭据', () => {
    expect(report.htmlPath).toBe(join(outDir, 'kb-demo.html'));
    expect(existsSync(report.htmlPath)).toBe(true);
    const html = readFileSync(report.htmlPath, 'utf8');
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('供应商知识库');
    expect(html).toContain('供应商准入制度');
    expect(html).not.toContain('demo-placeholder-not-a-real-credential');
    for (const screen of KNOWLEDGE_SCREENS) {
      expect(html).toContain(`data-screen-id="${screen.screenId}"`);
      for (const action of screen.actions) {
        expect(html).toContain(`data-action-id="${action.actionId}"`);
      }
      for (const element of screen.elements) {
        expect(html).toContain(element.id);
      }
    }
  });

  it('输出逐步日志、JSON 报告与 REP-02 CSV/XLSX 导出文件', () => {
    const log = readFileSync(report.logPath, 'utf8');
    expect(log).toContain('PASS S05 保存新建知识库');
    expect(log.trimEnd().endsWith('exitCode=0')).toBe(true);

    const parsed = JSON.parse(readFileSync(report.reportPath, 'utf8')) as KbDemoReport;
    expect(parsed.exitCode).toBe(0);
    expect(parsed.steps).toHaveLength(report.steps.length);
    expect(parsed.coveredActionIds).toEqual(report.coveredActionIds);

    expect(report.exportPaths).toEqual([
      join(outDir, 'REP-02-知识库文档与索引状态.csv'),
      join(outDir, 'REP-02-知识库文档与索引状态.xlsx'),
    ]);
    const csv = readFileSync(report.exportPaths[0] as string);
    expect([...csv.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(csv.toString('utf8')).toContain('供应商准入制度');
    expect(csv.toString('utf8')).toContain('解析失败');
    const xlsx = readFileSync(report.exportPaths[1] as string);
    expect([...xlsx.subarray(0, 2)]).toEqual([0x50, 0x4b]);
  });
});