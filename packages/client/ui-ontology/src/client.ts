import type {
  ClientPluginManifest,
  ClientScreenSpec,
  CordisContextLike,
  HostPluginLike,
} from '@ontology-harness/contracts';
import { ONTOLOGY_MENU } from './menus.js';
import { ONTOLOGY_EVOLUTION_SUPPLEMENTS } from './screens/evolution-supplement.js';
import { ONTOLOGY_ELEMENT_EDIT_SCREEN } from './screens/ontology-element-edit.js';
import { ONTOLOGY_MODEL_LIST_SCREEN } from './screens/ontology-model-list.js';
import { ONTOLOGY_QUERY_SCREEN } from './screens/ontology-query.js';
import { ONTOLOGY_RELEASE_LIST_SCREEN } from './screens/ontology-release-list.js';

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
  entry: './dist/client.js',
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

export const uiOntologyPlugin: HostPluginLike = {
  name: ONTOLOGY_UI_PLUGIN_ID,
  apply(ctx: CordisContextLike): void {
    ctx.provide(ONTOLOGY_UI_SERVICE_KEY, ontologyClientManifest);
  },
};

export default uiOntologyPlugin;
