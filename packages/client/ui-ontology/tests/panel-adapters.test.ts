import { describe, expect, it } from 'vitest';
import { REP01_RESULT_COLUMNS, type OntologyElementCommand } from '@ontology-harness/contracts';
import { panelDictionaries, validatePanelSpec, type PanelSpec, type ScreenAdapter } from '@ontology-harness/client-kit';
import { createOntologyUiController } from '../src/controllers/index.js';
import { createOntologyScreenAdapters } from '../src/panel/adapters.js';
import { ONTOLOGY_MENU } from '../src/menus.js';
import { ONTOLOGY_MODEL_LIST_SCREEN } from '../src/screens/ontology-model-list.js';
import { ONTOLOGY_ELEMENT_EDIT_SCREEN } from '../src/screens/ontology-element-edit.js';
import { ONTOLOGY_RELEASE_LIST_SCREEN } from '../src/screens/ontology-release-list.js';
import { ONTOLOGY_QUERY_SCREEN } from '../src/screens/ontology-query.js';
import { actionIdOfElement, isLocalElement } from '../src/screens/action-bindings.js';
import { createFakeGateway, FULL_PERMISSIONS, type FakeGateway } from './fake-gateway.js';

const ELEMENT: OntologyElementCommand = {
  elementType: '对象类型',
  elementKey: 'Supplier',
  elementName: '供应商',
  definitionContent: '供应商对象类型',
  enabledStatus: '启用',
};

async function setup(permissions: readonly string[] = FULL_PERMISSIONS) {
  const fake = createFakeGateway({ permissions });
  const ui = await createOntologyUiController(fake.gateway);
  const adapters = createOntologyScreenAdapters(fake.gateway, ui);
  const byId = new Map(adapters.map((adapter) => [adapter.screenId, adapter]));
  const of = (screenId: string): ScreenAdapter => {
    const adapter = byId.get(screenId);
    if (!adapter) throw new Error(`缺少适配器 ${screenId}`);
    return adapter;
  };
  return { fake, ui, adapters, of };
}

function seedDraft(fake: FakeGateway) {
  return fake.gateway.createModel({
    modelName: '供应商本体',
    businessDomain: '供应链',
    businessOwner: '张三',
    elementDefinitions: [ELEMENT],
  });
}

function seedPublished(fake: FakeGateway) {
  const model = seedDraft(fake);
  fake.gateway.validateModel({ modelCode: model.modelCode });
  return fake.gateway.publishModel({ modelCode: model.modelCode, releaseVersionNo: 'V1.0.0', releaseNote: '首次发布' });
}

function seedAssets(fake: FakeGateway): void {
  seedPublished(fake);
  const failed = fake.gateway.createModel({ modelName: '物料本体', businessDomain: '供应链' });
  fake.gateway.validateModel({ modelCode: failed.modelCode });
  fake.gateway.createModel({ modelName: '客户本体', businessDomain: '销售域' });
}

