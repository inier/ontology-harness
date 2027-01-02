import { describe, expect, it } from 'vitest';
import { DomainError, ERROR_CODES } from '@ontology-harness/contracts';
import { createCorrectionMemoryController } from '../src/controllers/correction-memory.js';
import { CORRECTION_MEMORY_LIST_SCREEN } from '../src/screens/correction-memory-list.js';
import {
  NO_PERMISSION_ACTOR,
  READONLY_ACTOR,
  correctionMemory,
  createFakeGovernanceGateway,
} from './fake-gateway.js';

function seedMemories() {
  return [
    correctionMemory({
      memoryId: 'CM-0001',
      question: 'ACME 供应商所在城市',
      wrongAnswer: '北京',
      correction: '上海',
    }),
    correctionMemory({
      memoryId: 'CM-0002',
      question: '内部薪酬数据',
      wrongAnswer: '公开可查',
      correction: '该问题不在知识库覆盖范围内，拒绝回答',
      memoryType: '拒答',
    }),
    correctionMemory({
      memoryId: 'CM-0003',
      question: 'ACME 供应商所在城市',
      wrongAnswer: '广州',
      correction: '深圳',
      memoryStatus: '停用',
    }),
  ];
}

async function openDialog(
  controller: Awaited<ReturnType<typeof createCorrectionMemoryController>>,
  values: Record<string, string> = {},
): Promise<void> {
  const opened = await controller.invoke('actCorrectionAdd');
  expect(opened.ok).toBe(true);
  for (const [field, value] of Object.entries(values)) {
    controller.setDialogValue(field, value);
  }
}

const VALID_DRAFT: Record<string, string> = {
  question: '新纠错问题',
  wrongAnswer: '旧答案',
  correction: '新答案',
};

describe('纠错记忆控制器初始化与分页', () => {
  it('构造时按默认分页刷新，初始状态与屏幕规格一致', async () => {
    const fake = createFakeGovernanceGateway({ memories: seedMemories() });
    const controller = await createCorrectionMemoryController(fake.gateway);
    expect(controller.screen).toBe(CORRECTION_MEMORY_LIST_SCREEN);
    expect(fake.calls).toEqual([
      { method: 'listCorrectionMemories', input: { page: 1, pageSize: 20 } },
    ]);
    expect(controller.state()).toMatchObject({
      conditions: {},
      total: 3,
      page: 1,
      pageSize: 20,
      totalPages: 1,
      reuseQuestion: '',
      exportFormat: 'CSV',
    });
    expect(controller.state().dialog).toBeUndefined();
    expect(controller.state().selectedMemoryId).toBeUndefined();
    expect(controller.state().rows.map((row) => row.memoryId)).toEqual([
      'CM-0001',
      'CM-0002',
      'CM-0003',
    ]);
  });

  it('setPageSize 与 gotoPage 经网关重查并携带当前条件', async () => {
    const fake = createFakeGovernanceGateway({ memories: seedMemories() });
    const controller = await createCorrectionMemoryController(fake.gateway);
    controller.setCondition('memoryType', '纠错');
    await controller.setPageSize(1);
    expect(fake.calls[fake.calls.length - 1]).toEqual({
      method: 'listCorrectionMemories',
      input: { page: 1, pageSize: 1, memoryType: '纠错' },
    });
    expect(controller.state()).toMatchObject({ page: 1, pageSize: 1, total: 2, totalPages: 2 });
    expect(controller.state().rows.map((row) => row.memoryId)).toEqual(['CM-0001']);

    await controller.gotoPage(2);
    expect(fake.calls[fake.calls.length - 1]).toEqual({
      method: 'listCorrectionMemories',
      input: { page: 2, pageSize: 1, memoryType: '纠错' },
    });
    expect(controller.state().page).toBe(2);
    expect(controller.state().rows.map((row) => row.memoryId)).toEqual(['CM-0003']);
    expect(controller.state().total).toBe(2);
  });
});

