import type {
  ClientPluginManifest,
  ClientScreenSpec,
  CordisContextLike,
  HostPluginLike,
} from '@ontology-harness/contracts';
import { PLUGIN_MENU, PLUGIN_PANEL_ID, PLUGIN_PANEL_ORDER } from './menus.js';
import { PLUGIN_MANAGER_SCREEN } from './screens/plugin-manager.js';
import { PLUGIN_QUERY_SCREEN } from './screens/plugin-query.js';

export const PLUGIN_UI_PLUGIN_ID = 'ui-plugin';
export const PLUGIN_UI_SERVICE_KEY = 'plugin-ui';
export { PLUGIN_PANEL_ID, PLUGIN_PANEL_ORDER };

export const PLUGIN_SCREENS: readonly ClientScreenSpec[] = [
  PLUGIN_MANAGER_SCREEN,
  PLUGIN_QUERY_SCREEN,
];

/** Client 界面插件贡献清单：S18~S19 完整屏幕规格 + 8 个行动点（FUNC-23~FUNC-26 / Q-05） */
export const pluginClientManifest: ClientPluginManifest = {
  id: PLUGIN_UI_PLUGIN_ID,
  platform: 'web',
  entry: './lib/client.js',
  browserEntry: './lib/client.js',
  menus: [PLUGIN_MENU],
  screens: PLUGIN_SCREENS,
};

export const uiPluginPlugin: HostPluginLike = {
  name: PLUGIN_UI_PLUGIN_ID,
  apply(ctx: CordisContextLike): void {
    ctx.provide(PLUGIN_UI_SERVICE_KEY, pluginClientManifest);
  },
};

export default uiPluginPlugin;
