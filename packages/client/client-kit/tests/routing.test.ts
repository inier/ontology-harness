import { describe, expect, it } from 'vitest';
import {
  bindHashRoute,
  formatPanelHash,
  parsePanelHash,
  serializePanelContext,
  writePanelHash,
  type HashHost,
  type PanelContext,
} from '../src/index.js';
import { createFakeClientRuntime } from '../src/testing.js';
import { createFixturePanel } from './fixture.js';

function fakeHost(hash: string): HashHost & { listeners: (() => void)[]; written: string[] } {
  const listeners: (() => void)[] = [];
  const written: string[] = [];
  const host = {
    location: { hash },
    history: {
      replaceState(_data: unknown, _unused: string, url?: string | null) {
        written.push(String(url));
        host.location.hash = String(url);
      },
    },
    addEventListener(_type: 'hashchange', listener: () => void) {
      listeners.push(listener);
    },
    removeEventListener(_type: 'hashchange', listener: () => void) {
      const index = listeners.indexOf(listener);
      if (index >= 0) listeners.splice(index, 1);
    },
    listeners,
    written,
  };
  return host;
}

describe('hash 深链约定', () => {
  it('解析面板前缀与二级屏', () => {
    expect(parsePanelHash('#/fixture', '/fixture')).toEqual({ matched: true, screenId: undefined, context: {} });
    expect(parsePanelHash('#/fixture/frmFixtureQuery', '/fixture')).toEqual({ matched: true, screenId: 'frmFixtureQuery', context: {} });
    expect(parsePanelHash('/fixture/frmFixtureQuery', '/fixture')).toEqual({ matched: true, screenId: 'frmFixtureQuery', context: {} });
    expect(parsePanelHash('#/fixture/', '/fixture')).toEqual({ matched: true, screenId: undefined, context: {} });
    expect(parsePanelHash('#/fixture/a/b', '/fixture')).toEqual({ matched: true, screenId: 'a', context: {} });
  });

  it('不命中前缀时不声称匹配', () => {
    expect(parsePanelHash('#/plugins', '/fixture')).toEqual({ matched: false, screenId: undefined, context: {} });
    expect(parsePanelHash('', '/fixture')).toEqual({ matched: false, screenId: undefined, context: {} });
    expect(parsePanelHash('#/fixtureX', '/fixture')).toEqual({ matched: false, screenId: undefined, context: {} });
  });

  it('格式化与写入幂等', () => {
    expect(formatPanelHash('/fixture', 'frmFixtureList')).toBe('#/fixture/frmFixtureList');
    const host = fakeHost('#/fixture/frmFixtureList');
    writePanelHash('/fixture', 'frmFixtureList', host);
    expect(host.written).toEqual([]);
    writePanelHash('/fixture', 'frmFixtureQuery', host);
    expect(host.written).toEqual(['#/fixture/frmFixtureQuery']);
  });
});

describe('bindHashRoute', () => {
  it('激活时直达面板与二级屏，并监听后续 hashchange', () => {
    const runtime = createFakeClientRuntime();
    const panel = createFixturePanel();
    const host = fakeHost('#/fixture/frmFixtureQuery');
    const routed: (string | undefined)[] = [];
    const dispose = bindHashRoute(runtime.ctx, panel, (screenId) => routed.push(screenId), host);
    expect(runtime.selected).toEqual(['fixture']);
    expect(routed).toEqual(['frmFixtureQuery']);
    host.location.hash = '#/fixture/frmFixtureMaster';
    for (const listener of [...host.listeners]) listener();
    expect(routed).toEqual(['frmFixtureQuery', 'frmFixtureMaster']);
    expect(runtime.selected).toEqual(['fixture', 'fixture']);
    dispose();
    expect(host.listeners).toEqual([]);
  });

  it('未命中前缀时不抢壳层选中态', () => {
    const runtime = createFakeClientRuntime();
    const host = fakeHost('#/plugins');
    const routed: (string | undefined)[] = [];
    bindHashRoute(runtime.ctx, createFixturePanel(), (screenId) => routed.push(screenId), host);
    expect(runtime.selected).toEqual([]);
    expect(routed).toEqual([]);
  });

  it('命中前缀但无二级屏时传 undefined 由 store 回落首屏', () => {
    const runtime = createFakeClientRuntime();
    const host = fakeHost('#/fixture');
    const routed: (string | undefined)[] = [];
    bindHashRoute(runtime.ctx, createFixturePanel(), (screenId) => routed.push(screenId), host);
    expect(routed).toEqual([undefined]);
  });
});

