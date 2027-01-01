import { serializePanelContext } from './routing.js';
import type { PanelContext, PanelSpec } from './types.js';

export type PanelStatus = 'loading' | 'ready' | 'empty' | 'error';

/** 二级屏选中态与四态壳的外部 store，供 useSyncExternalStore 订阅。 */
export interface PanelStore {
  version(): number;
  subscribe(onStoreChange: () => void): () => void;
  current(): string;
  select(screenId: string | undefined): void;
  context(): PanelContext;
  setContext(next: PanelContext): void;
  busy(): boolean;
  error(): string | undefined;
  message(): string | undefined;
  messageOk(): boolean;
  beginLoad(): void;
  endLoad(): void;
  fail(message: string): void;
  notify(message: string, ok?: boolean): void;
  bump(): void;
}

export function defaultScreenId(spec: PanelSpec): string {
  const leaf = spec.menu.children?.[0];
  if (leaf !== undefined) return leaf.screenRef;
  const screen = spec.screens[0];
  if (screen === undefined) throw new Error(`面板 ${spec.panelId} 未声明任何屏幕`);
  return screen.screenId;
}

export function resolveScreenId(spec: PanelSpec, candidate: string | undefined): string {
  if (candidate === undefined) return defaultScreenId(spec);
  return spec.screens.some((screen) => screen.screenId === candidate) ? candidate : defaultScreenId(spec);
}

export function createPanelStore(spec: PanelSpec): PanelStore {
  let version = 0;
  let screenId = defaultScreenId(spec);
  let context: PanelContext = {};
  let busy = false;
  let error: string | undefined;
  let message: string | undefined;
  let messageOk = true;
  const listeners = new Set<() => void>();
  const bump = (): void => {
    version += 1;
    for (const listener of [...listeners]) listener();
  };
  return {
    version: () => version,
    subscribe(onStoreChange) {
      listeners.add(onStoreChange);
      return () => {
        listeners.delete(onStoreChange);
      };
    },
    current: () => screenId,
    select(candidate) {
      const next = resolveScreenId(spec, candidate);
      if (next === screenId) return;
      screenId = next;
      error = undefined;
      message = undefined;
      messageOk = true;
      bump();
    },
    context: () => context,
    // 切屏不清上下文：跨屏携带的选中态与「切屏清 error/message」是两种语义
    setContext(next) {
      if (serializePanelContext(next) === serializePanelContext(context)) return;
      context = { ...next };
      bump();
    },
    busy: () => busy,
    error: () => error,
    message: () => message,
    messageOk: () => messageOk,
    beginLoad() {
      busy = true;
      error = undefined;
      bump();
    },
    endLoad() {
      busy = false;
      bump();
    },
    fail(text) {
      busy = false;
      error = text;
      bump();
    },
    notify(text, ok = true) {
      message = text;
      messageOk = ok;
      bump();
    },
    bump,
  };
}

/** 四态判定。主从表「未选定上下文」与「从表真为空」同归 empty，由 ScreenView.guidance 区分呈现。 */
export function panelStatus(store: PanelStore, rowCount: number): PanelStatus {
  if (store.busy()) return 'loading';
  if (store.error() !== undefined) return 'error';
  return rowCount === 0 ? 'empty' : 'ready';
}