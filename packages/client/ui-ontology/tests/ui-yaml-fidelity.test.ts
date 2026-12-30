import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ELEMENT_IOS,
  CONTROL_TYPES,
  SCREEN_TYPES,
  type ClientScreenSpec,
} from '@ontology-harness/contracts';
import { ONTOLOGY_SCREENS } from '../src/client.js';

/**
 * MU 保真核对：直接重读 yaml/mu-ui-model.yaml，逐字段比对 S01~S04 的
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
  'frmOntologyModelList',
  'frmOntologyElementEdit',
  'frmOntologyReleaseList',
  'frmOntologyQuery',
] as const;

describe('MU 界面模型保真（yaml/mu-ui-model.yaml）', () => {
  it('解析器取到四个本体屏幕且元素/操作点非空', () => {
    expect(yamlScreens.length).toBeGreaterThan(4);
    for (const screenId of SCREEN_IDS) {
      const yaml = yamlById.get(screenId);
      expect(yaml, screenId).toBeDefined();
      expect(yaml?.elements.length).toBeGreaterThan(0);
      expect(yaml?.actions.length).toBeGreaterThan(0);
      expect(yaml?.layout.length).toBeGreaterThan(0);
    }
  });

  it.each(SCREEN_IDS)('%s 的 screenId/name/screenType 与 yaml 逐字一致', (screenId) => {
    const spec = ONTOLOGY_SCREENS.find((item) => item.screenId === screenId) as ClientScreenSpec;
    const yaml = yamlById.get(screenId) as YamlScreen;
    expect(spec).toBeDefined();
    expect(spec.name).toBe(yaml.name);
    expect(spec.screenType).toBe(yaml.screenType);
    expect(SCREEN_TYPES).toContain(spec.screenType);
    expect(spec.prototypeRef).toBe(
      { frmOntologyModelList: 'S01', frmOntologyElementEdit: 'S02', frmOntologyReleaseList: 'S03', frmOntologyQuery: 'S04' }[screenId],
    );
  });

  it.each(SCREEN_IDS)('%s 的 layout 是 yaml 块标量的逐字副本且行号溯源正确', (screenId) => {
    const spec = ONTOLOGY_SCREENS.find((item) => item.screenId === screenId) as ClientScreenSpec;
    const yaml = yamlById.get(screenId) as YamlScreen;
    expect(spec.layout).toBe(yaml.layout);
    expect(spec.layoutSourceRef).toBe(`yaml/mu-ui-model.yaml L${yaml.layoutFrom}~L${yaml.layoutTo}`);
  });

  it.each(SCREEN_IDS)('%s 的 elements 覆盖 yaml 全部元素且字段逐字一致', (screenId) => {
    const spec = ONTOLOGY_SCREENS.find((item) => item.screenId === screenId) as ClientScreenSpec;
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

  it.each(SCREEN_IDS)('%s 超出 yaml 的元素一律带增补溯源', (screenId) => {
    const spec = ONTOLOGY_SCREENS.find((item) => item.screenId === screenId) as ClientScreenSpec;
    const yaml = yamlById.get(screenId) as YamlScreen;
    const yamlIds = new Set(yaml.elements.map((element) => element.id));
    const extras = spec.elements.filter((element) => !yamlIds.has(element.id));
    for (const extra of extras) {
      expect(extra.supplementRef, `${screenId}.${extra.id}`).toMatch(/^OPEN-0[1-4]$/);
    }
    if (screenId === 'frmOntologyQuery') {
      expect(extras.map((element) => element.id).sort()).toEqual([
        'cboExportFormat',
        'dtpReleasedFrom',
        'dtpReleasedTo',
      ]);
    } else {
      expect(extras).toHaveLength(0);
    }
  });

  it.each(SCREEN_IDS)('%s 的 actions 与 yaml 逐条逐字段一致（含顺序）', (screenId) => {
    const spec = ONTOLOGY_SCREENS.find((item) => item.screenId === screenId) as ClientScreenSpec;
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

  it('四屏合计 21 个行动点，与 yaml 建模数量一致', () => {
    const total = SCREEN_IDS.reduce((sum, screenId) => sum + (yamlById.get(screenId)?.actions.length ?? 0), 0);
    expect(total).toBe(21);
    expect(ONTOLOGY_SCREENS.flatMap((screen) => screen.actions)).toHaveLength(21);
  });
});