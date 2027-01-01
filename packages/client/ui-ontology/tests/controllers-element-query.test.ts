import { describe, expect, it } from 'vitest';
import {
  DomainError,
  ERROR_CODES,
  REP01_RESULT_COLUMNS,
  type OntologyElementCommand,
} from '@ontology-harness/contracts';
import { createOntologyUiController } from '../src/controllers/index.js';
import { createFakeGateway, FULL_PERMISSIONS, YAML_WITH_ONE_ELEMENT, type FakeGateway } from './fake-gateway.js';

const ELEMENT: OntologyElementCommand = {
  elementType: '对象类型',
  elementKey: 'Supplier',
  elementName: '供应商',
  definitionContent: '供应商对象类型',
  enabledStatus: '启用',
};

async function setup(permissions: readonly string[] = FULL_PERMISSIONS) {
  const fake = createFakeGateway({ permissions });
  // 网关端口异步化：工厂返回 Promise，业务断言口径不变
  const ui = await createOntologyUiController(fake.gateway);
  return { fake, ui };
}

function seedDraft(fake: FakeGateway, modelName = '供应商本体', businessDomain = '供应链') {
  return fake.gateway.createModel({
    modelName,
    businessDomain,
    businessOwner: '张三',
    elementDefinitions: [ELEMENT],
  });
}

/** 三个模型：已发布 + 校验不通过 + 未校验，用于核对 REP-01 汇总与筛选 */
function seedAssets(fake: FakeGateway): void {
  const published = seedDraft(fake);
  fake.gateway.validateModel({ modelCode: published.modelCode });
  fake.gateway.publishModel({ modelCode: published.modelCode, releaseVersionNo: 'V1.0.0' });
  const failed = fake.gateway.createModel({ modelName: '物料本体', businessDomain: '供应链' });
  fake.gateway.validateModel({ modelCode: failed.modelCode });
  fake.gateway.createModel({ modelName: '客户本体', businessDomain: '销售域' });
}