describe('纠错记忆筛选条件、复用问题与导出格式', () => {
  it('三条筛选条件走枚举/可选文本校验并透传到查询命令', async () => {
    const fake = createFakeGovernanceGateway({ memories: seedMemories() });
    const controller = await createCorrectionMemoryController(fake.gateway);
    controller.setCondition('memoryType', '拒答');
    controller.setCondition('memoryStatus', '生效');
    controller.setCondition('keyword', '薪酬');
    expect(controller.state().conditions).toEqual({
      memoryType: '拒答',
      memoryStatus: '生效',
      keyword: '薪酬',
    });
    await controller.gotoPage(1);
    expect(fake.calls[fake.calls.length - 1]).toEqual({
      method: 'listCorrectionMemories',
      input: { page: 1, pageSize: 20, memoryType: '拒答', memoryStatus: '生效', keyword: '薪酬' },
    });
    expect(controller.state().rows.map((row) => row.memoryId)).toEqual(['CM-0002']);

    controller.setCondition('memoryType', '');
    controller.setCondition('memoryStatus', undefined);
    controller.setCondition('keyword', '   ');
    await controller.refresh(1);
    const lastInput = fake.calls[fake.calls.length - 1]?.input as Record<string, unknown>;
    expect(lastInput).toEqual({ page: 1, pageSize: 20 });
    expect('memoryType' in lastInput).toBe(false);
    expect('memoryStatus' in lastInput).toBe(false);
    expect('keyword' in lastInput).toBe(false);
  });

  it('枚举条件接受数组首项，非法枚举/非文本抛前置错误，未知字段忽略', async () => {
    const fake = createFakeGovernanceGateway({ memories: seedMemories() });
    const controller = await createCorrectionMemoryController(fake.gateway);
    controller.setCondition('memoryType', ['纠错', '拒答']);
    controller.setCondition('memoryStatus', ['停用']);
    expect(controller.state().conditions).toEqual({ memoryType: '纠错', memoryStatus: '停用' });

    expect(() => controller.setCondition('memoryType', '未知类型')).toThrow(
      '记忆类型取值不在模型枚举范围内',
    );
    expect(() => controller.setCondition('memoryStatus', '已删除')).toThrow(
      '记忆状态取值不在模型枚举范围内',
    );
    expect(() => controller.setCondition('keyword', 99)).toThrow('「keyword」必须是文本');
    controller.setCondition('unknownField' as never, 'ignored');
    expect(controller.state().conditions).toEqual({ memoryType: '纠错', memoryStatus: '停用' });

    controller.setCondition('memoryType', []);
    controller.setCondition('memoryStatus', []);
    expect(controller.state().conditions).toEqual({
      memoryType: undefined,
      memoryStatus: undefined,
    });
  });

  it('setReuseQuestion/setExportFormat/select 维护面板状态', async () => {
    const fake = createFakeGovernanceGateway({ memories: seedMemories() });
    const controller = await createCorrectionMemoryController(fake.gateway);
    controller.setReuseQuestion('ACME 供应商所在城市');
    expect(controller.state().reuseQuestion).toBe('ACME 供应商所在城市');
    controller.setExportFormat('XLSX');
    expect(controller.state().exportFormat).toBe('XLSX');
    expect(() => controller.setExportFormat('PDF')).toThrow('导出格式仅支持 XLSX 与 CSV');
    expect(controller.state().exportFormat).toBe('XLSX');

    controller.select('CM-0002');
    expect(controller.state().selectedMemoryId).toBe('CM-0002');
    controller.select(undefined);
    expect(controller.state().selectedMemoryId).toBeUndefined();
  });
});

