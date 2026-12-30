import { afterEach, describe, expect, it, vi } from 'vitest';
import { runSmoke } from '../src/smoke.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('端到端 smoke', () => {
  it('19 步全部通过并返回退出码 0', () => {
    const logs: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((message?: unknown) => {
      logs.push(String(message));
    });
    const report = runSmoke();
    expect(report.steps.map((step) => step.name)).toEqual([
      'FUNC-01 新建草稿',
      'FUNC-01 维护六类元素',
      'FUNC-02 校验通过',
      'FUNC-03 发布 v1.0 并登记语义条目',
      'INV-04 重复版本号拒绝且事务回滚',
      'FUNC-27 下线 v1.0 并失效语义条目',
      'FUNC-03 再发布 v1.1',
      'FUNC-04 归档模型联动归档全部版本',
      'Q-01/REP-01 资产清单查询',
      'FUNC-28 删除草稿逻辑删除',
      'JSON 文件仓储持久化往返',
      'REP-01 OPEN-01 关键词同时匹配名称与编码',
      'FUNC-02 空元素模型校验不通过',
      'REP-01 OPEN-02 最近发布时间范围过滤',
      'REP-01 OPEN-03 顶部汇总基于过滤后全量结果集',
      'REP-01 OPEN-04 CSV/XLSX 导出过滤后全量结果集',
      'UI 支撑读接口 listModels/getModelDetail/listReleases',
      'B-06 默认端口发出 ONTOLOGY_RELEASE_INVALIDATED 事件',
      'B-06 端口失败整体回滚',
    ]);
    expect(report.steps.every((step) => step.passed)).toBe(true);
    expect(report.steps.every((step) => step.detail.length > 0)).toBe(true);
    expect(report.passedCount).toBe(19);
    expect(report.failedCount).toBe(0);
    expect(report.exitCode).toBe(0);
    expect(logs.filter((line) => line.startsWith('FAIL'))).toEqual([]);
    expect(logs.at(-1)).toBe('smoke 汇总：19/19 通过，exitCode=0');
  });
});