describe('S02 本体元素定义控制器（6 个行动点 + 表格内本地编辑）', () => {
  it('load 带出主表与从表七列，空引用列回落为空串', async () => {
    const { fake, ui } = await setup();
    const model = seedDraft(fake);
    await ui.elementEdit.load(model.modelCode);
    const state = ui.elementEdit.state();
    expect(state.modelCode).toBe('MDL-1');
    expect(state.master?.modelName).toBe('供应商本体');
    expect(state.dirty).toBe(false);
    expect(state.rows).toEqual([
      {
        elementType: '对象类型',
        elementKey: 'Supplier',
        elementName: '供应商',
        parentDefKey: '',
        relatedDefKey: '',
        definitionContent: '供应商对象类型',
        enabledStatus: '启用',
      },
    ]);
  });

  it('增加行/改行/删除行只改待保存草稿并置脏标记', async () => {
    const { fake, ui } = await setup();
    await ui.elementEdit.load(seedDraft(fake).modelCode);
    ui.elementEdit.addRow();
    expect(ui.elementEdit.state().rows).toHaveLength(2);
    expect(ui.elementEdit.state().dirty).toBe(true);
    ui.elementEdit.updateRow(1, { elementKey: 'Material', elementName: '物料', definitionContent: '物料对象类型' });
    expect(ui.elementEdit.state().rows[1]?.elementKey).toBe('Material');
    ui.elementEdit.deleteRow(0);
    expect(ui.elementEdit.state().rows).toHaveLength(1);
    expect(ui.elementEdit.state().rows[0]?.elementKey).toBe('Material');
    expect(fake.calls).not.toContain('saveElements');
  });

  it('行号越界给出中文提示', async () => {
    const { ui } = await setup();
    expect(() => ui.elementEdit.deleteRow(0)).toThrowError('从表行号超出范围');
    expect(() => ui.elementEdit.updateRow(3, { elementKey: 'X' })).toThrowError('从表行号超出范围');
  });

  it('未选择模型时六个行动点一律提示先选模型', async () => {
    const { ui } = await setup();
    for (const actionId of [
      'actElementSave',
      'actElementValidate',
      'actElementPublish',
      'actElementArchive',
      'actElementImport',
      'actElementExport',
    ]) {
      const result = await ui.elementEdit.invoke(actionId);
      expect(result.ok, actionId).toBe(false);
      expect(result.message, actionId).toBe('请先选择要维护的本体模型');
    }
  });

  it('actElementSave 以 replace 模式整表提交，空表被拦截', async () => {
    const { fake, ui } = await setup();
    const model = seedDraft(fake);
    await ui.elementEdit.load(model.modelCode);
    ui.elementEdit.deleteRow(0);
    expect((await ui.elementEdit.invoke('actElementSave')).message).toBe('本体模型至少需要一个本体元素定义');

    ui.elementEdit.addRow();
    ui.elementEdit.updateRow(0, { elementKey: 'Material', elementName: '物料', definitionContent: '物料对象类型' });
    const result = await ui.elementEdit.invoke('actElementSave');
    expect(result.ok).toBe(true);
    expect(result.message).toBe('本体元素定义已保存，共 1 个元素');
    expect(ui.elementEdit.state().dirty).toBe(false);
    expect(fake.calls).toContain('saveElements');
    expect(fake.models[0]?.elementDefinitions[0]?.elementKey).toBe('Material');
    expect(fake.models[0]?.elementDefinitions[0]?.parentDefKey).toBeUndefined();
    expect(fake.models[0]?.latestValidationResult).toBe('未校验');
  });

  it('枚举行的非法取值按行号给出中文提示', async () => {
    const { fake, ui } = await setup();
    await ui.elementEdit.load(seedDraft(fake).modelCode);
    ui.elementEdit.updateRow(0, { elementType: '未知类型' });
    expect((await ui.elementEdit.invoke('actElementSave')).message).toBe('第 1 行的元素类型取值不在模型枚举范围内');
    ui.elementEdit.updateRow(0, { elementType: '对象类型' });
    ui.elementEdit.addRow();
    ui.elementEdit.updateRow(1, { enabledStatus: '未知启停' });
    expect((await ui.elementEdit.invoke('actElementSave')).message).toBe('第 2 行的启停取值不在模型枚举范围内');
  });

  it('actElementValidate 汇总结论并重新载入从表', async () => {
    const { fake, ui } = await setup();
    await ui.elementEdit.load(seedDraft(fake).modelCode);
    const result = await ui.elementEdit.invoke('actElementValidate');
    expect(result.ok).toBe(true);
    expect(result.message).toBe('校验通过（6/6 项通过）');
    expect(ui.elementEdit.state().lastValidation?.passedCheckItems).toBe(6);
    expect(ui.elementEdit.state().rows).toHaveLength(1);
    expect(ui.elementEdit.state().dirty).toBe(false);
  });

  it('actElementPublish 校验版本号必填并透传准入失败', async () => {
    const { fake, ui } = await setup();
    await ui.elementEdit.load(seedDraft(fake).modelCode);
    expect((await ui.elementEdit.invoke('actElementPublish')).message).toBe('发布版本号不能为空');
    const blocked = await ui.elementEdit.invoke('actElementPublish', { releaseVersionNo: 'V1.0.0' });
    expect(blocked.code).toBe(ERROR_CODES.R06);
    await ui.elementEdit.invoke('actElementValidate');
    const published = await ui.elementEdit.invoke('actElementPublish', { releaseVersionNo: 'V1.0.0' });
    expect(published.ok).toBe(true);
    expect(published.message).toBe('已发布版本 V1.0.0，登记语义条目 1 条');
    expect(ui.elementEdit.state().master?.currentStatus).toBe('已发布');
  });

  it('actElementArchive 归档后主表状态同步', async () => {
    const { fake, ui } = await setup();
    await ui.elementEdit.load(seedDraft(fake).modelCode);
    const result = await ui.elementEdit.invoke('actElementArchive');
    expect(result.ok).toBe(true);
    expect(result.message).toBe('模型已归档：供应商本体，联动归档版本 0 个');
    expect(ui.elementEdit.state().master?.currentStatus).toBe('已归档');
  });

  it('actElementImport 覆盖当前模型草稿，空内容被拦截', async () => {
    const { fake, ui } = await setup();
    await ui.elementEdit.load(seedDraft(fake).modelCode);
    expect((await ui.elementEdit.invoke('actElementImport')).message).toBe('导入内容不能为空');
    const result = await ui.elementEdit.invoke('actElementImport', { yamlText: YAML_WITH_ONE_ELEMENT });
    expect(result.ok).toBe(true);
    expect(result.message).toBe('已导入本体定义（覆盖草稿），元素 1 个');
    expect(fake.calls).toContain('importYaml');
  });

  it('actElementExport 固定导出草稿定义', async () => {
    const { fake, ui } = await setup();
    await ui.elementEdit.load(seedDraft(fake).modelCode);
    const result = await ui.elementEdit.invoke('actElementExport');
    expect(result.ok).toBe(true);
    expect(result.message).toBe('已导出草稿定义，元素 1 个');
    expect(ui.elementEdit.state().lastExport?.yamlText).toContain('供应商本体');
  });

  it('缺少权限时保存被拒绝且不调用后端', async () => {
    const { fake, ui } = await setup([]);
    await ui.elementEdit.load(seedDraft(fake).modelCode);
    const result = await ui.elementEdit.invoke('actElementSave');
    expect(result.code).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(result.message).toBe('缺少执行「新建/维护本体模型」所需的权限');
    expect(fake.calls).not.toContain('saveElements');
  });

  it('未登记的操作点返回 NOT_FOUND', async () => {
    const { ui } = await setup();
    expect((await ui.elementEdit.invoke('actNotExist')).message).toBe('操作点不存在于当前界面');
  });
});

