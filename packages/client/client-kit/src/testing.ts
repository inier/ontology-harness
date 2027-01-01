import type {
  ClientContextLike,
  ComponentKit,
  EffectBody,
  EffectCleanup,
  InjectHandle,
  ReactLike,
  VNode,
} from './types.js';

/** 记录式 createElement：产出可直接断言的纯对象树，Node 单测无需 DOM。 */
export interface RecordedNode {
  readonly type: unknown;
  readonly props: Record<string, unknown>;
  readonly children: readonly unknown[];
}

export function recordingCreateElement(
  type: unknown,
  props: Record<string, unknown> | null,
  ...children: readonly unknown[]
): VNode {
  return { type, props: props ?? {}, children: children.flat(Infinity) } satisfies RecordedNode;
}

export function isRecordedNode(value: unknown): value is RecordedNode {
  return typeof value === 'object' && value !== null && 'type' in value && 'props' in value && 'children' in value;
}

/** 深度收集满足条件的节点，供断言导航行、按钮、表格与四态。 */
export function collectNodes(value: unknown, predicate: (node: RecordedNode) => boolean): RecordedNode[] {
  const found: RecordedNode[] = [];
  const walk = (item: unknown): void => {
    if (Array.isArray(item)) {
      for (const entry of item) walk(entry);
      return;
    }
    if (!isRecordedNode(item)) return;
    if (predicate(item)) found.push(item);
    for (const child of item.children) walk(child);
    // 官方 Modal 的 footer 等 prop 也承载元素树，断言需要能取到其中的按钮。
    for (const value of Object.values(item.props)) walk(value);
  };
  walk(value);
  return found;
}

export function nodeText(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.map(nodeText).join('');
  if (isRecordedNode(value)) return value.children.map(nodeText).join('');
  return '';
}

/** 假官方组件表：用字符串标签占位，映射关系由 browser-kit 的单测单独核对。 */
export const fakeComponentKit: ComponentKit = {
  Button: 'Button',
  Input: 'Input',
  Checkbox: 'Checkbox',
  Modal: 'Modal',
  FailureNotice: 'FailureNotice',
  StateDot: 'StateDot',
  Pill: 'Pill',
};

interface HookSlot {
  value: unknown;
  deps?: readonly unknown[];
  cleanup?: (() => void) | void;
  subscribe?: () => void;
  unsubscribe?: () => void;
}

export interface TestRenderer {
  tree(): VNode;
  rerender(): void;
  settle(): Promise<void>;
  unmount(): void;
}

/**
 * 最小 hook 运行时：只实现本包用到的四个 hook，用于在 Node 中驱动真实页面组件的
 * 异步加载、行动点与二级切换；不是 React 替代品，也不用于生产路径。
 */
