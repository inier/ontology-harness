import {
  ENABLED_STATUSES,
  SCREEN_LAYOUT_RULES,
  type ClientElementContribution,
  type ClientGridColumn,
  type ClientScreenSpec,
  type OptionSetRef,
} from '@ontology-harness/contracts';
import { actionIdOfElement, isLocalElement } from '../screens/action-bindings.js';

/**
 * 纯 TS 自包含 HTML 渲染器（零第三方依赖、不依赖 DOM 类型）：
 * 区域构成与每行控件数取自 SCREEN_LAYOUT_RULES（UI 原型 §2），
 * 控件类型取自 MU elements[].type 与强制控件映射（UI 原型 §2.5）。
 * 候选值优先级 state.options > element.optionValues > optionsRef 枚举集；
 * 知识库域枚举（KB_STATUSES/DOC_STATUSES/DOC_TYPES/ACCESS_TYPES）未纳入 OPTION_SETS，走 optionValues。
 * 输出为可离线打开的静态页面骨架，交互由 controllers 承担；本切片不做真机 DSH 装载验证。
 */

export interface ScreenRenderState {
  readonly permissions: readonly string[];
  readonly rows?: readonly Readonly<Record<string, unknown>>[];
  readonly total?: number;
  readonly page?: number;
  readonly pageSize?: number;
  readonly totalPages?: number;
  readonly summary?: Readonly<Record<string, number>>;
  readonly values?: Readonly<Record<string, unknown>>;
  readonly dialogOpen?: boolean;
  readonly selectedKey?: string;
  readonly message?: string;
  /** 按元素 id 提供候选项（如弹出选择候选）；未提供时回落到 optionValues / optionsRef */
  readonly options?: Readonly<Record<string, readonly string[]>>;
}

const OPTION_VALUES: Partial<Readonly<Record<OptionSetRef, readonly string[]>>> = {
  ENABLED_STATUSES,
};

