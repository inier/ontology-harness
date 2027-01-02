import {
  FRESHNESS_ASSET_TYPES,
  FRESHNESS_STATUSES,
  FRESHNESS_UNLABELED,
  type FreshnessAssetType,
  type FreshnessDisplayStatus,
  type FreshnessListCommand,
  type FreshnessRefreshView,
  type FreshnessRunTaskView,
  type FreshnessScanResult,
  type GovernanceClientGatewayPort,
  type GovernanceExportFormat,
  type GovernanceReportExportView,
  type PagedView,
  type FreshnessAssetView,
} from '@ontology-harness/contracts';
import { KNOWLEDGE_FRESHNESS_LIST_SCREEN } from '../screens/knowledge-freshness-list.js';
import {
  assertGovernanceExportFormat,
  enumValue,
  optionalText,
  requireSelection,
  runAction,
  uiPrecondition,
  type UiActionResult,
} from './support.js';

const FRESHNESS_DISPLAY_STATUSES: readonly FreshnessDisplayStatus[] = [
  ...FRESHNESS_STATUSES,
  FRESHNESS_UNLABELED,
];

export interface FreshnessConditions {
  assetType?: FreshnessAssetType;
  status?: FreshnessDisplayStatus;
  keyword?: string;
  kbCode?: string;
}

export interface KnowledgeFreshnessState {
  readonly conditions: FreshnessConditions;
  readonly rows: readonly FreshnessAssetView[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly totalPages: number;
  readonly selectedAssetId?: string;
  readonly exportFormat: GovernanceExportFormat;
  readonly lastScan?: FreshnessScanResult;
  readonly lastRefresh?: FreshnessRefreshView;
  readonly lastRun?: FreshnessRunTaskView;
  readonly lastExport?: GovernanceReportExportView;
}

export async function createKnowledgeFreshnessController(gateway: GovernanceClientGatewayPort) {
  const screen = KNOWLEDGE_FRESHNESS_LIST_SCREEN;
  let state: KnowledgeFreshnessState = {
    conditions: {},
    rows: [],
    total: 0,
    page: 1,
    pageSize: screen.pagination?.defaultPageSize ?? 20,
    totalPages: 0,
    exportFormat: 'CSV',
  };

  function command(page = state.page, pageSize = state.pageSize): FreshnessListCommand {
    const { assetType, status, keyword, kbCode } = state.conditions;
    return {
      page,
      pageSize,
      ...(assetType === undefined ? {} : { assetType }),
      ...(status === undefined ? {} : { status }),
      ...(keyword === undefined ? {} : { keyword }),
      ...(kbCode === undefined ? {} : { kbCode }),
    };
  }

  function applyView(view: PagedView<FreshnessAssetView>): void {
    state = {
      ...state,
      rows: view.rows,
      total: view.total,
      page: view.page,
      pageSize: view.pageSize,
      totalPages: view.totalPages,
    };
  }

  async function refresh(page = state.page, pageSize = state.pageSize): Promise<void> {
    applyView(await gateway.listFreshnessAssets(command(page, pageSize)));
  }

  await refresh();

  return {
    screen,
    state: (): KnowledgeFreshnessState => state,
    refresh,
    async gotoPage(page: number): Promise<void> {
      await refresh(page);
    },
    async setPageSize(pageSize: number): Promise<void> {
      applyView(await gateway.listFreshnessAssets(command(1, pageSize)));
    },
    select(assetId: string | undefined): void {
      state = { ...state, selectedAssetId: assetId };
    },
    setCondition(field: keyof FreshnessConditions, value: unknown): void {
      const conditions: FreshnessConditions = { ...state.conditions };
      switch (field) {
        case 'assetType':
          conditions.assetType = enumValue(value, FRESHNESS_ASSET_TYPES, '资产类型');
          break;
        case 'status':
          conditions.status = enumValue(value, FRESHNESS_DISPLAY_STATUSES, '保鲜状态');
          break;
        case 'keyword':
          conditions.keyword = optionalText({ keyword: value }, 'keyword');
          break;
        case 'kbCode':
          conditions.kbCode = optionalText({ kbCode: value }, 'kbCode');
          break;
        default:
          break;
      }
      state = { ...state, conditions };
    },
    setExportFormat(value: string): void {
      state = { ...state, exportFormat: assertGovernanceExportFormat(value) };
    },
    async invoke(
      actionId: string,
      form: Readonly<Record<string, unknown>> = {},
    ): Promise<UiActionResult> {
      return runAction(gateway, screen.actions, actionId, async () => {
        switch (actionId) {
          case 'actFreshnessQuery': {
            const view = await gateway.listFreshnessAssets(command());
            applyView(view);
            return {
              message: `查询完成：共 ${view.total} 条，第 ${view.page}/${Math.max(view.totalPages, 1)} 页`,
              data: view,
            };
          }
          case 'actFreshnessScan': {
            const scan = await gateway.scanFreshness({});
            state = { ...state, lastScan: scan };
            await refresh();
            return {
              message: `保鲜扫描完成：扫描 ${scan.scannedCount} 项，新鲜 ${scan.freshCount}、待刷新 ${scan.pendingCount}、已过期 ${scan.expiredCount}、未标注 ${scan.unlabeledCount}`,
              data: scan,
            };
          }
          case 'actFreshnessRefresh': {
            const assetId = requireSelection(
              optionalText(form, 'assetId') ?? state.selectedAssetId,
              '请先在列表中选择一行知识资产',
            );
            const current = state.rows.find((row) => row.assetId === assetId);
            const refreshed = await gateway.refreshFreshness({
              assetId,
              ...(current === undefined ? {} : { assetType: current.assetType }),
            });
            state = { ...state, lastRefresh: refreshed };
            await refresh();
            return {
              message: `已提交刷新任务 ${refreshed.task.refreshTaskId}（${refreshed.task.refreshScope}，${refreshed.task.taskStatus}），影响资产 ${refreshed.affectedAssetCount} 项`,
              data: refreshed,
            };
          }
          case 'actFreshnessRunTasks': {
            const run = await gateway.runRefreshTasks({});
            state = { ...state, lastRun: run };
            await refresh();
            return {
              message: `刷新任务执行完成：刷新 ${run.refreshedCount} 项、失败 ${run.failedCount} 项、跳过 ${run.skippedCount} 项`,
              data: run,
            };
          }
          case 'actFreshnessExport': {
            const format = assertGovernanceExportFormat(
              optionalText(form, 'format') ?? state.exportFormat,
            );
            const exported = await gateway.exportGovernanceReport({
              reportId: 'REP-SUPP-S9-02',
              format,
            });
            state = { ...state, lastExport: exported };
            return {
              message: `已导出知识保鲜清单（${exported.format}）：${exported.fileName}，共 ${exported.rowCount} 行`,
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

export type KnowledgeFreshnessController = Awaited<ReturnType<typeof createKnowledgeFreshnessController>>;
