import {
  ENABLED_STATUSES,
  SKILL_SOURCE_STATUS_DEFAULT,
  SKILL_SOURCE_TYPES,
  type SkillClientGateway,
  type SkillSourceView,
} from '@ontology-harness/contracts';
import { SKILL_SOURCE_LIST_SCREEN } from '../screens/skill-source-list.js';
import {
  optionalText,
  requireEnum,
  requireSelection,
  requireText,
  runAction,
  uiPrecondition,
  type UiActionResult,
} from './support.js';

export interface SkillSourceDialogState {
  readonly mode: 'add' | 'edit';
  readonly values: Record<string, string>;
}

export interface SkillSourceListState {
  readonly rows: readonly SkillSourceView[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly totalPages: number;
  readonly selectedSourceCode?: string;
  readonly dialog?: SkillSourceDialogState;
  readonly lastToggle?: SkillSourceView;
}

/** S11 技能来源：4 个行动点全部落在 FUNC-12（新增/编辑/保存/启停） */
export function createSkillSourceListController(gateway: SkillClientGateway) {
  const screen = SKILL_SOURCE_LIST_SCREEN;
  let state: SkillSourceListState = {
    rows: [],
    total: 0,
    page: 1,
    pageSize: screen.pagination?.defaultPageSize ?? 20,
    totalPages: 0,
  };

  function refresh(page = state.page, pageSize = state.pageSize): void {
    const view = gateway.listSkillSources({ page, pageSize });
    state = { ...state, ...view };
  }

  function selectedRow(): SkillSourceView {
    const code = requireSelection(state.selectedSourceCode, '请先在列表中选择一行技能来源');
    const row = state.rows.find((item) => item.sourceCode === code);
    if (!row) {
      throw uiPrecondition('所选技能来源不在当前列表页，请先翻页或刷新', { sourceCode: code });
    }
    return row;
  }

  function openDialog(mode: 'add' | 'edit', values: Record<string, string>): void {
    state = { ...state, dialog: { mode, values } };
  }

  function dialogValues(): SkillSourceDialogState {
    if (!state.dialog) {
      throw uiPrecondition('请先打开新增或编辑技能来源对话框');
    }
    return state.dialog;
  }

  refresh();

  return {
    screen,
    state: (): SkillSourceListState => state,
    refresh,
    gotoPage(page: number): void {
      refresh(page);
    },
    setPageSize(pageSize: number): void {
      refresh(1, pageSize);
    },
    select(sourceCode: string | undefined): void {
      state = { ...state, selectedSourceCode: sourceCode };
    },
    setDialogValue(field: string, value: string): void {
      const dialog = dialogValues();
      state = { ...state, dialog: { mode: dialog.mode, values: { ...dialog.values, [field]: value } } };
    },
    closeDialog(): void {
      state = { ...state, dialog: undefined };
    },
    invoke(actionId: string): UiActionResult {
      return runAction(gateway, screen.actions, actionId, () => {
        switch (actionId) {
          case 'actSourceAdd': {
            openDialog('add', { sourceStatus: SKILL_SOURCE_STATUS_DEFAULT });
            return { message: '已打开新增技能来源对话框' };
          }
          case 'actSourceEdit': {
            const row = selectedRow();
            openDialog('edit', {
              sourceCode: row.sourceCode,
              sourceName: row.sourceName,
              sourceType: row.sourceType,
              sourcePath: row.sourcePath,
              sourceStatus: row.sourceStatus,
              remark: row.remark ?? '',
            });
            return { message: `已打开编辑技能来源对话框：${row.sourceName}`, data: row };
          }
          case 'actSourceSave': {
            const dialog = dialogValues();
            const sourceName = requireText(dialog.values, 'sourceName', '来源名称不能为空');
            const sourceType = requireEnum(dialog.values.sourceType, SKILL_SOURCE_TYPES, '来源类型');
            const sourcePath = requireText(dialog.values, 'sourcePath', '来源路径不能为空');
            const sourceStatus = requireEnum(dialog.values.sourceStatus, ENABLED_STATUSES, '来源状态');
            const remark = optionalText(dialog.values, 'remark');
            const saved = gateway.saveSkillSource({
              ...(dialog.mode === 'edit' ? { sourceCode: dialog.values.sourceCode ?? '' } : {}),
              sourceName,
              sourceType,
              sourcePath,
              sourceStatus,
              remark,
            });
            // Host 维护入口不改状态（状态机唯一入口是 toggleSkillSource），
            // 而 MU 的来源状态是必填可编辑字段，故状态确有变化时再走一次启停，避免静默丢弃用户输入
            const effective =
              saved.sourceStatus === sourceStatus
                ? saved
                : gateway.toggleSkillSource({ sourceCode: saved.sourceCode, action: sourceStatus });
            state = { ...state, dialog: undefined, selectedSourceCode: effective.sourceCode };
            refresh();
            return {
              message: `技能来源已保存：${effective.sourceName}（${effective.sourceStatus}）`,
              data: effective,
            };
          }
          case 'actSourceToggle': {
            const row = selectedRow();
            const action = row.sourceStatus === '启用' ? '停用' : '启用';
            const toggled = gateway.toggleSkillSource({ sourceCode: row.sourceCode, action });
            state = { ...state, lastToggle: toggled };
            refresh();
            return {
              message: `技能来源已${action}：${toggled.sourceName}（${toggled.sourceStatus}），已登记技能不随之变更`,
              data: toggled,
            };
          }
          default:
            throw uiPrecondition('操作点未在本界面实现', { actionId });
        }
      });
    },
  };
}

export type SkillSourceListController = ReturnType<typeof createSkillSourceListController>;