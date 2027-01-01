/**
 * 官方浏览器-only primitives 包的最小环境声明。
 *
 * 该包由平台 `ui-react`/primitives 行在浏览器模块表里提供，第三方 bundle 以
 * `require('@deepseek-ai/dsh-client-ui-primitives')` 取用（上游官方夹具
 * apps/web/tests/fixtures/plugins/fixture-live-client/client.js:14-16 实证）。
 * 本仓 Node 侧不安装它，故在此声明用到的导出；各组件 props 已按上游
 * 29eacede0b60be1d4943f53ab40854d55a207ffd 的源文件逐条核对，见
 * evidence/dsh-040-nav-contribution-audit.md。本包只把它们当不透明组件传递。
 */
declare module '@deepseek-ai/dsh-client-ui-primitives' {
  export const Button: unknown;
  export const Input: unknown;
  export const Checkbox: unknown;
  export const Modal: unknown;
  export const FailureNotice: unknown;
  export const StateDot: unknown;
  export const Pill: unknown;
  export const SegmentedTabs: unknown;
  export const Tag: unknown;
}