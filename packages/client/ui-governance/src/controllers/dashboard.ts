import type {
  FreshnessScanResult,
  GovernanceClientGatewayPort,
  GovernanceDashboardView,
  GovernanceReportExportView,
} from '@ontology-harness/contracts';
import { GOVERNANCE_DASHBOARD_SCREEN } from '../screens/governance-dashboard.js';
import { runAction, uiPrecondition, type UiActionResult } from './support.js';

export type GovernanceDashboardRow = {
  readonly metricId: string;
  readonly label: string;
  readonly value: number;
  readonly formula: string;
  readonly dataPath: string;
  readonly implementedInSlice: string;
  readonly degradationReason: string;
};

export interface GovernanceDashboardState {
  readonly rows: readonly GovernanceDashboardRow[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly totalPages: number;
  readonly view?: GovernanceDashboardView;
  readonly scan?: FreshnessScanResult;
  readonly lastExport?: GovernanceReportExportView;
}

const METRIC_IDS = [
  'ontologyScale',
  'confidenceDistribution',
  'freshness',
  'interception',
  'pendingGaps',
  'versionDrift',
] as const;

function flatten(view: GovernanceDashboardView): GovernanceDashboardRow[] {
  return METRIC_IDS.map((key) => {
    const metric = view.metrics[key];
    return {
      metricId: metric.metricId,
      label: metric.label,
      value: metric.value,
      formula: metric.formula,
      dataPath: metric.dataPath,
      implementedInSlice: metric.implementedInSlice ? '是' : '否',
      degradationReason: metric.degradationReason ?? '',
    };
  });
}

export async function createGovernanceDashboardController(gateway: GovernanceClientGatewayPort) {
  const screen = GOVERNANCE_DASHBOARD_SCREEN;
  const pageSizeDefault = screen.pagination?.defaultPageSize ?? 20;
  let allRows: GovernanceDashboardRow[] = [];
  let state: GovernanceDashboardState = {
    rows: [],
    total: 0,
    page: 1,
    pageSize: pageSizeDefault,
    totalPages: 0,
  };

  function applyRows(rows: GovernanceDashboardRow[], page = state.page, pageSize = state.pageSize): void {
    allRows = rows;
    const total = rows.length;
    const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
    const safePage = totalPages === 0 ? 1 : Math.min(Math.max(1, page), totalPages);
    const start = (safePage - 1) * pageSize;
    state = {
      ...state,
      rows: rows.slice(start, start + pageSize),
      total,
      page: safePage,
      pageSize,
      totalPages,
    };
  }

  function applyView(view: GovernanceDashboardView): void {
    state = { ...state, view };
    applyRows(flatten(view));
  }

  async function refresh(): Promise<void> {
    applyView(await gateway.getGovernanceDashboard({}));
  }

  await refresh();

  return {
    screen,
    state: (): GovernanceDashboardState => state,
    refresh,
    gotoPage(page: number): void {
      applyRows(allRows, page, state.pageSize);
    },
    setPageSize(pageSize: number): void {
      applyRows(allRows, 1, pageSize);
    },
    async invoke(
      actionId: string,
      _form: Readonly<Record<string, unknown>> = {},
    ): Promise<UiActionResult> {
      return runAction(gateway, screen.actions, actionId, async () => {
        switch (actionId) {
          case 'actGovDashboardQuery': {
            const view = await gateway.getGovernanceDashboard({});
            applyView(view);
            return {
              message: `治理观测总览已更新：${state.total} 项指标（${view.generatedAt}）`,
              data: view,
            };
          }
          case 'actGovFreshnessScan': {
            const scan = await gateway.scanFreshness({});
            state = { ...state, scan };
            const view = await gateway.getGovernanceDashboard({});
            applyView(view);
            return {
              message: `保鲜扫描完成：扫描 ${scan.scannedCount} 项，新鲜 ${scan.freshCount}、待刷新 ${scan.pendingCount}、已过期 ${scan.expiredCount}、未标注 ${scan.unlabeledCount}`,
              data: scan,
            };
          }
          case 'actGovDashboardExport': {
            const exported = await gateway.exportGovernanceReport({
              reportId: 'REP-SUPP-S9-01',
              format: 'CSV',
            });
            state = { ...state, lastExport: exported };
            return {
              message: `已导出治理总览（${exported.format}）：${exported.fileName}，共 ${exported.rowCount} 行`,
              data: exported,
            };
          }
          default:
            throw uiPrecondition('操作点未在本界面实现', { actionId });
        }
      });
    },
  };
}

export type GovernanceDashboardController = Awaited<ReturnType<typeof createGovernanceDashboardController>>;
