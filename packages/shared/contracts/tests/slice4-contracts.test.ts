import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  APP_STATUSES,
  BINDING_STATUSES,
  BINDING_TYPES,
  EmptyAgentAppBindingQueryPort,
  EmptyOntologyModelQueryPort,
  ERROR_CODES,
  EXTRACTION_TASK_STATUS_SOURCE_REF,
  InMemoryKnowledgeEventSink,
  KNOWLEDGE_BASE_DISABLED,
  KNOWLEDGE_BASE_VOIDED,
  KNOWLEDGE_DOCUMENT_VOIDED,
  KNOWLEDGE_TASK_STATUSES,
  LINK_STATUSES,
  LINK_STATUS_DEFAULT,
  OBJECT_STATUSES,
  OBJECT_STATUS_DEFAULT,
  ONTOLOGY_EXTRACTION_DEGRADED,
  ONTOLOGY_INSTANCES_INVALIDATED,
  PARSE_TASK_STATUSES,
  REF_HEALTH_STATUSES,
  REP02_PAGINATION,
  REP06_BEHAVIOR_REF,
  REP06_COLUMN_LABELS,
  REP06_EXPORT_FORMATS,
  REP06_EXPORT_SHEETS,
  REP06_ID,
  REP06_JOINS,
  REP06_LINK_COLUMN_LABELS,
  REP06_LINK_RESULT_COLUMNS,
  REP06_LINK_SUMMARY_ARROW,
  REP06_LINK_SUMMARY_SEPARATOR,
  REP06_ORDER_BY,
  REP06_PAGINATION,
  REP06_PAGE_SIZE_OPTIONS,
  REP06_PARAMETERS,
  REP06_RESULT_COLUMNS,
  REP06_SOURCES,
  REP06_SUPPLEMENT_KEYWORD,
  REP06_SUPPLEMENT_LINK_AGG,
  REP06_SUPPLEMENT_PARAMETERS,
  REP06_SUPPLEMENT_SOURCE_REF,
  REP06_SUMMARY_METRICS,
  REP06_YAML_LINK_AGG,
  UnavailableExtractionSchemaPort,
  VOID_TASK_STATUS_SOURCE_REF,
  type ExtractionSchemaSnapshot,
  type KnowledgeDomainEvent,
} from '../src/index.js';

const YAML_PATH = new URL('../../../../yaml/m7-report-model.yaml', import.meta.url);

/** REP-06 块（yaml/m7-report-model.yaml L1122~L1372）的行区间解析，受限 YAML 编解码器不支持锚点/块标量 */
function rep06Lines(): string[] {
  const lines = readFileSync(YAML_PATH, 'utf8').split(/\r?\n/);
  const start = lines.findIndex((line) => line === '- id: REP-06');
  expect(start).toBe(1121);
  const end = lines.findIndex((line, index) => index > start && /^- id: /.test(line));
  return lines.slice(start, end === -1 ? lines.length : end);
}

/** 取二级键（两空格缩进）下的列表项，每项为「- key: value」起始的扁平映射 */
function sectionItems(section: string): Record<string, string>[] {
  const lines = rep06Lines();
  const start = lines.findIndex((line) => line === `  ${section}:`);
  if (start < 0) return [];
  const items: Record<string, string>[] = [];
  let current: Record<string, string> | undefined;
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index] as string;
    // yaml 用无缩进序列（`  - key:`），故只在遇到下一个二级键时收束，不能按「两空格+非空白」判定
    if (/^  [A-Za-z]/.test(line)) break;
    const itemMatch = /^  - (\w+): (.*)$/.exec(line);
    if (itemMatch) {
      current = { [itemMatch[1] as string]: itemMatch[2] as string };
      items.push(current);
      continue;
    }
    const fieldMatch = /^    (\w+): (.*)$/.exec(line);
    if (fieldMatch && current) current[fieldMatch[1] as string] = fieldMatch[2] as string;
  }
  return items;
}

