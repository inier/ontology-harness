import {
  ELEMENT_TYPES,
  ENABLED_STATUSES,
  MODEL_STATUSES,
  RELEASE_STATUSES,
  SCREEN_LAYOUT_RULES,
  VALIDATION_RESULTS,
  type ClientElementContribution,
  type ClientGridColumn,
  type ClientScreenSpec,
  type OptionSetRef,
} from '@ontology-harness/contracts';
import type { PanelStatus } from './store.js';
import type { ComponentKit, CreateElement, PanelSpec, ScreenView, VNode } from './types.js';

/**
 * 规格驱动渲染器：区域构成与每行控件数取自 SCREEN_LAYOUT_RULES（UI 原型 §2），
 * 控件类型取自 MU elements[].type 与强制控件映射（UI 原型 §2.5）。
 * 官方 primitives 无 Table / Select / Textarea 原语，故表格用原生 table、
 * 枚举用原生 select、长文本用原生 textarea，其余一律走官方组件。
 */
export interface RenderHandlers {
  invoke(actionId: string): void;
  invokeLocal(elementId: string): void;
  select(key: string): void;
  setField(field: string, value: string): void;
  setDialogValue(field: string, value: string): void;
  setCell(rowIndex: number, field: string, value: string): void;
  addRow(): void;
  deleteRow(rowIndex: number): void;
  closeDialog(): void;
  refresh(): void;
  setPage(page: number, pageSize: number): void;
  openPopup(elementId: string): void;
  closePopup(): void;
}

export type Translate = (key: string, params?: Readonly<Record<string, unknown>>) => string;

export interface RenderInput {
  readonly h: CreateElement;
  readonly kit: ComponentKit;
  readonly panel: PanelSpec;
  readonly spec: ClientScreenSpec;
  readonly view: ScreenView;
  readonly handlers: RenderHandlers;
  readonly status: PanelStatus;
  readonly error?: string;
  readonly message?: string;
  readonly messageOk?: boolean;
  readonly popupElementId?: string;
  readonly t: Translate;
}

const OPTION_VALUES: Readonly<Record<OptionSetRef, readonly string[]>> = {
  MODEL_STATUSES,
  VALIDATION_RESULTS,
  ELEMENT_TYPES,
  ENABLED_STATUSES,
  RELEASE_STATUSES,
};

export function optionsOf(
  element: { readonly id: string; readonly optionsRef?: OptionSetRef; readonly optionValues?: readonly string[] },
  view: ScreenView,
): readonly string[] {
  return view.options?.[element.id] ?? element.optionValues ?? (element.optionsRef ? OPTION_VALUES[element.optionsRef] : []);
}

function text(value: unknown): string {
  return value === undefined || value === null ? '' : String(value);
}

function missingPermissions(view: ScreenView, permissionRef: readonly string[]): readonly string[] {
  const granted = new Set(view.permissions);
  return permissionRef.filter((permission) => !granted.has(permission));
}

function bindingOf(element: ClientElementContribution): string {
  return element.dataBinding ?? element.id;
}

function isField(element: ClientElementContribution): boolean {
  return element.type !== 'BUTTON' && element.type !== 'GRID';
}

function fieldValue(element: ClientElementContribution, values: Readonly<Record<string, string>>): string {
  return text(values[bindingOf(element)]);
}

function fieldControl(input: RenderInput, element: ClientElementContribution, value: string, onChange: (next: string) => void): VNode {
  const { h, kit, view } = input;
  const readOnly = element.io === 'O';
  const common: Record<string, unknown> = {
    id: element.id,
    name: bindingOf(element),
    'data-element-id': element.id,
    'data-control-type': element.type,
    disabled: readOnly,
    ...(element.required ? { required: true, 'aria-required': true } : {}),
  };
  switch (element.type) {
    case 'TEXTAREA':
      return h('textarea', { ...common, rows: 3, value, onChange: (event: { target: { value: string } }) => { onChange(event.target.value); } });
    case 'COMBO': {
      const options = optionsOf(element, view);
      return h(
        'select',
        { ...common, value, onChange: (event: { target: { value: string } }) => { onChange(event.target.value); } },
        element.required ? null : h('option', { value: '' }, ''),
        ...options.map((option) => h('option', { key: option, value: option }, option)),
      );
    }
    case 'DATEPICKER':
      return h(kit.Input, { ...common, type: 'datetime-local', value, onChange: (event: { target: { value: string } }) => { onChange(event.target.value); } });
    case 'NUMBER':
      return h(kit.Input, { ...common, type: 'number', value, onChange: (event: { target: { value: string } }) => { onChange(event.target.value); } });
    case 'CHECKBOX':
      return h(kit.Checkbox, {
        ...common,
        label: element.label,
        checked: value === 'true',
        onChange: (next: boolean) => { onChange(next ? 'true' : 'false'); },
      });
    case 'POPUP_SELECT':
      return h(
        'span',
        { 'data-popup-select': element.id },
        h(kit.Input, { ...common, type: 'text', value, readOnly: true }),
        h(kit.Button, {
          type: 'button',
          size: 'sm',
          'data-popup-for': element.id,
          disabled: readOnly,
          onClick: () => { input.handlers.openPopup(element.id); },
        }, input.t('panel.select')),
      );
    default:
      return h(kit.Input, { ...common, type: 'text', value, onChange: (event: { target: { value: string } }) => { onChange(event.target.value); } });
  }
}