describe('S04 本体资产查询控制器（2 个行动点 + 本地重置/翻页）', () => {
  it('初始状态给出 REP-01 结果列、默认分页与零汇总', async () => {
    const { ui } = await setup();
    const state = ui.query.state();
    expect(state.columns).toEqual([...REP01_RESULT_COLUMNS]);
    expect(state.pageSize).toBe(20);
    expect(state.exportFormat).toBe('XLSX');
    expect(state.summary).toEqual({ totalModels: 0, publishedModels: 0, validationFailedModels: 0 });
  });

  it('actOntoQuery 返回分页结果与三项汇总', async () => {
    const { fake, ui } = await setup();
    seedAssets(fake);
    const result = await ui.query.invoke('actOntoQuery');
    expect(result.ok).toBe(true);
    expect(result.message).toBe(
      '查询完成：共 3 条，第 1/1 页；模型总数 3、已发布模型数 1、最近校验不通过模型数 1',
    );
    expect(ui.query.state().rows).toHaveLength(3);
    expect(ui.query.state().summary.publishedModels).toBe(1);
    expect(ui.query.state().summary.validationFailedModels).toBe(1);
  });

  it('关键词同时匹配模型名称与模型编码（OPEN-01）', async () => {
    const { fake, ui } = await setup();
    seedAssets(fake);
    ui.query.setCondition('modelKeyword', '供应商');
    expect((await ui.query.invoke('actOntoQuery')).data).toMatchObject({ total: 1 });
    ui.query.setCondition('modelKeyword', 'MDL-2');
    const byCode = await ui.query.invoke('actOntoQuery');
    expect(byCode.ok).toBe(true);
    expect(ui.query.state().rows[0]?.modelName).toBe('物料本体');
  });

  it('业务域与枚举条件生效，非法枚举给出中文提示', async () => {
    const { fake, ui } = await setup();
    seedAssets(fake);
    ui.query.setCondition('businessDomain', '销售域');
    await ui.query.invoke('actOntoQuery');
    expect(ui.query.state().total).toBe(1);
    await ui.query.reset();
    ui.query.setCondition('currentStatus', ['已发布']);
    await ui.query.invoke('actOntoQuery');
    expect(ui.query.state().total).toBe(1);
    await ui.query.reset();
    ui.query.setCondition('latestValidationResult', '不通过');
    await ui.query.invoke('actOntoQuery');
    expect(ui.query.state().rows[0]?.modelName).toBe('物料本体');
    expect(() => ui.query.setCondition('currentStatus', ['已作废'])).toThrowError('当前状态取值不在模型枚举范围内');
    expect(() => ui.query.setCondition('latestValidationResult', ['未知'])).toThrowError(
      '最近校验结论取值不在模型枚举范围内',
    );
    expect(() => ui.query.setCondition('modelKeyword', 42)).toThrowError('「modelKeyword」必须是文本');
  });

  it('空数组条件视为未填，空白文本视为未填', async () => {
    const { fake, ui } = await setup();
    seedAssets(fake);
    ui.query.setCondition('currentStatus', []);
    ui.query.setCondition('modelKeyword', '   ');
    expect(ui.query.state().conditions.currentStatus).toBeUndefined();
    expect(ui.query.state().conditions.modelKeyword).toBeUndefined();
    await ui.query.invoke('actOntoQuery');
    expect(ui.query.state().total).toBe(3);
  });

  it('最近发布时间从/到按 MAX(release.releaseTime) 过滤（OPEN-02）', async () => {
    const { fake, ui } = await setup();
    seedAssets(fake);
    ui.query.setCondition('releasedFrom', '2025-12-31T00:00:00.000Z');
    ui.query.setCondition('releasedTo', '2026-01-02T00:00:00.000Z');
    await ui.query.invoke('actOntoQuery');
    expect(ui.query.state().total).toBe(1);
    expect(ui.query.state().rows[0]?.modelName).toBe('供应商本体');
    ui.query.setCondition('releasedFrom', '2026-01-02T00:00:00.000Z');
    await ui.query.invoke('actOntoQuery');
    expect(ui.query.state().total).toBe(0);
    expect(ui.query.state().summary.totalModels).toBe(0);
  });

  it('创建时间条件透传到网关命令', async () => {
    const { fake, ui } = await setup();
    seedAssets(fake);
    ui.query.setCondition('createdFrom', '2026-01-01T00:00:00.000Z');
    ui.query.setCondition('createdTo', '2026-01-01T00:00:00.000Z');
    await ui.query.invoke('actOntoQuery');
    expect(ui.query.state().conditions.createdFrom).toBe('2026-01-01T00:00:00.000Z');
    expect(fake.calls).toContain('queryAssetList');
  });

  it('reset 清空条件回到首页并重新查询', async () => {
    const { fake, ui } = await setup();
    seedAssets(fake);
    ui.query.setCondition('businessDomain', '销售域');
    await ui.query.invoke('actOntoQuery');
    expect(ui.query.state().total).toBe(1);
    await ui.query.reset();
    expect(ui.query.state().conditions).toEqual({});
    expect(ui.query.state().page).toBe(1);
    expect(ui.query.state().total).toBe(3);
  });

  it('翻页与每页条数切换重新查询，切换条数回到首页', async () => {
    const { fake, ui } = await setup();
    seedAssets(fake);
    await ui.query.invoke('actOntoQuery');
    await ui.query.setPageSize(2);
    expect(ui.query.state().page).toBe(1);
    expect(ui.query.state().totalPages).toBe(2);
    expect(ui.query.state().rows).toHaveLength(2);
    await ui.query.gotoPage(2);
    expect(ui.query.state().page).toBe(2);
    expect(ui.query.state().rows).toHaveLength(1);
    expect(ui.query.state().summary.totalModels).toBe(3);
  });

  it('actOntoQueryExport 默认 XLSX，可切换 CSV，非法格式被拦截（OPEN-04）', async () => {
    const { fake, ui } = await setup();
    seedAssets(fake);
    await ui.query.invoke('actOntoQuery');
    const xlsx = await ui.query.invoke('actOntoQueryExport');
    expect(xlsx.ok).toBe(true);
    expect(xlsx.message).toBe('已导出 3 行（XLSX）：ontology-asset-list.xlsx');
    expect(ui.query.state().lastExport?.mimeType).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );

    ui.query.setExportFormat('CSV');
    const csv = await ui.query.invoke('actOntoQueryExport');
    expect(csv.message).toBe('已导出 3 行（CSV）：ontology-asset-list.csv');
    expect(ui.query.state().lastExport?.mimeType).toBe('text/csv;charset=utf-8');

    expect(() => ui.query.setExportFormat('PDF')).toThrowError('导出格式只支持 XLSX 或 CSV');
    const invalid = await ui.query.invoke('actOntoQueryExport', { format: 'PDF' });
    expect(invalid.ok).toBe(false);
    expect(invalid.code).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
    expect(invalid.message).toBe('导出格式只支持 XLSX 或 CSV');
  });

  it('导出沿用当前筛选条件，不受分页影响', async () => {
    const { fake, ui } = await setup();
    seedAssets(fake);
    ui.query.setCondition('modelKeyword', '供应商');
    await ui.query.setPageSize(2);
    const result = await ui.query.invoke('actOntoQueryExport', { format: 'CSV' });
    expect(result.ok).toBe(true);
    expect(ui.query.state().lastExport?.rowCount).toBe(1);
    expect(fake.calls).toContain('exportAssetList');
  });

  it('缺少 Q-01 权限时查询与导出均被拒绝', async () => {
    const { fake, ui } = await setup([]);
    seedAssets(fake);
    for (const actionId of ['actOntoQuery', 'actOntoQueryExport']) {
      const result = await ui.query.invoke(actionId);
      expect(result.code, actionId).toBe(ERROR_CODES.PERMISSION_DENIED);
      expect(result.message, actionId).toBe('缺少执行「查询本体模型资产清单」所需的权限');
    }
    expect(fake.calls).not.toContain('exportAssetList');
  });

  it('未登记的操作点返回 NOT_FOUND', async () => {
    const { ui } = await setup();
    expect((await ui.query.invoke('actNotExist')).message).toBe('操作点不存在于当前界面');
  });
});

