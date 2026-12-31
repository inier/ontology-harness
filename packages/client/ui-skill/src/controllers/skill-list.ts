import {
  INVOCATION_POLICIES,
  type DeleteSkillView,
  type ImportSkillView,
  type RemoveSkillView,
  type SkillClientGateway,
  type SkillDetailView,
  type SkillView,
  type ToggleSkillView,
} from '@ontology-harness/contracts';
import { SKILL_LIST_SCREEN } from '../screens/skill-list.js';
import {
  requireEnum,
  requireSelection,
  requireText,
  runAction,
  uiPrecondition,
  type UiActionResult,
} from './support.js';

export interface SkillImportDialogState {
  readonly values: Record<string, string>;
}

export interface SkillPolicyDialogState {
  readonly skillCode: string;
  readonly values: Record<string, string>;
}

/** 待确认的终止操作：下架（FUNC-16）与删除（FUNC-30）都要求二次确认 */
export type SkillConfirmActionId = 'actSkillRemove' | 'actSkillDelete';

export interface SkillListState {
  readonly rows: readonly SkillView[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly totalPages: number;
  readonly selectedSkillCode?: string;
  readonly importDialog?: SkillImportDialogState;
  readonly policyDialog?: SkillPolicyDialogState;
  readonly detail?: SkillDetailView;
  readonly lastImport?: ImportSkillView;
  readonly lastPolicy?: SkillView;
  readonly lastToggle?: ToggleSkillView;
  readonly lastRemove?: RemoveSkillView;
  readonly lastDelete?: DeleteSkillView;
  readonly confirmActionId?: SkillConfirmActionId;
  readonly confirmSkillCode?: string;
  readonly skillConfirmMessage?: string;
}

/**
 * S12 技能目录：7 个行动点（FUNC-13 导入/确认导入、FUNC-14 策略/保存策略、
 * FUNC-15 启停、FUNC-16 下架、FUNC-30 删除）。
 * 下架与删除首次触发只登记待确认态，二次触发同一行同一操作才提交（V9 操作步骤要求确认）。
 */
export function createSkillListController(gateway: SkillClientGateway) {
  const screen = SKILL_LIST_SCREEN;
  let state: SkillListState = {
    rows: [],
    total: 0,
    page: 1,
    pageSize: screen.pagination?.defaultPageSize ?? 20,
    totalPages: 0,
  };

  function refresh(page = state.page, pageSize = state.pageSize): void {
    const view = gateway.listSkills({ page, pageSize });
    state = { ...state, ...view };
  }

  function selectedRow(): SkillView {
    const code = requireSelection(state.selectedSkillCode, '请先在列表中选择一行技能');
    const row = state.rows.find((item) => item.skillCode === code);
    if (!row) {
      throw uiPrecondition('所选技能不在当前列表页，请先翻页或刷新', { skillCode: code });
    }
    return row;
  }

  function clearConfirm(): SkillListState {
    return { ...state, confirmActionId: undefined, confirmSkillCode: undefined, skillConfirmMessage: undefined };
  }

  function importValues(): SkillImportDialogState {
    if (!state.importDialog) {
      throw uiPrecondition('请先打开导入技能对话框');
    }
    return state.importDialog;
  }

  function policyValues(): SkillPolicyDialogState {
    if (!state.policyDialog) {
      throw uiPrecondition('请先打开调用策略对话框');
    }
    return state.policyDialog;
  }

  refresh();

  return {
    screen,
    state: (): SkillListState => state,
    refresh,
    gotoPage(page: number): void {
      refresh(page);
    },
    setPageSize(pageSize: number): void {
      refresh(1, pageSize);
    },
    select(skillCode: string | undefined): void {
      // 换行即撤销待确认态，避免确认态跟着选择漂移到另一行
      state = { ...clearConfirm(), selectedSkillCode: skillCode };
    },
    setImportValue(field: string, value: string): void {
      const dialog = importValues();
      state = { ...state, importDialog: { values: { ...dialog.values, [field]: value } } };
    },
    setPolicyValue(field: string, value: string): void {
      const dialog = policyValues();
      state = {
        ...state,
        policyDialog: { skillCode: dialog.skillCode, values: { ...dialog.values, [field]: value } },
      };
    },
    closeDialog(): void {
      state = { ...state, importDialog: undefined, policyDialog: undefined };
    },
    invoke(actionId: string): UiActionResult {
      return runAction(gateway, screen.actions, actionId, () => {
        switch (actionId) {
          case 'actSkillImport': {
            state = { ...state, importDialog: { values: {} }, policyDialog: undefined };
            return { message: '已打开导入技能对话框' };
          }
          case 'actSkillImportConfirm': {
            const dialog = importValues();
            const sourceCode = requireText(dialog.values, 'sourceCode', '请选择技能来源');
            const skillKey = requireText(dialog.values, 'skillKey', '技能标识不能为空');
            const displayName = requireText(dialog.values, 'displayName', '显示名称不能为空');
            const versionNo = requireText(dialog.values, 'versionNo', '版本号不能为空');
            const skillDescription = requireText(dialog.values, 'skillDescription', '技能描述不能为空');
            const instructionContent = requireText(dialog.values, 'instructionContent', '指令内容不能为空');
            const imported = gateway.importSkill({
              sourceCode,
              skillKey,
              displayName,
              skillDescription,
              versionNo,
              instructionContent,
            });
            state = {
              ...state,
              importDialog: undefined,
              lastImport: imported,
              selectedSkillCode: imported.skill.skillCode,
            };
            refresh();
            return {
              message: `技能已导入：${imported.skill.displayName}（${imported.mode}，当前版本 ${imported.skill.currentVersionNo}，状态 ${imported.skill.skillStatus}）`,
              data: imported,
            };
          }
          case 'actSkillPolicy': {
            const row = selectedRow();
            const detail = gateway.getSkillDetail({ skillCode: row.skillCode });
            state = {
              ...state,
              detail,
              importDialog: undefined,
              policyDialog: { skillCode: detail.skillCode, values: { invocationPolicy: detail.invocationPolicy } },
            };
            return {
              message: `已打开调用策略对话框：${detail.displayName}（当前 ${detail.invocationPolicy}，共 ${detail.versions.length} 个版本）`,
              data: detail,
            };
          }
          case 'actSkillPolicySave': {
            const dialog = policyValues();
            const invocationPolicy = requireEnum(dialog.values.invocationPolicy, INVOCATION_POLICIES, '调用策略');
            const saved = gateway.setSkillPolicy({ skillCode: dialog.skillCode, invocationPolicy });
            state = { ...state, policyDialog: undefined, lastPolicy: saved };
            refresh();
            return {
              message: `调用策略已保存：${saved.displayName}（${saved.invocationPolicy}）`,
              data: saved,
            };
          }
          case 'actSkillToggle': {
            const row = selectedRow();
            const action = row.skillStatus === '已启用' ? '停用' : '启用';
            const toggled = gateway.toggleSkill({ skillCode: row.skillCode, action });
            state = { ...state, lastToggle: toggled };
            refresh();
            const linkage =
              action === '停用'
                ? `，联动失效应用能力绑定 ${toggled.invalidatedBindingCount} 个、标记需重新发布应用 ${toggled.markedAppCodes.length} 个`
                : '';
            return {
              message: `技能已${action}：${row.displayName}（${toggled.skillStatus}）${linkage}`,
              data: toggled,
            };
          }
          case 'actSkillRemove': {
            const row = selectedRow();
            if (state.confirmActionId !== actionId || state.confirmSkillCode !== row.skillCode) {
              const message = `下架后「${row.displayName}」退出技能目录，技能与版本只读保留且不可再启用。请再次点击「下架」确认（V9 FUNC-16 操作步骤3）`;
              state = {
                ...state,
                confirmActionId: actionId,
                confirmSkillCode: row.skillCode,
                skillConfirmMessage: message,
              };
              return { message };
            }
            const removed = gateway.removeSkill({ skillCode: row.skillCode });
            state = { ...clearConfirm(), lastRemove: removed };
            refresh();
            return {
              message: `技能已下架：${row.displayName}（${removed.skillStatus}）`,
              data: removed,
            };
          }
          case 'actSkillDelete': {
            const row = selectedRow();
            if (state.confirmActionId !== actionId || state.confirmSkillCode !== row.skillCode) {
              const message = `删除将逻辑删除「${row.displayName}」及其 ${row.versionCount} 个技能版本。请再次点击「删除」确认（V9 FUNC-30 操作步骤2）`;
              state = {
                ...state,
                confirmActionId: actionId,
                confirmSkillCode: row.skillCode,
                skillConfirmMessage: message,
              };
              return { message };
            }
            const deleted = gateway.deleteSkill({ skillCode: row.skillCode });
            state = { ...clearConfirm(), lastDelete: deleted };
            refresh();
            return {
              message: `技能已删除：${row.displayName}，同时删除技能版本 ${deleted.deletedVersionCount} 个`,
              data: deleted,
            };
          }
          default:
            throw uiPrecondition('操作点未在本界面实现', { actionId });
        }
      });
    },
  };
}

export type SkillListController = ReturnType<typeof createSkillListController>;