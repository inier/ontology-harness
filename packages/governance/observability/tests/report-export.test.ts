import { describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  REP_SUPP_S9_01_GOVERNANCE_DASHBOARD,
  REP_SUPP_S9_02_FRESHNESS_LIST,
  REP_SUPP_S9_03_CORRECTION_MEMORY,
  type FreshnessAssetView,
} from '@ontology-harness/contracts';
import { GovernanceMetricsService } from '../src/services/metrics-service.js';
import { GovernanceReportService } from '../src/services/report-export-service.js';
import {
  ROLE_ADMIN,
  assetView,
  codeOf,
  createRecordingFreshnessPort,
  decodeBase64Text,
  detailsOf,
  memoryRecord,
  messageOf,
  readZipParts,
  storeWithMemories,
} from './helpers.js';

const NOW = '2027-01-02T00:00:00.000Z';

function serviceOf(freshnessPort?: ReturnType<typeof createRecordingFreshnessPort>, store = storeWithMemories()) {
  const metrics = new GovernanceMetricsService({ store });
  return new GovernanceReportService({
    store,
    metrics,
    ...(freshnessPort === undefined ? {} : { freshnessPort }),
  });
}

function assetsOf(count: number, start = 1): FreshnessAssetView[] {
  return Array.from({ length: count }, (_, index) =>
    assetView({
      assetId: `DOC-${String(start + index).padStart(4, '0')}`,
      docCode: `DOC-${String(start + index).padStart(4, '0')}`,
      assetName: `文档${start + index}.pdf`,
    }),
  );
}

describe('REP-SUPP-S9-01 治理总览导出', () => {
  it('CSV：UTF-8 BOM + CRLF，表头为中文列标签，六项指标布尔转是/否、缺省降级说明为空', () => {
    const report = serviceOf().exportReport({ reportId: 'REP-SUPP-S9-01', format: 'CSV', now: NOW });
    expect(report).toMatchObject({
      reportId: 'REP-SUPP-S9-01',
      reportName: '治理总览',
      format: 'CSV',
      fileName: 'REP-SUPP-S9-01.csv',
      mimeType: 'text/csv;charset=utf-8',
      rowCount: 6,
      sourceRef: '工单 10012',
      generatedAt: NOW,
    });
    const text = decodeBase64Text(report.contentBase64);
    expect(report.byteLength).toBe(Buffer.byteLength(text, 'utf8'));
    expect(text.startsWith('\uFEFF')).toBe(true);
    const body = text.slice(1);
    expect(body.endsWith('\r\n')).toBe(true);
    const lines = body.slice(0, -2).split('\r\n');
    expect(lines).toHaveLength(7);
    expect(lines[0]).toBe(REP_SUPP_S9_01_GOVERNANCE_DASHBOARD.columnLabels.join(','));
    expect(lines[1]).toContain('ontology-scale,本体规模与版本数,0,');
    expect(lines[1]?.endsWith(',否,D1 本体只读端口未装配，本体规模与校验缺口按 0 降级')).toBe(true);
    expect(lines[4]?.startsWith('interception,')).toBe(true);
    expect(lines[4]?.endsWith(',是,D4 拒答策略端口未装配，拒答次数按 0 降级')).toBe(true);
    expect(lines[6]?.startsWith('version-drift,')).toBe(true);
    expect(lines[6]?.endsWith(',否,D1 本体只读端口未装配，本体规模与校验缺口按 0 降级；D2 知识保鲜端口未装配，保鲜/置信度/漂移指标按 0 降级；D4 应用能力绑定端口未装配，受影响应用数按 0 降级')).toBe(true);
  });

  it('XLSX：最小 OOXML 包结构完整，工作表含中文表头与六行指标，字节可复现', () => {
    const service = serviceOf();
    const report = service.exportReport({ reportId: 'REP-SUPP-S9-01', format: 'XLSX', now: NOW });
    expect(report).toMatchObject({
      format: 'XLSX',
      fileName: 'REP-SUPP-S9-01.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      rowCount: 6,
      sourceRef: '工单 10012',
    });
    const bytes = Buffer.from(report.contentBase64, 'base64');
    expect(bytes.length).toBe(report.byteLength);
    const parts = readZipParts(bytes);
    expect([...parts.keys()]).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/worksheets/sheet1.xml',
    ]);
    expect(parts.get('xl/workbook.xml')).toContain('<sheet name="治理总览" sheetId="1" r:id="rId1"/>');
    const sheet = parts.get('xl/worksheets/sheet1.xml') ?? '';
    expect(sheet).toContain(`<t>${REP_SUPP_S9_01_GOVERNANCE_DASHBOARD.columnLabels[0]}</t>`);
    expect(sheet).toContain('<t>指标标识</t>');
    expect(sheet).toContain('<t>ontology-scale</t>');
    expect(sheet).toContain('<t>version-drift</t>');
    expect(sheet.match(/<row r="\d+">/g)).toHaveLength(7);
    expect(sheet).toContain('<v>0</v>');
    expect(sheet).toContain('<t>是</t>');
    expect(sheet).toContain('<t>否</t>');
    const again = service.exportReport({ reportId: 'REP-SUPP-S9-01', format: 'XLSX', now: NOW });
    expect(again.contentBase64).toBe(report.contentBase64);
  });
});

