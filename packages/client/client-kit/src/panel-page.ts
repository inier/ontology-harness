import styles from './styles.module.css';
import { renderScreen, type RenderHandlers, type Translate } from './screen-renderer.js';
import { panelStatus, type PanelStore } from './store.js';
import { serializePanelContext, writePanelHash } from './routing.js';
import type {
  ClientContextLike,
  PanelActionDialog,
  PanelDeps,
  PanelSpec,
  ScreenAdapter,
  VNode,
} from './types.js';

export interface PanelPageInput extends PanelDeps {
  readonly panel: PanelSpec;
  readonly ctx: ClientContextLike;
  readonly store: PanelStore;
}

/** 面板层弹窗的本地态：只收集入参，不写控制器；error 承载提交前必填校验的中文原文 */
interface OpenActionDialog {
  readonly dialog: PanelActionDialog;
  readonly values: Readonly<Record<string, string>>;
  readonly error?: string;
  /** 打开序号：改值时透传，用于识别陈旧收敛，避免关掉期间另开的弹窗 */
  readonly token: number;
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
    const [actionDialog, setActionDialog] = react.useState<OpenActionDialog | undefined>(undefined);
    // 取消/切屏后迟到的提交点击不得再按旧渲染的弹窗快照提交，故提交读最新本地态
    const [dialogRef] = react.useState<{ current: OpenActionDialog | undefined }>(() => ({ current: undefined }));
    dialogRef.current = actionDialog;
    // 在途守卫必须是可变引用：状态更新异步，同一 tick 连点两次都会读到旧快照，只有同步置位才拦得住。
    // 按 actionId 分键而非整页单标记：某个 invoke 永不收敛时只锁住该行动点，不波及切屏后的其它行动点。
    // 键取行动点而非弹窗实例，故「在途取消→重开同一行动点→再提交」仍被拒，幂等不被绕过。
    const [submittingActions] = react.useState(() => new Set<string>());
    const [dialogSeq] = react.useState(() => ({ current: 0 }));
    // 撤收后在途行动点不得再写 store：与取数 effect 的 alive 守卫同口径
    const [liveness] = react.useState(() => ({ alive: true }));
    const screenId = store.current();
    const adapter = adapters.get(screenId);
    const spec = panel.screens.find((item) => item.screenId === screenId);
    const context = store.context();
    const contextKey = serializePanelContext(context);

    react.useEffect(() => () => {
      liveness.alive = false;
    }, []);

    react.useEffect(() => {
      if (adapter === undefined) return;
      let alive = true;
      store.beginLoad();
      Promise.resolve(adapter.activate?.(context))
        .then(() => adapter.refresh())
        .then(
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
    }, [screenId, contextKey]);

    const run = (work: () => Promise<void>): void => {
      store.beginLoad();
      work().then(
        () => {
          if (liveness.alive) store.endLoad();
        },
        (error: unknown) => {
          if (liveness.alive) store.fail(errorMessage(error));
        },
      );
    };

    const selectScreen = (next: string): void => {
      setActionDialog(undefined);
      store.select(next);
      writePanelHash(panel.hashPrefix, next, hashHost, store.context());
    };

    const leaves = panel.menu.children ?? [];
    const fallbackSubnav = (): VNode => h('nav', { className: `${styles.subnav} ${styles.subnavFallback}`, 'aria-label': t('panel.subnav'), 'data-panel-id': panel.panelId },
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
    const subnav = leaves.length === 0
      ? null
      : kit.SegmentedTabs === undefined
        ? fallbackSubnav()
        : h(kit.SegmentedTabs, {
            items: leaves.map((leaf) => ({
              value: leaf.screenRef,
              label: leaf.name,
              id: `${panel.panelId}-${leaf.menuId}`,
              panelId: `${panel.panelId}-${leaf.menuId}-panel`,
            })),
            value: store.current(),
            onChange: (next: string) => {
              if (next !== store.current()) selectScreen(next);
            },
            label: t('panel.subnav'),
            className: styles.subnav,
          });

    if (adapter === undefined || spec === undefined) {
      return h('div', { className: styles.panel, 'data-panel-id': panel.panelId }, subnav,
        h(kit.FailureNotice, { message: `界面 ${screenId} 未接线`, role: 'alert', 'data-status': 'error' }));
    }

    const view = adapter.view();
    const error = store.error();
    const message = store.message();
    const handlers: RenderHandlers = {
      invoke(actionId) {
        const declared = panel.actionDialogs?.find(
          (item) => item.screenId === screenId && item.actionId === actionId,
        );
        if (declared !== undefined) {
          setActionDialog({ dialog: declared, values: {}, token: (dialogSeq.current += 1) });
          return;
        }
        run(async () => {
          const result = await adapter.invoke(actionId);
          if (liveness.alive) store.notify(result.message, result.ok);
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
        const contributed = panel.contextOf?.(screenId, adapter.view());
        if (contributed !== undefined) store.setContext(contributed);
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
      setActionDialogValue(binding, value) {
        setActionDialog((prev) =>
          prev === undefined
            ? prev
            : { dialog: prev.dialog, token: prev.token, values: { ...prev.values, [binding]: value } },
        );
      },
      submitActionDialog() {
        const open = dialogRef.current;
        if (open === undefined) return;
        // 必填判定与控制器 requireText 同口径（trim 后为空即缺项）；缺项不提交、不关弹窗，
        // 提示复用必填入参映射里的中文原文，不新造文案。
        const missing = open.dialog.fields.find(
          (field) => field.required && (open.values[field.binding] ?? '').trim() === '',
        );
        if (missing !== undefined) {
          const requirement = panel
            .actionInputs(screenId, open.dialog.actionId)
            .find((item) => item.binding === missing.binding);
          setActionDialog({ ...open, error: requirement?.message ?? missing.label });
          return;
        }
        if (submittingActions.has(open.dialog.actionId)) return;
        submittingActions.add(open.dialog.actionId);
        run(async () => {
          try {
            const result = await adapter.invoke(open.dialog.actionId, open.values);
            if (!liveness.alive) return;
            // 结果通道与关窗同一身份口径：取消/切屏/重开后的陈旧收敛已无归属上下文，
            // 既不关别人的弹窗，也不把消息并置到别人的弹窗或别的屏上。
            const ownsDialog = dialogRef.current?.token === open.token;
            if (ownsDialog) store.notify(result.message, result.ok);
            // 成功才关闭；失败保留弹窗与已填值，错误经既有 notify/fail 通道呈现。
            if (result.ok && ownsDialog) setActionDialog(undefined);
          } finally {
            // 成功/失败/抛异常三条收敛路径都放行下一次提交；守卫是本地引用，撤收后复位无副作用。
            // 取消与切屏不复位，故「取消→重开→再提交」绕不过在上一次 invoke 收敛前的幂等。
            submittingActions.delete(open.dialog.actionId);
          }
        });
      },
      closeActionDialog() {
        setActionDialog(undefined);
      },
      uploadFailed(message) {
        if (liveness.alive) store.fail(message);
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

    return h('div', { className: styles.panel, 'data-panel-id': panel.panelId },
      h('header', { className: styles.panelHeader }, h('h1', null, spec.name)),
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
        ...(actionDialog === undefined ? {} : { actionDialog }),
        actionDialogSubmitting: actionDialog !== undefined && submittingActions.has(actionDialog.dialog.actionId),
        t,
      }),
    );
  };
}