import type {
  ClientPluginManifest,
  ClientScreenSpec,
  CordisContextLike,
  HostPluginLike,
} from '@ontology-harness/contracts';
import { KNOWLEDGE_MENU } from './menus.js';
import { KB_DATA_SOURCE_LIST_SCREEN } from './screens/kb-data-source-list.js';
import { KB_DOC_QUERY_SCREEN } from './screens/kb-doc-query.js';
import { KB_DOCUMENT_LIST_SCREEN } from './screens/kb-document-list.js';
import { KB_LIST_SCREEN } from './screens/kb-list.js';
import { KB_SEARCH_TEST_SCREEN } from './screens/kb-search-test.js';

export const KNOWLEDGE_UI_PLUGIN_ID = 'ui-knowledge';
export const KNOWLEDGE_UI_SERVICE_KEY = 'knowledge-ui';

export const KNOWLEDGE_SCREENS: readonly ClientScreenSpec[] = [
  KB_LIST_SCREEN,
  KB_DATA_SOURCE_LIST_SCREEN,
  KB_DOCUMENT_LIST_SCREEN,
  KB_DOC_QUERY_SCREEN,
  KB_SEARCH_TEST_SCREEN,
];

/** Client 界面插件贡献清单：S05~S09 完整屏幕规格 + 17 个行动点（含 2 个 Slice 4 非目标占位） */
export const knowledgeClientManifest: ClientPluginManifest = {
  id: KNOWLEDGE_UI_PLUGIN_ID,
  platform: 'web',
  entry: './dist/client.js',
  browserEntry: './lib/client.js',
  menus: [KNOWLEDGE_MENU],
  screens: KNOWLEDGE_SCREENS,
};

export const uiKnowledgePlugin: HostPluginLike = {
  name: KNOWLEDGE_UI_PLUGIN_ID,
  apply(ctx: CordisContextLike): void {
    ctx.provide(KNOWLEDGE_UI_SERVICE_KEY, knowledgeClientManifest);
  },
};

export default uiKnowledgePlugin;