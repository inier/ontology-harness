import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ELEMENT_IOS,
  CONTROL_TYPES,
  REP03_COLUMN_LABELS,
  REP03_FULL_COLUMN_LABELS,
  REP03_FULL_RESULT_COLUMNS,
  REP03_RESULT_COLUMNS,
  REP03_SUMMARY_METRICS,
  SCREEN_TYPES,
  type ClientScreenSpec,
} from '@ontology-harness/contracts';
import { SKILL_SCREENS } from '../src/client.js';
import {
  SKILL_CONFIRM_SOURCE_REF,
  SKILL_SUPPLEMENT_SOURCE_REF,
} from '../src/screens/skill-ui-options.js';

/**
 * MU 保真核对：直接重读 yaml/mu-ui-model.yaml，逐字段比对 S11~S13 的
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

const SCREEN_IDS = ['frmSkillSourceList', 'frmSkillList', 'frmSkillQuery'] as const;

const PROTOTYPE_REFS: Readonly<Record<string, string>> = {
  frmSkillSourceList: 'S11',
  frmSkillList: 'S12',
  frmSkillQuery: 'S13',
};

/** 增补项只允许来自需求 §5.2.3（REP-03）与 FUNC-16/FUNC-30 的确认步骤（S-06 同一先例） */
const ALLOWED_SUPPLEMENT_REFS: readonly string[] = [
  SKILL_SUPPLEMENT_SOURCE_REF,
  SKILL_CONFIRM_SOURCE_REF,
];

const EXPECTED_EXTRAS: Readonly<Record<string, readonly string[]>> = {
  frmSkillSourceList: [],
  frmSkillList: ['txtaSkillConfirm'],
  frmSkillQuery: ['cboExportFormat'],
};