describe('Slice 4 ABox 枚举与错误码逐字对齐 yaml/m1', () => {
  it('对象实例与链接实例生命周期只有有效/失效，默认有效', () => {
    expect([...OBJECT_STATUSES]).toEqual(['有效', '失效']);
    expect([...LINK_STATUSES]).toEqual(['有效', '失效']);
    expect(OBJECT_STATUS_DEFAULT).toBe('有效');
    expect(LINK_STATUS_DEFAULT).toBe('有效');
  });

  it('INV-18/INV-19 错误码按既有命名约定登记', () => {
    expect(ERROR_CODES.INV_18).toBe('INV_18_VIOLATION');
    expect(ERROR_CODES.INV_19).toBe('INV_19_VIOLATION');
  });

  it('R-01/R-05 准入错误码沿用 R06 命名约定', () => {
    expect(ERROR_CODES.R01).toBe('R01_NOT_PASSED');
    expect(ERROR_CODES.R05).toBe('R05_NOT_PASSED');
    expect(ERROR_CODES.R06).toBe('R06_NOT_PASSED');
  });

  it('抽取/作废任务台账复用解析任务状态机并标注增补来源', () => {
    expect(KNOWLEDGE_TASK_STATUSES).toEqual(PARSE_TASK_STATUSES);
    expect(EXTRACTION_TASK_STATUS_SOURCE_REF).toBe('需求规格说明书-V9 §2.2.7 B-09/B-10');
    expect(VOID_TASK_STATUS_SOURCE_REF).toBe('需求规格说明书-V9 §2.2.7 B-12');
  });

  it('D4 只读投影枚举逐字取自 yaml/m1，不另造别名', () => {
    expect([...BINDING_TYPES]).toEqual(['本体版本', '知识库', '技能']);
    expect([...BINDING_STATUSES]).toEqual(['有效', '失效']);
    expect([...APP_STATUSES]).toEqual(['草稿', '已发布', '已停用', '已归档']);
    expect([...REF_HEALTH_STATUSES]).toEqual(['正常', '需重新发布']);
  });
});

