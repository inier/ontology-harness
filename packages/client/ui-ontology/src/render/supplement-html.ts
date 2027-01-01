import {
  ELEMENT_TYPES,
  ENABLED_STATUSES,
  MODEL_STATUSES,
  RELEASE_STATUSES,
  VALIDATION_RESULTS,
  type ClientElementContribution,
  type ClientGridColumn,
  type ClientScreenSupplement,
  type OptionSetRef,
} from '@ontology-harness/contracts';
import { supplementActionIdOfElement } from '../screens/evolution-supplement.js';
import { escapeHtml, type ScreenRenderState } from './html.js';

/**
 * 增补区渲染器（SUPP-D1-EVO）：输出独立的 data-supplement-for 区块，
 * 不占用宿主屏幕的 data-region，也不改宿主布局字节副本。
 * 权限门禁、增补溯源标记与转义口径与宿主渲染器一致。
 */

const OPTION_VALUES: Readonly<Record<OptionSetRef, readonly string[]>> = {
  MODEL_STATUSES,
  VALIDATION_RESULTS,
  ELEMENT_TYPES,
  ENABLED_STATUSES,
  RELEASE_STATUSES,
};

function permitted(state: ScreenRenderState, permissionRef: readonly string[]): boolean {
  return permissionRef.every((permission) => state.permissions.includes(permission));
}

function optionsOf(
  element: ClientElementContribution,
  state: ScreenRenderState,
): readonly string[] {
  return (
    state.options?.[element.id] ??
    element.optionValues ??
    (element.optionsRef ? OPTION_VALUES[element.optionsRef] : [])
  );
}

function supplementTag(ref: string): string {
  return `<span class="supplement" data-supplement-ref="${escapeHtml(ref)}">增补 ${escapeHtml(ref)}</span>`;
}

function buttonHtml(
  supplement: ClientScreenSupplement,
  element: ClientElementContribution,
  state: ScreenRenderState,
): string {
  const actionId = supplementActionIdOfElement(supplement.supplementId, element.id);
  const action = supplement.actions.find((item) => item.actionId === actionId);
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

function fieldHtml(element: ClientElementContribution, state: ScreenRenderState): string {
  const binding = element.dataBinding ?? element.id;
  const raw = state.values?.[binding];
  const text = raw === undefined || raw === null ? '' : String(raw);
  const readOnly = element.io === 'O';
  const common = `id="${escapeHtml(element.id)}" name="${escapeHtml(binding)}" data-element-id="${escapeHtml(element.id)}" data-control-type="${escapeHtml(element.type)}"${readOnly ? ' readonly disabled' : ''}${element.required ? ' required aria-required="true"' : ''}`;
  let control: string;
  switch (element.type) {
    case 'TEXTAREA':
      control = `<textarea ${common} rows="3">${escapeHtml(text)}</textarea>`;
      break;
    case 'CHECKBOX':
      control = `<input type="checkbox" ${common}${text === 'true' ? ' checked' : ''}/>`;
      break;
    case 'COMBO': {
      const options = optionsOf(element, state)
        .map(
          (option) =>
            `<option value="${escapeHtml(option)}"${option === text ? ' selected' : ''}>${escapeHtml(option)}</option>`,
        )
        .join('');
      control = `<select ${common}>${element.required ? '' : '<option value=""></option>'}${options}</select>`;
      break;
    }
    case 'NUMBER':
      control = `<input type="number" ${common} value="${escapeHtml(text)}"/>`;
      break;
    case 'DATEPICKER':
      control = `<input type="datetime-local" ${common} value="${escapeHtml(text)}"/>`;
      break;
    case 'POPUP_SELECT':
      control = `<input type="text" ${common} value="${escapeHtml(text)}" data-popup-select="true"/><button type="button" data-popup-for="${escapeHtml(element.id)}">选择</button>`;
      break;
    default:
      control = `<input type="text" ${common} value="${escapeHtml(text)}"/>`;
  }
  return `<div class="field" data-field="${escapeHtml(binding)}"><label for="${escapeHtml(element.id)}">${escapeHtml(element.label)}</label>${control}${element.supplementRef ? supplementTag(element.supplementRef) : ''}</div>`;
}

function cellText(column: ClientGridColumn, row: Readonly<Record<string, unknown>>): string {
  const value = row[column.field];
  if (Array.isArray(value)) return escapeHtml(value.join('、'));
  return escapeHtml(value);
}

function gridHtml(
  supplement: ClientScreenSupplement,
  elementId: string,
  state: ScreenRenderState,
): string {
  const grid = supplement.grids.find((item) => item.elementId === elementId);
  const element = supplement.elements.find((item) => item.id === elementId);
  if (!grid || !element) return '';
  const head = grid.columns.map((column) => `<th>${escapeHtml(column.label)}</th>`).join('');
  const body = (state.rows ?? [])
    .map((row, rowIndex) => {
      const cells = grid.columns.map((column) => `<td>${cellText(column, row)}</td>`).join('');
      const key = String(row[grid.columns[0]?.field ?? ''] ?? '');
      return `<tr data-row-index="${rowIndex}" data-row-key="${escapeHtml(key)}">${cells}</tr>`;
    })
    .join('');
  return `<section class="grid" data-element-id="${escapeHtml(elementId)}"><h4>${escapeHtml(element.label)}</h4><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></section>`;
}

/**
 * 渲染单个增补区。单表格增补区取 state.rows；
 * 多表格增补区按 gridRows[(elementId)] 分别取数，未提供的表格渲染为空表体。
 */
export function renderSupplementHtml(
  supplement: ClientScreenSupplement,
  state: ScreenRenderState,
): string {
  const buttons = supplement.elements
    .filter((element) => element.type === 'BUTTON')
    .map((element) => buttonHtml(supplement, element, state))
    .join('');
  const fields = supplement.elements
    .filter((element) => element.type !== 'BUTTON' && element.type !== 'GRID')
    .map((element) => fieldHtml(element, state))
    .join('');
  const grids = supplement.grids
    .map((grid) => {
      const rows =
        state.gridRows?.[grid.elementId] ??
        (supplement.grids.length === 1 ? state.rows : undefined);
      return gridHtml(supplement, grid.elementId, { ...state, ...(rows === undefined ? {} : { rows }) });
    })
    .join('');
  const message = state.message
    ? `<p class="message" data-message="true">${escapeHtml(state.message)}</p>`
    : '';
  return `<section class="screen-supplement" data-supplement-for="${escapeHtml(supplement.hostScreenId)}" data-supplement-id="${escapeHtml(supplement.supplementId)}" data-supplement-ref="${escapeHtml(supplement.supplementRef)}"><header><h3>${escapeHtml(supplement.title)}</h3>${supplementTag(supplement.supplementRef)}</header>${message}<section class="region" data-supplement-region="actions">${buttons}</section><div class="fields" style="--controls-per-row:2">${fields}</div>${grids}</section>`;
}
