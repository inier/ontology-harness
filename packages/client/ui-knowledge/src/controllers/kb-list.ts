import {
  ENABLED_STATUSES,
  ONTOLOGY_ENABLED_DEFAULT,
  type KnowledgeBaseView,
  type KnowledgeClientGatewayPort,
  type ToggleKnowledgeBaseView,
  type VoidKnowledgeBaseView,
} from '@ontology-harness/contracts';
import { KB_LIST_SCREEN } from '../screens/kb-list.js';
import {
  optionalText,
  requireEnum,
  requireSelection,
  requireText,
  runAction,
  uiPrecondition,
  type UiActionResult,
} from './support.js';

export interface KbDialogState {
  readonly mode: 'add' | 'edit';
  readonly values: Record<string, string>;
}

export interface KbListState {
  readonly rows: readonly KnowledgeBaseView[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly totalPages: number;
  readonly selectedKbCode?: string;
  readonly dialog?: KbDialogState;
  readonly lastToggle?: ToggleKnowledgeBaseView;
  readonly lastVoid?: VoidKnowledgeBaseView;
  /** 待确认作废的知识库编码：首次触发只登记，二次触发同一行才提交（V9 FUNC-10 步骤3，S-06） */
  readonly voidConfirmKbCode?: string;
  readonly voidConfirmMessage?: string;
}

/** S05 知识库维护：5 个行动点（FUNC-06 新增/编辑/保存、FUNC-09 启停、FUNC-10 作废） */
export async function createKbListController(gateway: KnowledgeClientGatewayPort) {
  const screen = KB_LIST_SCREEN;
  let state: KbListState = {
    rows: [],
    total: 0,
    page: 1,
    pageSize: screen.pagination?.defaultPageSize ?? 20,
    totalPages: 0,
  };

  async function refresh(page = state.page, pageSize = state.pageSize): Promise<void> {
    const view = await gateway.listKnowledgeBases({ page, pageSize });
    state = { ...state, ...view };
  }

  function selectedKb(): string {
    return requireSelection(state.selectedKbCode, '请先在列表中选择一行知识库');
  }

  function openDialog(mode: 'add' | 'edit', values: Record<string, string>): void {
    state = { ...state, dialog: { mode, values } };
  }

  function dialogValues(): KbDialogState {
    if (!state.dialog) {
      throw uiPrecondition('请先打开新增或编辑知识库对话框');
    }
    return state.dialog;
  }

  await refresh();

  return {
    screen,
    state: (): KbListState => state,
    refresh,
    async gotoPage(page: number): Promise<void> {
      await refresh(page);
    },
    async setPageSize(pageSize: number): Promise<void> {
      await refresh(1, pageSize);
    },
    select(kbCode: string | undefined): void {
      // 换行即撤销待确认态，避免确认态跟着选择漂移到另一行
      state = {
        ...state,
        selectedKbCode: kbCode,
        voidConfirmKbCode: undefined,
        voidConfirmMessage: undefined,
      };
    },
    setDialogValue(field: string, value: string): void {
      const dialog = dialogValues();
      state = { ...state, dialog: { mode: dialog.mode, values: { ...dialog.values, [field]: value } } };
    },
    closeDialog(): void {
      state = { ...state, dialog: undefined };
    },
    async invoke(actionId: string): Promise<UiActionResult> {
      return runAction(gateway, screen.actions, actionId, async () => {
        switch (actionId) {
          case 'actKbAdd': {
            openDialog('add', { ontologyEnabled: ONTOLOGY_ENABLED_DEFAULT });
            return { message: '已打开新增知识库对话框' };
          }
          case 'actKbEdit': {
            const detail = await gateway.getKnowledgeBase({ kbCode: selectedKb() });
            openDialog('edit', {
              kbCode: detail.kbCode,
              kbName: detail.kbName,
              kbDescription: detail.kbDescription ?? '',
              ontologyModelCode: detail.ontologyModelCode ?? '',
              ontologyEnabled: detail.ontologyEnabled,
            });
            return { message: `已打开编辑知识库对话框：${detail.kbName}`, data: detail };
          }
          case 'actKbSave': {
            const dialog = dialogValues();
            const kbName = requireText(dialog.values, 'kbName', '知识库名称不能为空');
            const ontologyEnabled = requireEnum(dialog.values.ontologyEnabled, ENABLED_STATUSES, '本体启用状态');
            const kbDescription = optionalText(dialog.values, 'kbDescription');
            const ontologyModelCode = optionalText(dialog.values, 'ontologyModelCode');
            const saved = await gateway.saveKnowledgeBase({
              ...(dialog.mode === 'edit' ? { kbCode: dialog.values.kbCode ?? '' } : {}),
              kbName,
              kbDescription,
              ontologyModelCode,
              ontologyEnabled,
            });
            state = { ...state, dialog: undefined, selectedKbCode: saved.kbCode };
            await refresh();
            return { message: `知识库已保存：${saved.kbName}`, data: saved };
          }
          case 'actKbToggle': {
            const kbCode = selectedKb();
            const current =
              state.rows.find((row) => row.kbCode === kbCode) ?? (await gateway.getKnowledgeBase({ kbCode }));
            const action = current.kbStatus === '已启用' ? '停用' : '启用';
            const toggled = await gateway.toggleKnowledgeBase({ kbCode, action });
            state = { ...state, lastToggle: toggled };
            await refresh();
            const linkage =
              action === '停用'
                ? `，联动失效应用能力绑定 ${toggled.invalidatedBindingCount} 个、标记需重新发布应用 ${toggled.markedAppCodes.length} 个`
                : '';
            return {
              message: `知识库已${action}：${current.kbName}（${toggled.kbStatus}）${linkage}`,
              data: toggled,
            };
          }
          case 'actKbVoid': {
            const kbCode = selectedKb();
            const current =
              state.rows.find((row) => row.kbCode === kbCode) ?? (await gateway.getKnowledgeBase({ kbCode }));
            if (state.voidConfirmKbCode !== kbCode) {
              const message = `作废不可恢复：「${current.kbName}」的全部知识文档与分块将级联作废，其本体对象/链接实例同步失效。请再次点击「作废」确认（V9 FUNC-10 操作步骤3）`;
              state = { ...state, voidConfirmKbCode: kbCode, voidConfirmMessage: message };
              return { message };
            }
            const voided = await gateway.voidKnowledgeBase({ kbCode });
            state = {
              ...state,
              lastVoid: voided,
              voidConfirmKbCode: undefined,
              voidConfirmMessage: undefined,
            };
            await refresh();
            return {
              message: `知识库已作废：${current.kbName}（${voided.kbStatus}），级联作废文档 ${voided.voidedDocumentCount} 篇，失效对象实例 ${voided.invalidatedObjectCount} 个、链接实例 ${voided.invalidatedLinkCount} 个`,
              data: voided,
            };
          }
          default:
            throw uiPrecondition('操作点未在本界面实现', { actionId });
        }
      });
    },
  };
}

export type KbListController = Awaited<ReturnType<typeof createKbListController>>;
