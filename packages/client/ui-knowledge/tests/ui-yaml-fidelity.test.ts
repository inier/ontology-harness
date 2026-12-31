import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ELEMENT_IOS,
  CONTROL_TYPES,
  REP06_COLUMN_LABELS,
  REP06_PROVENANCE_COLUMN_LABELS,
  REP06_RESULT_COLUMNS,
  REP06_SUMMARY_METRICS,
  REP06_SUPPLEMENT_PROVENANCE_COLUMNS,
  SCREEN_TYPES,
  type ClientScreenSpec,
} from '@ontology-harness/contracts';
import { KNOWLEDGE_SCREENS } from '../src/client.js';
import {
  GRAPH_MODEL_FILTER_SOURCE_REF,
  GRAPH_PROVENANCE_SOURCE_REF,
  GRAPH_SUPPLEMENT_SOURCE_REF,
  KNOWLEDGE_SUPPLEMENT_SOURCE_REF,
  SEARCH_EVIDENCE_SOURCE_REF,
  SEARCH_GRAPH_ENHANCED_SOURCE_REF,
  VOID_CONFIRM_SOURCE_REF,
} from '../src/screens/knowledge-ui-options.js';

/**
 * MU 保真核对：直接重读 yaml/mu-ui-model.yaml，逐字段比对 S05~S10 的
 * screenId/name/screenType/layout/elements/actions。
 * layout 是块标量，受限 YAML 编解码器不支持，故这里用行解析取出原文再逐字比对。
 */

interface YamlElement {
  id: string;
  type: string;
  label: string;
  io?: string;
  required?: string;
}

interface YamlAction {
  actionId: string;
  name: string;
  actionType: string;
  behaviorRef: string;
  permissionRef: string[];
}

interface YamlScreen {
  screenId: string;
  name: string;
  screenType: string;
  layout: string;
  layoutFrom: number;
  layoutTo: number;
  elements: YamlElement[];
  actions: YamlAction[];
}

const YAML_URL = new URL('../../../../yaml/mu-ui-model.yaml', import.meta.url);

function parseScreens(text: string): YamlScreen[] {
  const lines = text.split(/\r?\n/);
  const screens: YamlScreen[] = [];
  let screen: YamlScreen | undefined;
  let section: 'elements' | 'actions' | undefined;
  let item: Record<string, string | string[]> | undefined;
  let listKey: string | undefined;
  let layout: string[] | undefined;

  const flushItem = (): void => {
    if (!screen || !item || !section) return;
    if (section === 'elements') screen.elements.push(item as unknown as YamlElement);
    else screen.actions.push(item as unknown as YamlAction);
    item = undefined;
    listKey = undefined;
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    const trimmed = line.trim();
    const indent = line.length - line.trimStart().length;

    if (trimmed.length === 0) {
      if (layout) layout.push('');
      continue;
    }
    if (indent === 0) {
      flushItem();
      layout = undefined;
      section = undefined;
      if (trimmed.startsWith('- screenId:')) {
        screen = {
          screenId: trimmed.slice('- screenId:'.length).trim(),
          name: '',
          screenType: '',
          layout: '',
          layoutFrom: 0,
          layoutTo: 0,
          elements: [],
          actions: [],
        };
        screens.push(screen);
      } else {
        screen = undefined;
      }
      continue;
    }
    if (!screen) continue;

    if (layout) {
      if (indent >= 4) {
        if (layout.length === 0) screen.layoutFrom = index + 1;
        layout.push(line.slice(4));
        screen.layoutTo = index + 1;
        continue;
      }
      while (layout.length > 0 && layout[layout.length - 1] === '') layout.pop();
      screen.layout = layout.join('\n');
      layout = undefined;
    }

    if (indent === 2) {
      if (trimmed.startsWith('- ')) {
        flushItem();
        const [key, value] = splitPair(trimmed.slice(2));
        item = { [key]: value };
        continue;
      }
      flushItem();
      section = undefined;
      if (trimmed === 'layout: |-') {
        layout = [];
        continue;
      }
      if (trimmed === 'elements:' || trimmed === 'actions:') {
        section = trimmed === 'elements:' ? 'elements' : 'actions';
        continue;
      }
      const [key, value] = splitPair(trimmed);
      if (key === 'name' || key === 'screenType') screen[key] = value;
      continue;
    }

    if (indent >= 4 && item) {
      if (trimmed.startsWith('- ')) {
        if (listKey) {
          const list = item[listKey];
          if (Array.isArray(list)) list.push(trimmed.slice(2).trim());
        }
        continue;
      }
      const [key, value] = splitPair(trimmed);
      if (value === '') {
        item[key] = [];
        listKey = key;
      } else {
        item[key] = value;
        listKey = undefined;
      }
    }
  }
  flushItem();
  return screens;
}