describe('REP-06 yaml 原口径保真（m7 L1122~L1372）', () => {
  it('标识、别名与一对一查询行为绑定', () => {
    const lines = rep06Lines();
    expect(lines[1]).toBe('  name: 本体对象实例与链接实例查询');
    expect(lines[2]).toBe('  alias: ontologyObjectLinkQuery');
    expect(lines[3]).toBe('  objectType: LIST_QUERY');
    expect(lines[5]).toBe('  behaviorRef: Q-06');
    expect(REP06_ID).toBe('REP-06');
    expect(REP06_BEHAVIOR_REF).toBe('Q-06');
  });

  it('sourceObjects 六源与主表标记一致，linkAgg 预聚合逐字保留', () => {
    expect(REP06_SOURCES.map((source) => source.alias)).toEqual(['obj', 'linkAgg', 'kb', 'model', 'doc', 'chunk']);
    expect(REP06_SOURCES[0]?.primary).toBe(true);
    expect(REP06_SOURCES.filter((source) => source.primary)).toHaveLength(1);
    expect(REP06_YAML_LINK_AGG.groupBy).toEqual(['srcObjectInstanceCode']);
    expect(REP06_YAML_LINK_AGG.columns).toEqual([
      { name: 'validLinkCount', sourceExpression: 'linkInstanceCode', aggregateFunction: 'COUNT' },
      { name: 'linkSummary', sourceExpression: 'linkTypeKey', aggregateFunction: 'MAX' },
    ]);
  });

  it('joins J01~J05 全 LEFT 且条件表达式逐字一致', () => {
    const yamlJoins = sectionItems('joins');
    expect(REP06_JOINS).toHaveLength(yamlJoins.length);
    REP06_JOINS.forEach((join, index) => {
      const item = yamlJoins[index] as Record<string, string>;
      expect(join.joinId).toBe(item.joinId);
      expect(join.joinType).toBe(item.joinType);
      expect(join.leftSource).toBe(item.leftSource);
      expect(join.rightSource).toBe(item.rightSource);
      expect(join.conditionExpression).toBe(item.conditionExpression);
    });
    expect(REP06_JOINS.every((join) => join.joinType === 'LEFT')).toBe(true);
  });

  it('parameters C01~C06 与 conditions 一一对应，全部 AND/BASE/skipWhenParameterEmpty', () => {
    const yamlParameters = sectionItems('parameters');
    const yamlConditions = sectionItems('conditions');
    expect(REP06_PARAMETERS).toHaveLength(6);
    expect(yamlConditions).toHaveLength(6);
    REP06_PARAMETERS.forEach((parameter, index) => {
      const item = yamlParameters[index] as Record<string, string>;
      const condition = yamlConditions[index] as Record<string, string>;
      expect(parameter.name).toBe(item.name);
      expect(parameter.label).toBe(item.label);
      expect(parameter.sourceField).toBe(item.sourceField);
      expect(parameter.conditionId).toBe(condition.conditionId);
      expect(parameter.operator).toBe(condition.operator);
      expect(condition.parameterRef).toBe(parameter.name);
      expect(condition.leftExpression).toBe(parameter.sourceField);
      expect(condition.logicalConnector).toBe('AND');
      expect(condition.group).toBe('BASE');
      expect(condition.skipWhenParameterEmpty).toBe('true');
    });
  });

  it('resultColumns 11 列名/列序/中文表头逐字一致，全部 visible+sortable+NONE 聚合', () => {
    const yamlColumns = sectionItems('resultColumns');
    expect(REP06_RESULT_COLUMNS).toHaveLength(11);
    expect(yamlColumns).toHaveLength(11);
    expect([...REP06_RESULT_COLUMNS]).toEqual(yamlColumns.map((column) => column.name));
    for (const column of yamlColumns) {
      expect(REP06_COLUMN_LABELS[column.name as keyof typeof REP06_COLUMN_LABELS]).toBe(column.label);
      expect(column.aggregateFunction).toBe('NONE');
      expect(column.nullable).toBe('true');
      expect(column.visible).toBe('true');
      expect(column.sortable).toBe('true');
    }
    expect(REP06_COLUMN_LABELS.sourceChunkSeq).toBe('来源分块序号');
    expect(REP06_COLUMN_LABELS.validLinkCount).toBe('有效链接数');
  });

  it('orderBy 三键升序、groupBy/having 为空、分页锚点 *id001 解析为 20/100', () => {
    const yamlOrder = sectionItems('orderBy');
    expect(REP06_ORDER_BY).toHaveLength(yamlOrder.length);
    REP06_ORDER_BY.forEach((order, index) => {
      expect(order.expression).toBe((yamlOrder[index] as Record<string, string>).expression);
      expect(order.direction).toBe((yamlOrder[index] as Record<string, string>).direction);
    });
    expect(rep06Lines()).toContain('  groupBy: []');
    expect(rep06Lines()).toContain('  having: []');
    expect(rep06Lines()).toContain('  pagination: *id001');
    expect(REP06_PAGINATION).toEqual({ enabled: true, defaultPageSize: 20, maxPageSize: 100 });
    expect(REP06_PAGINATION).toEqual(REP02_PAGINATION);
  });
});

