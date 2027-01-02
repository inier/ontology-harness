import { describe, expect, it } from 'vitest';
import {
  CORRECTION_MEMORY_STATUSES,
  CORRECTION_MEMORY_TYPES,
  ERROR_CODES,
  FRESHNESS_ASSET_TYPES,
  FRESHNESS_STATUSES,
  FRESHNESS_UNLABELED,
  GOVERNANCE_REPORT_IDS,
  type ToolDefinitionLike,
} from '@ontology-harness/contracts';
import { GovernanceApi } from '../src/api/governance-api.js';
import {
  GOVERNANCE_TOOL_OUTPUT_SCHEMA,
  adaptGovernanceTool,
  renderGovernanceToolValue,
} from '../src/api/tool-adapter.js';
import { createGovernanceTools } from '../src/api/tools.js';
import type { CorrectionMemoryRecord } from '../src/models/correction-memory.js';
import {
  ROLE_ADMIN,
  assetView,
  codeOf,
  createRecordingFreshnessPort,
  detailsOf,
  emptySnapshot,
  memoryRecord,
  messageOf,
  storeWithMemories,
} from './helpers.js';

const NOW = '2027-01-02T00:00:00.000Z';

function toolMap(tools: readonly ToolDefinitionLike[]): Map<string, ToolDefinitionLike> {
  return new Map(tools.map((tool) => [tool.name, tool]));
}

function withPorts(records: CorrectionMemoryRecord[] = []) {
  const store = storeWithMemories(...records);
  const freshness = createRecordingFreshnessPort(emptySnapshot());
  freshness.pageResponder = (input) => ({
    rows: [assetView()],
    total: 1,
    page: input.page ?? 1,
    pageSize: input.pageSize ?? 20,
    totalPages: 1,
  });
  const api = new GovernanceApi(store, { freshnessPort: freshness });
  const tools = toolMap(createGovernanceTools(api, ROLE_ADMIN));
  return { api, freshness, tools, store };
}

function expectToolError(
  action: () => unknown,
  code: string,
  message: string,
  details: Record<string, unknown>,
): void {
  expect(codeOf(action)).toBe(code);
  expect(messageOf(action)).toBe(message);
  expect(detailsOf(action)).toEqual(details);
}

describe('createGovernanceTools 元数据台账', () => {
  const { tools } = withPorts();

  it('6 个工具名称、行为编号与参数定义与契约一致', () => {
    expect([...tools.keys()]).toEqual([
      'gov_dashboard_query',
      'gov_freshness_list',
      'gov_report_export',
      'gov_correction_save',
      'gov_correction_query',
      'gov_correction_reuse',
    ]);
    const expected: Record<string, { behaviorRef: string; required: string[] }> = {
      gov_dashboard_query: { behaviorRef: 'GOV-01', required: [] },
      gov_freshness_list: { behaviorRef: 'GOV-01', required: [] },
      gov_report_export: { behaviorRef: 'GOV-04', required: ['reportId', 'format'] },
      gov_correction_save: {
        behaviorRef: 'GOV-03',
        required: ['question', 'wrongAnswer', 'correction', 'memoryType'],
      },
      gov_correction_query: { behaviorRef: 'GOV-01', required: [] },
      gov_correction_reuse: { behaviorRef: 'GOV-03', required: ['question'] },
    };
    for (const [name, meta] of Object.entries(expected)) {
      const tool = tools.get(name);
      expect(tool, name).toBeDefined();
      expect(tool?.behaviorRef, name).toBe(meta.behaviorRef);
      expect(tool?.description.length, name).toBeGreaterThan(0);
      const parameters = tool?.parameters as {
        type: string;
        properties: Record<string, unknown>;
        required: string[];
      };
      expect(parameters.type).toBe('object');
      expect(parameters.required).toEqual(meta.required);
      expect(tool?.output.schema).toEqual(GOVERNANCE_TOOL_OUTPUT_SCHEMA);
      expect(typeof tool?.execute).toBe('function');
    }
  });

  it('枚举属性完整：保鲜状态含「未标注」、报表号与格式枚举齐全', () => {
    const freshnessList = tools.get('gov_freshness_list')?.parameters as {
      properties: Record<string, { enum?: string[] }>;
    };
    expect(freshnessList.properties.assetType?.enum).toEqual([...FRESHNESS_ASSET_TYPES]);
    expect(freshnessList.properties.status?.enum).toEqual([...FRESHNESS_STATUSES, FRESHNESS_UNLABELED]);
    expect(Object.keys(freshnessList.properties)).toEqual([
      'assetType',
      'status',
      'kbCode',
      'keyword',
      'page',
      'pageSize',
    ]);
    const report = tools.get('gov_report_export')?.parameters as {
      properties: Record<string, { enum?: string[] }>;
    };
    expect(report.properties.reportId?.enum).toEqual([...GOVERNANCE_REPORT_IDS]);
    expect(report.properties.format?.enum).toEqual(['CSV', 'XLSX']);
    const save = tools.get('gov_correction_save')?.parameters as {
      properties: Record<string, { enum?: string[] }>;
    };
    expect(save.properties.memoryType?.enum).toEqual([...CORRECTION_MEMORY_TYPES]);
    expect(save.properties.memoryStatus?.enum).toEqual([...CORRECTION_MEMORY_STATUSES]);
    expect(Object.keys(save.properties)).toEqual([
      'memoryId',
      'question',
      'wrongAnswer',
      'correction',
      'memoryType',
      'memoryStatus',
      'ontologyReleaseId',
      'schemaDigest',
      'sourceDocCode',
      'sourceChunkCode',
    ]);
    const query = tools.get('gov_correction_query')?.parameters as {
      properties: Record<string, { enum?: string[] }>;
    };
    expect(query.properties.memoryType?.enum).toEqual([...CORRECTION_MEMORY_TYPES]);
    expect(query.properties.memoryStatus?.enum).toEqual([...CORRECTION_MEMORY_STATUSES]);
    expect(Object.keys(query.properties)).toEqual([
      'memoryType',
      'memoryStatus',
      'keyword',
      'page',
      'pageSize',
    ]);
    const reuse = tools.get('gov_correction_reuse')?.parameters as {
      properties: Record<string, unknown>;
    };
    expect(Object.keys(reuse.properties)).toEqual(['question', 'limit']);
  });
});

