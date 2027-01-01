import { describe, expect, it } from 'vitest';
import { mountPanel, validatePanelSpec, type ClientContextLike, type InjectHandle } from '../src/index.js';
import { createFakeClientRuntime, createTestReact, fakeComponentKit } from '../src/testing.js';
import { createFakeAdapter, createFixturePanel } from './fixture.js';

const deps = { react: createTestReact().react, kit: fakeComponentKit, contribution: { namespace: 'ontology' } };

describe('validatePanelSpec', () => {
  it('合法规格通过', () => {
    expect(() => validatePanelSpec(createFixturePanel())).not.toThrow();
  });

  it('hashPrefix 必须以 / 开头', () => {
    expect(() => validatePanelSpec(createFixturePanel({ hashPrefix: 'fixture' }))).toThrow('hashPrefix');
  });

  it('屏幕与适配器必须一一对应', () => {
    const panel = createFixturePanel();
    expect(() => validatePanelSpec({ ...panel, adapters: panel.adapters.slice(1) })).toThrow('缺少适配器');
    expect(() => validatePanelSpec({ ...panel, adapters: [...panel.adapters, createFakeAdapter('frmGhost')] })).toThrow('无对应屏幕规格');
  });

  it('菜单叶子必须指向存在的屏幕', () => {
    const panel = createFixturePanel();
    expect(() => validatePanelSpec({
      ...panel,
      menu: { ...panel.menu, children: [{ menuId: 'm', name: 'n', screenRef: 'frmGhost' }] },
    })).toThrow('指向不存在的屏幕');
  });

  it('按钮必须绑定行动点或声明为本地操作', () => {
    const panel = createFixturePanel();
    expect(() => validatePanelSpec({ ...panel, isLocalElement: () => false })).toThrow('既未绑定行动点也不是本地操作');
  });

  it('每个行动点必须有界面触达路径', () => {
    const panel = createFixturePanel();
    expect(() => validatePanelSpec({ ...panel, actionIdOfElement: () => undefined })).toThrow('无任何界面触达路径');
  });

  it('表格内编辑/增加行/删除行必须有对应适配器能力', () => {
    const panel = createFixturePanel();
    const master = panel.adapters[1];
    expect(master).toBeDefined();
    if (master === undefined) return;
    const stripped = { ...master };
    delete stripped.setCell;
    expect(() => validatePanelSpec({ ...panel, adapters: [panel.adapters[0] as never, stripped, panel.adapters[2] as never] })).toThrow('未提供 setCell');
    const noDelete = { ...master };
    delete noDelete.deleteRow;
    expect(() => validatePanelSpec({ ...panel, adapters: [panel.adapters[0] as never, noDelete, panel.adapters[2] as never] })).toThrow('未提供 deleteRow');
    const withAddRow = {
      ...panel.screens[1],
      grids: [{ ...(panel.screens[1]?.grids[0] as never), addRowActionId: 'actRowAdd' }],
      actions: [...(panel.screens[1]?.actions ?? []), { actionId: 'actRowAdd', name: '增加行', actionType: 'BUTTON', behaviorRef: 'B-06', permissionRef: [] }],
    };
    const noAdd = { ...master };
    delete noAdd.addRow;
    expect(() => validatePanelSpec({
      ...panel,
      screens: [panel.screens[0] as never, withAddRow as never, panel.screens[2] as never],
      adapters: [panel.adapters[0] as never, noAdd, panel.adapters[2] as never],
    })).toThrow('未提供 addRow');
  });
});

describe('mountPanel', () => {
  it('先挂 Remote，再注册 main 页面与 sidebar.panellist 导航行', async () => {
    const runtime = createFakeClientRuntime({ 'ontology/listModels': true });
    const dispose = await mountPanel(runtime.ctx, createFixturePanel(), deps);
    expect(runtime.mountedContributions).toEqual([deps.contribution]);
    const main = runtime.registrations.find((entry) => entry.name === 'main');
    const nav = runtime.registrations.find((entry) => entry.name === 'sidebar.panellist');
    expect(main?.options['key']).toBe('fixture');
    expect(nav?.options).toMatchObject({ id: 'fixture', order: 30, locale: 'fixture.ui' });
    expect((nav?.options['label'] as () => string)()).toBe('本体建模');
    expect(nav?.component).toBe('FixtureIcon');
    expect(typeof main?.component).toBe('function');
    expect(runtime.dictionaries['fixture.ui']?.['panel.loading']).toBe('加载中…');
    await dispose();
    expect(runtime.registrations).toEqual([]);
    expect(runtime.unmountCount).toBe(1);
  });

  it('呈现门禁未授予时不注册任何卡位，授予后补注册', async () => {
    const runtime = createFakeClientRuntime({ 'ontology/listModels': false });
    const dispose = await mountPanel(runtime.ctx, createFixturePanel(), deps);
    expect(runtime.registrations).toEqual([]);
    runtime.setAccess('ontology/listModels', true);
    expect(runtime.registrations.map((entry) => entry.name)).toEqual(['main', 'sidebar.panellist']);
    runtime.setAccess('ontology/listModels', false);
    expect(runtime.registrations).toEqual([]);
    expect(runtime.unmountCount).toBe(0);
    await dispose();
    expect(runtime.unmountCount).toBe(1);
  });

  it('命中 hash 时选中面板，撤收后不再响应 hashchange', async () => {
    const runtime = createFakeClientRuntime({ 'ontology/listModels': true });
    const listeners: (() => void)[] = [];
    const hashHost = {
      location: { hash: '#/fixture/frmFixtureQuery' },
      history: { replaceState: () => {} },
      addEventListener: (_type: 'hashchange', listener: () => void) => {
        listeners.push(listener);
      },
      removeEventListener: (_type: 'hashchange', listener: () => void) => {
        const index = listeners.indexOf(listener);
        if (index >= 0) listeners.splice(index, 1);
      },
    };
    const dispose = await mountPanel(runtime.ctx, createFixturePanel(), { ...deps, hashHost });
    expect(runtime.selected).toEqual(['fixture']);
    expect(listeners).toHaveLength(1);
    await dispose();
    expect(listeners).toHaveLength(0);
  });

  it('UI 注册失败时撤收 Remote 并抛出', async () => {
    const runtime = createFakeClientRuntime({ 'ontology/listModels': true });
    let disposed = 0;
    const failing: ClientContextLike = {
      ...runtime.ctx,
      inject(_deps, _callback) {
        const handle = Promise.reject(new Error('依赖未就绪')) as InjectHandle;
        handle.dispose = async () => {
          disposed += 1;
        };
        handle.catch(() => {});
        return handle;
      },
    };
    await expect(mountPanel(failing, createFixturePanel(), deps)).rejects.toThrow('依赖未就绪');
    expect(disposed).toBe(1);
    expect(runtime.unmountCount).toBe(1);
  });

  it('规格不合法时不挂 Remote', async () => {
    const runtime = createFakeClientRuntime({ 'ontology/listModels': true });
    await expect(mountPanel(runtime.ctx, createFixturePanel({ hashPrefix: 'bad' }), deps)).rejects.toThrow('规格不合法');
    expect(runtime.mountedContributions).toEqual([]);
  });
});