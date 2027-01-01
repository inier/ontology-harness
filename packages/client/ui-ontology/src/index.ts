export * from './menus.js';
export * from './screens/index.js';
export * from './controllers/index.js';
export * from './render/html.js';
export * from './render/supplement-html.js';
export * from './client.js';
// cordis 行按包名解析到本入口，unwrapExports 取 default 作为插件对象
export { default } from './client.js';
