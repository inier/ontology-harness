import { describe, expect, it } from 'vitest';
import {
  CONTROL_MAPPING_RULES,
  CONTROL_TYPES,
  ELEMENT_IOS,
  EventOnlyAgentAppBindingPort,
  InMemoryEventSink,
  ONTOLOGY_RELEASE_INVALIDATED,
  OPTION_SETS,
  REP01_COLUMN_LABELS,
  REP01_EXPORT_FORMATS,
  REP01_PAGE_SIZE_OPTIONS,
  REP01_PAGINATION,
  REP01_PARAMETERS,
  REP01_RESULT_COLUMNS,
  REP01_SUMMARY_METRICS,
  REP01_SUPPLEMENT_KEYWORD,
  REP01_SUPPLEMENT_PARAMETERS,
  REP01_SUPPLEMENT_SOURCE_REF,
  SCREEN_LAYOUT_RULES,
  SCREEN_TYPES,
  type InvalidateBindingsCommand,
} from '../src/index.js';

const COMMAND: InvalidateBindingsCommand = {
  behaviorRef: 'B-06',
  triggeredBy: 'FUNC-27',
  releaseCode: 'REL-0001',
  modelCode: 'MDL-0001',
  releaseStatus: '已停用',
  occurredAt: '2026-01-01T00:00:00.000Z',
};

describe('REP-01 需求 §5.2.1 增补口径（OPEN-01~04）', () => {
  it('OPEN-01 关键词同时匹配模型名称与模型编码，yaml C01 原口径保持不变', () => {
    expect(REP01_SUPPLEMENT_KEYWORD.openItemRef).toBe('OPEN-01');
    expect(REP01_SUPPLEMENT_KEYWORD.sourceFields).toEqual(['model.modelName', 'model.modelCode']);
    expect(REP01_SUPPLEMENT_KEYWORD.matchMode).toBe('ANY');
    expect(REP01_SUPPLEMENT_KEYWORD.operator).toBe('LIKE');
    expect(REP01_PARAMETERS[0]).toEqual({
      name: 'modelKeyword',
      label: '模型关键词',
      operator: 'LIKE',
      sourceField: 'model.modelName',
      conditionId: 'C01',
    });
  });

  it('OPEN-02 新增 C07/C08 最近发布时间范围，来源为发布版本 releaseTime 最大值', () => {
    expect(REP01_SUPPLEMENT_PARAMETERS.map((item) => item.conditionId)).toEqual(['C07', 'C08']);
    expect(REP01_SUPPLEMENT_PARAMETERS.map((item) => item.name)).toEqual(['releasedFrom', 'releasedTo']);
    expect(REP01_SUPPLEMENT_PARAMETERS.map((item) => item.operator)).toEqual(['GE', 'LE']);
    for (const parameter of REP01_SUPPLEMENT_PARAMETERS) {
      expect(parameter.sourceField).toBe('MAX(release.releaseTime)');
      expect(parameter.openItemRef).toBe('OPEN-02');
      expect(parameter.sourceRef).toBe(REP01_SUPPLEMENT_SOURCE_REF);
    }
  });

  it('OPEN-03 汇总三指标编号与中文标签逐字对齐需求', () => {
    expect(REP01_SUMMARY_METRICS.map((metric) => metric.id)).toEqual([
      'totalModels',
      'publishedModels',
      'validationFailedModels',
    ]);
    expect(REP01_SUMMARY_METRICS.map((metric) => metric.label)).toEqual([
      '模型总数',
      '已发布模型数',
      '最近校验不通过模型数',
    ]);
    expect(REP01_SUMMARY_METRICS.every((metric) => metric.openItemRef === 'OPEN-03')).toBe(true);
    expect(REP01_SUMMARY_METRICS[1]?.expression).toContain("currentStatus='已发布'");
    expect(REP01_SUMMARY_METRICS[2]?.expression).toContain("latestValidationResult='不通过'");
  });

  it('OPEN-04 导出格式为 XLSX 与 CSV，MIME 与扩展名匹配', () => {
    expect(REP01_EXPORT_FORMATS.map((item) => item.format)).toEqual(['XLSX', 'CSV']);
    expect(REP01_EXPORT_FORMATS[0]?.mimeType).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    expect(REP01_EXPORT_FORMATS[0]?.extension).toBe('xlsx');
    expect(REP01_EXPORT_FORMATS[1]?.mimeType).toBe('text/csv;charset=utf-8');
    expect(REP01_EXPORT_FORMATS[1]?.extension).toBe('csv');
  });

  it('分页可选项 20/50/100 与 yaml 默认值/上限一致', () => {
    expect([...REP01_PAGE_SIZE_OPTIONS]).toEqual([20, 50, 100]);
    expect(REP01_PAGE_SIZE_OPTIONS).toContain(REP01_PAGINATION.defaultPageSize);
    expect(Math.max(...REP01_PAGE_SIZE_OPTIONS)).toBe(REP01_PAGINATION.maxPageSize);
  });

  it('10 个结果列各有中文列名，无遗漏无多余', () => {
    expect(Object.keys(REP01_COLUMN_LABELS)).toEqual([...REP01_RESULT_COLUMNS]);
    expect(REP01_COLUMN_LABELS.updatedAt).toBe('最近更新时间');
    expect(REP01_COLUMN_LABELS.releaseCount).toBe('发布版本数');
  });
});