describe('REP-06 需求 §5.2.6 增补口径显式标注 sourceRef', () => {
  it('关键词在 yaml C06 单字段基础上扩为规范名称 OR 属性值', () => {
    expect(REP06_SUPPLEMENT_KEYWORD.conditionId).toBe('C06');
    expect(REP06_SUPPLEMENT_KEYWORD.sourceFields).toEqual(['obj.canonicalName', 'obj.attributeValues']);
    expect(REP06_SUPPLEMENT_KEYWORD.logicalConnector).toBe('OR');
    expect(REP06_SUPPLEMENT_KEYWORD.sourceRef).toBe(REP06_SUPPLEMENT_SOURCE_REF);
  });

  it('V9 独有三个过滤条件编号 C07~C09，链接侧走 EXISTS 半连接', () => {
    expect(REP06_SUPPLEMENT_PARAMETERS.map((parameter) => parameter.conditionId)).toEqual(['C07', 'C08', 'C09']);
    expect(REP06_SUPPLEMENT_PARAMETERS.map((parameter) => parameter.name)).toEqual([
      'linkTypeKey',
      'linkStatus',
      'sourceDocKeyword',
    ]);
    expect(REP06_SUPPLEMENT_PARAMETERS.filter((parameter) => 'existsOn' in parameter)).toHaveLength(2);
    for (const parameter of REP06_SUPPLEMENT_PARAMETERS) {
      expect(parameter.sourceRef).toBe(REP06_SUPPLEMENT_SOURCE_REF);
    }
  });

  it('链接聚合只统计有效链接、按编码去重，摘要用→与；拼接', () => {
    expect(REP06_SUPPLEMENT_LINK_AGG.statusFilter).toBe('有效');
    expect(REP06_SUPPLEMENT_LINK_AGG.validLinkCountExpression).toBe('COUNT(DISTINCT link.linkInstanceCode)');
    expect(REP06_LINK_SUMMARY_ARROW).toBe('→');
    expect(REP06_LINK_SUMMARY_SEPARATOR).toBe('；');
    expect(REP06_SUPPLEMENT_LINK_AGG.sourceRef).toBe(REP06_SUPPLEMENT_SOURCE_REF);
  });

  it('顶部汇总两指标基于过滤后全量结果集', () => {
    expect(REP06_SUMMARY_METRICS.map((metric) => metric.id)).toEqual([
      'objectInstanceCount',
      'validLinkInstanceCount',
    ]);
    expect(REP06_SUMMARY_METRICS.map((metric) => metric.label)).toEqual(['对象实例数', '有效链接实例数']);
    for (const metric of REP06_SUMMARY_METRICS) {
      expect(metric.sourceRef).toBe(REP06_SUPPLEMENT_SOURCE_REF);
    }
  });

  it('导出 XLSX 双工作表 + CSV 仅主表，每页可选 20/50/100', () => {
    expect(REP06_EXPORT_FORMATS.map((format) => format.format)).toEqual(['XLSX', 'CSV']);
    expect([...REP06_EXPORT_SHEETS]).toEqual(['对象实例', '链接实例']);
    expect([...REP06_PAGE_SIZE_OPTIONS]).toEqual([20, 50, 100]);
    expect(REP06_LINK_RESULT_COLUMNS).toHaveLength(9);
    expect(REP06_LINK_COLUMN_LABELS.linkInstanceCode).toBe('链接实例编码');
    expect(REP06_LINK_COLUMN_LABELS.tgtCanonicalName).toBe('目标对象规范名称');
  });
});

describe('Slice 4 跨域端口默认实现不阻塞主链路', () => {
  it('D1 未装配时抽取 Schema 端口返回 null（R-05 不通过）', () => {
    const port = new UnavailableExtractionSchemaPort();
    expect(port.resolveAvailableSchema('MDL_1')).toBeNull();
    expect(port.resolveAvailableSchema('')).toBeNull();
  });

  it('D4 未装配时绑定查询端口返回空列表（R-01 恒通过）', () => {
    const port = new EmptyAgentAppBindingQueryPort();
    expect(port.listKnowledgeBaseBindings('KB_1')).toEqual([]);
  });

  it('D1 未装配时模型名称端口返回 undefined（REP-06 J02 落 null）', () => {
    const port = new EmptyOntologyModelQueryPort();
    expect(port.findModelName('MDL_1')).toBeUndefined();
    expect(port.findModelName('')).toBeUndefined();
  });

  it('Schema 快照只含参与抽取的实体类型与关系类型', () => {
    const snapshot: ExtractionSchemaSnapshot = {
      modelCode: 'MDL_1',
      modelName: '供应商本体',
      releaseCode: 'REL_1',
      releaseVersionNo: '1.0',
      schemaDigest: 'a'.repeat(64),
      entityTypes: [
        {
          objectKey: 'Supplier',
          objectName: '供应商',
          definitionContent: '{}',
          enabledStatus: '启用',
          properties: [
            {
              propertyKey: 'supplierName',
              propertyName: '供应商名称',
              ownerObjectKey: 'Supplier',
              definitionContent: '{}',
              enabledStatus: '启用',
            },
          ],
          implementedInterfaces: [],
        },
      ],
      relationTypes: [
        {
          linkKey: 'supplies',
          linkName: '供货',
          sourceObjectKey: 'Supplier',
          targetObjectKey: 'Material',
          definitionContent: '{}',
          enabledStatus: '启用',
        },
      ],
    };
    expect(snapshot.entityTypes[0]?.properties).toHaveLength(1);
    expect(snapshot.relationTypes[0]?.sourceObjectKey).toBe('Supplier');
  });
});

