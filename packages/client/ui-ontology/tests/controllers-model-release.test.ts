import { describe, expect, it } from 'vitest';
import { ERROR_CODES, type OntologyElementCommand } from '@ontology-harness/contracts';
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

function seedDraft(fake: FakeGateway, elementDefinitions: readonly OntologyElementCommand[] = [ELEMENT]) {
  return fake.gateway.createModel({
    modelName: '供应商本体',
    businessDomain: '供应链',
    businessOwner: '张三',
    modelDescription: '供应商主数据本体',
    elementDefinitions,
  });
}

function seedPublished(fake: FakeGateway) {
  const model = seedDraft(fake);
  fake.gateway.validateModel({ modelCode: model.modelCode });
  return fake.gateway.publishModel({ modelCode: model.modelCode, releaseVersionNo: 'V1.0.0', releaseNote: '首次发布' });
}

describe('S01 本体模型维护控制器（9 个行动点）', () => {
  it('初始化即拉取列表，分页口径取 REP-01 默认值', async () => {
    const { fake, ui } = await setup();
    expect(fake.calls).toContain('listModels');
    expect(ui.modelList.state().pageSize).toBe(20);
    expect(ui.modelList.state().rows).toHaveLength(0);
    expect(ui.modelList.screen.screenId).toBe('frmOntologyModelList');
  });

  it('actOntoModelAdd 只打开对话框，不写后端', async () => {
    const { fake, ui } = await setup();
    const result = await ui.modelList.invoke('actOntoModelAdd');
    expect(result.ok).toBe(true);
    expect(result.message).toBe('已打开新增本体模型对话框');
    expect(ui.modelList.state().dialog?.mode).toBe('add');
    expect(fake.calls).not.toContain('createModel');
  });

  it('actOntoModelSave 新增走 createModel，保存后关闭对话框并选中新行', async () => {
    const { fake, ui } = await setup();
    await ui.modelList.invoke('actOntoModelAdd');
    ui.modelList.setDialogValue('modelName', '物料本体');
    ui.modelList.setDialogValue('businessDomain', '供应链');
    ui.modelList.setDialogValue('businessOwner', '李四');
    const result = await ui.modelList.invoke('actOntoModelSave');
    expect(result.ok).toBe(true);
    expect(result.message).toBe('本体模型已保存：物料本体');
    expect(fake.calls).toContain('createModel');
    expect(ui.modelList.state().dialog).toBeUndefined();
    expect(ui.modelList.state().selectedModelCode).toBe('MDL-1');
    expect(ui.modelList.state().total).toBe(1);
  });

  it('未打开对话框直接保存给出界面前置提示', async () => {
    const { ui } = await setup();
    const result = await ui.modelList.invoke('actOntoModelSave');
    expect(result.ok).toBe(false);
    expect(result.code).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
    expect(result.message).toBe('请先打开新增或编辑本体模型对话框');
  });

  it('必填项缺失逐项给出中文提示', async () => {
    const { ui } = await setup();
    await ui.modelList.invoke('actOntoModelAdd');
    expect((await ui.modelList.invoke('actOntoModelSave')).message).toBe('模型名称不能为空');
    ui.modelList.setDialogValue('modelName', '物料本体');
    expect((await ui.modelList.invoke('actOntoModelSave')).message).toBe('业务域不能为空');
  });

  it('后端 DomainError 的码与中文文案原样透传，界面不另造文案', async () => {
    const { fake, ui } = await setup();
    await ui.modelList.invoke('actOntoModelAdd');
    ui.modelList.setDialogValue('modelName', '物');
    ui.modelList.setDialogValue('businessDomain', '供应链');
    const tooShort = await ui.modelList.invoke('actOntoModelSave');
    expect(tooShort.ok).toBe(false);
    expect(tooShort.code).toBe(ERROR_CODES.REF_01);
    expect(tooShort.message).toBe('模型名称长度必须为 2～50 个字符');

    ui.modelList.setDialogValue('modelName', '供应商本体');
    seedDraft(fake);
    const duplicate = await ui.modelList.invoke('actOntoModelSave');
    expect(duplicate.code).toBe(ERROR_CODES.DUPLICATE_CODE);
    expect(duplicate.message).toBe('模型名称已存在');
  });

  it('非 DomainError 异常归一为 PRECONDITION_FAILED 并保留原始消息', async () => {
    const { fake, ui } = await setup();
    fake.failOn('createModel', new Error('网关连接中断'));
    await ui.modelList.invoke('actOntoModelAdd');
    ui.modelList.setDialogValue('modelName', '物料本体');
    ui.modelList.setDialogValue('businessDomain', '供应链');
    const result = await ui.modelList.invoke('actOntoModelSave');
    expect(result.ok).toBe(false);
    expect(result.code).toBe(ERROR_CODES.PRECONDITION_FAILED);
    expect(result.message).toBe('网关连接中断');
  });

  it('actOntoModelEdit 未选行时提示选行，选行后带出明细字段', async () => {
    const { fake, ui } = await setup();
    expect((await ui.modelList.invoke('actOntoModelEdit')).message).toBe('请先在列表中选择一行本体模型');
    const model = seedDraft(fake);
    ui.modelList.select(model.modelCode);
    const result = await ui.modelList.invoke('actOntoModelEdit');
    expect(result.ok).toBe(true);
    expect(result.message).toBe('已打开编辑本体模型对话框：供应商本体');
    expect(ui.modelList.state().dialog).toEqual({
      mode: 'edit',
      values: {
        modelCode: 'MDL-1',
        modelName: '供应商本体',
        businessDomain: '供应链',
        businessOwner: '张三',
        modelDescription: '供应商主数据本体',
      },
    });
  });

  it('编辑保存走 updateModel 并保留 modelCode', async () => {
    const { fake, ui } = await setup();
    const model = seedDraft(fake);
    ui.modelList.select(model.modelCode);
    await ui.modelList.invoke('actOntoModelEdit');
    ui.modelList.setDialogValue('modelName', '供应商本体V2');
    const result = await ui.modelList.invoke('actOntoModelSave');
    expect(result.ok).toBe(true);
    expect(fake.calls).toContain('updateModel');
    expect(fake.models[0]?.modelName).toBe('供应商本体V2');
    expect(fake.models[0]?.modelCode).toBe('MDL-1');
  });

  it('closeDialog 清空对话框状态', async () => {
    const { ui } = await setup();
    await ui.modelList.invoke('actOntoModelAdd');
    ui.modelList.closeDialog();
    expect(ui.modelList.state().dialog).toBeUndefined();
    expect((await ui.modelList.invoke('actOntoModelSave')).message).toBe('请先打开新增或编辑本体模型对话框');
  });

  it('actOntoModelDelete 删除草稿并清理选中态，非草稿透传前置失败', async () => {
    const { fake, ui } = await setup();
    const published = seedPublished(fake);
    ui.modelList.select(published.model.modelCode);
    const denied = await ui.modelList.invoke('actOntoModelDelete');
    expect(denied.code).toBe(ERROR_CODES.PRECONDITION_FAILED);
    expect(denied.message).toBe('仅草稿状态的本体模型允许删除');

    const draft = fake.gateway.createModel({ modelName: '临时草稿', businessDomain: '供应链' });
    ui.modelList.select(draft.modelCode);
    const result = await ui.modelList.invoke('actOntoModelDelete');
    expect(result.ok).toBe(true);
    expect(result.message).toBe('草稿已删除：MDL-2，清理元素 0 个、校验记录 0 条');
    expect(ui.modelList.state().selectedModelCode).toBeUndefined();
    expect(fake.models.map((model) => model.modelCode)).toEqual(['MDL-1']);
  });

  it('actOntoModelValidate 汇总校验结论与违规明细', async () => {
    const { fake, ui } = await setup();
    const model = seedDraft(fake);
    ui.modelList.select(model.modelCode);
    const passed = await ui.modelList.invoke('actOntoModelValidate');
    expect(passed.ok).toBe(true);
    expect(passed.message).toBe('校验通过（6/6 项通过）');
    expect(ui.modelList.state().lastValidation?.validationConclusion).toBe('通过');

    const empty = fake.gateway.createModel({ modelName: '空模型', businessDomain: '供应链' });
    ui.modelList.select(empty.modelCode);
    const failed = await ui.modelList.invoke('actOntoModelValidate');
    expect(failed.message).toBe('校验不通过（5/6 项通过）：本体模型至少需要一个本体元素定义');
  });

  it('actOntoModelPublish 校验版本号必填、准入失败与重复版本号', async () => {
    const { fake, ui } = await setup();
    const model = seedDraft(fake);
    ui.modelList.select(model.modelCode);
    expect((await ui.modelList.invoke('actOntoModelPublish')).message).toBe('发布版本号不能为空');

    const blocked = await ui.modelList.invoke('actOntoModelPublish', { releaseVersionNo: 'V1.0.0' });
    expect(blocked.code).toBe(ERROR_CODES.R06);
    expect(blocked.message).toBe(
      '本体发布准入校验不通过：本体模型状态必须为草稿或已发布，且最近一次校验结论必须为通过',
    );

    await ui.modelList.invoke('actOntoModelValidate');
    const published = await ui.modelList.invoke('actOntoModelPublish', { releaseVersionNo: 'V1.0.0', releaseNote: '首次发布' });
    expect(published.ok).toBe(true);
    expect(published.message).toBe('已发布版本 V1.0.0，登记语义条目 1 条');

    const duplicate = await ui.modelList.invoke('actOntoModelPublish', { releaseVersionNo: 'V1.0.0' });
    expect(duplicate.code).toBe(ERROR_CODES.INV_04);
    expect(duplicate.message).toBe('同一本体模型下发布版本号必须唯一');
  });

  it('actOntoModelArchive 联动归档版本，重复归档透传状态机错误', async () => {
    const { fake, ui } = await setup();
    const published = seedPublished(fake);
    ui.modelList.select(published.model.modelCode);
    const result = await ui.modelList.invoke('actOntoModelArchive');
    expect(result.ok).toBe(true);
    expect(result.message).toBe('模型已归档：供应商本体，联动归档版本 1 个、失效语义条目 1 条');
    const again = await ui.modelList.invoke('actOntoModelArchive');
    expect(again.code).toBe(ERROR_CODES.INVALID_STATE_TRANSITION);
    expect(again.message).toBe('本体模型不允许从「已归档」迁移到「已归档」');
  });

  it('actOntoModelImport 支持新建草稿与覆盖草稿，空内容与非法 YAML 分别报错', async () => {
    const { fake, ui } = await setup();
    expect((await ui.modelList.invoke('actOntoModelImport')).message).toBe('导入内容不能为空');

    const created = await ui.modelList.invoke('actOntoModelImport', { yamlText: YAML_WITH_ONE_ELEMENT });
    expect(created.ok).toBe(true);
    expect(created.message).toBe('已导入本体定义（新建草稿），元素 1 个');
    expect(ui.modelList.state().selectedModelCode).toBe('MDL-1');

    const overwritten = await ui.modelList.invoke('actOntoModelImport', {
      modelCode: 'MDL-1',
      yamlText: YAML_WITH_ONE_ELEMENT,
    });
    expect(overwritten.message).toBe('已导入本体定义（覆盖草稿），元素 1 个');

    const invalid = await ui.modelList.invoke('actOntoModelImport', { yamlText: 'model:\n  modelName: "空"' });
    expect(invalid.code).toBe(ERROR_CODES.INVALID_YAML);
    expect(invalid.message).toBe('本体定义 YAML 缺少 elementDefinitions 列表');
    expect(fake.calls.filter((call) => call === 'importYaml')).toHaveLength(3);
  });

  it('actOntoModelExport 默认导出草稿定义，可切换发布版本快照，非法来源被拦截', async () => {
    const { fake, ui } = await setup();
    expect((await ui.modelList.invoke('actOntoModelExport')).message).toBe('请先在列表中选择一行本体模型');
    const published = seedPublished(fake);
    ui.modelList.select(published.model.modelCode);
    const draft = await ui.modelList.invoke('actOntoModelExport');
    expect(draft.ok).toBe(true);
    expect(draft.message).toBe('已导出草稿定义，元素 1 个');
    expect(ui.modelList.state().lastExport?.source).toBe('草稿定义');

    const snapshot = await ui.modelList.invoke('actOntoModelExport', {
      source: '发布版本快照',
      releaseCode: published.release.releaseCode,
    });
    expect(snapshot.message).toBe('已导出发布版本快照，元素 1 个');
    expect(ui.modelList.state().lastExport?.releaseCode).toBe('REL-1');

    const invalid = await ui.modelList.invoke('actOntoModelExport', { source: '任意来源' });
    expect(invalid.ok).toBe(false);
    expect(invalid.message).toBe('导出来源只支持草稿定义或发布版本快照');
  });

  it('非文本表单值给出字段级中文提示', async () => {
    const { fake, ui } = await setup();
    const model = seedDraft(fake);
    ui.modelList.select(model.modelCode);
    expect((await ui.modelList.invoke('actOntoModelImport', { yamlText: YAML_WITH_ONE_ELEMENT, modelCode: 123 })).message).toBe(
      '「modelCode」必须是文本',
    );
    expect((await ui.modelList.invoke('actOntoModelExport', { releaseCode: 123 })).message).toBe('「releaseCode」必须是文本');
  });

  it('未登记的操作点返回 NOT_FOUND', async () => {
    const { ui } = await setup();
    const result = await ui.modelList.invoke('actNotExist');
    expect(result.ok).toBe(false);
    expect(result.code).toBe(ERROR_CODES.NOT_FOUND);
    expect(result.message).toBe('操作点不存在于当前界面');
  });

  it('缺少权限时按行为名拒绝，且不调用后端', async () => {
    const { fake, ui } = await setup([]);
    const result = await ui.modelList.invoke('actOntoModelAdd');
    expect(result.ok).toBe(false);
    expect(result.code).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(result.message).toBe('缺少执行「新建/维护本体模型」所需的权限');
    expect(fake.calls).toEqual(['listModels', 'listReleases']);
  });
});

