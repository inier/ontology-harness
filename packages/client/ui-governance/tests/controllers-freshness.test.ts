import { describe, expect, it } from 'vitest';
import { DomainError, ERROR_CODES } from '@ontology-harness/contracts';
import { createKnowledgeFreshnessController } from '../src/controllers/freshness.js';
import { KNOWLEDGE_FRESHNESS_LIST_SCREEN } from '../src/screens/knowledge-freshness-list.js';
import {
  NO_PERMISSION_ACTOR,
  READONLY_ACTOR,
  createFakeGovernanceGateway,
  freshnessAsset,
  refreshView,
  runTasksView,
  scanResult,
} from './fake-gateway.js';

function seedAssets() {
  return [
    freshnessAsset({ assetId: 'DOC-1', docCode: 'DOC-1', assetName: '供应商说明.pdf', kbCode: 'KB-1' }),
    freshnessAsset({
      assetId: 'DOC-2',
      docCode: 'DOC-2',
      assetName: '备件目录.pdf',
      kbCode: 'KB-1',
      status: '待刷新',
      staleReason: '过期未刷新',
    }),
    freshnessAsset({
      assetId: 'CHK-3',
      assetType: '分块',
      docCode: undefined,
      assetName: '采购条款分块',
      kbCode: 'KB-2',
      status: '未标注',
      missingData: true,
    }),
  ];
}

describe('知识保鲜清单控制器初始化与分页', () => {
  it('构造时按默认分页刷新，初始状态与屏幕规格一致', async () => {
    const fake = createFakeGovernanceGateway({ assets: seedAssets() });
    const controller = await createKnowledgeFreshnessController(fake.gateway);
    expect(controller.screen).toBe(KNOWLEDGE_FRESHNESS_LIST_SCREEN);
    expect(fake.calls).toEqual([
      { method: 'listFreshnessAssets', input: { page: 1, pageSize: 20 } },
    ]);
    expect(controller.state()).toMatchObject({
      conditions: {},
      total: 3,
      page: 1,
      pageSize: 20,
      totalPages: 1,
      exportFormat: 'CSV',
    });
    expect(controller.state().rows.map((row) => row.assetId)).toEqual(['DOC-1', 'DOC-2', 'CHK-3']);
    expect(controller.state().selectedAssetId).toBeUndefined();
  });

  it('setPageSize 从第 1 页重查，gotoPage 携带当前条件查指定页', async () => {
    const fake = createFakeGovernanceGateway({ assets: seedAssets() });
    const controller = await createKnowledgeFreshnessController(fake.gateway);
    await controller.setPageSize(2);
    expect(fake.calls[fake.calls.length - 1]).toEqual({
      method: 'listFreshnessAssets',
      input: { page: 1, pageSize: 2 },
    });
    expect(controller.state()).toMatchObject({ page: 1, pageSize: 2, totalPages: 2 });
    expect(controller.state().rows.map((row) => row.assetId)).toEqual(['DOC-1', 'DOC-2']);

    await controller.gotoPage(2);
    expect(fake.calls[fake.calls.length - 1]).toEqual({
      method: 'listFreshnessAssets',
      input: { page: 2, pageSize: 2 },
    });
    expect(controller.state()).toMatchObject({ page: 2, pageSize: 2, total: 3 });
    expect(controller.state().rows.map((row) => row.assetId)).toEqual(['CHK-3']);
  });

  it('刷新结果回写分页字段（以服务端返回的 page/pageSize/totalPages 为准）', async () => {
    const fake = createFakeGovernanceGateway({ assets: seedAssets() });
    const controller = await createKnowledgeFreshnessController(fake.gateway);
    controller.setCondition('assetType', '文档');
    await controller.gotoPage(5);
    expect(fake.calls[fake.calls.length - 1]).toEqual({
      method: 'listFreshnessAssets',
      input: { page: 5, pageSize: 20, assetType: '文档' },
    });
    expect(controller.state()).toMatchObject({ page: 5, total: 2, totalPages: 1 });
    expect(controller.state().rows).toEqual([]);
  });
});