describe('纠错记忆对话框生命周期与保存', () => {
  it('未打开对话框时 setDialogValue 抛错，closeDialog 为无副作用操作', async () => {
    const fake = createFakeGovernanceGateway({ memories: seedMemories() });
    const controller = await createCorrectionMemoryController(fake.gateway);
    expect(() => controller.setDialogValue('question', 'Q')).toThrow(
      '请先打开新增或编辑纠错记忆对话框',
    );
    controller.closeDialog();
    expect(controller.state().dialog).toBeUndefined();
  });

  it('actCorrectionAdd 打开带默认值的对话框，setDialogValue 逐字段更新，closeDialog 关闭', async () => {
    const fake = createFakeGovernanceGateway({ memories: seedMemories() });
    const controller = await createCorrectionMemoryController(fake.gateway);
    const opened = await controller.invoke('actCorrectionAdd');
    expect(opened).toEqual({
      actionId: 'actCorrectionAdd',
      ok: true,
      message: '已打开新增纠错记忆对话框',
    });
    expect(controller.state().dialog).toEqual({
      values: {
        memoryId: '',
        question: '',
        wrongAnswer: '',
        correction: '',
        memoryType: '纠错',
        memoryStatus: '生效',
      },
    });
    expect(fake.calls).toHaveLength(1);

    controller.setDialogValue('question', '新问题');
    expect(controller.state().dialog?.values).toMatchObject({
      question: '新问题',
      memoryType: '纠错',
      memoryStatus: '生效',
    });
    controller.closeDialog();
    expect(controller.state().dialog).toBeUndefined();
  });

  it('actCorrectionSave 未打开对话框时报前置错误且不调用端口', async () => {
    const fake = createFakeGovernanceGateway({ memories: seedMemories() });
    const controller = await createCorrectionMemoryController(fake.gateway);
    const result = await controller.invoke('actCorrectionSave');
    expect(result).toEqual({
      actionId: 'actCorrectionSave',
      ok: false,
      code: ERROR_CODES.REQUIRED_FIELD_MISSING,
      message: '请先打开新增或编辑纠错记忆对话框',
    });
    expect(fake.calls.map((call) => call.method)).toEqual(['listCorrectionMemories']);
  });

  it('保存前逐项校验必填文本、枚举与可选字段类型，失败时不调用保存端口且对话框保持打开', async () => {
    const fake = createFakeGovernanceGateway({ memories: seedMemories() });
    const controller = await createCorrectionMemoryController(fake.gateway);
    await openDialog(controller, VALID_DRAFT);

    controller.setDialogValue('question', '   ');
    let result = await controller.invoke('actCorrectionSave');
    expect(result).toMatchObject({ ok: false, code: ERROR_CODES.REQUIRED_FIELD_MISSING, message: '问题不能为空' });

    controller.setDialogValue('question', '新纠错问题');
    controller.setDialogValue('wrongAnswer', '');
    result = await controller.invoke('actCorrectionSave');
    expect(result).toMatchObject({ ok: false, message: '错误答案不能为空' });

    controller.setDialogValue('wrongAnswer', '旧答案');
    controller.setDialogValue('correction', '  ');
    result = await controller.invoke('actCorrectionSave');
    expect(result).toMatchObject({ ok: false, message: '纠正结果不能为空' });

    controller.setDialogValue('correction', '新答案');
    controller.setDialogValue('memoryType', '');
    result = await controller.invoke('actCorrectionSave');
    expect(result).toMatchObject({ ok: false, message: '记忆类型不能为空' });

    controller.setDialogValue('memoryType', '未知');
    result = await controller.invoke('actCorrectionSave');
    expect(result).toMatchObject({ ok: false, message: '记忆类型取值不在模型枚举范围内' });

    controller.setDialogValue('memoryType', '纠错');
    controller.setDialogValue('memoryStatus', '已删除');
    result = await controller.invoke('actCorrectionSave');
    expect(result).toMatchObject({ ok: false, message: '记忆状态取值不在模型枚举范围内' });

    controller.setDialogValue('memoryStatus', '生效');
    controller.setDialogValue('memoryId', 42 as never);
    result = await controller.invoke('actCorrectionSave');
    expect(result).toMatchObject({ ok: false, message: '「memoryId」必须是文本' });

    expect(fake.calls.some((call) => call.method === 'saveCorrectionMemory')).toBe(false);
    expect(controller.state().dialog).toBeDefined();
  });

  it('新增保存成功：省略空 memoryId、关闭对话框、选中新记忆并刷新列表', async () => {
    const fake = createFakeGovernanceGateway({ memories: [] });
    const controller = await createCorrectionMemoryController(fake.gateway);
    await openDialog(controller, VALID_DRAFT);
    const result = await controller.invoke('actCorrectionSave', { question: '表单值应被忽略' });
    expect(fake.calls[1]).toEqual({
      method: 'saveCorrectionMemory',
      input: {
        question: '新纠错问题',
        wrongAnswer: '旧答案',
        correction: '新答案',
        memoryType: '纠错',
        memoryStatus: '生效',
      },
    });
    const saved = fake.state.memories[0];
    expect(saved).toMatchObject({
      memoryId: 'CM-0001',
      question: '新纠错问题',
      wrongAnswer: '旧答案',
      correction: '新答案',
      memoryType: '纠错',
      memoryStatus: '生效',
      submitterId: 'gov-admin',
      submitterRole: 'ROLE-02',
    });
    expect(result).toEqual({
      actionId: 'actCorrectionSave',
      ok: true,
      message: '纠错记忆已保存：CM-0001',
      data: saved,
    });
    expect(controller.state().dialog).toBeUndefined();
    expect(controller.state().selectedMemoryId).toBe('CM-0001');
    expect(controller.state().lastSave).toEqual(saved);
    expect(controller.state().rows).toHaveLength(1);
    expect(fake.calls.map((call) => call.method)).toEqual([
      'listCorrectionMemories',
      'saveCorrectionMemory',
      'listCorrectionMemories',
    ]);
  });

  it('新增保存时空 memoryStatus 不入命令，由 Host 回落默认生效', async () => {
    const fake = createFakeGovernanceGateway({ memories: [] });
    const controller = await createCorrectionMemoryController(fake.gateway);
    await openDialog(controller, {
      ...VALID_DRAFT,
      memoryType: '拒答',
      memoryStatus: '',
    });
    const result = await controller.invoke('actCorrectionSave');
    const input = fake.calls[1]?.input as Record<string, unknown>;
    expect(input).toEqual({
      question: '新纠错问题',
      wrongAnswer: '旧答案',
      correction: '新答案',
      memoryType: '拒答',
    });
    expect('memoryStatus' in input).toBe(false);
    expect('memoryId' in input).toBe(false);
    expect(result.ok).toBe(true);
    expect(fake.state.memories[0]?.memoryStatus).toBe('生效');
  });

  it('编辑保存成功：带 memoryId 更新既有记忆并保留创建时间', async () => {
    const fake = createFakeGovernanceGateway({ memories: seedMemories() });
    const controller = await createCorrectionMemoryController(fake.gateway);
    await openDialog(controller, {
      memoryId: 'CM-0001',
      question: 'ACME 供应商所在城市',
      wrongAnswer: '错误旧址',
      correction: '正确新址',
      memoryType: '反馈',
      memoryStatus: '待复核',
    });
    const result = await controller.invoke('actCorrectionSave');
    expect(fake.calls[1]).toEqual({
      method: 'saveCorrectionMemory',
      input: {
        memoryId: 'CM-0001',
        question: 'ACME 供应商所在城市',
        wrongAnswer: '错误旧址',
        correction: '正确新址',
        memoryType: '反馈',
        memoryStatus: '待复核',
      },
    });
    expect(result).toMatchObject({
      actionId: 'actCorrectionSave',
      ok: true,
      message: '纠错记忆已保存：CM-0001',
    });
    const updated = fake.state.memories.find((memory) => memory.memoryId === 'CM-0001');
    expect(updated).toMatchObject({
      wrongAnswer: '错误旧址',
      correction: '正确新址',
      memoryType: '反馈',
      memoryStatus: '待复核',
      createdAt: '2027-01-02T00:00:00.000Z',
    });
    expect(updated?.updatedAt).toBe('2027-01-02T00:00:00.000Z');
    expect(controller.state().selectedMemoryId).toBe('CM-0001');
    expect(controller.state().dialog).toBeUndefined();
  });

  it('保存不存在的 memoryId 时返回 Host NOT_FOUND 原文，对话框不关闭', async () => {
    const fake = createFakeGovernanceGateway({ memories: seedMemories() });
    const controller = await createCorrectionMemoryController(fake.gateway);
    await openDialog(controller, { ...VALID_DRAFT, memoryId: 'CM-9999' });
    controller.select('CM-0001');
    const result = await controller.invoke('actCorrectionSave');
    expect(result).toEqual({
      actionId: 'actCorrectionSave',
      ok: false,
      code: ERROR_CODES.NOT_FOUND,
      message: '纠错记忆不存在或已删除',
    });
    expect(controller.state().dialog).toBeDefined();
    expect(controller.state().selectedMemoryId).toBe('CM-0001');
    expect(controller.state().lastSave).toBeUndefined();
    expect(fake.calls.map((call) => call.method)).toEqual([
      'listCorrectionMemories',
      'saveCorrectionMemory',
    ]);
  });
});