function labelledField(input: RenderInput, element: ClientElementContribution, values: Readonly<Record<string, string>>, onChange: (next: string) => void): VNode {
  const { h } = input;
  return h(
    'div',
    { key: element.id, className: 'oh-field', 'data-field': bindingOf(element) },
    h('label', { htmlFor: element.id }, element.label),
    fieldControl(input, element, fieldValue(element, values), onChange),
    element.supplementRef === undefined
      ? null
      : h('span', { className: 'oh-supplement', 'data-supplement-ref': element.supplementRef }, `增补 ${element.supplementRef}`),
  );
}

function actionButton(input: RenderInput, element: ClientElementContribution): VNode {
  const { h, kit, panel, spec, view, handlers, t } = input;
  const actionId = panel.actionIdOfElement(spec.screenId, element.id);
  const action = actionId === undefined ? undefined : spec.actions.find((item) => item.actionId === actionId);
  const missing = action === undefined ? [] : missingPermissions(view, action.permissionRef);
  const local = panel.isLocalElement(spec.screenId, element.id);
  return h(kit.Button, {
    key: element.id,
    type: 'button',
    id: element.id,
    'data-element-id': element.id,
    ...(action === undefined ? { 'data-local': true } : { 'data-action-id': action.actionId, 'data-behavior-ref': action.behaviorRef }),
    disabled: missing.length > 0,
    ...(missing.length > 0 ? { 'aria-disabled': true, title: t('panel.permissionDenied', { permissions: missing.join('、') }) } : {}),
    onClick: () => {
      if (action !== undefined) handlers.invoke(action.actionId);
      else if (local) handlers.invokeLocal(element.id);
    },
  }, element.label);
}

function cellControl(input: RenderInput, column: ClientGridColumn, row: Readonly<Record<string, unknown>>, rowIndex: number): VNode {
  const { h, kit, view } = input;
  const value = text(row[column.field]);
  if (!column.editable) return value;
  const onChange = (next: string): void => { input.handlers.setCell(rowIndex, column.field, next); };
  const common: Record<string, unknown> = {
    'data-row': rowIndex,
    'data-field': column.field,
    'data-control-type': column.controlType ?? 'TEXTBOX',
    ...(column.required ? { required: true, 'aria-required': true } : {}),
  };
  switch (column.controlType) {
    case 'COMBO': {
      const options = optionsOf({ id: column.field, ...(column.optionsRef === undefined ? {} : { optionsRef: column.optionsRef }), ...(column.optionValues === undefined ? {} : { optionValues: column.optionValues }) }, view);
      return h('select', { ...common, value, onChange: (event: { target: { value: string } }) => { onChange(event.target.value); } },
        ...options.map((option) => h('option', { key: option, value: option }, option)));
    }
    case 'CHECKBOX':
      return h(kit.Checkbox, { ...common, label: column.label, checked: value === 'true', onChange: (next: boolean) => { onChange(next ? 'true' : 'false'); } });
    case 'NUMBER':
      return h(kit.Input, { ...common, type: 'number', value, onChange: (event: { target: { value: string } }) => { onChange(event.target.value); } });
    case 'TEXTAREA':
      return h('textarea', { ...common, rows: 2, value, onChange: (event: { target: { value: string } }) => { onChange(event.target.value); } });
    default:
      return h(kit.Input, { ...common, type: 'text', value, onChange: (event: { target: { value: string } }) => { onChange(event.target.value); } });
  }
}

