import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CONTROL_TYPES,
  ELEMENT_IOS,
  REP05_COLUMN_LABELS,
  REP05_RESULT_COLUMNS,
  REP05_SUMMARY_METRICS,
  SCREEN_TYPES,
  type ClientScreenSpec,
} from '@ontology-harness/contracts';
import { PLUGIN_SCREENS } from '../src/client.js';
import {
  PLUGIN_COMPAT_DETAIL_SOURCE_REF,
  PLUGIN_SUPPLEMENT_SOURCE_REF,
} from '../src/screens/plugin-ui-options.js';

/**
 * MU 保真核对：直接重读 yaml/mu-ui-model.yaml，逐字段比对 S18~S19 的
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

const SCREEN_IDS = ['frmPluginManager', 'frmPluginQuery'] as const;

const PROTOTYPE_REFS: Readonly<Record<string, string>> = {
  frmPluginManager: 'S18',
  frmPluginQuery: 'S19',
};

/** 增补项只允许来自 S18 只读详情弹窗布局原文与需求 §5.2.5（REP-05） */
const ALLOWED_SUPPLEMENT_REFS: readonly string[] = [
  PLUGIN_SUPPLEMENT_SOURCE_REF,
  PLUGIN_COMPAT_DETAIL_SOURCE_REF,
];

const EXPECTED_EXTRAS: Readonly<Record<string, readonly string[]>> = {
  frmPluginManager: ['txtCompatDetail'],
  frmPluginQuery: ['cboExportFormat'],
};

