import {
  KNOWLEDGE_REMOTE_NAMESPACE,
  isClientRuntimeContext,
  type ClientPluginManifest,
  type ClientRemoteLike,
  type ClientScreenSpec,
  type CordisContextLike,
  type HostPluginLike,
} from '@ontology-harness/contracts';
import type { PanelSpec } from '@ontology-harness/client-kit';
import { KNOWLEDGE_MENU } from './menus.js';
import { KB_DATA_SOURCE_LIST_SCREEN } from './screens/kb-data-source-list.js';
import { KB_DOC_QUERY_SCREEN } from './screens/kb-doc-query.js';
import { KB_DOCUMENT_LIST_SCREEN } from './screens/kb-document-list.js';
import { KB_LIST_SCREEN } from './screens/kb-list.js';
import { KB_SEARCH_TEST_SCREEN } from './screens/kb-search-test.js';
import { ONTOLOGY_GRAPH_QUERY_SCREEN } from './screens/ontology-graph-query.js';
import { actionIdOfElement, isLocalElement } from './screens/action-bindings.js';
import { knowledgeActionInputs } from './screens/action-inputs.js';
import { KNOWLEDGE_ACTION_DIALOGS } from './panel/action-dialogs.js';
import { KNOWLEDGE_CONTEXT_KEYS, knowledgeContextOf } from './panel/context.js';
import { createKnowledgeUiController } from './controllers/index.js';
import { createKnowledgeScreenAdapters } from './panel/adapters.js';
import { createKnowledgeRemoteGateway } from './remote/gateway.js';

export const KNOWLEDGE_UI_PLUGIN_ID = 'ui-knowledge';
export const KNOWLEDGE_UI_SERVICE_KEY = 'knowledge-ui';

export const KNOWLEDGE_SCREENS: readonly ClientScreenSpec[] = [
  KB_LIST_SCREEN,
  KB_DATA_SOURCE_LIST_SCREEN,
  KB_DOCUMENT_LIST_SCREEN,
  KB_DOC_QUERY_SCREEN,
  KB_SEARCH_TEST_SCREEN,
  ONTOLOGY_GRAPH_QUERY_SCREEN,
];

/** Client 界面插件贡献清单：S05~S10 完整屏幕规格 + 19 个行动点（Slice 4 补齐 FUNC-10 / FUNC-29 / Q-06） */
export const knowledgeClientManifest: ClientPluginManifest = {
  id: KNOWLEDGE_UI_PLUGIN_ID,
  platform: 'web',
  entry: './lib/client.js',
  browserEntry: './lib/client.js',
  menus: [KNOWLEDGE_MENU],
  screens: KNOWLEDGE_SCREENS,
};

/** 一级导航 order 分配：现网 plugins=0 / schedules=10 / forge=20，ontology=30，knowledge=40 */
export const KNOWLEDGE_PANEL_ORDER = 40;

/**
 * 真实 DSH Client 插件入口。
 * - Node/台账口径（官方 seam 不齐备）：只 ctx.provide 清单，不做半套界面注册；
 * - 浏览器口径：动态 import 浏览器依赖与 Remote 生成物（装载期 factory(require) 不拉外部身份），
 *   经官方 Remote 调 Host knowledgeBase 服务读持久化数据，mountPanel 贡献一级导航与页面；
 * - 撤收：mountPanel 的 disposer 交给 ctx.effect，禁用/卸载时先撤 UI 再撤 Remote，
 *   导航行与路由随之自动回落（导航 DOM 与选中态由壳层拥有，本插件不触碰）。
 */
export const uiKnowledgePlugin: HostPluginLike = {
  name: KNOWLEDGE_UI_PLUGIN_ID,
  inject: ['remote', 'slots', 'locale', 'layout', 'remoteAccess'],
  async apply(ctx: CordisContextLike): Promise<void> {
    ctx.provide(KNOWLEDGE_UI_SERVICE_KEY, knowledgeClientManifest);
    if (!isClientRuntimeContext(ctx)) return;

    const { browserReact, browserComponentKit, createGlyphIcon } = await import(
      '@ontology-harness/client-kit/browser'
    );
    const { loadKnowledgeRemoteContribution } = await import('./remote/contribution.js');
    const contribution = await loadKnowledgeRemoteContribution();
    const unmountRemote = await ctx.remote.$mount(contribution);
    try {
      const getter = (ctx as unknown as { get?: (name: string) => unknown }).get;
      let knowledgeBase = getter?.call(ctx, `remote:${KNOWLEDGE_REMOTE_NAMESPACE}`);
      if (knowledgeBase === undefined) {
        try { knowledgeBase = (ctx.remote as unknown as Record<string, unknown>).knowledgeBase; } catch { knowledgeBase = undefined; }
      }
      if (knowledgeBase === undefined) throw new Error(`Remote 命名空间服务尚未就绪：remote:${KNOWLEDGE_REMOTE_NAMESPACE}`);
      const { mountPanel, panelDictionaries } = await import('@ontology-harness/client-kit');
      const gateway = await createKnowledgeRemoteGateway({ knowledgeBase } as unknown as ClientRemoteLike);
      const controller = await createKnowledgeUiController(gateway);

      const spec: PanelSpec = {
        panelId: 'knowledge',
        order: KNOWLEDGE_PANEL_ORDER,
        namespace: KNOWLEDGE_REMOTE_NAMESPACE,
        localeNamespace: 'knowledge.ui',
        dictionaries: panelDictionaries('知识库', 'Knowledge Base'),
        labelKey: 'panel.label',
        accessEndpoint: 'knowledgeBase/listKnowledgeBases',
        hashPrefix: '/knowledge',
        menu: KNOWLEDGE_MENU,
        screens: KNOWLEDGE_SCREENS,
        adapters: createKnowledgeScreenAdapters(controller, gateway.actor.permissions),
        actionIdOfElement,
        isLocalElement,
        contextKeys: KNOWLEDGE_CONTEXT_KEYS,
        contextOf: knowledgeContextOf,
        actionDialogs: KNOWLEDGE_ACTION_DIALOGS,
        actionInputs: knowledgeActionInputs,
        // 16×16 自绘图标：书册/知识库 glyph，不引用平台内部图标资源
        icon: createGlyphIcon('M3 2.5h7.5a2 2 0 0 1 2 2v9H5a2 2 0 0 1-2-2v-9Zm0 9a2 2 0 0 1 2-2h8M6 5h4'),
      };
      const dispose = await mountPanel(ctx, spec, {
        react: browserReact,
        kit: browserComponentKit,
      });
      ctx.effect(() => async () => {
        await dispose();
        await unmountRemote();
      }, `${KNOWLEDGE_UI_PLUGIN_ID}: panel`);
    } catch (error) {
      await unmountRemote();
      throw error;
    }
  },
};

export default uiKnowledgePlugin;