describe('REP-SUPP-S9-02 知识保鲜清单导出', () => {
  it('按每页 100 条循环拉取直到 totalPages，导出全部资产行', () => {
    const port = createRecordingFreshnessPort();
    const all = assetsOf(205);
    port.pageResponder = (input) => {
      const page = input.page ?? 1;
      const pageSize = input.pageSize ?? 20;
      const start = (page - 1) * pageSize;
      return {
        rows: all.slice(start, start + pageSize),
        total: all.length,
        page,
        pageSize,
        totalPages: Math.ceil(all.length / pageSize),
      };
    };
    const report = serviceOf(port).exportReport({ reportId: 'REP-SUPP-S9-02', format: 'CSV', now: NOW });
    expect(port.calls.listAssets).toEqual([
      { page: 1, pageSize: 100 },
      { page: 2, pageSize: 100 },
      { page: 3, pageSize: 100 },
    ]);
    expect(report).toMatchObject({
      reportId: 'REP-SUPP-S9-02',
      reportName: '知识保鲜清单',
      fileName: 'REP-SUPP-S9-02.csv',
      rowCount: 205,
      sourceRef: '工单 10012',
    });
    const lines = decodeBase64Text(report.contentBase64).slice(1).split('\r\n');
    expect(lines[0]).toBe(REP_SUPP_S9_02_FRESHNESS_LIST.columnLabels.join(','));
    expect(lines[1]).toContain('文档,DOC-0001,文档1.pdf,KB-0001,DOC-0001,新鲜');
    expect(lines[205]).toContain('文档,DOC-0205');
  });

  it('分页提前返回空行时停止循环，避免死循环', () => {
    const port = createRecordingFreshnessPort();
    port.pageResponder = (input) => ({
      rows: [],
      total: 0,
      page: input.page ?? 1,
      pageSize: input.pageSize ?? 20,
      totalPages: 5,
    });
    const report = serviceOf(port).exportReport({ reportId: 'REP-SUPP-S9-02', format: 'XLSX', now: NOW });
    expect(port.calls.listAssets).toEqual([{ page: 1, pageSize: 100 }]);
    expect(report.rowCount).toBe(0);
    const parts = readZipParts(Buffer.from(report.contentBase64, 'base64'));
    expect(parts.get('xl/workbook.xml')).toContain('<sheet name="知识保鲜清单"');
    const sheet = parts.get('xl/worksheets/sheet1.xml') ?? '';
    expect(sheet.match(/<row r="\d+">/g)).toHaveLength(1);
    expect(sheet).toContain('<t>资产类型</t>');
    expect(sheet).toContain('<t>Schema 摘要</t>');
  });

  it('D2 保鲜端口未装配时导出报前置条件失败并指明 GOV-04', () => {
    expect(codeOf(() => serviceOf().exportReport({ reportId: 'REP-SUPP-S9-02', format: 'CSV' }))).toBe(
      ERROR_CODES.PRECONDITION_FAILED,
    );
    expect(messageOf(() => serviceOf().exportReport({ reportId: 'REP-SUPP-S9-02', format: 'CSV' }))).toBe(
      'D2 知识保鲜端口未装配，无法导出知识保鲜清单',
    );
    expect(detailsOf(() => serviceOf().exportReport({ reportId: 'REP-SUPP-S9-02', format: 'CSV' }))).toEqual({
      behaviorRef: 'GOV-04',
    });
  });

  it('多页 XLSX 行数与资产一致且可选字段缺省为空单元格', () => {
    const port = createRecordingFreshnessPort();
    const all = [
      assetView({ assetId: 'DOC-0001', docCode: 'DOC-0001', lastVerifiedAt: '2027-01-01T00:00:00.000Z' }),
      assetView({ assetType: '分块', assetId: 'CHK-0001', assetName: 'DOC-0001#1', docCode: 'DOC-0001', status: '未标注', missingData: true, verifiedAtCaliber: '无' }),
    ];
    port.pageResponder = (input) => ({
      rows: all,
      total: all.length,
      page: input.page ?? 1,
      pageSize: input.pageSize ?? 20,
      totalPages: 1,
    });
    const report = serviceOf(port).exportReport({ reportId: 'REP-SUPP-S9-02', format: 'XLSX', now: NOW });
    expect(report.rowCount).toBe(2);
    const sheet = readZipParts(Buffer.from(report.contentBase64, 'base64')).get('xl/worksheets/sheet1.xml') ?? '';
    expect(sheet.match(/<row r="\d+">/g)).toHaveLength(3);
    expect(sheet).toContain('<t>CHK-0001</t>');
    expect(sheet).toContain('<t>未标注</t>');
  });
});