describe('知识保鲜清单条件与导出格式', () => {
  it('四条查询条件走枚举/可选文本校验并透传到列表命令', async () => {
    const fake = createFakeGovernanceGateway({ assets: seedAssets() });
    const controller = await createKnowledgeFreshnessController(fake.gateway);
    controller.setCondition('assetType', '文档');
    controller.setCondition('status', '待刷新');
    controller.setCondition('keyword', '备件');
    controller.setCondition('kbCode', 'KB-1');
    expect(controller.state().conditions).toEqual({
      assetType: '文档',
      status: '待刷新',
      keyword: '备件',
      kbCode: 'KB-1',
    });
    await controller.gotoPage(1);
    expect(fake.calls[fake.calls.length - 1]).toEqual({
      method: 'listFreshnessAssets',
      input: {
        page: 1,
        pageSize: 20,
        assetType: '文档',
        status: '待刷新',
        keyword: '备件',
        kbCode: 'KB-1',
      },
    });
    expect(controller.state().rows.map((row) => row.assetId)).toEqual(['DOC-2']);

    controller.setCondition('assetType', '');
    controller.setCondition('status', undefined);
    controller.setCondition('keyword', '   ');
    controller.setCondition('kbCode', null);
    expect(controller.state().conditions).toEqual({
      assetType: undefined,
      status: undefined,
      keyword: undefined,
      kbCode: undefined,
    });
    await controller.refresh(1);
    const lastInput = fake.calls[fake.calls.length - 1]?.input as Record<string, unknown>;
    expect(lastInput).toEqual({ page: 1, pageSize: 20 });
    expect('assetType' in lastInput).toBe(false);
    expect('status' in lastInput).toBe(false);
  });

  it('枚举条件接受数组首项与未标注状态，非法枚举/非文本抛前置错误', async () => {
    const fake = createFakeGovernanceGateway({ assets: seedAssets() });
    const controller = await createKnowledgeFreshnessController(fake.gateway);
    controller.setCondition('assetType', ['分块', '文档']);
    controller.setCondition('status', ['未标注']);
    expect(controller.state().conditions).toEqual({ assetType: '分块', status: '未标注' });

    expect(() => controller.setCondition('assetType', '未知类型')).toThrow(
      '资产类型取值不在模型枚举范围内',
    );
    expect(() => controller.setCondition('status', '已删除')).toThrow(
      '保鲜状态取值不在模型枚举范围内',
    );
    expect(() => controller.setCondition('keyword', 42)).toThrow('「keyword」必须是文本');
    expect(() => controller.setCondition('kbCode', 7)).toThrow('「kbCode」必须是文本');
    controller.setCondition('unknownField' as never, 'ignored');
    expect(controller.state().conditions).toEqual({ assetType: '分块', status: '未标注' });

    controller.setCondition('assetType', []);
    controller.setCondition('status', []);
    expect(controller.state().conditions).toEqual({
      assetType: undefined,
      status: undefined,
    });
  });

  it('setExportFormat 只接受 XLSX/CSV，select 支持清空选中', async () => {
    const fake = createFakeGovernanceGateway({ assets: seedAssets() });
    const controller = await createKnowledgeFreshnessController(fake.gateway);
    controller.setExportFormat('XLSX');
    expect(controller.state().exportFormat).toBe('XLSX');
    expect(() => controller.setExportFormat('PDF')).toThrow('导出格式仅支持 XLSX 与 CSV');
    expect(controller.state().exportFormat).toBe('XLSX');

    controller.select('DOC-1');
    expect(controller.state().selectedAssetId).toBe('DOC-1');
    controller.select(undefined);
    expect(controller.state().selectedAssetId).toBeUndefined();
  });
});