describe('MU 界面模型保真（yaml/mu-ui-model.yaml S18~S19）', () => {
  it('解析器取到两个插件扩展屏幕且元素/操作点非空', () => {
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
    const spec = PLUGIN_SCREENS.find((item) => item.screenId === screenId) as ClientScreenSpec;
    const yaml = yamlById.get(screenId) as YamlScreen;
    expect(spec).toBeDefined();
    expect(spec.name).toBe(yaml.name);
    expect(spec.screenType).toBe(yaml.screenType);
    expect(SCREEN_TYPES).toContain(spec.screenType);
    expect(spec.prototypeRef).toBe(PROTOTYPE_REFS[screenId]);
  });

  it.each(SCREEN_IDS)('%s 的 layout 是 yaml 块标量的逐字副本且行号溯源正确', (screenId) => {
    const spec = PLUGIN_SCREENS.find((item) => item.screenId === screenId) as ClientScreenSpec;
    const yaml = yamlById.get(screenId) as YamlScreen;
    expect(spec.layout).toBe(yaml.layout);
    expect(spec.layoutSourceRef).toBe(`yaml/mu-ui-model.yaml L${yaml.layoutFrom}~L${yaml.layoutTo}`);
  });

  it('两个 layout 的行号区间与需求分析记录一致', () => {
    expect(SCREEN_IDS.map((screenId) => [yamlById.get(screenId)?.layoutFrom, yamlById.get(screenId)?.layoutTo])).toEqual([
      [1543, 1566],
      [1638, 1649],
    ]);
  });

  it.each(SCREEN_IDS)('%s 的 elements 覆盖 yaml 全部元素且字段逐字一致', (screenId) => {
    const spec = PLUGIN_SCREENS.find((item) => item.screenId === screenId) as ClientScreenSpec;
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

  it('yaml 元素数量 8/10，界面只在其后追加增补项', () => {
    expect(SCREEN_IDS.map((screenId) => yamlById.get(screenId)?.elements.length)).toEqual([8, 10]);
    for (const screenId of SCREEN_IDS) {
      const spec = PLUGIN_SCREENS.find((item) => item.screenId === screenId) as ClientScreenSpec;
      const yaml = yamlById.get(screenId) as YamlScreen;
      expect(spec.elements.slice(0, yaml.elements.length).map((element) => element.id)).toEqual(
        yaml.elements.map((element) => element.id),
      );
    }
  });

  it.each(SCREEN_IDS)('%s 超出 yaml 的元素一律带需求增补溯源', (screenId) => {
    const spec = PLUGIN_SCREENS.find((item) => item.screenId === screenId) as ClientScreenSpec;
    const yaml = yamlById.get(screenId) as YamlScreen;
    const yamlIds = new Set(yaml.elements.map((element) => element.id));
    const extras = spec.elements.filter((element) => !yamlIds.has(element.id));
    for (const extra of extras) {
      expect(ALLOWED_SUPPLEMENT_REFS, `${screenId}.${extra.id}`).toContain(extra.supplementRef);
    }
    expect(extras.map((element) => element.id).sort()).toEqual([...(EXPECTED_EXTRAS[screenId] ?? [])]);
  });

  it.each(SCREEN_IDS)('%s 的 actions 与 yaml 逐条逐字段一致（含顺序）', (screenId) => {
    const spec = PLUGIN_SCREENS.find((item) => item.screenId === screenId) as ClientScreenSpec;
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

  it('S19 结果 14 列逐字取自 REP-05，仅第 12 列带增补溯源', () => {
    const spec = PLUGIN_SCREENS.find((item) => item.screenId === 'frmPluginQuery') as ClientScreenSpec;
    const columns = spec.grids[0]?.columns ?? [];
    expect(columns.map((column) => column.field)).toEqual([...REP05_RESULT_COLUMNS]);
    expect(columns.map((column) => column.label)).toEqual(
      REP05_RESULT_COLUMNS.map((field) => REP05_COLUMN_LABELS[field]),
    );
    expect(columns).toHaveLength(14);
    expect(columns.filter((column) => column.supplementRef !== undefined).map((column) => column.field)).toEqual([
      'pluginEnabledStatus',
    ]);
    expect(columns.find((column) => column.supplementRef !== undefined)?.supplementRef).toBe(
      PLUGIN_SUPPLEMENT_SOURCE_REF,
    );
    expect(spec.summary?.metrics).toEqual(
      REP05_SUMMARY_METRICS.map((metric) => ({ id: metric.id, label: metric.label, sourceRef: metric.sourceRef })),
    );
    expect(spec.summary?.scope).toBe('FILTERED_ALL');
  });

  it('S19 列名以 yaml/m7 为准：第 12 列是「插件项启用状态」，不采用 MU 框内简写', () => {
    const spec = PLUGIN_SCREENS.find((item) => item.screenId === 'frmPluginQuery') as ClientScreenSpec;
    const column = spec.grids[0]?.columns.find((item) => item.field === 'pluginEnabledStatus');
    expect(column?.label).toBe('插件项启用状态');
    expect(spec.layout).toContain('插件版本 | 插件说明 | 兼容状态 | 启用状态 | 配置来源 | 最后修改时间');
    expect(REP05_COLUMN_LABELS.pluginEnabledStatus).toBe('插件项启用状态');
  });

  it('S18 只读兼容详情元素溯源到布局原文 L1562~L1566，不新增行动点', () => {
    const spec = PLUGIN_SCREENS.find((item) => item.screenId === 'frmPluginManager') as ClientScreenSpec;
    const element = spec.elements.find((item) => item.id === 'txtCompatDetail');
    expect(element?.type).toBe('TEXTAREA');
    expect(element?.io).toBe('O');
    expect(element?.required).toBe(false);
    expect(element?.dataBinding).toBe('configSummary');
    expect(element?.supplementRef).toBe(PLUGIN_COMPAT_DETAIL_SOURCE_REF);
    expect(spec.layout).toContain('插件名称 / 版本 / 所属组合包 / 兼容状态 / 启用配置摘要');
    expect(spec.actions).toHaveLength(6);
    expect(spec.actions.map((action) => action.actionId)).not.toContain('actPluginConfirmCompat');
  });

  it('S19 导出格式增补溯源到 §5.2.5，不冒充 yaml 建模内容', () => {
    const spec = PLUGIN_SCREENS.find((item) => item.screenId === 'frmPluginQuery') as ClientScreenSpec;
    const element = spec.elements.find((item) => item.id === 'cboExportFormat');
    expect(element?.type).toBe('COMBO');
    expect(element?.required).toBe(true);
    expect(element?.optionValues).toEqual(['XLSX', 'CSV']);
    expect(element?.supplementRef).toBe(PLUGIN_SUPPLEMENT_SOURCE_REF);
    expect(spec.elements.filter((item) => item.supplementRef !== undefined).map((item) => item.id)).toEqual([
      'cboExportFormat',
    ]);
  });

  it('两屏合计 8 个行动点，与 yaml 建模数量一致', () => {
    const total = SCREEN_IDS.reduce((sum, screenId) => sum + (yamlById.get(screenId)?.actions.length ?? 0), 0);
    expect(total).toBe(8);
    expect(PLUGIN_SCREENS.flatMap((screen) => screen.actions)).toHaveLength(8);
  });
});