export function escapeHtml(value: unknown): string {
  const text = value === undefined || value === null ? '' : String(value);
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function optionsOf(
  element: { id: string; optionValues?: readonly string[]; optionsRef?: OptionSetRef },
  state: ScreenRenderState,
): readonly string[] {
  return (
    state.options?.[element.id] ??
    element.optionValues ??
    (element.optionsRef ? OPTION_VALUES[element.optionsRef] : undefined) ??
    []
  );
}

function permitted(state: ScreenRenderState, permissionRef: readonly string[]): boolean {
  return permissionRef.every((permission) => state.permissions.includes(permission));
}

function buttonHtml(
  spec: ClientScreenSpec,
  element: ClientElementContribution,
  state: ScreenRenderState,
): string {
  const actionId = actionIdOfElement(spec.screenId, element.id);
  const action = spec.actions.find((item) => item.actionId === actionId);
  const enabled = action ? permitted(state, action.permissionRef) : true;
  const attributes = [
    'type="button"',
    `id="${escapeHtml(element.id)}"`,
    `data-element-id="${escapeHtml(element.id)}"`,
    action ? `data-action-id="${escapeHtml(action.actionId)}"` : 'data-local="true"',
    action ? `data-behavior-ref="${escapeHtml(action.behaviorRef)}"` : '',
    enabled ? '' : 'disabled aria-disabled="true"',
  ].filter((item) => item.length > 0);
  const title = action && !enabled ? ` title="缺少${escapeHtml(action.permissionRef.join('、'))}"` : '';
  return `<button ${attributes.join(' ')}${title}>${escapeHtml(element.label)}</button>`;
}

function fieldControlHtml(
  element: ClientElementContribution,
  state: ScreenRenderState,
  value: unknown,
): string {
  const readOnly = element.io === 'O';
  const binding = element.dataBinding ?? element.id;
  const common = `id="${escapeHtml(element.id)}" name="${escapeHtml(binding)}" data-element-id="${escapeHtml(element.id)}" data-control-type="${escapeHtml(element.type)}"${readOnly ? ' readonly disabled' : ''}${element.required ? ' required aria-required="true"' : ''}`;
  const text = value === undefined || value === null ? '' : String(value);
  switch (element.type) {
    case 'TEXTAREA':
      return `<textarea ${common} rows="3">${escapeHtml(text)}</textarea>`;
    case 'COMBO': {
      const options = optionsOf(element, state)
        .map(
          (option) =>
            `<option value="${escapeHtml(option)}"${option === text ? ' selected' : ''}>${escapeHtml(option)}</option>`,
        )
        .join('');
      const blank = element.required ? '' : '<option value=""></option>';
      return `<select ${common}>${blank}${options}</select>`;
    }
    case 'DATEPICKER':
      return `<input type="datetime-local" ${common} value="${escapeHtml(text)}"/>`;
    case 'NUMBER':
      return `<input type="number" ${common} value="${escapeHtml(text)}"/>`;
    case 'CHECKBOX':
      return `<input type="checkbox" ${common}${text === 'true' ? ' checked' : ''}/>`;
    case 'POPUP_SELECT':
      return `<input type="text" ${common} value="${escapeHtml(text)}" data-popup-select="true"/><button type="button" data-popup-for="${escapeHtml(element.id)}">选择</button>`;
    default:
      return `<input type="text" ${common} value="${escapeHtml(text)}"/>`;
  }
}

function labelledFieldHtml(
  element: ClientElementContribution,
  state: ScreenRenderState,
): string {
  const binding = element.dataBinding ?? element.id;
  const value = state.values?.[binding];
  const supplement = element.supplementRef
    ? `<span class="supplement" data-supplement-ref="${escapeHtml(element.supplementRef)}">增补 ${escapeHtml(element.supplementRef)}</span>`
    : '';
  return `<div class="field" data-field="${escapeHtml(binding)}"><label for="${escapeHtml(element.id)}">${escapeHtml(element.label)}</label>${fieldControlHtml(element, state, value)}${supplement}</div>`;
}

function cellControlHtml(
  column: ClientGridColumn,
  row: Readonly<Record<string, unknown>>,
  rowIndex: number,
  state: ScreenRenderState,
): string {
  const value = row[column.field];
  if (!column.editable) return escapeHtml(value);
  const element: ClientElementContribution = {
    id: `${column.field}-${rowIndex}`,
    type: column.controlType ?? 'TEXTBOX',
    label: column.label,
    io: 'I_O',
    ...(column.required === undefined ? {} : { required: column.required }),
    ...(column.optionsRef === undefined ? {} : { optionsRef: column.optionsRef }),
    ...(column.optionValues === undefined ? {} : { optionValues: column.optionValues }),
    dataBinding: column.field,
  };
  return fieldControlHtml(element, state, value);
}

function gridHtml(
  spec: ClientScreenSpec,
  elementId: string,
  state: ScreenRenderState,
): string {
  const grid = spec.grids.find((item) => item.elementId === elementId);
  const element = spec.elements.find((item) => item.id === elementId);
  if (!grid || !element) return '';
  const rows = state.rows ?? [];
  const hasRowActions = grid.rowActionIds.length > 0;
  const head = [
    ...grid.columns.map((column) => `<th>${escapeHtml(column.label)}</th>`),
    hasRowActions || grid.deleteRowLabel ? '<th>操作</th>' : '',
  ].join('');
  const body = rows
    .map((row, rowIndex) => {
      const cells = grid.columns
        .map((column) => `<td>${cellControlHtml(column, row, rowIndex, state)}</td>`)
        .join('');
      const rowActions = grid.rowActionIds
        .map((actionId) => {
          const action = spec.actions.find((item) => item.actionId === actionId);
          if (!action) return '';
          const enabled = permitted(state, action.permissionRef);
          return `<button type="button" data-action-id="${escapeHtml(action.actionId)}" data-row-index="${rowIndex}"${enabled ? '' : ' disabled aria-disabled="true"'}>${escapeHtml(action.name)}</button>`;
        })
        .join('');
      const deleteButton = grid.deleteRowLabel
        ? `<button type="button" data-local="true" data-delete-row="${rowIndex}">${escapeHtml(grid.deleteRowLabel)}</button>`
        : '';
      const actionCell =
        hasRowActions || grid.deleteRowLabel ? `<td class="row-actions">${rowActions}${deleteButton}</td>` : '';
      const key = String(row[grid.columns[0]?.field ?? ''] ?? '');
      const selected = state.selectedKey !== undefined && state.selectedKey === key;
      return `<tr data-row-index="${rowIndex}" data-row-key="${escapeHtml(key)}"${selected ? ' data-selected="true" aria-selected="true"' : ''}>${cells}${actionCell}</tr>`;
    })
    .join('');
  const addRow = grid.inlineEditable
    ? gridLocalButtons(spec).map((item) => buttonHtml(spec, item, state)).join('')
    : '';
  return `<section class="grid" data-element-id="${escapeHtml(elementId)}"><h3>${escapeHtml(element.label)}</h3><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>${addRow}</section>`;
}

function paginationHtml(spec: ClientScreenSpec, state: ScreenRenderState): string {
  const pagination = spec.pagination;
  if (!pagination?.enabled) return '';
  const page = state.page ?? 1;
  const totalPages = state.totalPages ?? 0;
  const pageSize = state.pageSize ?? pagination.defaultPageSize;
  const options = pagination.pageSizeOptions
    .map(
      (size) =>
        `<option value="${size}"${size === pageSize ? ' selected' : ''}>${size}</option>`,
    )
    .join('');
  return `<nav class="pagination" data-pagination="true"><span data-total="${state.total ?? 0}">共 ${state.total ?? 0} 条</span><span>第 ${page}/${Math.max(totalPages, 1)} 页</span><button type="button" data-local="true" data-page="prev"${page <= 1 ? ' disabled' : ''}>上一页</button><button type="button" data-local="true" data-page="next"${page >= totalPages ? ' disabled' : ''}>下一页</button><label for="pageSize">每页条数</label><select id="pageSize" data-page-size="true" data-max-page-size="${pagination.maxPageSize}">${options}</select></nav>`;
}

function summaryHtml(spec: ClientScreenSpec, state: ScreenRenderState): string {
  const summary = spec.summary;
  if (!summary) return '';
  const tiles = summary.metrics
    .map(
      (metric) =>
        `<div class="metric" data-metric-id="${escapeHtml(metric.id)}" data-source-ref="${escapeHtml(metric.sourceRef)}"><span class="metric-label">${escapeHtml(metric.label)}</span><span class="metric-value">${escapeHtml(state.summary?.[metric.id] ?? 0)}</span></div>`,
    )
    .join('');
  return `<section class="summary" data-summary-scope="${summary.scope}">${tiles}</section>`;
}

function dialogSubmitElementIds(spec: ClientScreenSpec): ReadonlySet<string> {
  const submitActionIds = new Set(spec.dialogs.map((dialog) => dialog.submitActionId));
  return new Set(
    spec.elements
      .filter((element) => {
        const actionId = actionIdOfElement(spec.screenId, element.id);
        return actionId !== undefined && submitActionIds.has(actionId);
      })
      .map((element) => element.id),
  );
}

function dialogHtml(spec: ClientScreenSpec, state: ScreenRenderState): string {
  return spec.dialogs
    .map((dialog) => {
      const fields = dialog.elementIds
        .map((elementId) => spec.elements.find((item) => item.id === elementId))
        .filter((element): element is ClientElementContribution => element !== undefined)
        .map((element) => labelledFieldHtml(element, state))
        .join('');
      const submit = spec.actions.find((item) => item.actionId === dialog.submitActionId);
      const submitEnabled = submit ? permitted(state, submit.permissionRef) : true;
      const submitElement = spec.elements.find(
        (element) => actionIdOfElement(spec.screenId, element.id) === dialog.submitActionId,
      );
      const submitHtml = submitElement
        ? buttonHtml(spec, submitElement, state)
        : `<button type="button" data-action-id="${escapeHtml(dialog.submitActionId)}"${submitEnabled ? '' : ' disabled aria-disabled="true"'}>${escapeHtml(submit?.name ?? '确定')}</button>`;
      const cancel = dialog.cancelElementId
        ? `<button type="button" data-local="true" data-element-id="${escapeHtml(dialog.cancelElementId)}">${escapeHtml(spec.elements.find((item) => item.id === dialog.cancelElementId)?.label ?? '取消')}</button>`
        : '';
      return `<section class="dialog" data-dialog-id="${escapeHtml(dialog.dialogId)}" data-controls-per-row="${dialog.controlsPerRow}" data-opened-by="${escapeHtml(dialog.openedByActionId)}"${state.dialogOpen ? '' : ' hidden'}><h3>${escapeHtml(dialog.title)}</h3><div class="fields" style="--controls-per-row:${dialog.controlsPerRow}">${fields}</div><footer>${submitHtml}${cancel}</footer></section>`;
    })
    .join('');
}

/** 表格内维护的本地按钮：随表格渲染，不进工具栏（知识库域六屏均为弹窗编辑或查询，故通常为空） */
function gridLocalButtons(spec: ClientScreenSpec): readonly ClientElementContribution[] {
  if (!spec.grids.some((grid) => grid.inlineEditable)) return [];
  const cancelIds = new Set(spec.dialogs.map((dialog) => dialog.cancelElementId));
  return spec.elements.filter(
    (element) =>
      element.type === 'BUTTON' &&
      isLocalElement(spec.screenId, element.id) &&
      element.id !== 'btnExit' &&
      !cancelIds.has(element.id),
  );
}

function toolbarButtons(spec: ClientScreenSpec): readonly ClientElementContribution[] {
  const dialogElementIds = new Set(
    spec.dialogs.flatMap((dialog) => [...dialog.elementIds, dialog.cancelElementId ?? '']),
  );
  const gridLocalIds = new Set(gridLocalButtons(spec).map((element) => element.id));
  const submitIds = dialogSubmitElementIds(spec);
  return spec.elements.filter(
    (element) =>
      element.type === 'BUTTON' &&
      !dialogElementIds.has(element.id) &&
      !gridLocalIds.has(element.id) &&
      !submitIds.has(element.id) &&
      element.id !== 'btnExit',
  );
}

/**
 * 作废确认只读输出区（S-06）：列表维护屏的布局规则只有工具栏/表格/分页三区，
 * 不属弹窗也不属表格的输出元素（txtaKbVoidConfirm / txtaDocVoidConfirm）否则不会被渲染。
 * 该区带 supplementRef 增补标记，不占用 data-region，保持 MU 三区顺序不变。
 */
function confirmOutputHtml(spec: ClientScreenSpec, state: ScreenRenderState): string {
  const rule = SCREEN_LAYOUT_RULES[spec.screenType];
  if (rule.regions.includes('conditions') || rule.regions.includes('master')) return '';
  const dialogElementIds = new Set(spec.dialogs.flatMap((dialog) => dialog.elementIds));
  const fields = spec.elements.filter(
    (element) =>
      element.io === 'O' &&
      element.type !== 'GRID' &&
      element.type !== 'BUTTON' &&
      !dialogElementIds.has(element.id),
  );
  if (fields.length === 0) return '';
  const controls = fields.map((element) => labelledFieldHtml(element, state)).join('');
  return `<section class="confirm-output" data-confirm-output="true"><div class="fields" style="--controls-per-row:${rule.controlsPerRow}">${controls}</div></section>`;
}

function regionHtml(
  spec: ClientScreenSpec,
  region: string,
  state: ScreenRenderState,
): string {
  const rule = SCREEN_LAYOUT_RULES[spec.screenType];
  const gridElementIds = spec.grids.map((grid) => grid.elementId);
  switch (region) {
    case 'toolbar':
    case 'actions': {
      const buttons = toolbarButtons(spec)
        .map((element) => buttonHtml(spec, element, state))
        .join('');
      return `<section class="region" data-region="${region}">${buttons}</section>`;
    }
    case 'conditions': {
      const inputs = spec.elements
        .filter((element) => element.type !== 'BUTTON' && element.type !== 'GRID')
        .map((element) => labelledFieldHtml(element, state))
        .join('');
      const buttons = toolbarButtons(spec)
        .map((element) => buttonHtml(spec, element, state))
        .join('');
      return `<section class="region" data-region="conditions"><div class="fields" style="--controls-per-row:${rule.controlsPerRow}">${inputs}</div><div class="condition-actions">${buttons}</div></section>`;
    }
    case 'master': {
      const fields = spec.elements
        .filter((element) => element.io === 'O' && element.type !== 'GRID' && element.type !== 'BUTTON')
        .map((element) => labelledFieldHtml(element, state))
        .join('');
      return `<section class="region" data-region="master"><div class="fields" style="--controls-per-row:${rule.controlsPerRow}">${fields}</div></section>`;
    }
    case 'grid':
    case 'detailGrid':
      return `<section class="region" data-region="${region}">${gridElementIds.map((elementId) => gridHtml(spec, elementId, state)).join('')}</section>`;
    case 'pagination':
      return `<section class="region" data-region="pagination">${paginationHtml(spec, state)}</section>`;
    default:
      return '';
  }
}

const STYLE = `body{font-family:system-ui,"Microsoft YaHei",sans-serif;margin:0;padding:16px;background:#f5f6f8;color:#1f2329}
.screen{background:#fff;border:1px solid #dcdfe6;border-radius:6px;padding:16px;margin-bottom:24px}
.screen>header{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #ebeef5;padding-bottom:8px;margin-bottom:12px}
.region{margin-bottom:12px}
.fields{display:grid;grid-template-columns:repeat(var(--controls-per-row,2),minmax(0,1fr));gap:8px 16px}
.field{display:flex;flex-direction:column;gap:4px}
.field label{font-size:12px;color:#606266}
input,select,textarea{font:inherit;padding:4px 6px;border:1px solid #dcdfe6;border-radius:4px}
button{font:inherit;padding:4px 10px;margin-right:6px;border:1px solid #dcdfe6;border-radius:4px;background:#fff;cursor:pointer}
button[disabled]{color:#a8abb2;cursor:not-allowed;background:#f5f7fa}
table{width:100%;border-collapse:collapse;font-size:13px}
th,td{border:1px solid #ebeef5;padding:6px;text-align:left}
th{background:#fafafa}
tr[data-selected="true"]{background:#ecf5ff}
.summary{display:flex;gap:16px;margin-bottom:12px;flex-wrap:wrap}
.metric{border:1px solid #ebeef5;border-radius:4px;padding:8px 12px;min-width:140px}
.metric-label{display:block;font-size:12px;color:#606266}
.metric-value{font-size:20px;font-weight:600}
.dialog{border:1px solid #dcdfe6;border-radius:6px;padding:12px;margin-top:12px;background:#fcfcfd}
.supplement{font-size:11px;color:#b88230}
.message{padding:8px 12px;border-radius:4px;background:#f0f9eb;border:1px solid #e1f3d8;margin-bottom:12px}
.confirm-output{margin-bottom:12px}
.confirm-output textarea{width:100%;background:#fdf6ec;border-color:#f5dab1;color:#8a6d3b}
.layout-source{white-space:pre;font-family:ui-monospace,Consolas,monospace;font-size:11px;color:#909399;background:#fafafa;border:1px dashed #ebeef5;padding:8px;overflow:auto}
details.layout{margin-top:12px}`;

/** 渲染单屏：区域顺序与每行控件数由 screenType 布局规则决定 */
export function renderScreenHtml(spec: ClientScreenSpec, state: ScreenRenderState): string {
  const rule = SCREEN_LAYOUT_RULES[spec.screenType];
  const exit = spec.elements.find((element) => element.id === 'btnExit');
  const regions = rule.regions.map((region) => regionHtml(spec, region, state)).join('');
  const summary = spec.screenType === 'QUERY_LIST' ? summaryHtml(spec, state) : '';
  const message = state.message
    ? `<p class="message" data-message="true">${escapeHtml(state.message)}</p>`
    : '';
  const confirm = confirmOutputHtml(spec, state);
  const layout = `<details class="layout"><summary>MU 布局原型（${escapeHtml(spec.layoutSourceRef)}）</summary><pre class="layout-source">${escapeHtml(spec.layout)}</pre></details>`;
  return `<section class="screen" data-screen-id="${escapeHtml(spec.screenId)}" data-screen-type="${escapeHtml(spec.screenType)}" data-prototype-ref="${escapeHtml(spec.prototypeRef)}" data-controls-per-row="${rule.controlsPerRow}" data-edit-via-dialog="${rule.editViaDialog}"><header><h2>${escapeHtml(spec.name)}</h2>${exit ? buttonHtml(spec, exit, state) : ''}</header>${message}${confirm}${summary}${regions}${dialogHtml(spec, state)}${layout}</section>`;
}

/** 渲染六屏工作台：单文件离线 HTML，供 e2e 演示与人工核对 */
export function renderWorkspaceHtml(
  specs: readonly ClientScreenSpec[],
  states: Readonly<Record<string, ScreenRenderState>>,
  title = '本体驱动 Harness 管理台 · 知识库域',
): string {
  const bodies = specs
    .map((spec) => renderScreenHtml(spec, states[spec.screenId] ?? { permissions: [] }))
    .join('');
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"/><title>${escapeHtml(title)}</title><style>${STYLE}</style></head><body><h1>${escapeHtml(title)}</h1>${bodies}</body></html>`;
}
