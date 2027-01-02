import { describe, expect, it } from 'vitest';
import { DomainError, ERROR_CODES } from '@ontology-harness/contracts';
import { createGovernanceDashboardController } from '../src/controllers/dashboard.js';
import { GOVERNANCE_DASHBOARD_SCREEN } from '../src/screens/governance-dashboard.js';
import {
  NO_PERMISSION_ACTOR,
  READONLY_ACTOR,
  createFakeGovernanceGateway,
  dashboardView,
  scanResult,
} from './fake-gateway.js';

const LATER = '2027-02-03T00:00:00.000Z';

describe('治理观测总览控制器', () => {
  it('构造时即刷新：六指标按固定顺序展开为行，implementedInSlice 映射为是/否', async () => {
    const fake = createFakeGovernanceGateway();
    const controller = await createGovernanceDashboardController(fake.gateway);
    expect(fake.calls).toEqual([{ method: 'getGovernanceDashboard', input: {} }]);
    const state = controller.state();
    expect(state.total).toBe(6);
    expect(state.page).toBe(1);
    expect(state.pageSize).toBe(20);
    expect(state.totalPages).toBe(1);
    expect(state.view).toEqual(fake.state.dashboard);
    expect(state.rows.map((row) => row.metricId)).toEqual([
      'ontology-scale',
      'confidence-distribution',
      'freshness',
      'interception',
      'pending-gaps',
      'version-drift',
    ]);
    expect(state.rows[0]).toEqual({
      metricId: 'ontology-scale',
      label: '本体规模',
      value: 2,
      formula: 'modelCount',
      dataPath: 'D1 GovernanceOntologyReadPort',
      implementedInSlice: '是',
      degradationReason: '',
    });
    expect(state.rows[1]?.implementedInSlice).toBe('是');
    expect(state.rows[1]?.degradationReason).toBe('D2 置信度口径说明');
    expect(state.rows[4]?.implementedInSlice).toBe('否');
    expect(state.rows[4]?.degradationReason).toContain('D1');
    expect(state.rows[5]?.implementedInSlice).toBe('否');
  });

  it('分页在已取得行集上切片：setPageSize 回到第 1 页，gotoPage 越界收敛到边界', async () => {
    const fake = createFakeGovernanceGateway();
    const controller = await createGovernanceDashboardController(fake.gateway);
    controller.setPageSize(2);
    expect(controller.state()).toMatchObject({
      total: 6,
      page: 1,
      pageSize: 2,
      totalPages: 3,
    });
    expect(controller.state().rows.map((row) => row.metricId)).toEqual([
      'ontology-scale',
      'confidence-distribution',
    ]);

    controller.gotoPage(2);
    expect(controller.state().page).toBe(2);
    expect(controller.state().rows.map((row) => row.metricId)).toEqual([
      'freshness',
      'interception',
    ]);

    controller.gotoPage(99);
    expect(controller.state().page).toBe(3);
    expect(controller.state().rows.map((row) => row.metricId)).toEqual([
      'pending-gaps',
      'version-drift',
    ]);

    controller.gotoPage(0);
    expect(controller.state().page).toBe(1);

    controller.setPageSize(4);
    expect(controller.state()).toMatchObject({ page: 1, pageSize: 4, totalPages: 2 });
    expect(controller.state().rows).toHaveLength(4);
  });

  it('actGovDashboardQuery 重新拉取总览并更新指标行与生成时间', async () => {
    const fake = createFakeGovernanceGateway();
    const controller = await createGovernanceDashboardController(fake.gateway);
    fake.state.dashboard = dashboardView(LATER);
    const result = await controller.invoke('actGovDashboardQuery');
    expect(result).toEqual({
      actionId: 'actGovDashboardQuery',
      ok: true,
      message: `治理观测总览已更新：6 项指标（${LATER}）`,
      data: fake.state.dashboard,
    });
    expect(controller.state().view?.generatedAt).toBe(LATER);
    expect(controller.state().rows).toHaveLength(6);
    expect(fake.calls.filter((call) => call.method === 'getGovernanceDashboard')).toHaveLength(2);
  });

  it('actGovFreshnessScan 扫描后刷新总览并记录扫描结果', async () => {
    const fake = createFakeGovernanceGateway();
    const controller = await createGovernanceDashboardController(fake.gateway);
    fake.state.scan = scanResult({
      scannedCount: 5,
      freshCount: 2,
      pendingCount: 1,
      expiredCount: 1,
      unlabeledCount: 1,
    });
    fake.state.dashboard = dashboardView(LATER);
    const result = await controller.invoke('actGovFreshnessScan');
    expect(result).toEqual({
      actionId: 'actGovFreshnessScan',
      ok: true,
      message: '保鲜扫描完成：扫描 5 项，新鲜 2、待刷新 1、已过期 1、未标注 1',
      data: fake.state.scan,
    });
    expect(fake.calls.slice(1).map((call) => call.method)).toEqual([
      'scanFreshness',
      'getGovernanceDashboard',
    ]);
    expect(fake.calls[1]?.input).toEqual({});
    expect(controller.state().scan).toEqual(fake.state.scan);
    expect(controller.state().view?.generatedAt).toBe(LATER);
  });

  it('actGovDashboardExport 固定导出 REP-SUPP-S9-01 CSV 并记录最近导出', async () => {
    const fake = createFakeGovernanceGateway();
    const controller = await createGovernanceDashboardController(fake.gateway);
    const result = await controller.invoke('actGovDashboardExport');
    expect(fake.calls[fake.calls.length - 1]).toEqual({
      method: 'exportGovernanceReport',
      input: { reportId: 'REP-SUPP-S9-01', format: 'CSV' },
    });
    expect(result).toMatchObject({
      actionId: 'actGovDashboardExport',
      ok: true,
      message: '已导出治理总览（CSV）：REP-SUPP-S9-01.csv，共 6 行',
    });
    expect(controller.state().lastExport).toEqual(result.data);
  });

  it('权限不足时拒绝且不触发端口调用', async () => {
    const readonlyFake = createFakeGovernanceGateway({ actor: READONLY_ACTOR });
    const readonlyController = await createGovernanceDashboardController(readonlyFake.gateway);
    const denied = await readonlyController.invoke('actGovFreshnessScan');
    expect(denied).toEqual({
      actionId: 'actGovFreshnessScan',
      ok: false,
      code: ERROR_CODES.PERMISSION_DENIED,
      message: '缺少执行「知识保鲜校验与刷新」所需的权限',
    });
    expect(readonlyFake.calls.map((call) => call.method)).toEqual(['getGovernanceDashboard']);

    const guestFake = createFakeGovernanceGateway({ actor: NO_PERMISSION_ACTOR });
    const guestController = await createGovernanceDashboardController(guestFake.gateway);
    for (const actionId of ['actGovDashboardQuery', 'actGovFreshnessScan', 'actGovDashboardExport']) {
      const result = await guestController.invoke(actionId);
      expect(result.ok).toBe(false);
      expect(result.code).toBe(ERROR_CODES.PERMISSION_DENIED);
    }
    expect(guestFake.calls).toEqual([
      { method: 'getGovernanceDashboard', input: {} },
    ]);
  });

  it('端口异常经统一管道返回失败结果且不污染已有视图', async () => {
    const fake = createFakeGovernanceGateway();
    const controller = await createGovernanceDashboardController(fake.gateway);
    fake.failOn(
      'getGovernanceDashboard',
      new DomainError(ERROR_CODES.PRECONDITION_FAILED, '治理观测服务尚未装载'),
    );
    const before = controller.state().view;
    const failed = await controller.invoke('actGovDashboardQuery');
    expect(failed).toEqual({
      actionId: 'actGovDashboardQuery',
      ok: false,
      code: ERROR_CODES.PRECONDITION_FAILED,
      message: '治理观测服务尚未装载',
    });
    expect(controller.state().view).toEqual(before);

    fake.failOn('scanFreshness', new Error('扫描端口异常'));
    const scanFailed = await controller.invoke('actGovFreshnessScan');
    expect(scanFailed).toEqual({
      actionId: 'actGovFreshnessScan',
      ok: false,
      code: ERROR_CODES.PRECONDITION_FAILED,
      message: '扫描端口异常',
    });
    expect(controller.state().scan).toBeUndefined();
  });

  it('未知行动点返回 NOT_FOUND 文案而非抛错', async () => {
    const fake = createFakeGovernanceGateway();
    const controller = await createGovernanceDashboardController(fake.gateway);
    const result = await controller.invoke('actGovUnknown');
    expect(result).toEqual({
      actionId: 'actGovUnknown',
      ok: false,
      code: ERROR_CODES.NOT_FOUND,
      message: '操作点不存在于当前界面',
    });
    expect(controller.screen).toBe(GOVERNANCE_DASHBOARD_SCREEN);
  });
});
