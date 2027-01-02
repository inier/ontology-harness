import {
  GOVERNANCE_REMOTE_NAMESPACE,
  isClientRuntimeContext,
  type ClientPluginManifest,
  type ClientRemoteLike,
  type ClientScreenSpec,
  type CordisContextLike,
  type HostPluginLike,
} from '@ontology-harness/contracts';
import type { PanelSpec } from '@ontology-harness/client-kit';
import { GOVERNANCE_MENU } from './menus.js';
import { GOVERNANCE_DASHBOARD_SCREEN } from './screens/governance-dashboard.js';
import { KNOWLEDGE_FRESHNESS_LIST_SCREEN } from './screens/knowledge-freshness-list.js';
import { CORRECTION_MEMORY_LIST_SCREEN } from './screens/correction-memory-list.js';
import { actionIdOfElement, isLocalElement } from './screens/action-bindings.js';
import { governanceActionInputs } from './screens/action-inputs.js';
import { createGovernanceUiController } from './controllers/index.js';
import { createGovernanceScreenAdapters } from './panel/adapters.js';
import { createGovernanceRemoteGateway } from './remote/gateway.js';

export const GOVERNANCE_UI_PLUGIN_ID = 'ui-governance';
export const GOVERNANCE_UI_SERVICE_KEY = 'governance-ui';

export const GOVERNANCE_SCREENS: readonly ClientScreenSpec[] = [
  GOVERNANCE_DASHBOARD_SCREEN,
  KNOWLEDGE_FRESHNESS_LIST_SCREEN,
  CORRECTION_MEMORY_LIST_SCREEN,
];

export const governanceClientManifest: ClientPluginManifest = {
  id: GOVERNANCE_UI_PLUGIN_ID,
  platform: 'web',
  entry: './lib/client.js',
  browserEntry: './lib/client.js',
  menus: [GOVERNANCE_MENU],
  screens: GOVERNANCE_SCREENS,
};

/** 一级导航 order 分配：plugins=0 / schedules=10 / ontology=30 / knowledge=40 / governance=60 */
export const GOVERNANCE_PANEL_ORDER = 60;

export const uiGovernancePlugin: HostPluginLike = {
  name: GOVERNANCE_UI_PLUGIN_ID,
  inject: ['remote', 'slots', 'locale', 'layout', 'remoteAccess'],
  async apply(ctx: CordisContextLike): Promise<void> {
    ctx.provide(GOVERNANCE_UI_SERVICE_KEY, governanceClientManifest);
    if (!isClientRuntimeContext(ctx)) return;

    const { browserReact, browserComponentKit, createGlyphIcon } = await import(
      '@ontology-harness/client-kit/browser'
    );
    const { loadGovernanceRemoteContribution } = await import('./remote/contribution.js');
    const contribution = await loadGovernanceRemoteContribution();
    const unmountRemote = await ctx.remote.$mount(contribution);
    try {
      const getter = (ctx as unknown as { get?: (name: string) => unknown }).get;
      let governanceObservability = getter?.call(ctx, `remote:${GOVERNANCE_REMOTE_NAMESPACE}`);
      if (governanceObservability === undefined) {
        try {
          governanceObservability = (ctx.remote as unknown as Record<string, unknown>).governanceObservability;
        } catch {
          governanceObservability = undefined;
        }
      }
      if (governanceObservability === undefined) {
        throw new Error(`Remote 命名空间服务尚未就绪：remote:${GOVERNANCE_REMOTE_NAMESPACE}`);
      }
      const { mountPanel, panelDictionaries } = await import('@ontology-harness/client-kit');
      const gateway = await createGovernanceRemoteGateway({
        governanceObservability,
      } as unknown as ClientRemoteLike);
      const controller = await createGovernanceUiController(gateway);

      const spec: PanelSpec = {
        panelId: 'governance',
        order: GOVERNANCE_PANEL_ORDER,
        namespace: GOVERNANCE_REMOTE_NAMESPACE,
        localeNamespace: 'governance.ui',
        dictionaries: panelDictionaries('治理观测', 'Governance Observability'),
        labelKey: 'panel.label',
        accessEndpoint: 'governanceObservability/getGovernanceDashboard',
        hashPrefix: '/governance',
        menu: GOVERNANCE_MENU,
        screens: GOVERNANCE_SCREENS,
        adapters: createGovernanceScreenAdapters(controller, gateway.actor.permissions),
        actionIdOfElement,
        isLocalElement,
        actionInputs: governanceActionInputs,
        icon: createGlyphIcon('M2.5 13.5V7.5h3v6h-3Zm4 0V3h3v10.5h-3Zm4 0V5.5h3v8h-3Z'),
      };
      const dispose = await mountPanel(ctx, spec, {
        react: browserReact,
        kit: browserComponentKit,
      });
      ctx.effect(() => async () => {
        await dispose();
        await unmountRemote();
      }, `${GOVERNANCE_UI_PLUGIN_ID}: panel`);
    } catch (error) {
      await unmountRemote();
      throw error;
    }
  },
};

export default uiGovernancePlugin;
