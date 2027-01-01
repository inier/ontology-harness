import type {
  OntologyClientGatewayPort,
  OntologyModelView,
  OntologyReleaseView,
  PublishModelView,
} from '@ontology-harness/contracts';
import { ONTOLOGY_RELEASE_LIST_SCREEN } from '../screens/ontology-release-list.js';
import {
  optionalText,
  requireSelection,
  requireText,
  runAction,
  uiPrecondition,
  type UiActionResult,
} from './support.js';

export interface ReleaseDialogState {
  readonly candidates: readonly OntologyModelView[];
  readonly values: Record<string, string>;
}

export interface ReleaseListState {
  readonly rows: readonly OntologyReleaseView[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly totalPages: number;
  readonly modelCodeFilter?: string;
  readonly selectedReleaseCode?: string;
  readonly dialog?: ReleaseDialogState;
  /** 本地表单暂存（仅界面状态，不发请求）：供屏幕适配器 setField 写入 */
  readonly form: Readonly<Record<string, string>>;
}

/** S03 本体发布版本：4 个行动点（FUNC-03 发布新版本/确认发布，FUNC-27 下线/归档）。网关端口异步化，业务语义不变。 */
export async function createReleaseListController(gateway: OntologyClientGatewayPort) {
  const screen = ONTOLOGY_RELEASE_LIST_SCREEN;
  let state: ReleaseListState = {
    rows: [],
    total: 0,
    page: 1,
    pageSize: screen.pagination?.defaultPageSize ?? 20,
    totalPages: 0,
    form: {},
  };

  async function refresh(page = state.page, pageSize = state.pageSize): Promise<void> {
    const view = await gateway.listReleases({ page, pageSize, modelCode: state.modelCodeFilter });
    state = { ...state, ...view };
  }

  function selectedRelease(): string {
    return requireSelection(state.selectedReleaseCode, '请先在列表中选择一行发布版本');
  }

  async function transition(action: '下线' | '归档'): Promise<{ message: string; data: unknown }> {
    const result = await gateway.transitionRelease({ releaseCode: selectedRelease(), action });
    await refresh();
    return {
      message: `版本已${action}：${result.releaseCode}，当前状态 ${result.releaseStatus}，失效语义条目 ${result.invalidatedEntryCount} 条`,
      data: result,
    };
  }

  await refresh();

  return {
    screen,
    state: (): ReleaseListState => state,
    refresh,
    async filterByModel(modelCode: string | undefined): Promise<void> {
      state = { ...state, modelCodeFilter: modelCode, page: 1 };
      await refresh(1);
    },
    select(releaseCode: string | undefined): void {
      state = { ...state, selectedReleaseCode: releaseCode };
    },
    /** 纯本地表单写入：只改界面状态，不发请求 */
    setField(field: string, value: string): void {
      state = { ...state, form: { ...state.form, [field]: value } };
    },
    setDialogValue(field: string, value: string): void {
      if (!state.dialog) {
        throw uiPrecondition('请先打开发布本体模型版本对话框');
      }
      state = {
        ...state,
        dialog: { candidates: state.dialog.candidates, values: { ...state.dialog.values, [field]: value } },
      };
    },
    closeDialog(): void {
      state = { ...state, dialog: undefined };
    },
    async invoke(actionId: string, form: Readonly<Record<string, unknown>> = {}): Promise<UiActionResult> {
      return runAction(gateway, screen.actions, actionId, async () => {
        switch (actionId) {
          case 'actReleaseNew': {
            const candidates = (await gateway.listModels({ page: 1, pageSize: screen.pagination?.maxPageSize ?? 100 })).rows;
            state = { ...state, dialog: { candidates, values: {} } };
            return {
              message: `已打开发布本体模型版本对话框，可选本体模型 ${candidates.length} 个`,
              data: candidates,
            };
          }
          case 'actReleaseConfirm': {
            const values = state.dialog?.values ?? form;
            const modelCode = requireText(values, 'modelCode', '请选择要发布的本体模型');
            const releaseVersionNo = requireText(values, 'releaseVersionNo', '发布版本号不能为空');
            const published: PublishModelView = await gateway.publishModel({
              modelCode,
              releaseVersionNo,
              releaseNote: optionalText(values, 'releaseNote'),
            });
            state = { ...state, dialog: undefined, selectedReleaseCode: published.release.releaseCode };
            await refresh();
            return {
              message: `已发布版本 ${published.release.releaseVersionNo}（${published.release.modelName}），登记语义条目 ${published.semanticEntryCount} 条`,
              data: published,
            };
          }
          case 'actReleaseOffline':
            return transition('下线');
          case 'actReleaseArchive':
            return transition('归档');
          default:
            throw uiPrecondition('操作点未在本界面实现', { actionId });
        }
      });
    },
  };
}

export type ReleaseListController = Awaited<ReturnType<typeof createReleaseListController>>;