describe('S01 模型列表适配器', () => {
  it('rows 键名逐字等于表格列 field，分页与权限取自状态', async () => {
    const { fake, of } = await setup();
    seedDraft(fake);
    const adapter = of('frmOntologyModelList');
    await adapter.refresh();
    const view = adapter.view();
    const fields = ONTOLOGY_MODEL_LIST_SCREEN.grids[0]!.columns.map((column) => column.field);
    expect(Object.keys(view.rows[0]!)).toEqual(fields);
    expect(view.rows[0]!['modelCode']).toBe('MDL-1');
    expect(view.rows[0]!['currentVersionNo']).toBe('');
    expect(view.total).toBe(1);
    expect(view.pageSize).toBe(20);
    expect(view.permissions).toEqual([...FULL_PERMISSIONS]);
  });

  it('select 与行键同一口径：modelCode 直接透传控制器', async () => {
    const { fake, ui, of } = await setup();
    seedDraft(fake);
    const adapter = of('frmOntologyModelList');
    await adapter.refresh();
    adapter.select('MDL-1');
    expect(ui.modelList.state().selectedModelCode).toBe('MDL-1');
    expect(adapter.view().selectedKey).toBe('MDL-1');
  });

  it('dialog 的 title/elementIds/submitActionId/cancelElementId 逐字取自屏幕规格', async () => {
    const { of } = await setup();
    const adapter = of('frmOntologyModelList');
    await adapter.invoke('actOntoModelAdd');
    const dialog = adapter.view().dialog;
    const spec = ONTOLOGY_MODEL_LIST_SCREEN.dialogs[0]!;
    expect(dialog?.title).toBe(spec.title);
    expect(dialog?.elementIds).toEqual(spec.elementIds);
    expect(dialog?.submitActionId).toBe(spec.submitActionId);
    expect(dialog?.cancelElementId).toBe(spec.cancelElementId);
  });

  it('缺省 form 合并对话框值：渲染层不带 form 也能保存', async () => {
    const { of } = await setup();
    const adapter = of('frmOntologyModelList');
    await adapter.invoke('actOntoModelAdd');
    adapter.setDialogValue('modelName', '物料本体');
    adapter.setDialogValue('businessDomain', '供应链');
    const result = await adapter.invoke('actOntoModelSave');
    expect(result.ok).toBe(true);
    expect(result.message).toBe('本体模型已保存：物料本体');
  });

  it('缺省 form 只含屏幕元素绑定：S01 发布需显式 form 提供版本号（规格无版本号输入元素，README 披露）', async () => {
    const { fake, of } = await setup();
    const published = seedPublished(fake);
    const adapter = of('frmOntologyModelList');
    await adapter.refresh();
    adapter.select(published.model.modelCode);
    // setField 写本地表单，但 S01 规格没有 releaseVersionNo 输入元素，缺省合并不携带
    adapter.setField('releaseVersionNo', 'V2.0.0');
    const missing = await adapter.invoke('actOntoModelPublish');
    expect(missing.ok).toBe(false);
    expect(missing.message).toBe('发布版本号不能为空');
    const explicit = await adapter.invoke('actOntoModelPublish', { releaseVersionNo: 'V2.0.0' });
    expect(explicit.ok).toBe(true);
    expect(explicit.message).toBe('已发布版本 V2.0.0，登记语义条目 1 条');
    expect(fake.releases.map((release) => release.releaseVersionNo)).toEqual(['V1.0.0', 'V2.0.0']);
  });
});

describe('S02 元素定义适配器（主从表）', () => {
  it('rows 键名逐字等于从表七列，主表 io:O 字段由 master 提供', async () => {
    const { fake, ui, of } = await setup();
    const model = seedDraft(fake);
    await ui.elementEdit.load(model.modelCode);
    const view = of('frmOntologyElementEdit').view();
    const fields = ONTOLOGY_ELEMENT_EDIT_SCREEN.grids[0]!.columns.map((column) => column.field);
    expect(Object.keys(view.rows[0]!)).toEqual(fields);
    expect(view.form['modelName']).toBe('供应商本体');
    expect(view.form['businessDomain']).toBe('供应链');
    expect(view.form['businessOwner']).toBe('张三');
    expect(view.total).toBe(1);
  });

  it('setCell/addRow/deleteRow 转发本地草稿编辑并置脏标记', async () => {
    const { fake, ui, of } = await setup();
    const model = seedDraft(fake);
    await ui.elementEdit.load(model.modelCode);
    const adapter = of('frmOntologyElementEdit');
    adapter.setCell!(0, 'elementKey', 'Material');
    expect(ui.elementEdit.state().rows[0]?.elementKey).toBe('Material');
    expect(ui.elementEdit.state().dirty).toBe(true);
    adapter.addRow!();
    expect(ui.elementEdit.state().rows).toHaveLength(2);
    adapter.deleteRow!(1);
    expect(ui.elementEdit.state().rows).toHaveLength(1);
    expect(fake.calls).not.toContain('saveElements');
  });

  it('未知从表列与无对话框写入被拒绝', async () => {
    const { of } = await setup();
    const adapter = of('frmOntologyElementEdit');
    expect(() => adapter.setCell!(0, 'unknownColumn', 'x')).toThrowError('从表列不在可编辑范围内');
    expect(() => adapter.setDialogValue('modelName', 'x')).toThrowError('本界面没有对话框');
  });

  it('refresh 从 Host 重取当前模型（丢弃未保存草稿）；未选模型时不报错', async () => {
    const { fake, ui, of } = await setup();
    const adapter = of('frmOntologyElementEdit');
    await adapter.refresh();
    expect(adapter.view().rows).toHaveLength(0);
    const model = seedDraft(fake);
    await ui.elementEdit.load(model.modelCode);
    adapter.addRow!();
    expect(ui.elementEdit.state().dirty).toBe(true);
    await adapter.refresh();
    expect(ui.elementEdit.state().rows).toHaveLength(1);
    expect(ui.elementEdit.state().dirty).toBe(false);
  });
});