function splitPair(text: string): [string, string] {
  const position = text.indexOf(':');
  return [text.slice(0, position).trim(), text.slice(position + 1).trim()];
}

const yamlScreens = parseScreens(readFileSync(YAML_URL, 'utf8'));
const yamlById = new Map(yamlScreens.map((screen) => [screen.screenId, screen]));

const SCREEN_IDS = [
  'frmKbList',
  'frmKbDataSourceList',
  'frmKbDocumentList',
  'frmKbDocQuery',
  'frmKbSearchTest',
  'frmOntologyGraphQuery',
] as const;

const PROTOTYPE_REFS: Readonly<Record<string, string>> = {
  frmKbList: 'S05',
  frmKbDataSourceList: 'S06',
  frmKbDocumentList: 'S07',
  frmKbDocQuery: 'S08',
  frmKbSearchTest: 'S09',
  frmOntologyGraphQuery: 'S10',
};

/**
 * 增补项只允许来自需求 §5.2.2（REP-02）、FUNC-11 操作步骤 3、§5.2.6（REP-06）、
 * REP-06 C02 模型筛选（S-05）、FUNC-10/FUNC-29 作废确认（S-06）与工单上下文溯源增补（CR-02）。
 */
const ALLOWED_SUPPLEMENT_REFS: readonly string[] = [
  KNOWLEDGE_SUPPLEMENT_SOURCE_REF,
  SEARCH_GRAPH_ENHANCED_SOURCE_REF,
  GRAPH_SUPPLEMENT_SOURCE_REF,
  GRAPH_MODEL_FILTER_SOURCE_REF,
  GRAPH_PROVENANCE_SOURCE_REF,
  SEARCH_EVIDENCE_SOURCE_REF,
  VOID_CONFIRM_SOURCE_REF,
];

const EXPECTED_EXTRAS: Readonly<Record<string, readonly string[]>> = {
  frmKbList: ['txtaKbVoidConfirm'],
  frmKbDataSourceList: [],
  frmKbDocumentList: ['txtaDocVoidConfirm'],
  frmKbDocQuery: ['cboExportFormat', 'numFileSizeFrom', 'numFileSizeTo', 'txtKeyword'],
  frmKbSearchTest: ['chkGraphEnhanced'],
  frmOntologyGraphQuery: ['cboExportFormat', 'pslModel', 'txtKeyword', 'txtSourceDocKeyword'],
};

