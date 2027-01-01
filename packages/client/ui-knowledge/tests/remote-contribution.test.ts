import { describe, expect, it, vi } from 'vitest';
import { loadKnowledgeRemoteContribution } from '../src/remote/contribution.js';

/**
 * 生成物装载缝：$mount 收的是 default 出口的 TypertRemoteContribution 对象本身，
 * 不是 `await import()` 的模块命名空间（0.4 forge：import remote from '.../remote'）。
 * 生成物由自测步产出，此处以注入的装载器替身驱动，不手写生成物。
 */
describe('loadKnowledgeRemoteContribution', () => {
  it('只取 default 出口，不把模块命名空间交给 $mount', async () => {
    const contribution = { package: '@ontology-harness/knowledge-base', descriptors: [] };
    const load = vi.fn(async () => ({ default: contribution, extraNamedExport: 'noise' }));

    const loaded = await loadKnowledgeRemoteContribution(load);

    expect(load).toHaveBeenCalledTimes(1);
    expect(loaded).toBe(contribution);
    expect(loaded).not.toHaveProperty('default');
  });

  it('生成物缺失或装载失败时原样上抛，不静默降级为空贡献', async () => {
    const failure = new Error('Cannot find module lib/typert.remote-client.js');
    await expect(
      loadKnowledgeRemoteContribution(async () => {
        throw failure;
      }),
    ).rejects.toBe(failure);
  });
});