function grid(input: RenderInput, gridIndex: number): VNode {
  const { h, kit, spec, view, handlers, t } = input;
  const contribution = spec.grids[gridIndex];
  if (contribution === undefined) return null;
  const rowActions = contribution.rowActionIds
    .map((actionId) => spec.actions.find((item) => item.actionId === actionId))
    .filter((action): action is NonNullable<typeof action> => action !== undefined);
  const hasActionColumn = rowActions.length > 0 || contribution.deleteRowLabel !== undefined;
  return h(
    'table',
    {
      key: contribution.elementId,
      className: 'oh-grid',
      'data-element-id': contribution.elementId,
      'data-inline-editable': contribution.inlineEditable ? 'true' : 'false',
    },
    h('thead', null, h('tr', null,
      ...contribution.columns.map((column) => h('th', { key: column.field, scope: 'col', 'data-field': column.field }, column.label)),
      hasActionColumn ? h('th', { scope: 'col' }, t('panel.actions')) : null,
    )),
    h('tbody', null, ...view.rows.map((row, rowIndex) => {
      const key = text(row[contribution.columns[0]?.field ?? '']);
      const selected = view.selectedKey !== undefined && view.selectedKey === key;
      return h('tr', {
        key: `${contribution.elementId}-${rowIndex}`,
        'data-row-index': rowIndex,
        'aria-selected': selected,
        ...(selected ? { 'data-selected': 'true' } : {}),
        onClick: () => { handlers.select(key); },
      },
        ...contribution.columns.map((column) => h('td', { key: column.field, 'data-field': column.field }, cellControl(input, column, row, rowIndex))),
        hasActionColumn
          ? h('td', { className: 'oh-row-actions' }, ...rowActions.map((action) => {
              const missing = missingPermissions(view, action.permissionRef);
              return h(kit.Button, {
                key: action.actionId,
                type: 'button',
                size: 'sm',
                'data-action-id': action.actionId,
                'data-row-index': rowIndex,
                disabled: missing.length > 0,
                ...(missing.length > 0 ? { title: t('panel.permissionDenied', { permissions: missing.join('、') }) } : {}),
                onClick: () => { handlers.select(key); handlers.invoke(action.actionId); },
              }, action.name);
            }),
            contribution.deleteRowLabel === undefined
              ? null
              : h(kit.Button, {
                  type: 'button',
                  size: 'sm',
                  'data-local': true,
                  'data-delete-row': rowIndex,
                  onClick: () => { handlers.deleteRow(rowIndex); },
                }, contribution.deleteRowLabel),
          )
          : null,
      );
    })),
    contribution.addRowActionId === undefined
      ? null
      : h('tfoot', null, h('tr', null, h('td', { colSpan: contribution.columns.length + (hasActionColumn ? 1 : 0) },
          h(kit.Button, {
            type: 'button',
            size: 'sm',
            'data-action-id': contribution.addRowActionId,
            onClick: () => { handlers.addRow(); },
          }, t('panel.addRow')),
        ))),
  );
}

function pagination(input: RenderInput): VNode {
  const { h, kit, spec, view, handlers, t } = input;
  const contribution = spec.pagination;
  if (contribution === undefined || !contribution.enabled) return null;
  const totalPages = view.totalPages ?? Math.max(1, Math.ceil(view.total / Math.max(1, view.pageSize)));
  return h('div', { className: 'oh-pagination', 'data-region': 'pagination' },
    h(kit.Button, { type: 'button', size: 'sm', 'data-action': 'prev', disabled: view.page <= 1, onClick: () => { handlers.setPage(view.page - 1, view.pageSize); } }, t('panel.prev')),
    h('span', { 'data-page': view.page }, t('panel.page', { page: view.page, totalPages })),
    h(kit.Button, { type: 'button', size: 'sm', 'data-action': 'next', disabled: view.page >= totalPages, onClick: () => { handlers.setPage(view.page + 1, view.pageSize); } }, t('panel.next')),
    h('label', null, t('panel.pageSize'),
      h('select', {
        'data-action': 'page-size',
        value: String(view.pageSize),
        onChange: (event: { target: { value: string } }) => { handlers.setPage(1, Number(event.target.value)); },
      }, ...contribution.pageSizeOptions.map((size) => h('option', { key: size, value: String(size) }, String(size)))),
    ),
    h('span', { 'data-total': view.total }, t('panel.total', { total: view.total })),
  );
}

function summary(input: RenderInput): VNode {
  const { h, kit, spec, view, t } = input;
  if (spec.summary === undefined || view.summary === undefined) return null;
  return h('div', { className: 'oh-summary', 'data-region': 'summary', 'data-scope': spec.summary.scope },
    h('span', null, t('panel.summary')),
    ...view.summary.map((metric) => h(kit.Pill, { key: metric.label, 'data-metric': metric.label }, `${metric.label}：${metric.value}`)),
  );
}

function dialog(input: RenderInput): VNode {
  const { h, kit, view, handlers, t } = input;
  const open = view.dialog;
  if (open === undefined) return null;
  const elements = open.elementIds
    .map((elementId) => input.spec.elements.find((element) => element.id === elementId))
    .filter((element): element is ClientElementContribution => element !== undefined);
  return h(kit.Modal, {
    open: true,
    onClose: handlers.closeDialog,
    title: open.title,
    closeLabel: t('panel.close'),
    'data-dialog-id': open.title,
    footer: h('span', null,
      h(kit.Button, { type: 'button', variant: 'primary', 'data-action-id': open.submitActionId, onClick: () => { handlers.invoke(open.submitActionId); } }, t('panel.submit')),
      open.cancelElementId === undefined
        ? null
        : h(kit.Button, { type: 'button', id: open.cancelElementId, 'data-element-id': open.cancelElementId, onClick: handlers.closeDialog }, t('panel.cancel')),
    ),
  }, ...elements.map((element) => labelledField(input, element, open.values, (next) => { handlers.setDialogValue(bindingOf(element), next); })));
}

