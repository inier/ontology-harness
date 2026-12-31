import type {
  ClientPluginManifest,
  ClientScreenSpec,
  CordisContextLike,
  HostPluginLike,
} from '@ontology-harness/contracts';
import { SKILL_MENU } from './menus.js';
import { SKILL_LIST_SCREEN } from './screens/skill-list.js';
import { SKILL_QUERY_SCREEN } from './screens/skill-query.js';
import { SKILL_SOURCE_LIST_SCREEN } from './screens/skill-source-list.js';

export const SKILL_UI_PLUGIN_ID = 'ui-skill';
export const SKILL_UI_SERVICE_KEY = 'skill-ui';

export const SKILL_SCREENS: readonly ClientScreenSpec[] = [
  SKILL_SOURCE_LIST_SCREEN,
  SKILL_LIST_SCREEN,
  SKILL_QUERY_SCREEN,
];

/** Client 界面插件贡献清单：S11~S13 完整屏幕规格 + 13 个行动点（FUNC-12~FUNC-16 / FUNC-30 / Q-03） */
export const skillClientManifest: ClientPluginManifest = {
  id: SKILL_UI_PLUGIN_ID,
  platform: 'web',
  entry: './dist/client.js',
  browserEntry: './lib/client.js',
  menus: [SKILL_MENU],
  screens: SKILL_SCREENS,
};

export const uiSkillPlugin: HostPluginLike = {
  name: SKILL_UI_PLUGIN_ID,
  apply(ctx: CordisContextLike): void {
    ctx.provide(SKILL_UI_SERVICE_KEY, skillClientManifest);
  },
};

export default uiSkillPlugin;