export function createTestReact(): { react: ReactLike; mount(component: () => VNode): TestRenderer } {
  let slots: HookSlot[] = [];
  let cursor = 0;
  let current: (() => VNode) | undefined;
  let tree: VNode;
  let rendering = false;
  let pending = false;
  let mounted = true;
  const pendingEffects: (() => void)[] = [];

  let renders = 0;
  let flushScheduled = false;

  const flushEffects = (): void => {
    flushScheduled = false;
    const effects = [...pendingEffects];
    pendingEffects.length = 0;
    for (const effect of effects) effect();
  };

  const render = (): void => {
    if (!mounted || current === undefined) return;
    if (rendering) {
      pending = true;
      return;
    }
    rendering = true;
    cursor = 0;
    renders += 1;
    tree = current();
    rendering = false;
    // React 的 useEffect 在提交之后异步执行；同步跑会让 mount() 先于用例布置桩数据就发起加载。
    if (pendingEffects.length > 0 && !flushScheduled) {
      flushScheduled = true;
      queueMicrotask(flushEffects);
    }
    if (pending) {
      pending = false;
      render();
    }
  };

  const slot = (): HookSlot => {
    const existing = slots[cursor];
    if (existing !== undefined) {
      cursor += 1;
      return existing;
    }
    const created: HookSlot = { value: undefined };
    slots[cursor] = created;
    cursor += 1;
    return created;
  };

  const react: ReactLike = {
    createElement: recordingCreateElement,
    useState<S>(initial: S | (() => S)): [S, (next: S | ((prev: S) => S)) => void] {
      const holder = slot();
      if (holder.value === undefined && holder.deps === undefined) {
        holder.value = typeof initial === 'function' ? (initial as () => S)() : initial;
        holder.deps = [];
      }
      const set = (next: S | ((prev: S) => S)): void => {
        holder.value = typeof next === 'function' ? (next as (prev: S) => S)(holder.value as S) : next;
        render();
      };
      return [holder.value as S, set];
    },
    useEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void {
      const holder = slot();
      const changed =
        holder.deps === undefined ||
        deps === undefined ||
        deps.length !== holder.deps.length ||
        deps.some((item, index) => item !== holder.deps?.[index]);
      holder.deps = deps;
      if (!changed) return;
      pendingEffects.push(() => {
        if (typeof holder.cleanup === 'function') holder.cleanup();
        holder.cleanup = effect();
        render();
      });
    },
    useSyncExternalStore<T>(
      subscribe: (onStoreChange: () => void) => () => void,
      getSnapshot: () => T,
      _getServerSnapshot: () => T,
    ): T {
      const holder = slot();
      if (holder.subscribe === undefined) {
        holder.subscribe = () => {
          holder.unsubscribe = subscribe(() => {
            render();
          });
        };
        pendingEffects.push(() => {
          holder.subscribe?.();
        });
      }
      return getSnapshot();
    },
  };

  return {
    react,
    mount(component) {
      current = component;
      slots = [];
      render();
      return {
        tree: () => tree,
        rerender: render,
        async settle() {
          // 一次「无状态变化的渲染」不足以判定静止：activate → refresh → endLoad 这类
          // 多跳 Promise 链在途时也会出现无变化的一轮，故要求连续两轮静止，并每轮排空微任务队列。
          let quiet = 0;
          for (let round = 0; round < 24; round += 1) {
            const before = renders;
            for (let tick = 0; tick < 8; tick += 1) await Promise.resolve();
            render();
            const still = !pending && !flushScheduled && pendingEffects.length === 0 && renders === before + 1;
            quiet = still ? quiet + 1 : 0;
            if (quiet >= 2) return;
          }
          // 超轮不静默返回：未收敛若伪装成通过，后续断言就是在半途状态上做的
          throw new Error(
            `settle() 24 轮未静止：renders=${renders} pending=${String(pending)} flushScheduled=${String(flushScheduled)} pendingEffects=${pendingEffects.length}`,
          );
        },
        unmount() {
          mounted = false;
          for (const holder of slots) {
            if (typeof holder.cleanup === 'function') holder.cleanup();
            holder.unsubscribe?.();
          }
          slots = [];
        },
      };
    },
  };
}

export interface FakeRegistration {
  readonly name: string;
  readonly options: Readonly<Record<string, unknown>>;
  readonly component: unknown;
}

export interface FakeClientRuntime {
  readonly ctx: ClientContextLike;
  readonly registrations: FakeRegistration[];
  readonly selected: (string | null)[];
  readonly mountedContributions: unknown[];
  readonly unmountCount: number;
  readonly dictionaries: Record<string, Readonly<Record<string, string>>>;
  setAccess(endpoint: string, allowed: boolean): void;
  dispose(): Promise<void>;
}

export interface FakeClientRuntimeOptions {
  /** 词典合并所用语言，缺省 zh（与既有断言口径一致）；置 'en' 可核验英文词典完整性。 */
  readonly language?: string;
}

/**
 * 假 DSH Client 运行时：卡位注册、选中态、呈现门禁、Remote 挂载与 effect 撤收。
 *
 * 替身边界（真机核验必须覆盖这些差异，本替身不能替代真机证据）：
 * - `slots.inject` 立即执行注册回调；官方是惰性 generator，依赖就绪后才注册。
 * - `remoteAccess.whenAccess` 立即跑门禁体；官方按 `decide()` 结果异步放行/撤收。
 * - `ctx.inject` 同步调用回调并返回已 resolve 的句柄；官方按依赖注入时序异步就绪。
 * - `locale.register` 只合并一种语言（缺省 zh）；官方按当前会话语种取词典。
 * - `remote.$mount` 只计数挂载/撤收，不建立真实 RPC 通道，也不校验生成物形状。
 */