function popup(input: RenderInput): VNode {
  const { h, kit, view, handlers, t } = input;
  const elementId = input.popupElementId;
  if (elementId === undefined) return null;
  const element = input.spec.elements.find((item) => item.id === elementId);
  if (element === undefined) return null;
  const options = optionsOf(element, view);
  return h(kit.Modal, {
    open: true,
    onClose: handlers.closePopup,
    title: element.label,
    closeLabel: t('panel.close'),
    'data-popup-id': elementId,
  }, options.length === 0
    ? h('p', null, t('panel.empty'))
    : h('ul', null, ...options.map((option) => h('li', { key: option },
        h(kit.Button, {
          type: 'button',
          'data-popup-option': option,
          onClick: () => { handlers.setField(bindingOf(element), option); handlers.closePopup(); },
        }, option)))));
}

function statusBanner(input: RenderInput): VNode {
  const { h, kit, status, error, handlers, t } = input;
  if (status === 'loading') {
    return h('p', { className: 'oh-status', role: 'status', 'data-status': 'loading' }, h(kit.StateDot, { state: 'ongoing' }), t('panel.loading'));
  }
  if (status === 'error') {
    return h(kit.FailureNotice, {
      message: error ?? t('panel.error'),
      role: 'alert',
      retryLabel: t('panel.retry'),
      onRetry: handlers.refresh,
      'data-status': 'error',
    });
  }
  if (status === 'empty') {
    return h('p', { className: 'oh-status', role: 'status', 'data-status': 'empty' }, t('panel.empty'));
  }
  return null;
}

function region(input: RenderInput, name: string, children: readonly VNode[]): VNode {
  const { h } = input;
  const layout = SCREEN_LAYOUT_RULES[input.spec.screenType];
  return h('section', {
    key: name,
    className: `oh-region oh-region-${name}`,
    'data-region': name,
    'data-controls-per-row': layout.controlsPerRow,
  }, ...children);
}

/** 渲染一个二级屏幕的全部区域；区域构成由 screenType 决定，不逐屏手写。 */
export function renderScreen(input: RenderInput): VNode {
  const { h, spec, view, handlers, message, messageOk } = input;
  const layout = SCREEN_LAYOUT_RULES[spec.screenType];
  const buttons = spec.elements.filter((element) => element.type === 'BUTTON');
  const dialogElementIds = new Set(spec.dialogs.flatMap((item) => [...item.elementIds]));
  const fields = spec.elements.filter((element) => isField(element));
  const inlineFields = fields.filter((element) => !dialogElementIds.has(element.id));
  const buttonNodes = buttons.map((element) => actionButton(input, element));
  const regions: VNode[] = [];

  if (spec.screenType === 'LIST_MAINTENANCE') {
    regions.push(region(input, 'toolbar', [...buttonNodes, ...inlineFields.map((element) => labelledField(input, element, view.form, (next) => { handlers.setField(bindingOf(element), next); }))]));
    regions.push(region(input, 'grid', spec.grids.map((_grid, index) => grid(input, index))));
    regions.push(pagination(input));
  } else if (spec.screenType === 'MASTER_DETAIL_FORM') {
    regions.push(region(input, 'master', inlineFields.map((element) => labelledField(input, element, view.form, (next) => { handlers.setField(bindingOf(element), next); }))));
    regions.push(region(input, 'detailGrid', spec.grids.map((_grid, index) => grid(input, index))));
    regions.push(region(input, 'actions', buttonNodes));
  } else {
    regions.push(region(input, 'conditions', inlineFields.map((element) => labelledField(input, element, view.form, (next) => { handlers.setField(bindingOf(element), next); }))));
    regions.push(region(input, 'grid', spec.grids.map((_grid, index) => grid(input, index))));
    regions.push(pagination(input));
  }

  return h('div', {
    className: 'oh-screen',
    'data-screen-id': spec.screenId,
    'data-screen-type': spec.screenType,
    'data-layout-source-ref': spec.layoutSourceRef,
    'data-edit-via-dialog': layout.editViaDialog ? 'true' : 'false',
  },
    statusBanner(input),
    message === undefined
      ? null
      : h('p', {
          className: 'oh-message',
          role: 'status',
          'data-message': 'true',
          'data-result': messageOk === false ? 'failed' : 'ok',
        }, message),
    summary(input),
    ...regions,
    dialog(input),
    popup(input),
  );
}