describe('B-06 跨域端口默认实现', () => {
  it('只发既有事件并返回零计数（D4 未实现时无绑定可失效）', () => {
    const sink = new InMemoryEventSink();
    const port = new EventOnlyAgentAppBindingPort(sink);
    const outcome = port.invalidateBindings(COMMAND);
    expect(outcome).toEqual({
      releaseCode: COMMAND.releaseCode,
      invalidatedBindingCount: 0,
      markedAppCodes: [],
    });
    expect(sink.events).toEqual([
      {
        eventName: ONTOLOGY_RELEASE_INVALIDATED,
        behaviorRef: 'B-06',
        triggeredBy: 'FUNC-27',
        releaseCode: 'REL-0001',
        modelCode: 'MDL-0001',
        releaseStatus: '已停用',
        occurredAt: '2026-01-01T00:00:00.000Z',
      },
    ]);
  });

  it('每个受影响版本各发一次事件，triggeredBy 与状态逐次透传', () => {
    const sink = new InMemoryEventSink();
    const port = new EventOnlyAgentAppBindingPort(sink);
    port.invalidateBindings(COMMAND);
    port.invalidateBindings({
      ...COMMAND,
      triggeredBy: 'B-04',
      releaseCode: 'REL-0002',
      releaseStatus: '已归档',
    });
    expect(sink.events.map((event) => event.releaseCode)).toEqual(['REL-0001', 'REL-0002']);
    expect(sink.events.map((event) => event.triggeredBy)).toEqual(['FUNC-27', 'B-04']);
    expect(sink.events.map((event) => event.releaseStatus)).toEqual(['已停用', '已归档']);
  });

  it('缺省事件收集器时可独立工作，不抛错且计数为零', () => {
    const outcome = new EventOnlyAgentAppBindingPort().invalidateBindings(COMMAND);
    expect(outcome.invalidatedBindingCount).toBe(0);
    expect(outcome.markedAppCodes).toEqual([]);
  });
});

describe('Client 界面契约常量', () => {
  it('屏幕类型与布局规则覆盖三种 MU screenType，每行控件数取自 UI 原型 §2', () => {
    expect([...SCREEN_TYPES]).toEqual(['LIST_MAINTENANCE', 'MASTER_DETAIL_FORM', 'QUERY_LIST']);
    expect(SCREEN_LAYOUT_RULES.LIST_MAINTENANCE).toEqual({
      regions: ['toolbar', 'grid', 'pagination'],
      controlsPerRow: 2,
      editViaDialog: true,
    });
    expect(SCREEN_LAYOUT_RULES.MASTER_DETAIL_FORM.controlsPerRow).toBe(3);
    expect(SCREEN_LAYOUT_RULES.MASTER_DETAIL_FORM.editViaDialog).toBe(false);
    expect(SCREEN_LAYOUT_RULES.QUERY_LIST.regions).toEqual(['conditions', 'grid', 'pagination']);
    expect(SCREEN_LAYOUT_RULES.QUERY_LIST.controlsPerRow).toBe(3);
  });

  it('强制控件映射七条逐字取自 UI 原型 §2.5，控件类型均在允许集合内', () => {
    expect(CONTROL_MAPPING_RULES).toHaveLength(7);
    expect(CONTROL_MAPPING_RULES.map((rule) => rule.semantic)).toEqual([
      '日期/时间',
      '枚举/字典',
      '对象引用',
      '长文本',
      '布尔',
      '其他标量',
      '数值',
    ]);
    for (const rule of CONTROL_MAPPING_RULES) {
      expect(CONTROL_TYPES).toContain(rule.controlType);
    }
    expect(CONTROL_TYPES).toContain('GRID');
    expect([...ELEMENT_IOS]).toEqual(['I', 'O', 'I_O']);
  });

  it('COMBO 选项来源只允许引用 yaml/m1 枚举集合', () => {
    expect([...OPTION_SETS]).toEqual([
      'MODEL_STATUSES',
      'VALIDATION_RESULTS',
      'ELEMENT_TYPES',
      'ENABLED_STATUSES',
      'RELEASE_STATUSES',
    ]);
  });
});