describe('hash 携带的面板上下文', () => {
  it('只解析 contextKeys 白名单内的键，拒绝任意 query 注入', () => {
    expect(parsePanelHash('#/fixture/frmFixtureMaster?modelCode=M-01&role=owner', '/fixture', ['modelCode'])).toEqual({
      matched: true,
      screenId: 'frmFixtureMaster',
      context: { modelCode: 'M-01' },
    });
    expect(parsePanelHash('#/fixture/frmFixtureMaster?role=owner', '/fixture', ['modelCode'])).toEqual({
      matched: true,
      screenId: 'frmFixtureMaster',
      context: {},
    });
  });

  it('未声明白名单时忽略全部 query，旧 hash 语义不变', () => {
    expect(parsePanelHash('#/fixture/frmFixtureMaster?modelCode=M-01', '/fixture')).toEqual({
      matched: true,
      screenId: 'frmFixtureMaster',
      context: {},
    });
    expect(parsePanelHash('#/fixture/frmFixtureMaster', '/fixture', ['modelCode'])).toEqual({
      matched: true,
      screenId: 'frmFixtureMaster',
      context: {},
    });
  });

  it('空值键不进上下文，前缀屏也能带上下文', () => {
    expect(parsePanelHash('#/fixture?modelCode=&kbCode=K-1', '/fixture', ['modelCode', 'kbCode']).context).toEqual({ kbCode: 'K-1' });
    expect(parsePanelHash('#/fixture/frmFixtureMaster?modelCode=', '/fixture', ['modelCode']).context).toEqual({});
  });

  it('序列化按键排序、编码特殊字符，且与解析往返一致', () => {
    const context: PanelContext = { modelCode: '模型 甲&乙=1', kbCode: 'K-1' };
    const query = serializePanelContext(context);
    expect(query).toBe('kbCode=K-1&modelCode=%E6%A8%A1%E5%9E%8B%20%E7%94%B2%26%E4%B9%99%3D1');
    expect(serializePanelContext({ kbCode: 'K-1', modelCode: '模型 甲&乙=1' })).toBe(query);
    expect(serializePanelContext({ modelCode: '' })).toBe('');
    const hash = formatPanelHash('/fixture', 'frmFixtureMaster', context);
    expect(parsePanelHash(hash, '/fixture', ['modelCode', 'kbCode']).context).toEqual(context);
  });

  it('键存在但值缺失时按空串序列化，不产出 undefined 字面量', () => {
    // 运行时可能拿到「键在值不在」的上下文（外部 JS 调用方/解析结果），类型上不可表达故显式断言形态
    const context = { modelCode: undefined, kbCode: 'K-1' } as unknown as PanelContext;
    expect(serializePanelContext(context)).toBe('kbCode=K-1&modelCode=');
    expect(formatPanelHash('/fixture', 'frmFixtureMaster', context)).toBe('#/fixture/frmFixtureMaster?kbCode=K-1&modelCode=');
  });

  it('无上下文时不写 query，有上下文时写入并幂等', () => {
    expect(formatPanelHash('/fixture', 'frmFixtureMaster')).toBe('#/fixture/frmFixtureMaster');
    expect(formatPanelHash('/fixture', 'frmFixtureMaster', { modelCode: 'M-01' })).toBe('#/fixture/frmFixtureMaster?modelCode=M-01');
    const host = fakeHost('#/fixture/frmFixtureMaster?modelCode=M-01');
    writePanelHash('/fixture', 'frmFixtureMaster', host, { modelCode: 'M-01' });
    expect(host.written).toEqual([]);
    writePanelHash('/fixture', 'frmFixtureMaster', host, { modelCode: 'M-02' });
    expect(host.written).toEqual(['#/fixture/frmFixtureMaster?modelCode=M-02']);
  });

  it('深链直达与后续 hashchange 都把上下文交给回调', () => {
    const runtime = createFakeClientRuntime();
    const panel = createFixturePanel({ contextKeys: ['modelCode'] });
    const host = fakeHost('#/fixture/frmFixtureMaster?modelCode=M-01');
    const routed: { screenId: string | undefined; context: PanelContext }[] = [];
    const dispose = bindHashRoute(runtime.ctx, panel, (screenId, context) => { routed.push({ screenId, context }); }, host);
    expect(routed).toEqual([{ screenId: 'frmFixtureMaster', context: { modelCode: 'M-01' } }]);
    host.location.hash = '#/fixture/frmFixtureMaster?modelCode=M-02';
    for (const listener of [...host.listeners]) listener();
    expect(routed[1]).toEqual({ screenId: 'frmFixtureMaster', context: { modelCode: 'M-02' } });
    dispose();
  });
});
