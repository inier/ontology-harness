/**
 * `@ontology-harness/knowledge-base/remote` 的最小环境声明。
 *
 * 该子路径指向 Host 包由官方 Typert 生成器产出的 `lib/typert.remote-client.js`
 * （自测步生成，见 packages/knowledge/knowledge-base/README.md），本步不手写生成物。
 * 浏览器入口只取其 default 出口作为不透明 contribution 传给 `ctx.remote.$mount`，
 * 不读任何具名导出，故此处声明为不透明模块即可（先例：client-kit 的 dsh-primitives.d.ts）。
 */
declare module '@ontology-harness/knowledge-base/remote' {
  const contribution: unknown;
  export default contribution;
}