import { describe, expect, it } from 'vitest';
import {
  DomainError,
  ERROR_CODES,
  KB_VOID_CASCADE_SKIP_REASON,
  ONTOLOGY_ENABLED_DEFAULT,
} from '@ontology-harness/contracts';
import { createDataSourceListController } from '../src/controllers/data-source-list.js';
import { createKbListController } from '../src/controllers/kb-list.js';
import { createFakeKnowledgeGateway, seedIndexedKnowledgeBase, seedOntologyInstances } from './fake-gateway.js';

async function savedKb(controller: Awaited<ReturnType<typeof createKbListController>>, kbName = '供应商知识库'): Promise<void> {
  await controller.invoke('actKbAdd');
  controller.setDialogValue('kbName', kbName);
  controller.setDialogValue('ontologyEnabled', '启用');
  await controller.invoke('actKbSave');
}

describe('S05 知识库维护控制器', () => {
  it('构造即刷新列表，行动点执行前后维护分页状态', async () => {
    const fake = createFakeKnowledgeGateway();
    const controller = await createKbListController(fake.gateway);
    expect(fake.calls).toEqual(['listKnowledgeBases']);
    expect(controller.state().rows).toEqual([]);
    expect(controller.state().pageSize).toBe(20);

    await savedKb(controller);
    expect(controller.state().total).toBe(1);
    await controller.setPageSize(50);
    expect(controller.state().pageSize).toBe(50);
    expect(controller.state().page).toBe(1);
    await controller.gotoPage(1);
    expect(controller.state().rows).toHaveLength(1);
  });

  it('actKbAdd 打开新增对话框，本体启用默认取模型默认值「停用」', async () => {
    const fake = createFakeKnowledgeGateway();
    const controller = await createKbListController(fake.gateway);
    const result = await controller.invoke('actKbAdd');
    expect(result.ok).toBe(true);
    expect(result.message).toBe('已打开新增知识库对话框');
    expect(controller.state().dialog).toEqual({
      mode: 'add',
      values: { ontologyEnabled: ONTOLOGY_ENABLED_DEFAULT },
    });
    expect(fake.calls).not.toContain('saveKnowledgeBase');
  });

  it('actKbSave 保存成功后关闭对话框、选中新行并刷新列表', async () => {
    const fake = createFakeKnowledgeGateway();
    const controller = await createKbListController(fake.gateway);
    await controller.invoke('actKbAdd');
    controller.setDialogValue('kbName', '供应商知识库');
    controller.setDialogValue('kbDescription', '供应商准入制度');
    controller.setDialogValue('ontologyModelCode', 'MDL-1');
    controller.setDialogValue('ontologyEnabled', '启用');
    const result = await controller.invoke('actKbSave');
    expect(result.ok).toBe(true);
    expect(result.message).toBe('知识库已保存：供应商知识库');
    expect(controller.state().dialog).toBeUndefined();
    expect(controller.state().selectedKbCode).toBe('KB-1');
    expect(fake.knowledgeBases[0]).toMatchObject({
      kbName: '供应商知识库',
      kbDescription: '供应商准入制度',
      ontologyModelCode: 'MDL-1',
      ontologyEnabled: '启用',
      kbStatus: '草稿',
    });
  });

  it('新增命令不带 kbCode，编辑命令带 kbCode', async () => {
    const fake = createFakeKnowledgeGateway();
    const controller = await createKbListController(fake.gateway);
    await savedKb(controller);
    controller.select('KB-1');
    await controller.invoke('actKbEdit');
    expect(controller.state().dialog?.mode).toBe('edit');
    controller.setDialogValue('kbName', '供应商知识库V2');
    const result = await controller.invoke('actKbSave');
    expect(result.ok).toBe(true);
    expect(fake.knowledgeBases).toHaveLength(1);
    expect(fake.knowledgeBases[0]?.kbName).toBe('供应商知识库V2');
  });

  it('actKbEdit 回填详情，未选行时给出中文前置提示', async () => {
    const fake = createFakeKnowledgeGateway();
    const controller = await createKbListController(fake.gateway);
    const unselected = await controller.invoke('actKbEdit');
    expect(unselected.ok).toBe(false);
    expect(unselected.code).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
    expect(unselected.message).toBe('请先在列表中选择一行知识库');

    await savedKb(controller);
    controller.select('KB-1');
    const opened = await controller.invoke('actKbEdit');
    expect(opened.message).toBe('已打开编辑知识库对话框：供应商知识库');
    expect(controller.state().dialog?.values).toEqual({
      kbCode: 'KB-1',
      kbName: '供应商知识库',
      kbDescription: '',
      ontologyModelCode: '',
      ontologyEnabled: '启用',
    });
  });

  it('必填与枚举校验：名称为空、本体启用为空、本体启用非法分别给出对应提示', async () => {
    const fake = createFakeKnowledgeGateway();
    const controller = await createKbListController(fake.gateway);
    await controller.invoke('actKbAdd');
    expect((await controller.invoke('actKbSave')).message).toBe('知识库名称不能为空');

    controller.setDialogValue('kbName', '供应商知识库');
    controller.setDialogValue('ontologyEnabled', '');
    expect((await controller.invoke('actKbSave')).message).toBe('本体启用状态不能为空');

    controller.setDialogValue('ontologyEnabled', '半启用');
    expect((await controller.invoke('actKbSave')).message).toBe('本体启用状态取值不在模型枚举范围内');
    expect(fake.calls).not.toContain('saveKnowledgeBase');
  });

  it('未打开对话框就保存或取值时给出前置提示', async () => {
    const fake = createFakeKnowledgeGateway();
    const controller = await createKbListController(fake.gateway);
    expect((await controller.invoke('actKbSave')).message).toBe('请先打开新增或编辑知识库对话框');
    expect(() => controller.setDialogValue('kbName', 'x')).toThrowError('请先打开新增或编辑知识库对话框');
  });

  it('closeDialog 丢弃编辑态', async () => {
    const fake = createFakeKnowledgeGateway();
    const controller = await createKbListController(fake.gateway);
    await controller.invoke('actKbAdd');
    controller.closeDialog();
    expect(controller.state().dialog).toBeUndefined();
  });

  it('actKbToggle 按当前状态推导启用/停用，停用时提示 LJ-07 联动结果', async () => {
    const fake = createFakeKnowledgeGateway();
    const controller = await createKbListController(fake.gateway);
    await savedKb(controller);
    controller.select('KB-1');

    const enabled = await controller.invoke('actKbToggle');
    expect(enabled.ok).toBe(true);
    expect(enabled.message).toBe('知识库已启用：供应商知识库（已启用）');
    expect(controller.state().lastToggle?.invalidatedBindingCount).toBe(0);

    const disabled = await controller.invoke('actKbToggle');
    expect(disabled.message).toBe(
      '知识库已停用：供应商知识库（已停用），联动失效应用能力绑定 2 个、标记需重新发布应用 2 个',
    );
    expect(controller.state().lastToggle?.markedAppCodes).toEqual(['APP-1', 'APP-2']);
  });

  it('选中行不在当前页时回落到 getKnowledgeBase 读取状态', async () => {
    const fake = createFakeKnowledgeGateway();
    const controller = await createKbListController(fake.gateway);
    await savedKb(controller);
    await controller.setPageSize(1);
    controller.select('KB-1');
    await controller.gotoPage(2);
    expect(controller.state().rows).toHaveLength(0);
    const result = await controller.invoke('actKbToggle');
    expect(result.ok).toBe(true);
    expect(fake.calls).toContain('getKnowledgeBase');
  });

  it('actKbVoid 首次触发只提示不可恢复且不提交，二次触发才接通 FUNC-10（S-06）', async () => {
    const fake = createFakeKnowledgeGateway();
    const controller = await createKbListController(fake.gateway);
    await savedKb(controller);
    controller.select('KB-1');
    const pending = await controller.invoke('actKbVoid');
    expect(pending.ok).toBe(true);
    expect(pending.data).toBeUndefined();
    expect(pending.message).toBe(
      '作废不可恢复：「供应商知识库」的全部知识文档与分块将级联作废，其本体对象/链接实例同步失效。请再次点击「作废」确认（V9 FUNC-10 操作步骤3）',
    );
    expect(fake.calls).not.toContain('voidKnowledgeBase');
    expect(fake.knowledgeBases[0]?.kbStatus).toBe('草稿');
    expect(controller.state().voidConfirmKbCode).toBe('KB-1');
    expect(controller.state().voidConfirmMessage).toBe(pending.message);

    const result = await controller.invoke('actKbVoid');
    expect(result.ok).toBe(true);
    expect(result.message).toBe(
      '知识库已作废：供应商知识库（已作废），级联作废文档 0 篇，失效对象实例 0 个、链接实例 0 个',
    );
    expect(controller.state().lastVoid).toEqual({
      kbCode: 'KB-1',
      kbStatus: '已作废',
      voidedDocumentCount: 0,
      convergedTaskCount: 0,
      invalidatedObjectCount: 0,
      invalidatedLinkCount: 0,
    });
    expect(fake.calls).toContain('voidKnowledgeBase');
    expect(fake.knowledgeBases[0]?.kbStatus).toBe('已作废');
    expect(controller.state().voidConfirmKbCode).toBeUndefined();
    expect(controller.state().voidConfirmMessage).toBeUndefined();
  });

  it('切换选中行撤销待确认态，确认不会漂移到另一行（S-06）', async () => {
    const fake = createFakeKnowledgeGateway();
    const controller = await createKbListController(fake.gateway);
    await savedKb(controller);
    await savedKb(controller, '备件知识库');
    controller.select('KB-1');
    await controller.invoke('actKbVoid');
    controller.select('KB-2');
    expect(controller.state().voidConfirmKbCode).toBeUndefined();
    const pending = await controller.invoke('actKbVoid');
    expect(pending.data).toBeUndefined();
    expect(pending.message).toContain('「备件知识库」');
    expect(fake.calls).not.toContain('voidKnowledgeBase');
    controller.select(undefined);
    expect(controller.state().voidConfirmMessage).toBeUndefined();
    expect(await controller.invoke('actKbVoid')).toMatchObject({ ok: false, message: '请先在列表中选择一行知识库' });
  });

  it('级联作废同事务收敛遗留待执行任务并透出 convergedTaskCount（CR-01）', async () => {
    const fake = createFakeKnowledgeGateway();
    const seeded = seedIndexedKnowledgeBase(fake);
    const instances = seedOntologyInstances(fake, seeded.kb.kbCode, seeded.document.docCode);
    fake.gateway.triggerParse({ docCode: seeded.document.docCode });
    const controller = await createKbListController(fake.gateway);
    controller.select(seeded.kb.kbCode);
    await controller.invoke('actKbToggle');
    await controller.invoke('actKbVoid');
    const result = await controller.invoke('actKbVoid');
    expect(result.ok).toBe(true);
    expect(controller.state().lastVoid?.convergedTaskCount).toBe(2);
    const parseTask = fake.tasks.find((task) => task.taskStatus === '成功' && task.skipReason !== undefined);
    expect(parseTask?.skipReason).toBe(KB_VOID_CASCADE_SKIP_REASON);
    expect(parseTask?.failureReason).toBeUndefined();
    expect(fake.extractionTasks.find((task) => task.extractionTaskId === instances.task.extractionTaskId)).toMatchObject({
      taskStatus: '成功',
      skipReason: KB_VOID_CASCADE_SKIP_REASON,
    });
    expect(fake.tasks.some((task) => task.taskStatus === '待执行')).toBe(false);
    expect(fake.extractionTasks.some((task) => task.taskStatus === '待执行')).toBe(false);
  });

  it('actKbVoid 级联作废已索引文档并失效 B-11 实例（FUNC-10 → B-11）', async () => {
    const fake = createFakeKnowledgeGateway();
    const seeded = seedIndexedKnowledgeBase(fake);
    seedOntologyInstances(fake, seeded.kb.kbCode, seeded.document.docCode);
    const controller = await createKbListController(fake.gateway);
    controller.select(seeded.kb.kbCode);
    expect((await controller.invoke('actKbToggle')).message).toContain('知识库已停用');

    await controller.invoke('actKbVoid');
    const result = await controller.invoke('actKbVoid');
    expect(result.ok).toBe(true);
    expect(result.message).toContain('级联作废文档 1 篇，失效对象实例 2 个、链接实例 1 个');
    expect(fake.documents[0]?.docStatus).toBe('已作废');
    expect(fake.objectInstances.every((item) => item.objectStatus === '失效')).toBe(true);
    expect(fake.linkInstances[0]?.linkStatus).toBe('失效');
    expect(fake.chunks).toHaveLength(0);
  });

  it('已启用知识库不可作废，Host 中文前置条件原样透出且状态不变', async () => {
    const fake = createFakeKnowledgeGateway();
    const seeded = seedIndexedKnowledgeBase(fake);
    const controller = await createKbListController(fake.gateway);
    controller.select(seeded.kb.kbCode);
    await controller.invoke('actKbVoid');
    const result = await controller.invoke('actKbVoid');
    expect(result).toMatchObject({
      ok: false,
      code: ERROR_CODES.PRECONDITION_FAILED,
      message: '仅草稿或已停用的知识库可作废',
    });
    expect(controller.state().lastVoid).toBeUndefined();
    expect(fake.knowledgeBases[0]?.kbStatus).toBe('已启用');
  });

  it('R-01 不通过时原样透出「先解除应用能力绑定」的中文引导', async () => {
    const fake = createFakeKnowledgeGateway();
    const controller = await createKbListController(fake.gateway);
    await savedKb(controller);
    controller.select('KB-1');
    fake.failOn(
      'voidKnowledgeBase',
      new DomainError(ERROR_CODES.PRECONDITION_FAILED, '请先解除应用能力绑定或重新发布应用后再作废知识库', {
        behaviorRef: 'FUNC-10',
        ruleRef: 'R-01',
        kbCode: 'KB-1',
      }),
    );
    await controller.invoke('actKbVoid');
    const result = await controller.invoke('actKbVoid');
    expect(result).toMatchObject({
      ok: false,
      code: ERROR_CODES.PRECONDITION_FAILED,
      message: '请先解除应用能力绑定或重新发布应用后再作废知识库',
    });
    expect(fake.knowledgeBases[0]?.kbStatus).toBe('草稿');
  });

  it('权限不足时与 Host 守卫同文案，且不发起 Host 调用', async () => {
    const fake = createFakeKnowledgeGateway({ permissions: [] });
    const controller = await createKbListController(fake.gateway);
    const result = await controller.invoke('actKbAdd');
    expect(result.ok).toBe(false);
    expect(result.code).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(result.message).toBe('缺少执行「新建/维护知识库」所需的权限');
    expect(controller.state().dialog).toBeUndefined();
  });

  it('Host DomainError 的 code 与中文 message 原样透传', async () => {
    const fake = createFakeKnowledgeGateway();
    const controller = await createKbListController(fake.gateway);
    fake.failOn(
      'saveKnowledgeBase',
      new DomainError(ERROR_CODES.DUPLICATE_CODE, '知识库名称已存在', { kbName: '供应商知识库' }),
    );
    await controller.invoke('actKbAdd');
    controller.setDialogValue('kbName', '供应商知识库');
    const result = await controller.invoke('actKbSave');
    expect(result).toMatchObject({ ok: false, code: ERROR_CODES.DUPLICATE_CODE, message: '知识库名称已存在' });
  });

  it('非 DomainError 异常落到 PRECONDITION_FAILED 并保留原始消息', async () => {
    const fake = createFakeKnowledgeGateway();
    const controller = await createKbListController(fake.gateway);
    fake.failOn('listKnowledgeBases', new Error('传输中断'));
    await expect(controller.refresh()).rejects.toThrowError('传输中断');
    await controller.invoke('actKbAdd');
    controller.setDialogValue('kbName', '供应商知识库');
    fake.failOn('saveKnowledgeBase', new Error('传输中断'));
    expect(await controller.invoke('actKbSave')).toMatchObject({
      ok: false,
      code: ERROR_CODES.PRECONDITION_FAILED,
      message: '传输中断',
    });
  });

  it('未知行动点返回 NOT_FOUND', async () => {
    const fake = createFakeKnowledgeGateway();
    const controller = await createKbListController(fake.gateway);
    expect(await controller.invoke('actNotExist')).toMatchObject({
      ok: false,
      code: ERROR_CODES.NOT_FOUND,
      message: '操作点不存在于当前界面',
    });
  });
});

