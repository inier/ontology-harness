export * from './menus.js';
export * from './screens/index.js';
export * from './controllers/index.js';
export * from './render/html.js';
export * from './render/supplement-html.js';
// 面板接线件随包根导出：组合包按同一份规格/适配器/弹窗声明装配面板，不另抄一份
export * from './panel/adapters.js';
export * from './panel/action-dialogs.js';
export * from './panel/context.js';
export * from './client.js';
import type { CordisContextLike, HostPluginLike } from '@ontology-harness/contracts';
import { ONTOLOGY_UI_PLUGIN_ID, ONTOLOGY_UI_SERVICE_KEY, ontologyClientManifest } from './client.js';

/** Host 侧行入口：只回填清单，不声明浏览器 inject，避免在宿主等待 UI 服务。 */
export const uiOntologyHostPlugin: HostPluginLike = {
  name: ONTOLOGY_UI_PLUGIN_ID,
  apply(ctx: CordisContextLike): void {
    ctx.provide(ONTOLOGY_UI_SERVICE_KEY, ontologyClientManifest);
  },
};

// cordis 行按包名解析到本入口，unwrapExports 取 default 作为插件对象
export default uiOntologyHostPlugin;