describe('gov_dashboard_query 与 gov_freshness_list', () => {
  it('gov_dashboard_query 支持 now 覆盖与非法 now 报错', () => {
    const { tools } = withPorts();
    const tool = tools.get('gov_dashboard_query');
    const withNow = tool?.handler({ now: '2027-05-05T00:00:00.000Z' }) as { generatedAt: string };
    expect(withNow.generatedAt).toBe('2027-05-05T00:00:00.000Z');
    const fallback = tool?.handler({}) as { generatedAt: string };
    expect(fallback.generatedAt).toBe(ROLE_ADMIN.now);
    const withNull = tool?.handler({ now: null }) as { generatedAt: string };
    expect(withNull.generatedAt).toBe(ROLE_ADMIN.now);
    expectToolError(
      () => tool?.handler({ now: 123 }),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '工具参数「now」必须是字符串',
      { attribute: 'now' },
    );
  });

  it('gov_freshness_list 透传过滤与分页参数，缺省省略未传字段', () => {
    const { tools, freshness } = withPorts();
    const tool = tools.get('gov_freshness_list');
    const paged = tool?.handler({
      assetType: '对象实例',
      status: '未标注',
      kbCode: 'KB-0001',
      keyword: '供应商',
      page: 2,
      pageSize: 10,
    }) as { total: number; page: number; pageSize: number };
    expect(paged.total).toBe(1);
    expect(paged.page).toBe(2);
    expect(paged.pageSize).toBe(10);
    expect(freshness.calls.listAssets[0]).toEqual({
      assetType: '对象实例',
      status: '未标注',
      kbCode: 'KB-0001',
      keyword: '供应商',
      page: 2,
      pageSize: 10,
    });
    tool?.handler({});
    expect(freshness.calls.listAssets[1]).toEqual({});
    tool?.handler({ kbCode: null, keyword: undefined });
    expect(freshness.calls.listAssets[2]).toEqual({});
  });

  it('gov_freshness_list 非法枚举与类型报错', () => {
    const { tools } = withPorts();
    const tool = tools.get('gov_freshness_list');
    expectToolError(
      () => tool?.handler({ assetType: '未知类型' }),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '工具参数「assetType」取值不在模型枚举范围内',
      { attribute: 'assetType' },
    );
    expectToolError(
      () => tool?.handler({ status: '未知状态' }),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '工具参数「status」取值不在模型枚举范围内',
      { attribute: 'status' },
    );
    expectToolError(
      () => tool?.handler({ kbCode: 1 }),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '工具参数「kbCode」必须是字符串',
      { attribute: 'kbCode' },
    );
    expectToolError(
      () => tool?.handler({ keyword: false }),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '工具参数「keyword」必须是字符串',
      { attribute: 'keyword' },
    );
    expectToolError(
      () => tool?.handler({ page: '1' }),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '工具参数「page」必须是数字',
      { attribute: 'page' },
    );
    expectToolError(
      () => tool?.handler({ pageSize: Number.NaN }),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '工具参数「pageSize」必须是数字',
      { attribute: 'pageSize' },
    );
  });

  it('D2 端口未装配时保鲜清单工具报前置条件并带行为引用', () => {
    const api = new GovernanceApi(storeWithMemories());
    const tools = toolMap(createGovernanceTools(api, ROLE_ADMIN));
    expectToolError(
      () => tools.get('gov_freshness_list')?.handler({}),
      ERROR_CODES.PRECONDITION_FAILED,
      'D2 知识保鲜端口未装配',
      { behaviorRef: 'GOV-01' },
    );
  });
});