describe('知识保鲜清单行动点', () => {
  it('actFreshnessQuery 按当前分页与条件重查并返回中文文案', async () => {
    const fake = createFakeGovernanceGateway({ assets: seedAssets() });
    const controller = await createKnowledgeFreshnessController(fake.gateway);
    const result = await controller.invoke('actFreshnessQuery');
    expect(result).toMatchObject({
      actionId: 'actFreshnessQuery',
      ok: true,
      message: '查询完成：共 3 条，第 1/1 页',
    });
    expect(result.data).toEqual({
      rows: fake.state.assets,
      total: 3,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });
    expect(fake.calls[fake.calls.length - 1]).toEqual({
      method: 'listFreshnessAssets',
      input: { page: 1, pageSize: 20 },
    });

    controller.setCondition('keyword', '采购');
    const filtered = await controller.invoke('actFreshnessQuery');
    expect(filtered.message).toBe('查询完成：共 1 条，第 1/1 页');
    expect(controller.state().rows.map((row) => row.assetId)).toEqual(['CHK-3']);
  });

  it('actFreshnessScan 扫描后记录结果并刷新列表', async () => {
    const fake = createFakeGovernanceGateway({ assets: seedAssets() });
    const controller = await createKnowledgeFreshnessController(fake.gateway);
    fake.state.scan = scanResult({
      scannedCount: 4,
      freshCount: 1,
      pendingCount: 1,
      expiredCount: 1,
      unlabeledCount: 1,
      updatedAssetIds: ['DOC-2'],
    });
    const result = await controller.invoke('actFreshnessScan');
    expect(result).toEqual({
      actionId: 'actFreshnessScan',
      ok: true,
      message: '保鲜扫描完成：扫描 4 项，新鲜 1、待刷新 1、已过期 1、未标注 1',
      data: fake.state.scan,
    });
    expect(fake.calls.slice(1).map((call) => call.method)).toEqual([
      'scanFreshness',
      'listFreshnessAssets',
    ]);
    expect(fake.calls[1]?.input).toEqual({});
    expect(controller.state().lastScan).toEqual(fake.state.scan);
  });

  it('actFreshnessRefresh 缺选中行时报前置错误且不触发刷新调用', async () => {
    const fake = createFakeGovernanceGateway({ assets: seedAssets() });
    const controller = await createKnowledgeFreshnessController(fake.gateway);
    const result = await controller.invoke('actFreshnessRefresh', {});
    expect(result).toEqual({
      actionId: 'actFreshnessRefresh',
      ok: false,
      code: ERROR_CODES.REQUIRED_FIELD_MISSING,
      message: '请先在列表中选择一行知识资产',
    });
    expect(fake.calls).toEqual([{ method: 'listFreshnessAssets', input: { page: 1, pageSize: 20 } }]);
  });

  it('actFreshnessRefresh 用选中行标识并附加当前行资产类型，提交后刷新列表', async () => {
    const fake = createFakeGovernanceGateway({ assets: seedAssets() });
    const controller = await createKnowledgeFreshnessController(fake.gateway);
    fake.state.refresh = refreshView({
      task: {
        refreshTaskId: 'RFT-0009',
        docCode: 'DOC-1',
        kbCode: 'KB-1',
        triggerType: '人工',
        refreshScope: '重新解析',
        taskStatus: '执行中',
        attemptCount: 1,
        assetIds: ['DOC-1'],
      },
      affectedAssetCount: 2,
      assetIds: ['DOC-1', 'DOC-2'],
    });
    controller.select('DOC-1');
    const result = await controller.invoke('actFreshnessRefresh', {});
    expect(fake.calls[1]).toEqual({
      method: 'refreshFreshness',
      input: { assetId: 'DOC-1', assetType: '文档' },
    });
    expect(fake.calls[2]?.method).toBe('listFreshnessAssets');
    expect(result).toEqual({
      actionId: 'actFreshnessRefresh',
      ok: true,
      message: '已提交刷新任务 RFT-0009（重新解析，执行中），影响资产 2 项',
      data: fake.state.refresh,
    });
    expect(controller.state().lastRefresh).toEqual(fake.state.refresh);
  });

  it('actFreshnessRefresh 表单 assetId 优先于选中行；行不在当前列表时不带 assetType', async () => {
    const fake = createFakeGovernanceGateway({ assets: seedAssets() });
    const controller = await createKnowledgeFreshnessController(fake.gateway);
    controller.select('DOC-1');
    await controller.invoke('actFreshnessRefresh', { assetId: 'DOC-2' });
    expect(fake.calls[1]).toEqual({
      method: 'refreshFreshness',
      input: { assetId: 'DOC-2', assetType: '文档' },
    });

    await controller.invoke('actFreshnessRefresh', { assetId: 'DOC-X' });
    expect(fake.calls[3]).toEqual({
      method: 'refreshFreshness',
      input: { assetId: 'DOC-X' },
    });
    expect('assetType' in (fake.calls[3]?.input as Record<string, unknown>)).toBe(false);

    await controller.invoke('actFreshnessRefresh', { assetId: '   ' });
    expect(fake.calls[5]).toEqual({
      method: 'refreshFreshness',
      input: { assetId: 'DOC-1', assetType: '文档' },
    });

    const invalid = await controller.invoke('actFreshnessRefresh', { assetId: 42 });
    expect(invalid).toEqual({
      actionId: 'actFreshnessRefresh',
      ok: false,
      code: ERROR_CODES.REQUIRED_FIELD_MISSING,
      message: '「assetId」必须是文本',
    });
  });

  it('actFreshnessRunTasks 执行刷新任务并记录统计，随后刷新列表', async () => {
    const fake = createFakeGovernanceGateway({ assets: seedAssets() });
    const controller = await createKnowledgeFreshnessController(fake.gateway);
    fake.state.run = runTasksView({ refreshedCount: 2, failedCount: 1, skippedCount: 3 });
    const result = await controller.invoke('actFreshnessRunTasks');
    expect(fake.calls[1]).toEqual({ method: 'runRefreshTasks', input: {} });
    expect(fake.calls[2]?.method).toBe('listFreshnessAssets');
    expect(result).toEqual({
      actionId: 'actFreshnessRunTasks',
      ok: true,
      message: '刷新任务执行完成：刷新 2 项、失败 1 项、跳过 3 项',
      data: fake.state.run,
    });
    expect(controller.state().lastRun).toEqual(fake.state.run);
  });

  it('actFreshnessExport 默认用面板格式，表单 format 可临时覆盖且不回写状态', async () => {
    const fake = createFakeGovernanceGateway({ assets: seedAssets() });
    const controller = await createKnowledgeFreshnessController(fake.gateway);
    const first = await controller.invoke('actFreshnessExport', {});
    expect(fake.calls[1]).toEqual({
      method: 'exportGovernanceReport',
      input: { reportId: 'REP-SUPP-S9-02', format: 'CSV' },
    });
    expect(first).toMatchObject({
      actionId: 'actFreshnessExport',
      ok: true,
      message: '已导出知识保鲜清单（CSV）：REP-SUPP-S9-02.csv，共 3 行',
    });
    expect(first.data).toMatchObject({
      reportId: 'REP-SUPP-S9-02',
      reportName: '知识保鲜清单',
      format: 'CSV',
      fileName: 'REP-SUPP-S9-02.csv',
      mimeType: 'text/csv',
      rowCount: 3,
    });
    expect(controller.state().lastExport).toEqual(first.data);

    controller.setExportFormat('XLSX');
    const second = await controller.invoke('actFreshnessExport', {});
    expect(fake.calls[2]).toEqual({
      method: 'exportGovernanceReport',
      input: { reportId: 'REP-SUPP-S9-02', format: 'XLSX' },
    });
    expect(second.message).toBe('已导出知识保鲜清单（XLSX）：REP-SUPP-S9-02.xlsx，共 3 行');

    const overridden = await controller.invoke('actFreshnessExport', { format: 'CSV' });
    expect(overridden.message).toBe('已导出知识保鲜清单（CSV）：REP-SUPP-S9-02.csv，共 3 行');
    expect(controller.state().exportFormat).toBe('XLSX');

    const blank = await controller.invoke('actFreshnessExport', { format: '   ' });
    expect(fake.calls[4]).toEqual({
      method: 'exportGovernanceReport',
      input: { reportId: 'REP-SUPP-S9-02', format: 'XLSX' },
    });
    expect(blank.ok).toBe(true);

    const invalid = await controller.invoke('actFreshnessExport', { format: 'PDF' });
    expect(invalid).toEqual({
      actionId: 'actFreshnessExport',
      ok: false,
      code: ERROR_CODES.REQUIRED_FIELD_MISSING,
      message: '导出格式仅支持 XLSX 与 CSV',
    });
    const nonText = await controller.invoke('actFreshnessExport', { format: 7 });
    expect(nonText).toEqual({
      actionId: 'actFreshnessExport',
      ok: false,
      code: ERROR_CODES.REQUIRED_FIELD_MISSING,
      message: '「format」必须是文本',
    });
  });
});