async function savedDataSource(
  controller: Awaited<ReturnType<typeof createDataSourceListController>>,
  kbCode: string,
  dataSourceName = '制度文件库',
): Promise<void> {
  await controller.invoke('actDsAdd');
  controller.setDialogValue('kbCode', kbCode);
  controller.setDialogValue('dataSourceName', dataSourceName);
  controller.setDialogValue('accessType', '文件上传');
  controller.setDialogValue('accessConfig', 'bucket=kb;token=secret-value');
  await controller.invoke('actDsSave');
}

describe('S06 知识数据源控制器', () => {
  async function withKb() {
    const fake = createFakeKnowledgeGateway();
    const kb = fake.gateway.saveKnowledgeBase({ kbName: '供应商知识库' });
    const controller = await createDataSourceListController(fake.gateway);
    return { fake, kb, controller };
  }

  it('actDsAdd 默认启用状态取模型默认值「启用」', async () => {
    const { controller } = await withKb();
    const result = await controller.invoke('actDsAdd');
    expect(result.message).toBe('已打开新增知识数据源对话框');
    expect(controller.state().dialog).toEqual({
      mode: 'add',
      values: { enabledStatus: '启用' },
      accessConfigTouched: false,
    });
  });

  it('actDsSave 保存成功并对凭据脱敏出口', async () => {
    const { fake, kb, controller } = await withKb();
    await savedDataSource(controller, kb.kbCode);
    expect(controller.state().dialog).toBeUndefined();
    expect(controller.state().selectedDataSourceCode).toBe('DS-1');
    expect(fake.dataSources[0]?.accessConfigMasked).toBe('bucket=kb;token=***');
    expect(JSON.stringify(fake.dataSources)).not.toContain('secret-value');
    expect(controller.state().total).toBe(1);
  });

  it('必填与枚举校验：知识库、名称、接入类型、启用状态、接入配置', async () => {
    const { kb, controller } = await withKb();
    await controller.invoke('actDsAdd');
    expect((await controller.invoke('actDsSave')).message).toBe('所属知识库不能为空');
    controller.setDialogValue('kbCode', kb.kbCode);
    expect((await controller.invoke('actDsSave')).message).toBe('数据源名称不能为空');
    controller.setDialogValue('dataSourceName', '制度文件库');
    expect((await controller.invoke('actDsSave')).message).toBe('接入类型不能为空');
    controller.setDialogValue('accessType', '蓝牙');
    expect((await controller.invoke('actDsSave')).message).toBe('接入类型取值不在模型枚举范围内');
    controller.setDialogValue('accessType', 'API 拉取');
    controller.setDialogValue('enabledStatus', '');
    expect((await controller.invoke('actDsSave')).message).toBe('启用状态不能为空');
    controller.setDialogValue('enabledStatus', '启用');
    expect((await controller.invoke('actDsSave')).message).toBe('接入配置不能为空');
  });

  it('编辑回填脱敏值；未触碰接入配置时保存命令省略该字段，Host 保留原密文', async () => {
    const { fake, kb, controller } = await withKb();
    await savedDataSource(controller, kb.kbCode);
    controller.select('DS-1');
    const opened = await controller.invoke('actDsEdit');
    expect(opened.message).toBe('已打开编辑知识数据源对话框：制度文件库');
    expect(controller.state().dialog?.values.accessConfig).toBe('bucket=kb;token=***');
    expect(controller.state().dialog?.accessConfigTouched).toBe(false);

    controller.setDialogValue('dataSourceName', '制度文件库V2');
    const result = await controller.invoke('actDsSave');
    expect(result.ok).toBe(true);
    expect(fake.dataSources[0]?.dataSourceName).toBe('制度文件库V2');
    expect(fake.dataSources[0]?.accessConfigMasked).toBe('bucket=kb;token=***');
  });

  it('编辑时改过接入配置则重新提交明文并重新脱敏', async () => {
    const { fake, kb, controller } = await withKb();
    await savedDataSource(controller, kb.kbCode);
    controller.select('DS-1');
    await controller.invoke('actDsEdit');
    controller.setDialogValue('accessConfig', 'bucket=kb2;password=new-secret');
    expect(controller.state().dialog?.accessConfigTouched).toBe(true);
    await controller.invoke('actDsSave');
    expect(fake.dataSources[0]?.accessConfigMasked).toBe('bucket=kb2;password=***');
  });

  it('actDsToggle 按当前启用状态推导动作', async () => {
    const { kb, controller } = await withKb();
    await savedDataSource(controller, kb.kbCode);
    controller.select('DS-1');
    expect((await controller.invoke('actDsToggle')).message).toBe('数据源已停用：制度文件库');
    expect((await controller.invoke('actDsToggle')).message).toBe('数据源已启用：制度文件库');
  });

  it('actDsSync 同步入库并提示入库篇数与知识库文档总数', async () => {
    const { fake, kb, controller } = await withKb();
    await savedDataSource(controller, kb.kbCode);
    controller.select('DS-1');
    const result = await controller.invoke('actDsSync');
    expect(result.ok).toBe(true);
    expect(result.message).toBe('数据源同步完成：制度文件库，入库文档 1 篇，知识库文档总数 1');
    expect(controller.state().lastSync?.ingestedDocuments).toHaveLength(1);
    expect(fake.documents[0]?.docStatus).toBe('待解析');
    expect(controller.state().rows[0]?.lastSyncTime).toBeDefined();
  });

  it('未选行与选中行不在当前页分别给出不同前置提示', async () => {
    const { kb, controller } = await withKb();
    await savedDataSource(controller, kb.kbCode);
    controller.select(undefined);
    expect((await controller.invoke('actDsSync')).message).toBe('请先在列表中选择一行知识数据源');
    controller.select('DS-1');
    await controller.setPageSize(1);
    await savedDataSource(controller, kb.kbCode, '第二个数据源');
    await controller.gotoPage(2);
    controller.select('DS-1');
    expect((await controller.invoke('actDsEdit')).message).toBe('所选知识数据源不在当前列表页，请先翻页或刷新');
  });

  it('未打开对话框就保存时给出前置提示', async () => {
    const { controller } = await withKb();
    expect((await controller.invoke('actDsSave')).message).toBe('请先打开新增或编辑知识数据源对话框');
  });

  it('权限不足与 Host 错误透传', async () => {
    const denied = createFakeKnowledgeGateway({ permissions: ['PERM-FUNC-06'] });
    const deniedController = await createDataSourceListController(denied.gateway);
    expect(await deniedController.invoke('actDsAdd')).toMatchObject({
      ok: false,
      code: ERROR_CODES.PERMISSION_DENIED,
      message: '缺少执行「登记/维护知识数据源」所需的权限',
    });
    expect((await deniedController.invoke('actDsSync')).message).toBe('缺少执行「触发数据源同步」所需的权限');

    const fake = createFakeKnowledgeGateway();
    const kb = fake.gateway.saveKnowledgeBase({ kbName: '供应商知识库' });
    const controller = await createDataSourceListController(fake.gateway);
    fake.failOn('syncDataSource', new DomainError(ERROR_CODES.CREDENTIAL_INVALID, '数据源凭据校验失败', {}));
    await savedDataSource(controller, kb.kbCode);
    controller.select('DS-1');
    expect(await controller.invoke('actDsSync')).toMatchObject({
      ok: false,
      code: ERROR_CODES.CREDENTIAL_INVALID,
      message: '数据源凭据校验失败',
    });
  });

  it('closeDialog 与未知行动点', async () => {
    const { controller } = await withKb();
    await controller.invoke('actDsAdd');
    controller.closeDialog();
    expect(controller.state().dialog).toBeUndefined();
    expect((await controller.invoke('actNotExist')).code).toBe(ERROR_CODES.NOT_FOUND);
  });
});
