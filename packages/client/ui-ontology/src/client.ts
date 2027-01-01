import {
  isClientRuntimeContext,
  ONTOLOGY_REMOTE_NAMESPACE,
  type ClientPluginManifest,
  type ClientRemoteLike,
  type ClientScreenSpec,
  type CordisContextLike,
  type HostPluginLike,
} from '@ontology-harness/contracts';
import type { PanelSpec } from '@ontology-harness/client-kit';
import { ONTOLOGY_MENU } from './menus.js';
import { ONTOLOGY_EVOLUTION_SUPPLEMENTS } from './screens/evolution-supplement.js';
import { ONTOLOGY_ELEMENT_EDIT_SCREEN } from './screens/ontology-element-edit.js';
import { ONTOLOGY_MODEL_LIST_SCREEN } from './screens/ontology-model-list.js';
import { ONTOLOGY_QUERY_SCREEN } from './screens/ontology-query.js';
import { ONTOLOGY_RELEASE_LIST_SCREEN } from './screens/ontology-release-list.js';
import { actionIdOfElement, isLocalElement } from './screens/action-bindings.js';
import { ontologyActionInputs } from './screens/action-inputs.js';
import { ONTOLOGY_ACTION_DIALOGS } from './panel/action-dialogs.js';
import { ONTOLOGY_CONTEXT_KEYS, ontologyContextOf } from './panel/context.js';
import { createOntologyUiController } from './controllers/index.js';
import { createOntologyRemoteGateway } from './remote/gateway.js';
import { createOntologyScreenAdapters } from './panel/adapters.js';

export const ONTOLOGY_UI_PLUGIN_ID = 'ui-ontology';
export const ONTOLOGY_UI_SERVICE_KEY = 'ontology-ui';

export const ONTOLOGY_SCREENS: readonly ClientScreenSpec[] = [
  ONTOLOGY_MODEL_LIST_SCREEN,
  ONTOLOGY_ELEMENT_EDIT_SCREEN,
  ONTOLOGY_RELEASE_LIST_SCREEN,
  ONTOLOGY_QUERY_SCREEN,
];

/** Client 界面插件贡献清单：S01~S04 完整屏幕规格（元素/布局/表格/弹窗/分页/汇总）+ 21 个行动点 */
export const ontologyClientManifest: ClientPluginManifest = {
  id: ONTOLOGY_UI_PLUGIN_ID,
  platform: 'web',
  entry: './lib/client.js',
  browserEntry: './lib/client.js',
  menus: [ONTOLOGY_MENU],
  screens: ONTOLOGY_SCREENS,
  /** SUPP-D1-EVO 增补清单：不新增屏幕、不改既有 screens/menus，宿主装载行为不变 */
  supplements: ONTOLOGY_EVOLUTION_SUPPLEMENTS.map((supplement) => ({
    supplementId: supplement.supplementId,
    hostScreenId: supplement.hostScreenId,
    supplementRef: supplement.supplementRef,
    actionIds: supplement.actions.map((action) => action.actionId),
  })),
};

/** 一级导航 order 分配：现网 plugins=0 / schedules=10 / forge=20；ontology=30 / knowledge=40，D3 起从 50 */
export const ONTOLOGY_PANEL_ORDER = 30;

export const uiOntologyPlugin: HostPluginLike = {
  name: ONTOLOGY_UI_PLUGIN_ID,
  inject: ['remote', 'slots', 'locale', 'layout', 'remoteAccess'],
  async apply(ctx: CordisContextLike): Promise<void> {
    ctx.provide(ONTOLOGY_UI_SERVICE_KEY, ontologyClientManifest); // Node 台账口径保留
    if (!isClientRuntimeContext(ctx)) return; // seam 不齐备：不做半套注册

    // 浏览器依赖与 Remote 生成物一律动态 import：factory(require) 装载期不 require 外部身份，
    // Node 静态 import 本文件也不拉浏览器依赖（bundle 用例的假 loader require 一律抛错）。
    const { browserReact, browserComponentKit, createGlyphIcon } = await import(
      '@ontology-harness/client-kit/browser'
    );
    // 生成物经装载缝取 default 出口的 TypertRemoteContribution，$mount 收该对象本身。
    const { loadOntologyRemoteContribution } = await import('./remote/contribution.js');
    const contribution = await loadOntologyRemoteContribution();
    const unmountRemote = await ctx.remote.$mount(contribution);
    try {
      const getter = (ctx as unknown as { get?: (name: string) => unknown }).get;
      let ontology = getter?.call(ctx, `remote:${ONTOLOGY_REMOTE_NAMESPACE}`);
      if (ontology === undefined) {
        try { ontology = (ctx.remote as unknown as Record<string, unknown>).ontology; } catch { ontology = undefined; }
      }
      if (ontology === undefined) throw new Error(`Remote 命名空间服务尚未就绪：remote:${ONTOLOGY_REMOTE_NAMESPACE}`);
      const { mountPanel, panelDictionaries } = await import('@ontology-harness/client-kit');
      const gateway = await createOntologyRemoteGateway({ ontology } as unknown as ClientRemoteLike);
      const controller = await createOntologyUiController(gateway);
      const spec: PanelSpec = {
        panelId: 'ontology',
        order: ONTOLOGY_PANEL_ORDER,
        namespace: ONTOLOGY_REMOTE_NAMESPACE,
        localeNamespace: 'ontology.ui',
        dictionaries: panelDictionaries('本体建模', 'Ontology'),
        labelKey: 'panel.label',
        accessEndpoint: 'ontology/listModels',
        hashPrefix: '/ontology',
        menu: ONTOLOGY_MENU,
        screens: ONTOLOGY_SCREENS,
        adapters: createOntologyScreenAdapters(gateway, controller),
        actionIdOfElement,
        isLocalElement,
        contextKeys: ONTOLOGY_CONTEXT_KEYS,
        contextOf: ontologyContextOf,
        actionDialogs: ONTOLOGY_ACTION_DIALOGS,
        actionInputs: ontologyActionInputs,
        // 本体（六边形晶格）自绘图标，16×16 viewBox，不引用平台内部图标资源
        icon: createGlyphIcon('M8 1.5 14 5v6l-6 3.5L2 11V5l6-3.5Z M2 5l6 3.5L14 5 M8 8.5V14.5'),
      };
      const dispose = await mountPanel(ctx, spec, {
        react: browserReact,
        kit: browserComponentKit,
      });
      ctx.effect(() => async () => {
        await dispose();
        await unmountRemote();
      }, `${ONTOLOGY_UI_PLUGIN_ID}: panel`);
    } catch (error) {
      await unmountRemote();
      throw error;
    }
  },
};

export default uiOntologyPlugin;