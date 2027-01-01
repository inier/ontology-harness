import {
  ACCESS_TYPES,
  DATA_SOURCE_ENABLED_DEFAULT,
  ENABLED_STATUSES,
  type KnowledgeClientGatewayPort,
  type KnowledgeDataSourceView,
  type SyncDataSourceView,
} from '@ontology-harness/contracts';
import { KB_DATA_SOURCE_LIST_SCREEN } from '../screens/kb-data-source-list.js';
import {
  requireEnum,
  requireSelection,
  requireText,
  runAction,
  uiPrecondition,
  type UiActionResult,
} from './support.js';

export interface DataSourceDialogState {
  readonly mode: 'add' | 'edit';
  readonly values: Record<string, string>;
  /** 编辑时接入配置回填的是脱敏值，只有用户改过才把明文提交给 Host 重新加密 */
  readonly accessConfigTouched: boolean;
}

export interface DataSourceListState {
  readonly rows: readonly KnowledgeDataSourceView[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly totalPages: number;
  readonly selectedDataSourceCode?: string;
  readonly dialog?: DataSourceDialogState;
  readonly lastSync?: SyncDataSourceView;
}

/** S06 知识数据源：5 个行动点（FUNC-33 新增/编辑/保存/启停、FUNC-34 同步） */
export async function createDataSourceListController(gateway: KnowledgeClientGatewayPort) {
  const screen = KB_DATA_SOURCE_LIST_SCREEN;
  let state: DataSourceListState = {
    rows: [],
    total: 0,
    page: 1,
    pageSize: screen.pagination?.defaultPageSize ?? 20,
    totalPages: 0,
  };

  async function refresh(page = state.page, pageSize = state.pageSize): Promise<void> {
    const view = await gateway.listDataSources({ page, pageSize });
    state = { ...state, ...view };
  }

  function selectedRow(): KnowledgeDataSourceView {
    const code = requireSelection(state.selectedDataSourceCode, '请先在列表中选择一行知识数据源');
    const row = state.rows.find((item) => item.dataSourceCode === code);
    if (!row) {
      throw uiPrecondition('所选知识数据源不在当前列表页，请先翻页或刷新', { dataSourceCode: code });
    }
    return row;
  }

  function openDialog(
    mode: 'add' | 'edit',
    values: Record<string, string>,
    accessConfigTouched = false,
  ): void {
    state = { ...state, dialog: { mode, values, accessConfigTouched } };
  }

  function dialogValues(): DataSourceDialogState {
    if (!state.dialog) {
      throw uiPrecondition('请先打开新增或编辑知识数据源对话框');
    }
    return state.dialog;
  }

  await refresh();

  return {
    screen,
    state: (): DataSourceListState => state,
    refresh,
    async gotoPage(page: number): Promise<void> {
      await refresh(page);
    },
    async setPageSize(pageSize: number): Promise<void> {
      await refresh(1, pageSize);
    },
    select(dataSourceCode: string | undefined): void {
      state = { ...state, selectedDataSourceCode: dataSourceCode };
    },
    setDialogValue(field: string, value: string): void {
      const dialog = dialogValues();
      state = {
        ...state,
        dialog: {
          mode: dialog.mode,
          values: { ...dialog.values, [field]: value },
          accessConfigTouched: dialog.accessConfigTouched || field === 'accessConfig',
        },
      };
    },
    closeDialog(): void {
      state = { ...state, dialog: undefined };
    },
    async invoke(actionId: string): Promise<UiActionResult> {
      return runAction(gateway, screen.actions, actionId, async () => {
        switch (actionId) {
          case 'actDsAdd': {
            openDialog('add', { enabledStatus: DATA_SOURCE_ENABLED_DEFAULT });
            return { message: '已打开新增知识数据源对话框' };
          }
          case 'actDsEdit': {
            const row = selectedRow();
            openDialog('edit', {
              dataSourceCode: row.dataSourceCode,
              kbCode: row.kbCode,
              dataSourceName: row.dataSourceName,
              accessType: row.accessType,
              enabledStatus: row.enabledStatus,
              accessConfig: row.accessConfigMasked,
            });
            return { message: `已打开编辑知识数据源对话框：${row.dataSourceName}`, data: row };
          }
          case 'actDsSave': {
            const dialog = dialogValues();
            const kbCode = requireText(dialog.values, 'kbCode', '所属知识库不能为空');
            const dataSourceName = requireText(dialog.values, 'dataSourceName', '数据源名称不能为空');
            const accessType = requireEnum(dialog.values.accessType, ACCESS_TYPES, '接入类型');
            const enabledStatus = requireEnum(dialog.values.enabledStatus, ENABLED_STATUSES, '启用状态');
            const accessConfig =
              dialog.mode === 'add' || dialog.accessConfigTouched
                ? requireText(dialog.values, 'accessConfig', '接入配置不能为空')
                : undefined;
            const saved = await gateway.saveDataSource({
              ...(dialog.mode === 'edit' ? { dataSourceCode: dialog.values.dataSourceCode ?? '' } : {}),
              kbCode,
              dataSourceName,
              accessType,
              enabledStatus,
              ...(accessConfig === undefined ? {} : { accessConfig }),
            });
            state = { ...state, dialog: undefined, selectedDataSourceCode: saved.dataSourceCode };
            await refresh();
            return { message: `知识数据源已保存：${saved.dataSourceName}`, data: saved };
          }
          case 'actDsToggle': {
            const row = selectedRow();
            const action = row.enabledStatus === '启用' ? '停用' : '启用';
            const toggled = await gateway.toggleDataSource({ dataSourceCode: row.dataSourceCode, action });
            await refresh();
            return { message: `数据源已${action}：${toggled.dataSourceName}`, data: toggled };
          }
          case 'actDsSync': {
            const row = selectedRow();
            const synced = await gateway.syncDataSource({ dataSourceCode: row.dataSourceCode });
            state = { ...state, lastSync: synced };
            await refresh();
            return {
              message: `数据源同步完成：${synced.dataSource.dataSourceName}，入库文档 ${synced.ingestedDocuments.length} 篇，知识库文档总数 ${synced.documentCount}`,
              data: synced,
            };
          }
          default:
            throw uiPrecondition('操作点未在本界面实现', { actionId });
        }
      });
    },
  };
}

export type DataSourceListController = Awaited<ReturnType<typeof createDataSourceListController>>;