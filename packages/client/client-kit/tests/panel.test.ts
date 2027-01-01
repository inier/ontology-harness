import { describe, expect, it } from 'vitest';
import {
  mountPanel,
  validatePanelSpec,
  type ActionInputRequirement,
  type ClientContextLike,
  type InjectHandle,
  type PanelActionDialog,
  type VNode,
} from '../src/index.js';
import { createFakeClientRuntime, createTestReact, fakeComponentKit } from '../src/testing.js';
import { createFakeAdapter, createFixturePanel, type FakeAdapter } from './fixture.js';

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

  it('必填入参必须有真实输入路径：field 认屏幕元素/规格弹窗/面板层弹窗', () => {
    const requirement = (binding: string, kind: ActionInputRequirement['kind']): ActionInputRequirement => ({ binding, kind, message: '必填' });
    const listInputs = (items: readonly ActionInputRequirement[]) =>
      createFixturePanel({ actionInputs: (screenId) => (screenId === 'frmFixtureList' ? items : []) });
    expect(() => validatePanelSpec(listInputs([requirement('name', 'field')]))).not.toThrow();
    expect(() => validatePanelSpec(listInputs([requirement('status', 'field')]))).not.toThrow();
    expect(() => validatePanelSpec(listInputs([requirement('readonlyOut', 'field')]))).toThrow('没有任何输入控件');
    expect(() => validatePanelSpec(listInputs([requirement('releaseVersionNo', 'field')]))).toThrow('没有任何输入控件');
    const dialog: PanelActionDialog = {
      screenId: 'frmFixtureList',
      actionId: 'actSave',
      title: '发布',
      fields: [{ binding: 'releaseVersionNo', label: '发布版本号', kind: 'text', required: true, sourceRef: 'FUNC-03' }],
      submitLabel: '确认发布',
      cancelLabel: '取消',
    };
    expect(() => validatePanelSpec(createFixturePanel({
      actionDialogs: [dialog],
      actionInputs: (screenId) => (screenId === 'frmFixtureList' ? [requirement('releaseVersionNo', 'field')] : []),
    }))).not.toThrow();
  });

  it('upload 入参必须有上传控件或可写输入元素', () => {
    const upload: ActionInputRequirement = { binding: 'yamlText', kind: 'upload', message: '导入内容不能为空' };
    const listInputs = (items: readonly ActionInputRequirement[]) =>
      createFixturePanel({ actionInputs: (screenId) => (screenId === 'frmFixtureList' ? items : []) });
    expect(() => validatePanelSpec(listInputs([upload]))).toThrow('没有上传控件');
    const dialog: PanelActionDialog = {
      screenId: 'frmFixtureList',
      actionId: 'actSave',
      title: '导入',
      fields: [{ binding: 'yamlText', label: '本体定义 YAML', kind: 'upload', required: true, accept: '.yaml,.yml', sourceRef: 'FUNC-05' }],
      submitLabel: '确认导入',
      cancelLabel: '取消',
    };
    expect(() => validatePanelSpec(createFixturePanel({
      actionDialogs: [dialog],
      actionInputs: (screenId) => (screenId === 'frmFixtureList' ? [upload] : []),
    }))).not.toThrow();
    expect(() => validatePanelSpec(listInputs([{ ...upload, binding: 'note' }]))).not.toThrow();
  });

  it('selection 入参必须有可选行表格或可写输入元素', () => {
    const selection: ActionInputRequirement = { binding: 'modelCode', kind: 'selection', message: '请先选择一行' };
    const queryInputs = createFixturePanel({ actionInputs: (screenId) => (screenId === 'frmFixtureQuery' ? [selection] : []) });
    expect(() => validatePanelSpec(queryInputs)).not.toThrow();
    const noGrid = { ...queryInputs.screens[2], grids: [] } as never;
    expect(() => validatePanelSpec({ ...queryInputs, screens: [queryInputs.screens[0] as never, queryInputs.screens[1] as never, noGrid] }))
      .toThrow('没有可选行表格');
    expect(() => validatePanelSpec(createFixturePanel({
      actionInputs: (screenId) => (screenId === 'frmFixtureQuery' ? [{ ...selection, binding: 'keyword' }] : []),
    }))).not.toThrow();
  });

  it('context 入参必须声明白名单键且适配器提供 activate', () => {
    const context: ActionInputRequirement = { binding: 'modelCode', kind: 'context', message: '请先选择要维护的本体模型' };
    const listInputs = (items: readonly ActionInputRequirement[]) =>
      createFixturePanel({ actionInputs: (screenId) => (screenId === 'frmFixtureList' ? items : []) });
    expect(() => validatePanelSpec(listInputs([context]))).toThrow('未在 contextKeys 白名单中声明');
    const panel = createFixturePanel({
      contextKeys: ['modelCode'],
      actionInputs: (screenId) => (screenId === 'frmFixtureList' ? [context] : []),
    });
    expect(() => validatePanelSpec(panel)).not.toThrow();
    const stripped = { ...panel.adapters[0] } as { activate?: unknown };
    delete stripped.activate;
    expect(() => validatePanelSpec({ ...panel, adapters: [stripped as never, panel.adapters[1] as never, panel.adapters[2] as never] }))
      .toThrow('未提供 activate');
  });

  it('面板层弹窗必须指向既有屏幕与行动点，且必填项与映射一致', () => {
    const field = { binding: 'releaseVersionNo', label: '发布版本号', kind: 'text', required: true, sourceRef: 'FUNC-03' } as const;
    const base: PanelActionDialog = { screenId: 'frmFixtureList', actionId: 'actSave', title: '发布', fields: [field], submitLabel: '确认发布', cancelLabel: '取消' };
    expect(() => validatePanelSpec(createFixturePanel({ actionDialogs: [{ ...base, screenId: 'frmGhost' }] }))).toThrow('指向不存在的屏幕');
    expect(() => validatePanelSpec(createFixturePanel({ actionDialogs: [{ ...base, actionId: 'actGhost' }] }))).toThrow('不存在的行动点');
    expect(() => validatePanelSpec(createFixturePanel({ actionDialogs: [{ ...base, fields: [] }] }))).toThrow('未声明任何输入项');
    expect(() => validatePanelSpec(createFixturePanel({ actionDialogs: [{ ...base, fields: [{ ...field, binding: '' }] }] }))).toThrow('空 binding');
    expect(() => validatePanelSpec(createFixturePanel({ actionDialogs: [base] }))).toThrow('未在必填入参映射中声明');
    const required: ActionInputRequirement = { binding: 'releaseVersionNo', kind: 'field', message: '发布版本号不能为空' };
    expect(() => validatePanelSpec(createFixturePanel({
      actionDialogs: [base],
      actionInputs: (screenId) => (screenId === 'frmFixtureList' ? [required] : []),
    }))).not.toThrow();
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

describe('装载期回收与替身边界', () => {
  it('ctx.inject 同步抛错时也撤收 Remote', async () => {
    const runtime = createFakeClientRuntime({ 'ontology/listModels': true });
    const failing: ClientContextLike = {
      ...runtime.ctx,
      inject() {
        throw new Error('依赖未就绪');
      },
    };
    await expect(mountPanel(failing, createFixturePanel(), deps)).rejects.toThrow('依赖未就绪');
    expect(runtime.unmountCount).toBe(1);
    expect(runtime.registrations).toEqual([]);
  });

  it('门禁未授予时不绑定 hash 路由，授予后才绑定并在撤收时解绑', async () => {
    const runtime = createFakeClientRuntime({ 'ontology/listModels': false });
    const listeners: (() => void)[] = [];
    const hashHost = {
      location: { hash: '#/fixture/frmFixtureQuery' },
      history: { replaceState: () => {} },
      addEventListener: (_type: 'hashchange', listener: () => void) => { listeners.push(listener); },
      removeEventListener: (_type: 'hashchange', listener: () => void) => {
        const index = listeners.indexOf(listener);
        if (index >= 0) listeners.splice(index, 1);
      },
    };
    const dispose = await mountPanel(runtime.ctx, createFixturePanel(), { ...deps, hashHost });
    expect(listeners).toHaveLength(0);
    expect(runtime.selected).toEqual([]);
    runtime.setAccess('ontology/listModels', true);
    expect(listeners).toHaveLength(1);
    expect(runtime.selected).toEqual(['fixture']);
    runtime.setAccess('ontology/listModels', false);
    expect(listeners).toHaveLength(0);
    await dispose();
    expect(runtime.unmountCount).toBe(1);
  });

  it('深链 query 上下文经 store 恢复到适配器，白名单外的键被丢弃', async () => {
    const runtime = createFakeClientRuntime({ 'ontology/listModels': true });
    const panel = createFixturePanel({ contextKeys: ['modelCode'] });
    const hashHost = {
      location: { hash: '#/fixture/frmFixtureMaster?modelCode=M-01&role=owner' },
      history: { replaceState: () => {} },
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    const { react, mount } = createTestReact();
    const dispose = await mountPanel(runtime.ctx, panel, { ...deps, react, hashHost });
    const main = runtime.registrations.find((entry) => entry.name === 'main');
    const renderer = mount(main?.component as () => VNode);
    await renderer.settle();
    const master = panel.adapters[1] as FakeAdapter;
    expect(master.activated).toEqual([{ modelCode: 'M-01' }]);
    expect(master.calls).toContain('refresh');
    renderer.unmount();
    await dispose();
    expect(runtime.unmountCount).toBe(1);
  });

  it('替身按语言合并词典：en 模式不回落中文', async () => {
    const runtime = createFakeClientRuntime({ 'ontology/listModels': true }, { language: 'en' });
    const dispose = await mountPanel(runtime.ctx, createFixturePanel(), deps);
    expect(runtime.dictionaries['fixture.ui']?.['panel.loading']).toBe('Loading…');
    expect(runtime.dictionaries['fixture.ui']?.['panel.guidanceHint']).toBe('Select a row in the previous section first, then return here.');
    expect(runtime.dictionaries['fixture.ui']?.['panel.label']).toBe('Ontology');
    const nav = runtime.registrations.find((entry) => entry.name === 'sidebar.panellist');
    expect((nav?.options['label'] as () => string)()).toBe('Ontology');
    await dispose();
  });

  it('替身缺该语言词典时不静默回落，暴露漏译', async () => {
    const runtime = createFakeClientRuntime({ 'ontology/listModels': true }, { language: 'fr' });
    const dispose = await mountPanel(runtime.ctx, createFixturePanel(), deps);
    expect(runtime.dictionaries['fixture.ui']?.['panel.loading']).toBeUndefined();
    await dispose();
  });
});
