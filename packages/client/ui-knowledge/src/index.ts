export * from './menus.js';
export * from './screens/index.js';
export * from './controllers/index.js';
export * from './render/html.js';
export * from './client.js';
import type { CordisContextLike, HostPluginLike } from '@ontology-harness/contracts';
import { KNOWLEDGE_UI_PLUGIN_ID, KNOWLEDGE_UI_SERVICE_KEY, knowledgeClientManifest } from './client.js';

/** Host 侧行入口：只回填清单，不声明浏览器 inject，避免在宿主等待 UI 服务。 */
export const uiKnowledgeHostPlugin: HostPluginLike = {
  name: KNOWLEDGE_UI_PLUGIN_ID,
  apply(ctx: CordisContextLike): void {
    ctx.provide(KNOWLEDGE_UI_SERVICE_KEY, knowledgeClientManifest);
  },
};

// cordis 行按包名解析到本入口，unwrapExports 取 default 作为插件对象
export default uiKnowledgeHostPlugin;