describe('gov_report_export', () => {
  it('必填与枚举校验按参数顺序报错', () => {
    const { tools } = withPorts();
    const tool = tools.get('gov_report_export');
    expectToolError(
      () => tool?.handler({}),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '工具参数「reportId」必须是非空字符串',
      { attribute: 'reportId' },
    );
    expectToolError(
      () => tool?.handler({ reportId: 'REP-UNKNOWN', format: 'CSV' }),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '工具参数「reportId」取值不在模型枚举范围内',
      { attribute: 'reportId' },
    );
    expectToolError(
      () => tool?.handler({ reportId: 'REP-SUPP-S9-01' }),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '工具参数「format」必须是非空字符串',
      { attribute: 'format' },
    );
    expectToolError(
      () => tool?.handler({ reportId: 'REP-SUPP-S9-01', format: 'PDF' }),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '工具参数「format」取值不在模型枚举范围内',
      { attribute: 'format' },
    );
    expectToolError(
      () => tool?.handler({ reportId: 'REP-SUPP-S9-01', format: 'CSV', now: 1 }),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '工具参数「now」必须是字符串',
      { attribute: 'now' },
    );
  });

  it('导出纠错台账 CSV 与总览 XLSX，now 透传', () => {
    const { tools } = withPorts([memoryRecord({ memoryId: 'CM-0001' })]);
    const tool = tools.get('gov_report_export');
    const csv = tool?.handler({
      reportId: 'REP-SUPP-S9-03',
      format: 'CSV',
      now: NOW,
    }) as { reportId: string; rowCount: number; generatedAt: string; format: string };
    expect(csv.reportId).toBe('REP-SUPP-S9-03');
    expect(csv.rowCount).toBe(1);
    expect(csv.generatedAt).toBe(NOW);
    expect(csv.format).toBe('CSV');
    const xlsx = tool?.handler({ reportId: 'REP-SUPP-S9-01', format: 'XLSX' }) as {
      reportId: string;
      rowCount: number;
      format: string;
      generatedAt: string;
    };
    expect(xlsx.reportId).toBe('REP-SUPP-S9-01');
    expect(xlsx.rowCount).toBe(6);
    expect(xlsx.format).toBe('XLSX');
    expect(xlsx.generatedAt).toBe(ROLE_ADMIN.now);
  });

  it('导出保鲜清单在 D2 未装配时报前置条件（行为 GOV-04）', () => {
    const api = new GovernanceApi(storeWithMemories());
    const tools = toolMap(createGovernanceTools(api, ROLE_ADMIN));
    expectToolError(
      () => tools.get('gov_report_export')?.handler({ reportId: 'REP-SUPP-S9-02', format: 'CSV' }),
      ERROR_CODES.PRECONDITION_FAILED,
      'D2 知识保鲜端口未装配，无法导出知识保鲜清单',
      { behaviorRef: 'GOV-04' },
    );
  });
});