describe('S03 本体发布版本控制器（4 个行动点）', () => {
  it('actReleaseNew 拉取可选本体模型并打开对话框', async () => {
    const { fake, ui } = await setup();
    seedDraft(fake);
    const result = await ui.releaseList.invoke('actReleaseNew');
    expect(result.ok).toBe(true);
    expect(result.message).toBe('已打开发布本体模型版本对话框，可选本体模型 1 个');
    expect(ui.releaseList.state().dialog?.candidates).toHaveLength(1);
    expect(fake.calls).toContain('listModels');
  });

  it('未打开对话框时写值给出前置提示', async () => {
    const { ui } = await setup();
    expect(() => ui.releaseList.setDialogValue('modelCode', 'MDL-1')).toThrowError(
      '请先打开发布本体模型版本对话框',
    );
  });

  it('actReleaseConfirm 逐项校验必选项并发布成功', async () => {
    const { fake, ui } = await setup();
    seedDraft(fake);
    await ui.releaseList.invoke('actReleaseNew');
    expect((await ui.releaseList.invoke('actReleaseConfirm')).message).toBe('请选择要发布的本体模型');
    ui.releaseList.setDialogValue('modelCode', 'MDL-1');
    expect((await ui.releaseList.invoke('actReleaseConfirm')).message).toBe('发布版本号不能为空');
    ui.releaseList.setDialogValue('releaseVersionNo', 'V1.0.0');
    fake.gateway.validateModel({ modelCode: 'MDL-1' });
    const result = await ui.releaseList.invoke('actReleaseConfirm');
    expect(result.ok).toBe(true);
    expect(result.message).toBe('已发布版本 V1.0.0（供应商本体），登记语义条目 1 条');
    expect(ui.releaseList.state().dialog).toBeUndefined();
    expect(ui.releaseList.state().selectedReleaseCode).toBe('REL-1');
    expect(ui.releaseList.state().total).toBe(1);
  });

  it('无弹窗时 actReleaseConfirm 回落到表单入参', async () => {
    const { fake, ui } = await setup();
    seedDraft(fake);
    fake.gateway.validateModel({ modelCode: 'MDL-1' });
    const result = await ui.releaseList.invoke('actReleaseConfirm', {
      modelCode: 'MDL-1',
      releaseVersionNo: 'V2.0.0',
      releaseNote: '直接提交',
    });
    expect(result.ok).toBe(true);
    expect(fake.releases[0]?.releaseVersionNo).toBe('V2.0.0');
    expect(fake.releases[0]?.releaseNote).toBe('直接提交');
  });

  it('closeDialog 后确认发布回落到表单', async () => {
    const { fake, ui } = await setup();
    seedDraft(fake);
    fake.gateway.validateModel({ modelCode: 'MDL-1' });
    await ui.releaseList.invoke('actReleaseNew');
    ui.releaseList.setDialogValue('modelCode', 'MDL-1');
    ui.releaseList.closeDialog();
    expect(ui.releaseList.state().dialog).toBeUndefined();
    expect((await ui.releaseList.invoke('actReleaseConfirm')).message).toBe('请选择要发布的本体模型');
  });

  it('actReleaseOffline 未选行提示选行，下线后重复下线透传状态机错误', async () => {
    const { fake, ui } = await setup();
    expect((await ui.releaseList.invoke('actReleaseOffline')).message).toBe('请先在列表中选择一行发布版本');
    const published = seedPublished(fake);
    ui.releaseList.select(published.release.releaseCode);
    const result = await ui.releaseList.invoke('actReleaseOffline');
    expect(result.ok).toBe(true);
    expect(result.message).toBe('版本已下线：REL-1，当前状态 已停用，失效语义条目 1 条');
    const again = await ui.releaseList.invoke('actReleaseOffline');
    expect(again.code).toBe(ERROR_CODES.INVALID_STATE_TRANSITION);
    expect(again.message).toBe('本体发布版本不允许从「已停用」迁移到「已停用」');
  });

  it('actReleaseArchive 允许从已停用归档，重复归档被拒绝', async () => {
    const { fake, ui } = await setup();
    const published = seedPublished(fake);
    ui.releaseList.select(published.release.releaseCode);
    await ui.releaseList.invoke('actReleaseOffline');
    const archived = await ui.releaseList.invoke('actReleaseArchive');
    expect(archived.ok).toBe(true);
    expect(archived.message).toBe('版本已归档：REL-1，当前状态 已归档，失效语义条目 0 条');
    const again = await ui.releaseList.invoke('actReleaseArchive');
    expect(again.code).toBe(ERROR_CODES.INVALID_STATE_TRANSITION);
    expect(again.message).toBe('本体发布版本不允许从「已归档」迁移到「已归档」');
  });

  it('不存在的发布版本透传 NOT_FOUND', async () => {
    const { ui } = await setup();
    ui.releaseList.select('REL-999');
    const result = await ui.releaseList.invoke('actReleaseOffline');
    expect(result.code).toBe(ERROR_CODES.NOT_FOUND);
    expect(result.message).toBe('本体发布版本不存在或已删除');
  });

  it('filterByModel 按模型过滤并回到首页', async () => {
    const { fake, ui } = await setup();
    seedPublished(fake);
    await ui.releaseList.filterByModel('MDL-1');
    expect(ui.releaseList.state().total).toBe(1);
    expect(ui.releaseList.state().page).toBe(1);
    await ui.releaseList.filterByModel('MDL-404');
    expect(ui.releaseList.state().total).toBe(0);
    await ui.releaseList.filterByModel(undefined);
    expect(ui.releaseList.state().total).toBe(1);
  });

  it('缺少 FUNC-27 权限时下线/归档被拒绝', async () => {
    const { fake, ui } = await setup(['PERM-FUNC-03']);
    const published = seedPublished(fake);
    ui.releaseList.select(published.release.releaseCode);
    const result = await ui.releaseList.invoke('actReleaseOffline');
    expect(result.code).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(result.message).toBe('缺少执行「下线/归档本体发布版本」所需的权限');
    expect(fake.calls).not.toContain('transitionRelease');
  });

  it('未登记的操作点返回 NOT_FOUND', async () => {
    const { ui } = await setup();
    expect((await ui.releaseList.invoke('actNotExist')).message).toBe('操作点不存在于当前界面');
  });
});