describe('S03 发布版本适配器', () => {
  it('rows 键名逐字等于表格列 field；行键 releaseVersionNo 与 releaseCode 显式双向映射', async () => {
    const { fake, ui, of } = await setup();
    seedPublished(fake);
    const adapter = of('frmOntologyReleaseList');
    await adapter.refresh();
    const view = adapter.view();
    const fields = ONTOLOGY_RELEASE_LIST_SCREEN.grids[0]!.columns.map((column) => column.field);
    expect(Object.keys(view.rows[0]!)).toEqual(fields);
    adapter.select('V1.0.0');
    expect(ui.releaseList.state().selectedReleaseCode).toBe('REL-1');
    expect(adapter.view().selectedKey).toBe('V1.0.0');
  });

  it('dialog 元素与提交行动点逐字取自规格，pslModel 候选来自 dialog.candidates', async () => {
    const { fake, of } = await setup();
    seedDraft(fake);
    const adapter = of('frmOntologyReleaseList');
    await adapter.invoke('actReleaseNew');
    const view = adapter.view();
    const spec = ONTOLOGY_RELEASE_LIST_SCREEN.dialogs[0]!;
    expect(view.dialog?.title).toBe(spec.title);
    expect(view.dialog?.elementIds).toEqual(['pslModel', 'txtVersionNo', 'txtaReleaseNote']);
    expect(view.dialog?.submitActionId).toBe('actReleaseConfirm');
    expect(view.dialog?.cancelElementId).toBe('btnCancel');
    expect(view.options?.['pslModel']).toEqual(['MDL-1']);
  });

  it('弹出选择走 setField：对话框打开时转投对话框值，关闭时写本地表单', async () => {
    const { fake, ui, of } = await setup();
    seedPublished(fake);
    const adapter = of('frmOntologyReleaseList');
    await adapter.invoke('actReleaseNew');
    adapter.setField('modelCode', 'MDL-1');
    expect(ui.releaseList.state().dialog?.values['modelCode']).toBe('MDL-1');
    adapter.setDialogValue('releaseVersionNo', 'V2.0.0');
    const result = await adapter.invoke('actReleaseConfirm');
    expect(result.ok).toBe(true);
    expect(result.message).toBe('已发布版本 V2.0.0（供应商本体），登记语义条目 1 条');
    adapter.setField('releaseVersionNo', 'V3.0.0');
    expect(ui.releaseList.state().form['releaseVersionNo']).toBe('V3.0.0');
  });

  it('行操作下线经选中映射直达控制器', async () => {
    const { fake, of } = await setup();
    seedPublished(fake);
    const adapter = of('frmOntologyReleaseList');
    await adapter.refresh();
    adapter.select('V1.0.0');
    const result = await adapter.invoke('actReleaseOffline');
    expect(result.ok).toBe(true);
    expect(result.message).toBe('版本已下线：REL-1，当前状态 已停用，失效语义条目 1 条');
  });
});