describe('gov_correction_save', () => {
  it('必填、枚举与可选字段类型校验', () => {
    const { tools } = withPorts();
    const tool = tools.get('gov_correction_save');
    expectToolError(
      () => tool?.handler({}),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '工具参数「memoryType」必须是非空字符串',
      { attribute: 'memoryType' },
    );
    expectToolError(
      () => tool?.handler({ memoryType: '未知', question: 'q', wrongAnswer: 'w', correction: 'c' }),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '工具参数「memoryType」取值不在模型枚举范围内',
      { attribute: 'memoryType' },
    );
    expectToolError(
      () =>
        tool?.handler({
          memoryType: '纠错',
          memoryStatus: '已删除',
          question: 'q',
          wrongAnswer: 'w',
          correction: 'c',
        }),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '工具参数「memoryStatus」取值不在模型枚举范围内',
      { attribute: 'memoryStatus' },
    );
    expectToolError(
      () =>
        tool?.handler({
          memoryType: '纠错',
          memoryId: 5,
          question: 'q',
          wrongAnswer: 'w',
          correction: 'c',
        }),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '工具参数「memoryId」必须是字符串',
      { attribute: 'memoryId' },
    );
    for (const optionalKey of [
      'ontologyReleaseId',
      'schemaDigest',
      'sourceDocCode',
      'sourceChunkCode',
    ]) {
      expectToolError(
        () =>
          tool?.handler({
            memoryType: '纠错',
            question: 'q',
            wrongAnswer: 'w',
            correction: 'c',
            [optionalKey]: 7,
          }),
        ERROR_CODES.REQUIRED_FIELD_MISSING,
        `工具参数「${optionalKey}」必须是字符串`,
        { attribute: optionalKey },
      );
    }
    const base = { memoryType: '纠错', wrongAnswer: 'w', correction: 'c' };
    expectToolError(
      () => tool?.handler(base),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '工具参数「question」必须是非空字符串',
      { attribute: 'question' },
    );
    expectToolError(
      () => tool?.handler({ ...base, question: 'q', correction: '   ' }),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '工具参数「correction」必须是非空字符串',
      { attribute: 'correction' },
    );
    expectToolError(
      () => tool?.handler({ ...base, question: 'q', wrongAnswer: '' }),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '工具参数「wrongAnswer」必须是非空字符串',
      { attribute: 'wrongAnswer' },
    );
  });

  it('新增（含可选字段）与更新主路径，更新不存在编号报 NOT_FOUND', () => {
    const { tools, api } = withPorts();
    const tool = tools.get('gov_correction_save');
    const created = tool?.handler({
      question: ' ACME 供应商所在城市 ',
      wrongAnswer: ' 北京 ',
      correction: ' 上海 ',
      memoryType: '纠错',
      ontologyReleaseId: 'REL-1',
      schemaDigest: 'DIGEST-1',
      sourceDocCode: 'DOC-1',
      sourceChunkCode: 'CHUNK-1',
    }) as Record<string, unknown>;
    expect(created.memoryId).toBe('CM-0001');
    expect(created.question).toBe('ACME 供应商所在城市');
    expect(created.wrongAnswer).toBe('北京');
    expect(created.correction).toBe('上海');
    expect(created.memoryType).toBe('纠错');
    expect(created.memoryStatus).toBe('生效');
    expect(created.ontologyReleaseId).toBe('REL-1');
    expect(created.schemaDigest).toBe('DIGEST-1');
    expect(created.sourceDocCode).toBe('DOC-1');
    expect(created.sourceChunkCode).toBe('CHUNK-1');
    expect(created.submitterId).toBe('gov-admin');
    expect(created.submitterRole).toBe('ROLE-02');
    expect(created.reuseCount).toBe(0);
    expect(api.listCorrectionMemories(ROLE_ADMIN).total).toBe(1);

    const updated = tool?.handler({
      memoryId: 'CM-0001',
      question: 'ACME 供应商所在城市',
      wrongAnswer: '北京',
      correction: '杭州',
      memoryType: '反馈',
      memoryStatus: '待复核',
    }) as Record<string, unknown>;
    expect(updated.memoryId).toBe('CM-0001');
    expect(updated.correction).toBe('杭州');
    expect(updated.memoryType).toBe('反馈');
    expect(updated.memoryStatus).toBe('待复核');
    expect(updated.ontologyReleaseId).toBe('REL-1');
    expect(updated.schemaDigest).toBe('DIGEST-1');
    expect(updated.sourceDocCode).toBe('DOC-1');
    expect(updated.sourceChunkCode).toBe('CHUNK-1');
    expect(updated.createdAt).toBe(created.createdAt);

    expectToolError(
      () =>
        tool?.handler({
          memoryId: 'CM-0404',
          question: 'q',
          wrongAnswer: 'w',
          correction: 'c',
          memoryType: '纠错',
        }),
      ERROR_CODES.NOT_FOUND,
      '纠错记忆不存在或已删除',
      { memoryId: 'CM-0404' },
    );
  });
});