describe('REP-SUPP-S9-03 纠错记忆台账导出', () => {
  function store() {
    return storeWithMemories(
      memoryRecord({
        memoryId: 'CM-0002',
        id: 'b',
        question: '内部薪酬数据',
        wrongAnswer: '保密',
        correction: '拒绝回答',
        memoryType: '拒答',
        memoryStatus: '待复核',
        submitterId: 'user-2',
        submitterRole: 'ROLE-04',
        reuseCount: 2,
        lastReusedAt: NOW,
      }),
      memoryRecord({
        memoryId: 'CM-0001',
        id: 'a',
        question: '含,逗号与"引号"\n换行的问题',
        wrongAnswer: '错误答案',
        correction: '正确答案',
        memoryType: '纠错',
        memoryStatus: '生效',
        submitterId: 'user-1',
        submitterRole: 'ROLE-02',
        reuseCount: 0,
        ontologyReleaseId: 'REL-1',
        schemaDigest: 'digest-1',
      }),
    );
  }

  it('CSV 按 memoryId 升序导出，复杂字段按 RFC4180 加引号并转义', () => {
    const report = serviceOf(undefined, store()).exportReport({
      reportId: 'REP-SUPP-S9-03',
      format: 'CSV',
      now: NOW,
    });
    expect(report).toMatchObject({
      reportId: 'REP-SUPP-S9-03',
      reportName: '纠错记忆台账',
      fileName: 'REP-SUPP-S9-03.csv',
      rowCount: 2,
      sourceRef: '工单 10012',
    });
    const body = decodeBase64Text(report.contentBase64).slice(1);
    expect(body.split('\r\n')[0]).toBe(REP_SUPP_S9_03_CORRECTION_MEMORY.columnLabels.join(','));
    expect(body.indexOf('CM-0001')).toBeGreaterThan(-1);
    expect(body.indexOf('CM-0001')).toBeLessThan(body.indexOf('CM-0002'));
    expect(body).toContain('"含,逗号与""引号""\n换行的问题"');
    expect(body).toContain('CM-0001,');
    expect(body).toContain(',user-1,ROLE-02,0,,');
    expect(body).toContain(',user-2,ROLE-04,2,2027-01-02T00:00:00.000Z,');
  });

  it('XLSX 表头使用中文列标签，内容按列对齐且字节可复现', () => {
    const report = serviceOf(undefined, store()).exportReport({
      reportId: 'REP-SUPP-S9-03',
      format: 'XLSX',
      now: NOW,
    });
    const bytes = Buffer.from(report.contentBase64, 'base64');
    const parts = readZipParts(bytes);
    expect(parts.get('xl/workbook.xml')).toContain('<sheet name="纠错记忆台账"');
    const sheet = parts.get('xl/worksheets/sheet1.xml') ?? '';
    expect(sheet).toContain(`<t>${REP_SUPP_S9_03_CORRECTION_MEMORY.columnLabels[0]}</t>`);
    expect(sheet).toContain('<t>记忆标识</t>');
    expect(sheet).toContain('<t>CM-0001</t>');
    expect(sheet).toContain('<t>CM-0002</t>');
    expect(sheet).toContain('<t>拒答</t>');
    expect(sheet).toContain('<v>2</v>');
    expect(sheet.match(/<row r="\d+">/g)).toHaveLength(3);
    const again = serviceOf(undefined, store()).exportReport({
      reportId: 'REP-SUPP-S9-03',
      format: 'XLSX',
      now: NOW,
    });
    expect(again.contentBase64).toBe(report.contentBase64);
  });
});

describe('治理报表导出参数校验', () => {
  it('未知报表标识与不支持的格式报 INVALID_QUERY_PARAM 并带明细', () => {
    const service = serviceOf();
    expect(codeOf(() => service.exportReport({ reportId: 'REP-01' as never, format: 'CSV' }))).toBe(
      ERROR_CODES.INVALID_QUERY_PARAM,
    );
    expect(messageOf(() => service.exportReport({ reportId: 'REP-01' as never, format: 'CSV' }))).toBe(
      '未知的治理观测报表标识',
    );
    expect(detailsOf(() => service.exportReport({ reportId: 'REP-01' as never, format: 'CSV' }))).toEqual({
      attribute: 'reportId',
      value: 'REP-01',
    });
    expect(messageOf(() => service.exportReport({ reportId: 'REP-SUPP-S9-01', format: 'PDF' as never }))).toBe(
      '不支持的治理报表导出格式',
    );
    expect(detailsOf(() => service.exportReport({ reportId: 'REP-SUPP-S9-01', format: 'PDF' as never }))).toEqual({
      attribute: 'format',
      value: 'PDF',
    });
  });

  it('未传 now 时使用当前时间作为 generatedAt', () => {
    const report = serviceOf().exportReport({ reportId: 'REP-SUPP-S9-01', format: 'CSV' });
    expect(Date.parse(report.generatedAt)).not.toBeNaN();
  });

  it('角色权限与行为映射在导出服务外由 API 守卫，本服务不修改台账', () => {
    const store = storeWithMemories(memoryRecord({ memoryId: 'CM-0001' }));
    const service = serviceOf(undefined, store);
    service.exportReport({ reportId: 'REP-SUPP-S9-03', format: 'CSV', now: NOW });
    expect(store.correctionMemories.list()).toHaveLength(1);
    expect(ROLE_ADMIN.roles).toContain('ROLE-02');
  });
});