describe('MU 界面模型保真（yaml/mu-ui-model.yaml S05~S10）', () => {
  it('解析器取到六个知识库屏幕且元素/操作点非空', () => {
    expect(yamlScreens.length).toBeGreaterThan(6);
    for (const screenId of SCREEN_IDS) {
      const yaml = yamlById.get(screenId);
      expect(yaml, screenId).toBeDefined();
      expect(yaml?.elements.length).toBeGreaterThan(0);
      expect(yaml?.actions.length).toBeGreaterThan(0);
      expect(yaml?.layout.length).toBeGreaterThan(0);
    }
  });

  it.each(SCREEN_IDS)('%s 的 screenId/name/screenType 与 yaml 逐字一致', (screenId) => {
    const spec = KNOWLEDGE_SCREENS.find((item) => item.screenId === screenId) as ClientScreenSpec;
    const yaml = yamlById.get(screenId) as YamlScreen;
    expect(spec).toBeDefined();
    expect(spec.name).toBe(yaml.name);
    expect(spec.screenType).toBe(yaml.screenType);
    expect(SCREEN_TYPES).toContain(spec.screenType);
    expect(spec.prototypeRef).toBe(PROTOTYPE_REFS[screenId]);
  });

  it.each(SCREEN_IDS)('%s 的 layout 是 yaml 块标量的逐字副本且行号溯源正确', (screenId) => {
    const spec = KNOWLEDGE_SCREENS.find((item) => item.screenId === screenId) as ClientScreenSpec;
    const yaml = yamlById.get(screenId) as YamlScreen;
    expect(spec.layout).toBe(yaml.layout);
    expect(spec.layoutSourceRef).toBe(`yaml/mu-ui-model.yaml L${yaml.layoutFrom}~L${yaml.layoutTo}`);
  });

  it('六个 layout 的行号区间与需求分析记录一致', () => {
    expect(SCREEN_IDS.map((screenId) => [yamlById.get(screenId)?.layoutFrom, yamlById.get(screenId)?.layoutTo])).toEqual([
      [462, 480],
      [558, 576],
      [654, 672],
      [744, 755],
      [817, 826],
      [864, 875],
    ]);
  });

  it.each(SCREEN_IDS)('%s 的 elements 覆盖 yaml 全部元素且字段逐字一致', (screenId) => {
    const spec = KNOWLEDGE_SCREENS.find((item) => item.screenId === screenId) as ClientScreenSpec;
    const yaml = yamlById.get(screenId) as YamlScreen;
    const byId = new Map(spec.elements.map((element) => [element.id, element]));
    for (const expected of yaml.elements) {
      const actual = byId.get(expected.id);
      expect(actual, `${screenId}.${expected.id}`).toBeDefined();
      expect(actual?.type).toBe(expected.type);
      expect(actual?.label).toBe(expected.label);
      expect(actual?.io).toBe(expected.io);
      expect(actual?.required).toBe(expected.required === undefined ? undefined : expected.required === 'true');
      expect(CONTROL_TYPES).toContain(actual?.type);
      if (actual?.io !== undefined) expect(ELEMENT_IOS).toContain(actual.io);
    }
    expect(spec.elements.map((element) => element.id)).toEqual(
      expect.arrayContaining(yaml.elements.map((element) => element.id)),
    );
  });

  it.each(SCREEN_IDS)('%s 超出 yaml 的元素一律带需求增补溯源', (screenId) => {
    const spec = KNOWLEDGE_SCREENS.find((item) => item.screenId === screenId) as ClientScreenSpec;
    const yaml = yamlById.get(screenId) as YamlScreen;
    const yamlIds = new Set(yaml.elements.map((element) => element.id));
    const extras = spec.elements.filter((element) => !yamlIds.has(element.id));
    for (const extra of extras) {
      expect(ALLOWED_SUPPLEMENT_REFS, `${screenId}.${extra.id}`).toContain(extra.supplementRef);
    }
    expect(extras.map((element) => element.id).sort()).toEqual([...(EXPECTED_EXTRAS[screenId] ?? [])]);
  });

  it('S09 的图谱增强开关溯源到 FUNC-11 操作步骤 3，不冒充 REP-03', () => {
    const spec = KNOWLEDGE_SCREENS.find((item) => item.screenId === 'frmKbSearchTest') as ClientScreenSpec;
    const checkbox = spec.elements.find((element) => element.id === 'chkGraphEnhanced');
    expect(checkbox?.type).toBe('CHECKBOX');
    expect(checkbox?.supplementRef).toBe(SEARCH_GRAPH_ENHANCED_SOURCE_REF);
    expect(checkbox?.supplementRef).not.toContain('§5.2.3');
  });

  it.each(SCREEN_IDS)('%s 的 actions 与 yaml 逐条逐字段一致（含顺序）', (screenId) => {
    const spec = KNOWLEDGE_SCREENS.find((item) => item.screenId === screenId) as ClientScreenSpec;
    const yaml = yamlById.get(screenId) as YamlScreen;
    expect(
      spec.actions.map((action) => ({
        actionId: action.actionId,
        name: action.name,
        actionType: action.actionType,
        behaviorRef: action.behaviorRef,
        permissionRef: [...action.permissionRef],
      })),
    ).toEqual(yaml.actions);
  });

  it('S10 的增补元素溯源到 §5.2.6，基准 11 列逐字取自 REP-06、溯源增补列追加其后', () => {
    const spec = KNOWLEDGE_SCREENS.find((item) => item.screenId === 'frmOntologyGraphQuery') as ClientScreenSpec;
    for (const elementId of ['txtKeyword', 'txtSourceDocKeyword', 'cboExportFormat']) {
      const element = spec.elements.find((item) => item.id === elementId);
      expect(element?.supplementRef, elementId).toBe(GRAPH_SUPPLEMENT_SOURCE_REF);
    }
    const grid = spec.grids[0];
    const baseline = grid?.columns.slice(0, REP06_RESULT_COLUMNS.length) ?? [];
    expect(baseline.map((column) => column.field)).toEqual([...REP06_RESULT_COLUMNS]);
    expect(baseline.map((column) => column.label)).toEqual(
      REP06_RESULT_COLUMNS.map((field) => REP06_COLUMN_LABELS[field]),
    );
    expect(baseline.every((column) => column.supplementRef === undefined)).toBe(true);
    const supplement = grid?.columns.slice(REP06_RESULT_COLUMNS.length) ?? [];
    expect(supplement.map((column) => column.field)).toEqual([...REP06_SUPPLEMENT_PROVENANCE_COLUMNS]);
    expect(supplement.map((column) => column.label)).toEqual(
      REP06_SUPPLEMENT_PROVENANCE_COLUMNS.map((field) => REP06_PROVENANCE_COLUMN_LABELS[field]),
    );
    expect(supplement.every((column) => column.supplementRef === GRAPH_PROVENANCE_SOURCE_REF)).toBe(true);
    expect(spec.summary?.metrics).toEqual(
      REP06_SUMMARY_METRICS.map((metric) => ({ id: metric.id, label: metric.label, sourceRef: metric.sourceRef })),
    );
    expect(spec.summary?.scope).toBe('FILTERED_ALL');
  });

  it('S05/S07 的作废确认输出元素溯源到 FUNC-10/FUNC-29，不新增行动点', () => {
    for (const [screenId, elementId] of [
      ['frmKbList', 'txtaKbVoidConfirm'],
      ['frmKbDocumentList', 'txtaDocVoidConfirm'],
    ] as const) {
      const spec = KNOWLEDGE_SCREENS.find((item) => item.screenId === screenId) as ClientScreenSpec;
      const element = spec.elements.find((item) => item.id === elementId);
      expect(element?.type, elementId).toBe('TEXTAREA');
      expect(element?.io, elementId).toBe('O');
      expect(element?.supplementRef, elementId).toBe(VOID_CONFIRM_SOURCE_REF);
    }
  });

  it('S09 命中项增补三列上下文证据，基准三列不改且不带增补溯源', () => {
    const spec = KNOWLEDGE_SCREENS.find((item) => item.screenId === 'frmKbSearchTest') as ClientScreenSpec;
    const columns = spec.grids[0]?.columns ?? [];
    expect(columns.slice(0, 3).map((column) => column.field)).toEqual(['chunkSeq', 'docName', 'chunkSummary']);
    expect(columns.slice(0, 3).every((column) => column.supplementRef === undefined)).toBe(true);
    expect(columns.slice(3).map((column) => column.field)).toEqual([
      'provenanceCompleteness',
      'missingProvenanceFields',
      'evidenceTrace',
    ]);
    expect(columns.slice(3).every((column) => column.supplementRef === SEARCH_EVIDENCE_SOURCE_REF)).toBe(true);
  });

  it('六屏合计 19 个行动点，与 yaml 建模数量一致', () => {
    const total = SCREEN_IDS.reduce((sum, screenId) => sum + (yamlById.get(screenId)?.actions.length ?? 0), 0);
    expect(total).toBe(19);
    expect(KNOWLEDGE_SCREENS.flatMap((screen) => screen.actions)).toHaveLength(19);
  });
});