describe('MU 界面模型保真（yaml/mu-ui-model.yaml S11~S13）', () => {
  it('解析器取到三个技能管理屏幕且元素/操作点非空', () => {
    expect(yamlScreens.length).toBeGreaterThan(10);
    for (const screenId of SCREEN_IDS) {
      const yaml = yamlById.get(screenId);
      expect(yaml, screenId).toBeDefined();
      expect(yaml?.elements.length).toBeGreaterThan(0);
      expect(yaml?.actions.length).toBeGreaterThan(0);
      expect(yaml?.layout.length).toBeGreaterThan(0);
    }
  });

  it.each(SCREEN_IDS)('%s 的 screenId/name/screenType 与 yaml 逐字一致', (screenId) => {
    const spec = SKILL_SCREENS.find((item) => item.screenId === screenId) as ClientScreenSpec;
    const yaml = yamlById.get(screenId) as YamlScreen;
    expect(spec).toBeDefined();
    expect(spec.name).toBe(yaml.name);
    expect(spec.screenType).toBe(yaml.screenType);
    expect(SCREEN_TYPES).toContain(spec.screenType);
    expect(spec.prototypeRef).toBe(PROTOTYPE_REFS[screenId]);
  });

  it.each(SCREEN_IDS)('%s 的 layout 是 yaml 块标量的逐字副本且行号溯源正确', (screenId) => {
    const spec = SKILL_SCREENS.find((item) => item.screenId === screenId) as ClientScreenSpec;
    const yaml = yamlById.get(screenId) as YamlScreen;
    expect(spec.layout).toBe(yaml.layout);
    expect(spec.layoutSourceRef).toBe(`yaml/mu-ui-model.yaml L${yaml.layoutFrom}~L${yaml.layoutTo}`);
  });

  it('三个 layout 的行号区间与需求分析记录一致', () => {
    expect(SCREEN_IDS.map((screenId) => [yamlById.get(screenId)?.layoutFrom, yamlById.get(screenId)?.layoutTo])).toEqual([
      [937, 955],
      [1027, 1053],
      [1156, 1167],
    ]);
  });

  it.each(SCREEN_IDS)('%s 的 elements 覆盖 yaml 全部元素且字段逐字一致', (screenId) => {
    const spec = SKILL_SCREENS.find((item) => item.screenId === screenId) as ClientScreenSpec;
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

  it('yaml 元素数量 10/13/10，界面只在其后追加增补项', () => {
    expect(SCREEN_IDS.map((screenId) => yamlById.get(screenId)?.elements.length)).toEqual([10, 13, 10]);
    for (const screenId of SCREEN_IDS) {
      const spec = SKILL_SCREENS.find((item) => item.screenId === screenId) as ClientScreenSpec;
      const yaml = yamlById.get(screenId) as YamlScreen;
      expect(spec.elements.slice(0, yaml.elements.length).map((element) => element.id)).toEqual(
        yaml.elements.map((element) => element.id),
      );
    }
  });

  it.each(SCREEN_IDS)('%s 超出 yaml 的元素一律带需求增补溯源', (screenId) => {
    const spec = SKILL_SCREENS.find((item) => item.screenId === screenId) as ClientScreenSpec;
    const yaml = yamlById.get(screenId) as YamlScreen;
    const yamlIds = new Set(yaml.elements.map((element) => element.id));
    const extras = spec.elements.filter((element) => !yamlIds.has(element.id));
    for (const extra of extras) {
      expect(ALLOWED_SUPPLEMENT_REFS, `${screenId}.${extra.id}`).toContain(extra.supplementRef);
    }
    expect(extras.map((element) => element.id).sort()).toEqual([...(EXPECTED_EXTRAS[screenId] ?? [])]);
  });

  it.each(SCREEN_IDS)('%s 的 actions 与 yaml 逐条逐字段一致（含顺序）', (screenId) => {
    const spec = SKILL_SCREENS.find((item) => item.screenId === screenId) as ClientScreenSpec;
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

  it('S13 基准 10 列逐字取自 REP-03，绑定应用增补列追加其后', () => {
    const spec = SKILL_SCREENS.find((item) => item.screenId === 'frmSkillQuery') as ClientScreenSpec;
    const columns = spec.grids[0]?.columns ?? [];
    const baseline = columns.slice(0, REP03_RESULT_COLUMNS.length);
    expect(baseline.map((column) => column.field)).toEqual([...REP03_RESULT_COLUMNS]);
    expect(baseline.map((column) => column.label)).toEqual(
      REP03_RESULT_COLUMNS.map((field) => REP03_COLUMN_LABELS[field]),
    );
    expect(baseline.every((column) => column.supplementRef === undefined)).toBe(true);
    const supplement = columns.slice(REP03_RESULT_COLUMNS.length);
    expect(supplement.map((column) => column.field)).toEqual(['boundAppNames']);
    expect(supplement.map((column) => column.label)).toEqual([REP03_FULL_COLUMN_LABELS.boundAppNames]);
    expect(supplement.every((column) => column.supplementRef === SKILL_SUPPLEMENT_SOURCE_REF)).toBe(true);
    expect(columns.map((column) => column.field)).toEqual([...REP03_FULL_RESULT_COLUMNS]);
    expect(spec.summary?.metrics).toEqual(
      REP03_SUMMARY_METRICS.map((metric) => ({ id: metric.id, label: metric.label, sourceRef: metric.sourceRef })),
    );
    expect(spec.summary?.scope).toBe('FILTERED_ALL');
  });

  it('S13 列名以 yaml/m7 为准：来源列是「所属技能来源」，不采用 MU 框内简写', () => {
    const spec = SKILL_SCREENS.find((item) => item.screenId === 'frmSkillQuery') as ClientScreenSpec;
    const sourceColumn = spec.grids[0]?.columns.find((column) => column.field === 'sourceName');
    expect(sourceColumn?.label).toBe('所属技能来源');
    expect(spec.layout).toContain('所属来源');
    expect(REP03_COLUMN_LABELS.sourceName).toBe('所属技能来源');
  });

  it('S12 的下架/删除确认输出元素溯源到 FUNC-16/FUNC-30，不新增行动点', () => {
    const spec = SKILL_SCREENS.find((item) => item.screenId === 'frmSkillList') as ClientScreenSpec;
    const element = spec.elements.find((item) => item.id === 'txtaSkillConfirm');
    expect(element?.type).toBe('TEXTAREA');
    expect(element?.io).toBe('O');
    expect(element?.required).toBe(false);
    expect(element?.supplementRef).toBe(SKILL_CONFIRM_SOURCE_REF);
    expect(spec.actions).toHaveLength(7);
    expect(spec.actions.map((action) => action.actionId)).not.toContain('actSkillConfirm');
  });

  it('S13 导出格式增补溯源到 §5.2.3，不冒充 yaml 建模内容', () => {
    const spec = SKILL_SCREENS.find((item) => item.screenId === 'frmSkillQuery') as ClientScreenSpec;
    const element = spec.elements.find((item) => item.id === 'cboExportFormat');
    expect(element?.type).toBe('COMBO');
    expect(element?.required).toBe(true);
    expect(element?.optionValues).toEqual(['XLSX', 'CSV']);
    expect(element?.supplementRef).toBe(SKILL_SUPPLEMENT_SOURCE_REF);
    expect(spec.elements.filter((item) => item.supplementRef !== undefined).map((item) => item.id)).toEqual([
      'cboExportFormat',
    ]);
  });

  it('三屏合计 13 个行动点，与 yaml 建模数量一致', () => {
    const total = SCREEN_IDS.reduce((sum, screenId) => sum + (yamlById.get(screenId)?.actions.length ?? 0), 0);
    expect(total).toBe(13);
    expect(SKILL_SCREENS.flatMap((screen) => screen.actions)).toHaveLength(13);
  });
});