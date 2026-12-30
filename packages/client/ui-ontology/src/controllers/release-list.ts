import type {
  OntologyClientGateway,
  OntologyModelView,
  OntologyReleaseView,
  PublishModelView,
} from '@ontology-harness/contracts';
import { ONTOLOGY_RELEASE_LIST_SCREEN } from '../screens/ontology-release-list.js';
import {
  actionOf,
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
}

/** S03 本体发布版本：4 个行动点（FUNC-03 发布新版本/确认发布，FUNC-27 下线/归档） */
export function createReleaseListController(gateway: OntologyClientGateway) {
  const screen = ONTOLOGY_RELEASE_LIST_SCREEN;
  let state: ReleaseListState = {
    rows: [],
    total: 0,
    page: 1,
    pageSize: screen.pagination?.defaultPageSize ?? 20,
    totalPages: 0,
  };

  function refresh(page = state.page, pageSize = state.pageSize): void {
    const view = gateway.listReleases({ page, pageSize, modelCode: state.modelCodeFilter });
    state = { ...state, ...view };
  }

  function selectedRelease(): string {
    return requireSelection(state.selectedReleaseCode, '请先在列表中选择一行发布版本');
  }

  function transition(action: '下线' | '归档'): { message: string; data: unknown } {
    const result = gateway.transitionRelease({ releaseCode: selectedRelease(), action });
    refresh();
    return {
      message: `版本已${action}：${result.releaseCode}，当前状态 ${result.releaseStatus}，失效语义条目 ${result.invalidatedEntryCount} 条`,
      data: result,
    };
  }

  refresh();

  return {
    screen,
    state: (): ReleaseListState => state,
    refresh,
    filterByModel(modelCode: string | undefined): void {
      state = { ...state, modelCodeFilter: modelCode, page: 1 };
      refresh(1);
    },
    select(releaseCode: string | undefined): void {
      state = { ...state, selectedReleaseCode: releaseCode };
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
    invoke(actionId: string, form: Readonly<Record<string, unknown>> = {}): UiActionResult {
      const action = actionOf(screen.actions, actionId);
      return runAction(gateway, action, () => {
        switch (actionId) {
          case 'actReleaseNew': {
            const candidates = gateway.listModels({ page: 1, pageSize: screen.pagination?.maxPageSize ?? 100 }).rows;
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
            const published: PublishModelView = gateway.publishModel({
              modelCode,
              releaseVersionNo,
              releaseNote: optionalText(values, 'releaseNote'),
            });
            state = { ...state, dialog: undefined, selectedReleaseCode: published.release.releaseCode };
            refresh();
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

export type ReleaseListController = ReturnType<typeof createReleaseListController>;