describe('纠错记忆停用、查询、复用与导出', () => {
  it('actCorrectionVoid 缺选中行时报错；选中后停用并刷新，停用后重复停用报前置错误', async () => {
    const fake = createFakeGovernanceGateway({ memories: seedMemories() });
    const controller = await createCorrectionMemoryController(fake.gateway);
    const missing = await controller.invoke('actCorrectionVoid', {});
    expect(missing).toEqual({
      actionId: 'actCorrectionVoid',
      ok: false,
      code: ERROR_CODES.REQUIRED_FIELD_MISSING,
      message: '请先在列表中选择一行纠错记忆',
    });

    controller.select('CM-0001');
    const voided = await controller.invoke('actCorrectionVoid', {});
    expect(fake.calls[1]).toEqual({
      method: 'voidCorrectionMemory',
      input: { memoryId: 'CM-0001' },
    });
    expect(fake.calls[2]?.method).toBe('listCorrectionMemories');
    expect(voided).toMatchObject({
      actionId: 'actCorrectionVoid',
      ok: true,
      message: '纠错记忆已停用：CM-0001',
    });
    expect(controller.state().lastVoid).toEqual(voided.data);
    expect(controller.state().selectedMemoryId).toBe('CM-0001');
    expect(fake.state.memories[0]).toMatchObject({
      memoryId: 'CM-0001',
      memoryStatus: '停用',
    });
    expect(controller.state().rows[0]?.memoryStatus).toBe('停用');

    const again = await controller.invoke('actCorrectionVoid', {});
    expect(again).toEqual({
      actionId: 'actCorrectionVoid',
      ok: false,
      code: ERROR_CODES.PRECONDITION_FAILED,
      message: '纠错记忆已停用',
    });
    expect(controller.state().lastVoid).toEqual(voided.data);
  });

  it('actCorrectionVoid 表单 memoryId 优先于选中行，空白回落选中行，非文本报错', async () => {
    const fake = createFakeGovernanceGateway({ memories: seedMemories() });
    const controller = await createCorrectionMemoryController(fake.gateway);
    controller.select('CM-0001');
    const overridden = await controller.invoke('actCorrectionVoid', { memoryId: 'CM-0002' });
    expect(fake.calls[1]?.input).toEqual({ memoryId: 'CM-0002' });
    expect(overridden).toMatchObject({ ok: true, message: '纠错记忆已停用：CM-0002' });
    expect(controller.state().selectedMemoryId).toBe('CM-0002');

    controller.select('CM-0001');
    const blank = await controller.invoke('actCorrectionVoid', { memoryId: '   ' });
    expect(fake.calls[3]?.input).toEqual({ memoryId: 'CM-0001' });
    expect(blank).toMatchObject({ ok: true, message: '纠错记忆已停用：CM-0001' });

    controller.select('CM-0001');
    const invalid = await controller.invoke('actCorrectionVoid', { memoryId: 42 });
    expect(invalid).toEqual({
      actionId: 'actCorrectionVoid',
      ok: false,
      code: ERROR_CODES.REQUIRED_FIELD_MISSING,
      message: '「memoryId」必须是文本',
    });

    const notFound = await controller.invoke('actCorrectionVoid', { memoryId: 'CM-9999' });
    expect(notFound).toEqual({
      actionId: 'actCorrectionVoid',
      ok: false,
      code: ERROR_CODES.NOT_FOUND,
      message: '纠错记忆不存在或已删除',
    });
  });

  it('actCorrectionQuery 按当前分页与条件重查并返回中文文案', async () => {
    const fake = createFakeGovernanceGateway({ memories: seedMemories() });
    const controller = await createCorrectionMemoryController(fake.gateway);
    const all = await controller.invoke('actCorrectionQuery');
    expect(all).toMatchObject({
      actionId: 'actCorrectionQuery',
      ok: true,
      message: '查询完成：共 3 条，第 1/1 页',
    });
    expect(all.data).toEqual({
      rows: fake.state.memories,
      total: 3,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });
    expect(fake.calls[fake.calls.length - 1]).toEqual({
      method: 'listCorrectionMemories',
      input: { page: 1, pageSize: 20 },
    });

    controller.setCondition('memoryType', '拒答');
    const filtered = await controller.invoke('actCorrectionQuery');
    expect(filtered.message).toBe('查询完成：共 1 条，第 1/1 页');
    expect(controller.state().rows.map((row) => row.memoryId)).toEqual(['CM-0002']);
  });

  it('actCorrectionReuse 优先取表单问题，其次取状态复用问题；空问题报前置错误', async () => {
    const fake = createFakeGovernanceGateway({ memories: seedMemories() });
    const controller = await createCorrectionMemoryController(fake.gateway);
    const empty = await controller.invoke('actCorrectionReuse', {});
    expect(empty).toEqual({
      actionId: 'actCorrectionReuse',
      ok: false,
      code: ERROR_CODES.REQUIRED_FIELD_MISSING,
      message: '请输入用于复用测试的问题',
    });
    expect(fake.calls.some((call) => call.method === 'reuseCorrectionMemory')).toBe(false);

    controller.setReuseQuestion('   ');
    const blankState = await controller.invoke('actCorrectionReuse', {});
    expect(blankState).toMatchObject({
      ok: false,
      code: ERROR_CODES.REQUIRED_FIELD_MISSING,
      message: '请输入用于复用测试的问题',
    });

    const invalid = await controller.invoke('actCorrectionReuse', { reuseQuestion: 5 });
    expect(invalid).toEqual({
      actionId: 'actCorrectionReuse',
      ok: false,
      code: ERROR_CODES.REQUIRED_FIELD_MISSING,
      message: '「reuseQuestion」必须是文本',
    });
  });

  it('actCorrectionReuse 分别产生采用纠错、触发拒答与无命中决策并累计复用次数', async () => {
    const fake = createFakeGovernanceGateway({ memories: seedMemories() });
    const controller = await createCorrectionMemoryController(fake.gateway);
    controller.setReuseQuestion('ACME 供应商所在城市');
    const corrected = await controller.invoke('actCorrectionReuse', {});
    expect(fake.calls[1]).toEqual({
      method: 'reuseCorrectionMemory',
      input: { question: 'ACME 供应商所在城市' },
    });
    expect(corrected).toMatchObject({
      actionId: 'actCorrectionReuse',
      ok: true,
      message:
        '复用决策：采用纠错（命中 CM-0001，score=2）；命中纠错记忆 CM-0001（重叠分 2），采用纠正结果',
    });
    expect(controller.state().lastReuse).toEqual(corrected.data);
    expect(fake.state.memories.find((memory) => memory.memoryId === 'CM-0001')?.reuseCount).toBe(1);

    const refused = await controller.invoke('actCorrectionReuse', { reuseQuestion: '内部薪酬数据' });
    expect(fake.calls[2]?.input).toEqual({ question: '内部薪酬数据' });
    expect(refused).toMatchObject({
      ok: true,
      message:
        '复用决策：触发拒答（命中 CM-0002，score=1）；命中拒答记忆 CM-0002（重叠分 1），触发拒答',
    });
    const refusedDecision = refused.data as { action: string; answerHint?: string };
    expect(refusedDecision.action).toBe('触发拒答');
    expect(refusedDecision.answerHint).toBe('该问题不在知识库覆盖范围内，拒绝回答');
    expect(fake.state.memories.find((memory) => memory.memoryId === 'CM-0002')?.reuseCount).toBe(1);

    const missed = await controller.invoke('actCorrectionReuse', { reuseQuestion: '完全无关的问题' });
    expect(fake.calls[3]?.input).toEqual({ question: '完全无关的问题' });
    expect(missed).toMatchObject({
      actionId: 'actCorrectionReuse',
      ok: true,
      message: '复用决策：无命中；未命中生效纠错记忆，按默认策略处理',
    });
    expect(missed.data).toMatchObject({
      question: '完全无关的问题',
      action: '无命中',
      reason: '未命中生效纠错记忆，按默认策略处理',
    });
    expect((missed.data as { hit?: unknown }).hit).toBeUndefined();
  });

  it('actCorrectionReuse 表单问题为空白时回落状态复用问题', async () => {
    const fake = createFakeGovernanceGateway({ memories: seedMemories() });
    const controller = await createCorrectionMemoryController(fake.gateway);
    controller.setReuseQuestion('内部薪酬数据');
    const result = await controller.invoke('actCorrectionReuse', { reuseQuestion: '   ' });
    expect(fake.calls[1]).toEqual({
      method: 'reuseCorrectionMemory',
      input: { question: '内部薪酬数据' },
    });
    expect(result.ok).toBe(true);
    expect(result.message).toContain('触发拒答');
  });

  it('actCorrectionReuse 端口异常返回失败结果且不覆盖最近决策', async () => {
    const fake = createFakeGovernanceGateway({ memories: seedMemories() });
    const controller = await createCorrectionMemoryController(fake.gateway);
    fake.failOn(
      'reuseCorrectionMemory',
      new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, '复用问题参数非法'),
    );
    const failed = await controller.invoke('actCorrectionReuse', { reuseQuestion: 'ACME 供应商所在城市' });
    expect(failed).toEqual({
      actionId: 'actCorrectionReuse',
      ok: false,
      code: ERROR_CODES.INVALID_QUERY_PARAM,
      message: '复用问题参数非法',
    });
    expect(controller.state().lastReuse).toBeUndefined();
  });

  it('actCorrectionExport 默认面板格式并支持表单临时覆盖与非法格式校验', async () => {
    const fake = createFakeGovernanceGateway({ memories: seedMemories() });
    const controller = await createCorrectionMemoryController(fake.gateway);
    const first = await controller.invoke('actCorrectionExport', {});
    expect(fake.calls[1]).toEqual({
      method: 'exportGovernanceReport',
      input: { reportId: 'REP-SUPP-S9-03', format: 'CSV' },
    });
    expect(first).toMatchObject({
      actionId: 'actCorrectionExport',
      ok: true,
      message: '已导出纠错记忆台账（CSV）：REP-SUPP-S9-03.csv，共 3 行',
    });
    expect(first.data).toMatchObject({
      reportId: 'REP-SUPP-S9-03',
      reportName: '纠错记忆台账',
      format: 'CSV',
      fileName: 'REP-SUPP-S9-03.csv',
      mimeType: 'text/csv',
      rowCount: 3,
    });
    expect(controller.state().lastExport).toEqual(first.data);

    controller.setExportFormat('XLSX');
    const second = await controller.invoke('actCorrectionExport', {});
    expect(fake.calls[2]?.input).toEqual({ reportId: 'REP-SUPP-S9-03', format: 'XLSX' });
    expect(second.message).toBe('已导出纠错记忆台账（XLSX）：REP-SUPP-S9-03.xlsx，共 3 行');

    const overridden = await controller.invoke('actCorrectionExport', { format: 'CSV' });
    expect(overridden.message).toBe('已导出纠错记忆台账（CSV）：REP-SUPP-S9-03.csv，共 3 行');
    expect(controller.state().exportFormat).toBe('XLSX');

    const blank = await controller.invoke('actCorrectionExport', { format: '  ' });
    expect(fake.calls[4]?.input).toEqual({ reportId: 'REP-SUPP-S9-03', format: 'XLSX' });
    expect(blank.ok).toBe(true);

    const invalid = await controller.invoke('actCorrectionExport', { format: 'PDF' });
    expect(invalid).toEqual({
      actionId: 'actCorrectionExport',
      ok: false,
      code: ERROR_CODES.REQUIRED_FIELD_MISSING,
      message: '导出格式仅支持 XLSX 与 CSV',
    });
    const nonText = await controller.invoke('actCorrectionExport', { format: 7 });
    expect(nonText.message).toBe('「format」必须是文本');
  });
});