export function createFakeClientRuntime(
  access: Readonly<Record<string, boolean>> = {},
  options: FakeClientRuntimeOptions = {},
): FakeClientRuntime {
  const language = options.language ?? 'zh';
  const registrations: FakeRegistration[] = [];
  const selected: (string | null)[] = [];
  const mountedContributions: unknown[] = [];
  const dictionaries: Record<string, Readonly<Record<string, string>>> = {};
  const grants = new Map<string, boolean>(Object.entries(access));
  const gates = new Map<string, { body: () => Iterator<EffectCleanup | Promise<EffectCleanup>>; cleanups: EffectCleanup[] }>();
  const scopes: EffectCleanup[][] = [[]];
  let unmountCount = 0;

  const currentScope = (): EffectCleanup[] => scopes[scopes.length - 1] ?? [];
  const track = (cleanup: EffectCleanup): EffectCleanup => {
    currentScope().push(cleanup);
    return cleanup;
  };
  const runBody = (body: () => EffectBody): void => {
    const result = body();
    if (typeof result === 'function') {
      track(result);
      return;
    }
    if (result !== undefined && typeof (result as Iterator<EffectCleanup>).next === 'function') {
      const iterator = result as Iterator<EffectCleanup | Promise<EffectCleanup>>;
      for (let step = iterator.next(); step.done !== true; step = iterator.next()) {
        const value = step.value;
        if (typeof value === 'function') track(value);
      }
    }
  };
  const runGate = (endpoint: string): void => {
    const gate = gates.get(endpoint);
    if (gate === undefined || grants.get(endpoint) !== true) return;
    scopes.push([]);
    const iterator = gate.body();
    for (let step = iterator.next(); step.done !== true; step = iterator.next()) {
      const value = step.value;
      if (typeof value === 'function') track(value);
    }
    gate.cleanups = scopes.pop() ?? [];
  };
  const closeGate = (endpoint: string): void => {
    const gate = gates.get(endpoint);
    if (gate === undefined) return;
    for (const cleanup of [...gate.cleanups].reverse()) cleanup();
    gate.cleanups = [];
  };

  const ctx: ClientContextLike = {
    slots: {
      // 替身立即注册；官方惰性 generator 的差异见 createFakeClientRuntime 文档
      inject(key, register) {
        const cleanup = register();
        return track(() => {
          if (typeof cleanup === 'function') cleanup();
        });
      },
      register(options, component) {
        const entry: FakeRegistration = { name: String(options['name']), options, component };
        registrations.push(entry);
        return track(() => {
          const index = registrations.indexOf(entry);
          if (index >= 0) registrations.splice(index, 1);
        });
      },
    },
    locale: {
      register(namespace, entries) {
        // 替身只合并一种语言；缺该语言时词典为空，用例据此暴露漏译而不是静默回落中文
        const merged = { ...(dictionaries[namespace] ?? {}), ...(entries[language] ?? {}) };
        dictionaries[namespace] = merged;
        return track(() => {
          delete dictionaries[namespace];
        });
      },
      bind(namespace) {
        return (key, params) => {
          const template = dictionaries[namespace]?.[key] ?? key;
          return template.replace(/\{(\w+)\}/g, (_match, name: string) => String(params?.[name] ?? ''));
        };
      },
    },
    layout: {
      selectPanel(panelId) {
        selected.push(panelId);
      },
    },
    remoteAccess: {
      // 替身立即跑门禁体；官方按 decide() 异步放行，延迟时序需真机核验
      whenAccess(endpoint, body) {
        gates.set(endpoint, { body, cleanups: [] });
        runGate(endpoint);
        return track(() => {
          closeGate(endpoint);
          gates.delete(endpoint);
        });
      },
    },
    remote: {
      ontology: {} as never,
      knowledgeBase: {} as never,
      async $mount(contribution) {
        mountedContributions.push(contribution);
        return async () => {
          unmountCount += 1;
        };
      },
      $on() {
        return () => {};
      },
    },
    effect(body) {
      runBody(body);
    },
    // 替身同步回调并返回已 resolve 句柄；官方依赖就绪时序需真机核验
    inject(_deps, callback) {
      scopes.push([]);
      callback(ctx);
      const cleanups = scopes.pop() ?? [];
      const handle = Promise.resolve() as InjectHandle;
      handle.dispose = async () => {
        for (const cleanup of [...cleanups].reverse()) await cleanup();
      };
      return handle;
    },
  };

  return {
    ctx,
    registrations,
    selected,
    mountedContributions,
    get unmountCount() {
      return unmountCount;
    },
    dictionaries,
    setAccess(endpoint, allowed) {
      grants.set(endpoint, allowed);
      if (allowed) runGate(endpoint);
      else closeGate(endpoint);
    },
    async dispose() {
      for (const cleanup of [...(scopes[0] ?? [])].reverse()) await cleanup();
      scopes[0] = [];
    },
  };
}