describe('知识库域事件契约扩展为联合类型且保留 LJ-07 原形状', () => {
  it('五类事件名常量稳定，收集器按发布顺序保留', () => {
    expect(KNOWLEDGE_BASE_DISABLED).toBe('KNOWLEDGE_BASE_DISABLED');
    expect(KNOWLEDGE_BASE_VOIDED).toBe('KNOWLEDGE_BASE_VOIDED');
    expect(KNOWLEDGE_DOCUMENT_VOIDED).toBe('KNOWLEDGE_DOCUMENT_VOIDED');
    expect(ONTOLOGY_INSTANCES_INVALIDATED).toBe('ONTOLOGY_INSTANCES_INVALIDATED');
    expect(ONTOLOGY_EXTRACTION_DEGRADED).toBe('ONTOLOGY_EXTRACTION_DEGRADED');

    const sink = new InMemoryKnowledgeEventSink();
    const events: KnowledgeDomainEvent[] = [
      {
        eventName: KNOWLEDGE_BASE_DISABLED,
        behaviorRef: 'B-06',
        triggeredBy: 'FUNC-09',
        linkageRef: 'LJ-07',
        kbCode: 'KB_1',
        kbName: '供应商知识库',
        kbStatus: '已停用',
        occurredAt: '2026-01-01T00:00:00.000Z',
      },
      {
        eventName: KNOWLEDGE_BASE_VOIDED,
        behaviorRef: 'B-11',
        triggeredBy: 'FUNC-10',
        linkageRef: 'LJ-11',
        kbCode: 'KB_1',
        kbName: '供应商知识库',
        kbStatus: '已作废',
        voidedDocumentCount: 2,
        invalidatedObjectCount: 3,
        invalidatedLinkCount: 1,
        occurredAt: '2026-01-01T00:01:00.000Z',
      },
      {
        eventName: KNOWLEDGE_DOCUMENT_VOIDED,
        behaviorRef: 'B-12',
        triggeredBy: 'FUNC-29',
        linkageRef: 'LJ-12',
        kbCode: 'KB_1',
        docCode: 'DOC_1',
        docName: '供应商名录',
        docStatus: '已作废',
        invalidatedObjectCount: 1,
        invalidatedLinkCount: 0,
        occurredAt: '2026-01-01T00:02:00.000Z',
      },
      {
        eventName: ONTOLOGY_INSTANCES_INVALIDATED,
        behaviorRef: 'B-11',
        triggeredBy: 'B-12',
        linkageRef: 'LJ-12',
        kbCode: 'KB_1',
        docCode: 'DOC_1',
        objectInstanceCodes: ['OBJ_1'],
        linkInstanceCodes: [],
        occurredAt: '2026-01-01T00:02:00.000Z',
      },
      {
        eventName: ONTOLOGY_EXTRACTION_DEGRADED,
        behaviorRef: 'B-09',
        triggeredBy: 'B-07',
        linkageRef: 'LJ-09',
        kbCode: 'KB_1',
        docCode: 'DOC_1',
        degradeReason: '图存储不可用',
        occurredAt: '2026-01-01T00:03:00.000Z',
      },
    ];
    for (const event of events) sink.publish(event);
    expect(sink.events).toEqual(events);
    expect(sink.events.map((event) => event.linkageRef)).toEqual(['LJ-07', 'LJ-11', 'LJ-12', 'LJ-12', 'LJ-09']);
    expect(sink.events.every((event) => event.occurredAt.length > 0)).toBe(true);
  });
});