describe('gov_correction_query 与 gov_correction_reuse', () => {
  it('gov_correction_query 透传过滤与分页，非法参数报错', () => {
    const { tools, store } = withPorts();
    const tool = tools.get('gov_correction_query');
    store.correctionMemories.insert(memoryRecord({ memoryId: 'CM-0001', question: 'ACME 供应商所在城市' }));
    store.correctionMemories.insert(
      memoryRecord({ memoryId: 'CM-0002', memoryType: '拒答', question: '内部薪酬数据' }),
    );
    store.correctionMemories.insert(
      memoryRecord({ memoryId: 'CM-0003', memoryStatus: '停用', question: 'ACME 停用记录' }),
    );
    const all = tool?.handler({}) as { total: number; rows: unknown[] };
    expect(all.total).toBe(3);
    expect(all.rows).toHaveLength(3);
    const filtered = tool?.handler({
      memoryType: '拒答',
      memoryStatus: '生效',
      keyword: '薪酬',
      page: 1,
      pageSize: 1,
    }) as { total: number; rows: Array<{ memoryId: string }>; page: number; pageSize: number };
    expect(filtered.total).toBe(1);
    expect(filtered.rows[0]?.memoryId).toBe('CM-0002');
    expect(filtered.page).toBe(1);
    expect(filtered.pageSize).toBe(1);
    const keywordOnly = tool?.handler({ keyword: '  acme  ' }) as { total: number };
    expect(keywordOnly.total).toBe(2);
    const paged = tool?.handler({ page: 2, pageSize: 2 }) as {
      rows: Array<{ memoryId: string }>;
      totalPages: number;
    };
    expect(paged.rows).toHaveLength(1);
    expect(paged.totalPages).toBe(2);
    tool?.handler({ memoryType: null, memoryStatus: undefined, keyword: null, page: null, pageSize: null });

    expectToolError(
      () => tool?.handler({ memoryType: '未知' }),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '工具参数「memoryType」取值不在模型枚举范围内',
      { attribute: 'memoryType' },
    );
    expectToolError(
      () => tool?.handler({ memoryStatus: '未知' }),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '工具参数「memoryStatus」取值不在模型枚举范围内',
      { attribute: 'memoryStatus' },
    );
    expectToolError(
      () => tool?.handler({ keyword: 1 }),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '工具参数「keyword」必须是字符串',
      { attribute: 'keyword' },
    );
    expectToolError(
      () => tool?.handler({ page: '1' }),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '工具参数「page」必须是数字',
      { attribute: 'page' },
    );
    expectToolError(
      () => tool?.handler({ pageSize: '1' }),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '工具参数「pageSize」必须是数字',
      { attribute: 'pageSize' },
    );
    expectToolError(
      () => tool?.handler({ page: 0 }),
      ERROR_CODES.INVALID_QUERY_PARAM,
      '页码必须是大于等于 1 的整数',
      { behaviorRef: 'GOV-01', attribute: 'page', value: 0 },
    );
    expectToolError(
      () => tool?.handler({ pageSize: 101 }),
      ERROR_CODES.INVALID_QUERY_PARAM,
      '每页条数不得超过 100',
      { behaviorRef: 'GOV-01', attribute: 'pageSize', value: 101 },
    );
  });

  it('gov_correction_reuse 校验 question 与 limit，并给出三类决策', () => {
    const { tools, api } = withPorts();
    const save = tools.get('gov_correction_save');
    const reuse = tools.get('gov_correction_reuse');
    expectToolError(
      () => reuse?.handler({}),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '工具参数「question」必须是非空字符串',
      { attribute: 'question' },
    );
    expectToolError(
      () => reuse?.handler({ question: '   ' }),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '工具参数「question」必须是非空字符串',
      { attribute: 'question' },
    );
    expectToolError(
      () => reuse?.handler({ question: 'ACME', limit: '2' }),
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      '工具参数「limit」必须是数字',
      { attribute: 'limit' },
    );
    expect((reuse?.handler({ question: 'ACME', limit: 1 }) as { action: string }).action).toBe('无命中');

    save?.handler({
      question: 'ACME 供应商所在城市',
      wrongAnswer: '北京',
      correction: '上海',
      memoryType: '纠错',
    });
    save?.handler({
      question: '内部薪酬数据',
      wrongAnswer: '已公开',
      correction: '该问题不在知识库覆盖范围内，拒绝回答',
      memoryType: '拒答',
    });

    const corrected = reuse?.handler({ question: 'ACME 供应商在哪个城市' }) as {
      action: string;
      answerHint: string;
      reason: string;
      sourceRef: string;
      hit: { memory: { memoryId: string }; score: number };
    };
    expect(corrected.action).toBe('采用纠错');
    expect(corrected.hit.memory.memoryId).toBe('CM-0001');
    expect(corrected.answerHint).toBe('上海');
    expect(corrected.reason).toContain('CM-0001');
    expect(corrected.sourceRef).toContain('工单 10012');

    const refused = reuse?.handler({ question: '内部薪酬数据', limit: 2 }) as {
      action: string;
      answerHint: string;
      hit: { memory: { memoryId: string } };
    };
    expect(refused.action).toBe('触发拒答');
    expect(refused.hit.memory.memoryId).toBe('CM-0002');
    expect(refused.answerHint).toBe('该问题不在知识库覆盖范围内，拒绝回答');

    const missed = reuse?.handler({ question: '无关问题', limit: 3 }) as {
      action: string;
      hit?: unknown;
      reason: string;
    };
    expect(missed.action).toBe('无命中');
    expect(missed.hit).toBeUndefined();
    expect(missed.reason).toBe('未命中生效纠错记忆，按默认策略处理');

    expect(api.listCorrectionMemories(ROLE_ADMIN).rows.find((row) => row.memoryId === 'CM-0001')?.reuseCount).toBe(1);
    expect(api.listCorrectionMemories(ROLE_ADMIN).rows.find((row) => row.memoryId === 'CM-0002')?.reuseCount).toBe(1);
  });
});

