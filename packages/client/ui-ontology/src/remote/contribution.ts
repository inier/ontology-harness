/**
 * Host 侧 Typert 生成物（`@ontology-harness/ontology-modeling/remote` →
 * `lib/typert.remote-client.js`，由官方生成器在自测步产出）的装载缝。
 *
 * 只在浏览器 apply 路径被动态 import：Node 台账口径静态加载 client.ts 不触碰本模块，
 * 生成物缺失也不影响 Node 侧清单/控制器测试。打包链对该 specifier 做精确内联映射。
 * 独立成模块也让插件入口单测可以用 vi.mock 替换本缝，不手写生成物。
 */
export async function loadOntologyRemoteContribution(
  load: () => Promise<{ default: unknown }> = () =>
    import('@ontology-harness/ontology-modeling/remote'),
): Promise<unknown> {
  // 生成物以 default 出口给出 TypertRemoteContribution（{package, descriptors}），
  // $mount 收该对象本身而非模块命名空间（0.4 forge：import remote from '.../remote'）。
  const { default: contribution } = await load();
  return contribution;
}