describe('四屏统一入口', () => {
  it('暴露四屏规格并按 screenId 定位', async () => {
    const { ui } = await setup();
    expect(ui.screens.map((screen) => screen.screenId)).toEqual([
      'frmOntologyModelList',
      'frmOntologyElementEdit',
      'frmOntologyReleaseList',
      'frmOntologyQuery',
    ]);
    expect(ui.screenOf('frmOntologyQuery').name).toBe('本体资产查询');
    expect(() => ui.screenOf('frmKbList')).toThrowError(DomainError);
    expect(() => ui.screenOf('frmKbList')).toThrowError('界面不存在于本体建模域');
  });

  it('invoke 路由到对应屏幕控制器', async () => {
    const { fake, ui } = await setup();
    seedAssets(fake);
    const result = await ui.invoke('frmOntologyQuery', 'actOntoQuery');
    expect(result.ok).toBe(true);
    expect(result.actionId).toBe('actOntoQuery');
    expect(ui.query.state().total).toBe(3);
  });

  it('未知屏幕与未知操作点都返回可展示失败而不抛到界面外', async () => {
    const { ui } = await setup();
    const unknownScreen = await ui.invoke('frmKbList', 'actOntoQuery');
    expect(unknownScreen.ok).toBe(false);
    expect(unknownScreen.code).toBe(ERROR_CODES.NOT_FOUND);
    expect(unknownScreen.message).toBe('界面不存在于本体建模域');
    const unknownAction = await ui.invoke('frmOntologyQuery', 'actNotExist');
    expect(unknownAction.message).toBe('操作点不存在于当前界面');
  });

  it('网关抛出的普通异常在统一入口归一为 PRECONDITION_FAILED', async () => {
    const { fake, ui } = await setup();
    fake.failOn('queryAssetList', new Error('查询超时'));
    const result = await ui.invoke('frmOntologyQuery', 'actOntoQuery');
    expect(result.ok).toBe(false);
    expect(result.code).toBe(ERROR_CODES.PRECONDITION_FAILED);
    expect(result.message).toBe('查询超时');
  });
});