describe('adaptGovernanceTool 输出契约', () => {
  it('execute 异步返回 lossless 值：剔除 undefined 键、Uint8Array 转数组', async () => {
    const tool = adaptGovernanceTool({
      name: 'demo_tool',
      description: '演示',
      behaviorRef: 'GOV-01',
      parameters: { type: 'object', properties: {}, required: [] },
      handler: () => ({
        keep: 'x',
        drop: undefined,
        nested: { inner: 1, gone: undefined },
        bytes: new Uint8Array([1, 2, 255]),
        list: [{ a: undefined, b: 2 }, null],
        zero: 0,
        bool: false,
      }),
    });
    const result = await tool.execute(undefined);
    expect(result).toEqual({
      keep: 'x',
      nested: { inner: 1 },
      bytes: [1, 2, 255],
      list: [{ b: 2 }, null],
      zero: 0,
      bool: false,
    });
    expect(Object.keys((result as Record<string, unknown>).nested as object)).toEqual(['inner']);
    expect(await tool.execute({ anything: true })).toEqual(result);
  });

  it('render 输出单个 text 块，null/undefined 统一渲染为 null', () => {
    expect(renderGovernanceToolValue({}, { a: 1 })).toEqual([
      { type: 'text', text: JSON.stringify({ a: 1 }, null, 2) },
    ]);
    expect(renderGovernanceToolValue({}, null)).toEqual([{ type: 'text', text: 'null' }]);
    expect(renderGovernanceToolValue({}, undefined)).toEqual([{ type: 'text', text: 'null' }]);
  });

  it('工具 execute 走真实 API 并透传异常', async () => {
    const { tools } = withPorts();
    const dashboard = await tools.get('gov_dashboard_query')?.execute(undefined);
    expect((dashboard as { generatedAt: string }).generatedAt).toBe(ROLE_ADMIN.now);
    const dashboardWithNow = await tools.get('gov_dashboard_query')?.execute({ now: NOW });
    expect((dashboardWithNow as { generatedAt: string }).generatedAt).toBe(NOW);
    await expect(
      tools.get('gov_report_export')?.execute({ reportId: 'BAD', format: 'CSV' }),
    ).rejects.toMatchObject({
      code: ERROR_CODES.REQUIRED_FIELD_MISSING,
      details: { attribute: 'reportId' },
    });
    await expect(tools.get('gov_correction_save')?.execute({})).rejects.toMatchObject({
      code: ERROR_CODES.REQUIRED_FIELD_MISSING,
      details: { attribute: 'memoryType' },
    });
  });
});