describe('纠错记忆控制器权限与未知行动点', () => {
  it('无权限主体六个行动点全部被拒绝且不打开对话框、不触发端口调用', async () => {
    const fake = createFakeGovernanceGateway({ actor: NO_PERMISSION_ACTOR, memories: seedMemories() });
    const controller = await createCorrectionMemoryController(fake.gateway);
    const expected: Record<string, string> = {
      actCorrectionAdd: '缺少执行「纠错记忆维护与复用」所需的权限',
      actCorrectionSave: '缺少执行「纠错记忆维护与复用」所需的权限',
      actCorrectionVoid: '缺少执行「纠错记忆维护与复用」所需的权限',
      actCorrectionQuery: '缺少执行「治理观测总览与台账查询」所需的权限',
      actCorrectionReuse: '缺少执行「纠错记忆维护与复用」所需的权限',
      actCorrectionExport: '缺少执行「治理观测报表导出」所需的权限',
    };
    for (const [actionId, message] of Object.entries(expected)) {
      const result = await controller.invoke(actionId, {
        reuseQuestion: 'ACME 供应商所在城市',
        memoryId: 'CM-0001',
      });
      expect(result).toEqual({
        actionId,
        ok: false,
        code: ERROR_CODES.PERMISSION_DENIED,
        message,
      });
    }
    expect(controller.state().dialog).toBeUndefined();
    expect(fake.calls).toEqual([
      { method: 'listCorrectionMemories', input: { page: 1, pageSize: 20 } },
    ]);
  });

  it('只读角色可查询与导出，但维护类行动点被拒绝', async () => {
    const fake = createFakeGovernanceGateway({ actor: READONLY_ACTOR, memories: seedMemories() });
    const controller = await createCorrectionMemoryController(fake.gateway);
    expect((await controller.invoke('actCorrectionQuery')).ok).toBe(true);
    expect((await controller.invoke('actCorrectionExport')).ok).toBe(true);
    for (const actionId of ['actCorrectionAdd', 'actCorrectionSave', 'actCorrectionVoid', 'actCorrectionReuse']) {
      expect(await controller.invoke(actionId, { memoryId: 'CM-0001' })).toMatchObject({
        ok: false,
        code: ERROR_CODES.PERMISSION_DENIED,
        message: '缺少执行「纠错记忆维护与复用」所需的权限',
      });
    }
    expect(fake.calls.some((call) => call.method === 'reuseCorrectionMemory')).toBe(false);
    expect(fake.calls.some((call) => call.method === 'voidCorrectionMemory')).toBe(false);
  });

  it('未知行动点返回 NOT_FOUND 文案', async () => {
    const fake = createFakeGovernanceGateway({ memories: seedMemories() });
    const controller = await createCorrectionMemoryController(fake.gateway);
    const result = await controller.invoke('actCorrectionUnknown');
    expect(result).toEqual({
      actionId: 'actCorrectionUnknown',
      ok: false,
      code: ERROR_CODES.NOT_FOUND,
      message: '操作点不存在于当前界面',
    });
  });
});
