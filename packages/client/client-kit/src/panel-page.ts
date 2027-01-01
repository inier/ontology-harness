import { renderScreen, type RenderHandlers, type Translate } from './screen-renderer.js';
import { panelStatus, type PanelStore } from './store.js';
import { writePanelHash } from './routing.js';
import type { ClientContextLike, PanelDeps, PanelSpec, ScreenAdapter, VNode } from './types.js';

export interface PanelPageInput extends PanelDeps {
  readonly panel: PanelSpec;
  readonly ctx: ClientContextLike;
  readonly store: PanelStore;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 一级入口的整页组件：内部实现二级导航（官方无导航分组 API），
 * 并按规格渲染当前二级屏；加载/空/错误/就绪四态由 store 驱动。
 */
export function createPanelPage(input: PanelPageInput): () => VNode {
  const { react, kit, panel, ctx, store, hashHost } = input;
  const h = react.createElement;
  const t: Translate = ctx.locale.bind(panel.localeNamespace);
  const adapters = new Map<string, ScreenAdapter>(panel.adapters.map((adapter) => [adapter.screenId, adapter]));

  return function PanelPage(): VNode {
    react.useSyncExternalStore(store.subscribe, store.version, store.version);
    const [popupElementId, setPopupElementId] = react.useState<string | undefined>(undefined);
    const screenId = store.current();
    const adapter = adapters.get(screenId);
    const spec = panel.screens.find((item) => item.screenId === screenId);

    react.useEffect(() => {
      if (adapter === undefined) return;
      let alive = true;
      store.beginLoad();
      adapter.refresh().then(
        () => {
          if (alive) store.endLoad();
        },
        (error: unknown) => {
          if (alive) store.fail(errorMessage(error));
        },
      );
      return () => {
        alive = false;
      };
    }, [screenId]);

    const run = (work: () => Promise<void>): void => {
      store.beginLoad();
      work().then(
        () => {
          store.endLoad();
        },
        (error: unknown) => {
          store.fail(errorMessage(error));
        },
      );
    };

    const selectScreen = (next: string): void => {
      store.select(next);
      if (hashHost === undefined) writePanelHash(panel.hashPrefix, next);
      else writePanelHash(panel.hashPrefix, next, hashHost);
    };

    const leaves = panel.menu.children ?? [];
    const subnav = h('nav', { className: 'oh-subnav', 'aria-label': t('panel.subnav'), 'data-panel-id': panel.panelId },
      ...leaves.map((leaf) => h(kit.Button, {
        key: leaf.menuId,
        type: 'button',
        id: leaf.menuId,
        'data-menu-id': leaf.menuId,
        'data-screen-ref': leaf.screenRef,
        'aria-current': store.current() === leaf.screenRef ? 'page' : undefined,
        onClick: () => { selectScreen(leaf.screenRef); },
      }, leaf.name)),
    );

    if (adapter === undefined || spec === undefined) {
      return h('div', { className: 'oh-panel', 'data-panel-id': panel.panelId }, subnav,
        h(kit.FailureNotice, { message: `界面 ${screenId} 未接线`, role: 'alert', 'data-status': 'error' }));
    }

    const view = adapter.view();
    const error = store.error();
    const message = store.message();
    const handlers: RenderHandlers = {
      invoke(actionId) {
        run(async () => {
          const result = await adapter.invoke(actionId);
          store.notify(result.message, result.ok);
        });
      },
      invokeLocal(elementId) {
        if (elementId === 'btnCancel') adapter.closeDialog();
        else if (elementId === 'btnExit') ctx.layout.selectPanel(null);
        else if (elementId === 'btnAddRow') adapter.addRow?.();
        else if (elementId === 'btnReset') {
          for (const element of spec.elements) {
            if (element.type === 'BUTTON' || element.type === 'GRID' || element.io === 'O') continue;
            adapter.setField(element.dataBinding ?? element.id, '');
          }
        }
        store.bump();
      },
      select(key) {
        adapter.select(key);
        store.bump();
      },
      setField(field, value) {
        adapter.setField(field, value);
        store.bump();
      },
      setDialogValue(field, value) {
        adapter.setDialogValue(field, value);
        store.bump();
      },
      setCell(rowIndex, field, value) {
        adapter.setCell?.(rowIndex, field, value);
        store.bump();
      },
      addRow() {
        adapter.addRow?.();
        store.bump();
      },
      deleteRow(rowIndex) {
        adapter.deleteRow?.(rowIndex);
        store.bump();
      },
      closeDialog() {
        adapter.closeDialog();
        store.bump();
      },
      refresh() {
        run(async () => {
          await adapter.refresh();
        });
      },
      setPage(page, pageSize) {
        run(async () => {
          await adapter.setPage(page, pageSize);
        });
      },
      openPopup(elementId) {
        setPopupElementId(elementId);
      },
      closePopup() {
        setPopupElementId(undefined);
      },
    };

    return h('div', { className: 'oh-panel', 'data-panel-id': panel.panelId },
      h('header', { className: 'oh-panel-header' }, h('h1', null, spec.name)),
      subnav,
      renderScreen({
        h,
        kit,
        panel,
        spec,
        view,
        handlers,
        status: panelStatus(store, view.rows.length),
        ...(error === undefined ? {} : { error }),
        ...(message === undefined ? {} : { message, messageOk: store.messageOk() }),
        ...(popupElementId === undefined ? {} : { popupElementId }),
        t,
      }),
    );
  };
}