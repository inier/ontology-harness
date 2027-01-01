import { describe, expect, it } from 'vitest';
import { bindHashRoute, formatPanelHash, parsePanelHash, writePanelHash, type HashHost } from '../src/index.js';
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
    expect(parsePanelHash('#/fixture', '/fixture')).toEqual({ matched: true, screenId: undefined });
    expect(parsePanelHash('#/fixture/frmFixtureQuery', '/fixture')).toEqual({ matched: true, screenId: 'frmFixtureQuery' });
    expect(parsePanelHash('/fixture/frmFixtureQuery', '/fixture')).toEqual({ matched: true, screenId: 'frmFixtureQuery' });
    expect(parsePanelHash('#/fixture/', '/fixture')).toEqual({ matched: true, screenId: undefined });
    expect(parsePanelHash('#/fixture/a/b', '/fixture')).toEqual({ matched: true, screenId: 'a' });
  });

  it('不命中前缀时不声称匹配', () => {
    expect(parsePanelHash('#/plugins', '/fixture')).toEqual({ matched: false, screenId: undefined });
    expect(parsePanelHash('', '/fixture')).toEqual({ matched: false, screenId: undefined });
    expect(parsePanelHash('#/fixtureX', '/fixture')).toEqual({ matched: false, screenId: undefined });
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