export * from './menus.js';
export * from './screens/index.js';
export * from './controllers/index.js';
export * from './render/html.js';
// 面板接线件随包根导出：组合包按同一份规格/适配器/弹窗声明装配面板，不另抄一份
export * from './panel/adapters.js';
export * from './panel/action-dialogs.js';
export * from './panel/context.js';
export * from './client.js';
// cordis 行按包名解析到本入口，unwrapExports 取 default 作为插件对象
export { default } from './client.js';
