import { describe, expect, it } from 'vitest';
import { PANEL_SHELL_KEYS, createPanelStore, defaultScreenId, panelDictionaries, panelStatus, resolveScreenId } from '../src/index.js';
import { createFixturePanel } from './fixture.js';

describe('面板 store', () => {
  it('默认二级屏取菜单首个叶子', () => {
    const panel = createFixturePanel();
    expect(defaultScreenId(panel)).toBe('frmFixtureList');
    expect(createPanelStore(panel).current()).toBe('frmFixtureList');
  });

  it('无菜单叶子时回落首个屏幕规格，无屏幕则报错', () => {
    const panel = createFixturePanel();
    expect(defaultScreenId({ ...panel, menu: { menuId: 'm', name: 'n' } })).toBe('frmFixtureList');
    expect(() => defaultScreenId({ ...panel, menu: { menuId: 'm', name: 'n' }, screens: [] })).toThrow('未声明任何屏幕');
  });

  it('未知二级屏回落默认屏', () => {
    const panel = createFixturePanel();
    expect(resolveScreenId(panel, 'frmFixtureQuery')).toBe('frmFixtureQuery');
    expect(resolveScreenId(panel, '不存在')).toBe('frmFixtureList');
    expect(resolveScreenId(panel, undefined)).toBe('frmFixtureList');
  });

  it('切换二级屏清空错误与消息并通知订阅者', () => {
    const store = createPanelStore(createFixturePanel());
    let notified = 0;
    const unsubscribe = store.subscribe(() => {
      notified += 1;
    });
    store.fail('加载失败');
    store.notify('已保存', false);
    const before = store.version();
    store.select('frmFixtureQuery');
    expect(store.current()).toBe('frmFixtureQuery');
    expect(store.error()).toBeUndefined();
    expect(store.message()).toBeUndefined();
    expect(store.messageOk()).toBe(true);
    expect(store.version()).toBeGreaterThan(before);
    store.select('frmFixtureQuery');
    expect(store.version()).toBe(before + 1);
    unsubscribe();
    const after = store.version();
    store.bump();
    expect(notified).toBeGreaterThan(0);
    expect(store.version()).toBe(after + 1);
  });

  it('上下文读写：同值不通知，异值通知并整体替换', () => {
    const store = createPanelStore(createFixturePanel({ contextKeys: ['modelCode'] }));
    expect(store.context()).toEqual({});
    let notified = 0;
    const unsubscribe = store.subscribe(() => {
      notified += 1;
    });
    store.setContext({ modelCode: 'M-01' });
    expect(store.context()).toEqual({ modelCode: 'M-01' });
    expect(notified).toBe(1);
    store.setContext({ modelCode: 'M-01' });
    expect(notified).toBe(1);
    store.setContext({ modelCode: 'M-02' });
    expect(notified).toBe(2);
    store.setContext({});
    expect(store.context()).toEqual({});
    expect(notified).toBe(3);
    unsubscribe();
  });

  it('切屏保留上下文，与清错误/消息是两种语义', () => {
    const store = createPanelStore(createFixturePanel({ contextKeys: ['modelCode'] }));
    store.setContext({ modelCode: 'M-01' });
    store.fail('加载失败');
    store.select('frmFixtureMaster');
    expect(store.current()).toBe('frmFixtureMaster');
    expect(store.error()).toBeUndefined();
    expect(store.context()).toEqual({ modelCode: 'M-01' });
  });

  it('四态判定：加载中优先于错误，错误优先于空', () => {
    const store = createPanelStore(createFixturePanel());
    expect(panelStatus(store, 0)).toBe('empty');
    expect(panelStatus(store, 3)).toBe('ready');
    store.beginLoad();
    expect(store.busy()).toBe(true);
    expect(panelStatus(store, 0)).toBe('loading');
    store.fail('网关不可用');
    expect(store.busy()).toBe(false);
    expect(panelStatus(store, 0)).toBe('error');
    store.beginLoad();
    store.endLoad();
    expect(panelStatus(store, 0)).toBe('empty');
    store.notify('已导出', true);
    expect(store.message()).toBe('已导出');
    expect(store.messageOk()).toBe(true);
  });
});

describe('壳层词典', () => {
  it('中英双语覆盖全部壳层键与入口 label', () => {
    const dictionaries = panelDictionaries('本体建模', 'Ontology');
    for (const language of ['zh', 'en']) {
      const entries = dictionaries[language];
      expect(entries).toBeDefined();
      for (const key of PANEL_SHELL_KEYS) expect(entries?.[key]).toBeTruthy();
    }
    expect(dictionaries['zh']?.['panel.label']).toBe('本体建模');
    expect(dictionaries['en']?.['panel.label']).toBe('Ontology');
  });
});