describe('知识保鲜清单权限与异常边界', () => {
  it('无权限主体五个行动点全部被拒绝且不触发任何端口调用', async () => {
    const fake = createFakeGovernanceGateway({ actor: NO_PERMISSION_ACTOR, assets: seedAssets() });
    const controller = await createKnowledgeFreshnessController(fake.gateway);
    const expected: Record<string, string> = {
      actFreshnessQuery: '缺少执行「治理观测总览与台账查询」所需的权限',
      actFreshnessScan: '缺少执行「知识保鲜校验与刷新」所需的权限',
      actFreshnessRefresh: '缺少执行「知识保鲜校验与刷新」所需的权限',
      actFreshnessRunTasks: '缺少执行「知识保鲜校验与刷新」所需的权限',
      actFreshnessExport: '缺少执行「治理观测报表导出」所需的权限',
    };
    for (const [actionId, message] of Object.entries(expected)) {
      const result = await controller.invoke(actionId, { assetId: 'DOC-1' });
      expect(result).toEqual({
        actionId,
        ok: false,
        code: ERROR_CODES.PERMISSION_DENIED,
        message,
      });
    }
    expect(fake.calls).toEqual([
      { method: 'listFreshnessAssets', input: { page: 1, pageSize: 20 } },
    ]);
  });

  it('只读角色可查询与导出，但保鲜刷新类命令被拒绝', async () => {
    const fake = createFakeGovernanceGateway({ actor: READONLY_ACTOR, assets: seedAssets() });
    const controller = await createKnowledgeFreshnessController(fake.gateway);
    const query = await controller.invoke('actFreshnessQuery');
    expect(query.ok).toBe(true);
    const exported = await controller.invoke('actFreshnessExport');
    expect(exported.ok).toBe(true);
    const scan = await controller.invoke('actFreshnessScan');
    expect(scan).toMatchObject({
      ok: false,
      code: ERROR_CODES.PERMISSION_DENIED,
      message: '缺少执行「知识保鲜校验与刷新」所需的权限',
    });
    expect(fake.calls.some((call) => call.method === 'scanFreshness')).toBe(false);
  });

  it('端口异常折为失败结果：DomainError 保留 code，非 DomainError 折成 PRECONDITION_FAILED', async () => {
    const fake = createFakeGovernanceGateway({ assets: seedAssets() });
    const controller = await createKnowledgeFreshnessController(fake.gateway);
    fake.failOn(
      'refreshFreshness',
      new DomainError(ERROR_CODES.NOT_FOUND, '知识资产不存在或已删除', { assetId: 'DOC-1' }),
    );
    controller.select('DOC-1');
    const notFound = await controller.invoke('actFreshnessRefresh');
    expect(notFound).toEqual({
      actionId: 'actFreshnessRefresh',
      ok: false,
      code: ERROR_CODES.NOT_FOUND,
      message: '知识资产不存在或已删除',
    });
    expect(controller.state().lastRefresh).toBeUndefined();

    fake.failOn('listFreshnessAssets', new Error('列表端口异常'));
    const queryFailed = await controller.invoke('actFreshnessQuery');
    expect(queryFailed).toEqual({
      actionId: 'actFreshnessQuery',
      ok: false,
      code: ERROR_CODES.PRECONDITION_FAILED,
      message: '列表端口异常',
    });
  });

  it('未知行动点返回 NOT_FOUND 文案', async () => {
    const fake = createFakeGovernanceGateway({ assets: seedAssets() });
    const controller = await createKnowledgeFreshnessController(fake.gateway);
    const result = await controller.invoke('actFreshnessUnknown');
    expect(result).toEqual({
      actionId: 'actFreshnessUnknown',
      ok: false,
      code: ERROR_CODES.NOT_FOUND,
      message: '操作点不存在于当前界面',
    });
  });
});