describe('S04 资产查询适配器', () => {
  it('rows 键名逐字等于 REP-01 结果列，汇总按规格口径给出 label/value', async () => {
    const { fake, of } = await setup();
    seedAssets(fake);
    const adapter = of('frmOntologyQuery');
    await adapter.invoke('actOntoQuery');
    const view = adapter.view();
    expect(Object.keys(view.rows[0]!)).toEqual([...REP01_RESULT_COLUMNS]);
    expect(view.summary).toEqual([
      { label: '模型总数', value: '3' },
      { label: '已发布模型数', value: '1' },
      { label: '最近校验不通过模型数', value: '1' },
    ]);
    expect(view.options?.['cboExportFormat']).toEqual(['XLSX', 'CSV']);
  });

  it('setField 写条件：枚举空串清空，文本空串视为未填，format 空串保持现值', async () => {
    const { ui, of } = await setup();
    const adapter = of('frmOntologyQuery');
    adapter.setField('currentStatus', '已发布');
    expect(ui.query.state().conditions.currentStatus).toEqual(['已发布']);
    adapter.setField('currentStatus', '');
    expect(ui.query.state().conditions.currentStatus).toBeUndefined();
    adapter.setField('modelKeyword', '供应商');
    expect(ui.query.state().conditions.modelKeyword).toBe('供应商');
    adapter.setField('modelKeyword', '');
    expect(ui.query.state().conditions.modelKeyword).toBeUndefined();
    adapter.setField('format', 'CSV');
    expect(ui.query.state().exportFormat).toBe('CSV');
    adapter.setField('format', '');
    expect(ui.query.state().exportFormat).toBe('CSV');
    expect(adapter.view().form['format']).toBe('CSV');
  });

  it('导出缺省 form 取界面格式，显式 form 优先', async () => {
    const { fake, of } = await setup();
    seedAssets(fake);
    const adapter = of('frmOntologyQuery');
    adapter.setField('format', 'CSV');
    const csv = await adapter.invoke('actOntoQueryExport');
    expect(csv.message).toBe('已导出 3 行（CSV）：ontology-asset-list.csv');
    const xlsx = await adapter.invoke('actOntoQueryExport', { format: 'XLSX' });
    expect(xlsx.message).toBe('已导出 3 行（XLSX）：ontology-asset-list.xlsx');
  });

  it('setPage 区分翻页与改每页条数，refresh 重查当前页', async () => {
    const { fake, ui, of } = await setup();
    seedAssets(fake);
    const adapter = of('frmOntologyQuery');
    await adapter.invoke('actOntoQuery');
    await adapter.setPage(1, 2);
    expect(ui.query.state().pageSize).toBe(2);
    expect(ui.query.state().totalPages).toBe(2);
    await adapter.setPage(2, 2);
    expect(ui.query.state().page).toBe(2);
    await adapter.refresh();
    expect(ui.query.state().page).toBe(2);
    expect(ui.query.state().rows).toHaveLength(1);
  });

  it('无对话框写入被拒绝，closeDialog 为本地无操作', async () => {
    const { of } = await setup();
    const adapter = of('frmOntologyQuery');
    expect(() => adapter.setDialogValue('format', 'CSV')).toThrowError('本界面没有对话框');
    expect(() => adapter.closeDialog()).not.toThrow();
  });
});

describe('面板规格自检（validatePanelSpec）', () => {
  it('四屏适配器满足触达性与表格内编辑不变量', async () => {
    const { fake, adapters } = await setup();
    seedDraft(fake);
    const spec: PanelSpec = {
      panelId: 'ontology',
      order: 30,
      namespace: 'ontology',
      localeNamespace: 'ontology.ui',
      dictionaries: panelDictionaries('本体建模', 'Ontology'),
      labelKey: 'panel.label',
      accessEndpoint: 'ontology/listModels',
      hashPrefix: '/ontology',
      menu: ONTOLOGY_MENU,
      screens: [
        ONTOLOGY_MODEL_LIST_SCREEN,
        ONTOLOGY_ELEMENT_EDIT_SCREEN,
        ONTOLOGY_RELEASE_LIST_SCREEN,
        ONTOLOGY_QUERY_SCREEN,
      ],
      adapters,
      actionIdOfElement,
      isLocalElement,
      icon: null,
    };
    expect(() => validatePanelSpec(spec)).not.toThrow();
  });
});