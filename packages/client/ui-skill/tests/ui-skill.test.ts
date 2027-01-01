import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BEHAVIORS,
  PERMISSION_IDS,
  findBehavior,
  type CordisContextLike,
} from '@ontology-harness/contracts';
import {
  SKILL_MENU,
  SKILL_SCREENS,
  SKILL_UI_PLUGIN_ID,
  SKILL_UI_SERVICE_KEY,
  skillClientManifest,
  uiSkillPlugin,
} from '../src/index.js';
import * as nodeBarrel from '../src/index.js';

const packageJson = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  name: string;
  exports: Record<string, { import: string; default?: string }>;
  dsh: { client: { id: string; platform: string; runtime: string; entry: string; menus: string[]; screens: string[] } };
};

/** D3 技能管理域本切片实现的行为台账 */
const SLICE_BEHAVIORS = ['FUNC-12', 'FUNC-13', 'FUNC-14', 'FUNC-15', 'FUNC-16', 'FUNC-30', 'Q-03'];

describe('MU 菜单元数据（yaml/mu L43~L54）', () => {
  it('SKILL_MENU 是三个叶子的逐字副本', () => {
    expect(SKILL_MENU.menuId).toBe('menu-skill');
    expect(SKILL_MENU.name).toBe('技能管理');
    expect(SKILL_MENU.children).toEqual([
      { menuId: 'menu-skill-source', name: '技能来源', screenRef: 'frmSkillSourceList' },
      { menuId: 'menu-skill-catalog', name: '技能目录', screenRef: 'frmSkillList' },
      { menuId: 'menu-skill-query', name: '技能绑定查询', screenRef: 'frmSkillQuery' },
    ]);
  });

  it('三个叶子全部有屏幕且顺序与屏幕清单一致，不存在死菜单项', () => {
    const leaves = SKILL_MENU.children ?? [];
    expect(leaves).toHaveLength(3);
    for (const leaf of leaves) {
      expect(SKILL_SCREENS.some((screen) => screen.screenId === leaf.screenRef), leaf.menuId).toBe(true);
    }
    expect(SKILL_SCREENS.map((screen) => screen.screenId)).toEqual(leaves.map((leaf) => leaf.screenRef));
  });
});

describe('MU 屏幕与操作点元数据（S11~S13）', () => {
  it('三个屏幕编号、类型与原型编号一一对应', () => {
    expect(SKILL_SCREENS.map((screen) => [screen.screenId, screen.prototypeRef, screen.screenType])).toEqual([
      ['frmSkillSourceList', 'S11', 'LIST_MAINTENANCE'],
      ['frmSkillList', 'S12', 'LIST_MAINTENANCE'],
      ['frmSkillQuery', 'S13', 'QUERY_LIST'],
    ]);
    expect(SKILL_SCREENS.map((screen) => screen.name)).toEqual(['技能来源', '技能目录', '技能绑定查询']);
  });

  it('操作点数量 4/7/2，共 13 个，actionId 全局唯一且全部为 BUTTON', () => {
    expect(SKILL_SCREENS.map((screen) => screen.actions.length)).toEqual([4, 7, 2]);
    const actions = SKILL_SCREENS.flatMap((screen) => screen.actions);
    expect(actions).toHaveLength(13);
    expect(new Set(actions.map((action) => action.actionId)).size).toBe(13);
    expect(actions.every((action) => action.actionType === 'BUTTON')).toBe(true);
  });

  it('每个操作点的 behaviorRef 存在于行为台账，permissionRef 与行为 requiredPermissions 一致', () => {
    for (const screen of SKILL_SCREENS) {
      for (const action of screen.actions) {
        const behavior = findBehavior(action.behaviorRef);
        expect(behavior, `${action.actionId} 的行为 ${action.behaviorRef} 未登记`).toBeDefined();
        expect(action.permissionRef).toEqual([...(behavior?.requiredPermissions ?? [])]);
        for (const permission of action.permissionRef) {
          expect(PERMISSION_IDS).toContain(permission);
        }
        expect(action.name.length).toBeGreaterThan(0);
      }
    }
  });

  it('本域全部功能与查询行为都有界面入口且标记为已实现', () => {
    const covered = new Set(SKILL_SCREENS.flatMap((screen) => screen.actions.map((action) => action.behaviorRef)));
    for (const behaviorRef of SLICE_BEHAVIORS) {
      expect(covered.has(behaviorRef), `${behaviorRef} 缺少操作点`).toBe(true);
      expect(findBehavior(behaviorRef)?.implementedInSlice, behaviorRef).toBe(true);
    }
    expect([...covered].sort()).toEqual([...SLICE_BEHAVIORS].sort());
    expect([...covered].every((behaviorRef) => BEHAVIORS.some((behavior) => behavior.id === behaviorRef))).toBe(true);
  });

  it('FUNC-15 的 B-06 同步触发在行为台账中登记，界面停用走同一操作点', () => {
    expect(findBehavior('FUNC-15')?.syncTriggers).toContain('B-06');
    const toggle = SKILL_SCREENS[1]?.actions.find((action) => action.actionId === 'actSkillToggle');
    expect(toggle?.behaviorRef).toBe('FUNC-15');
  });
});

describe('Client 插件清单与 package.json 声明一致', () => {
  it('dsh.client 的 id/platform/runtime/entry/menus/screens 与代码清单一致', () => {
    expect(packageJson.ontologyHarness.client.id).toBe(SKILL_UI_PLUGIN_ID);
    expect(packageJson.dsh.client.platform).toBe(skillClientManifest.platform);
    expect(packageJson.dsh.client.platform).toBe('web');
    expect(packageJson.ontologyHarness.client.runtime).toBe('client');
    expect(packageJson.ontologyHarness.client.entry).toBe(skillClientManifest.entry);
    expect(packageJson.exports['./client']?.default).toBe(skillClientManifest.entry);
    expect(packageJson.exports['./client']?.default).toBe(skillClientManifest.browserEntry);
    expect(packageJson.ontologyHarness.client.menus).toEqual(skillClientManifest.menus.map((menu) => menu.menuId));
    expect(packageJson.ontologyHarness.client.screens).toEqual(skillClientManifest.screens.map((screen) => screen.screenId));
    expect(packageJson.name).toBe('@ontology-harness/ui-skill');
  });

  it('apply 向 ctx 贡献 skill-ui 清单，默认导出即插件实例', () => {
    const provided = new Map<string, unknown>();
    const ctx: CordisContextLike = {
      provide(name, service) {
        provided.set(name, service);
      },
    };
    uiSkillPlugin.apply(ctx);
    expect(uiSkillPlugin.name).toBe(SKILL_UI_PLUGIN_ID);
    expect(SKILL_UI_SERVICE_KEY).toBe('skill-ui');
    expect(provided.get('skill-ui')).toBe(skillClientManifest);
  });
});

describe('cordis 挂载入口（Node barrel）', () => {
  it('包根必须导出 default 插件对象，否则 registry.plugin 判 invalid plugin 且 entry 无 fiber', () => {
    expect(nodeBarrel.default).toBe(uiSkillPlugin);
    expect(nodeBarrel.default.name).toBe(SKILL_UI_PLUGIN_ID);
    expect(typeof nodeBarrel.default.apply).toBe('function');
    const provided = new Map<string, unknown>();
    const ctx: CordisContextLike = {
      provide(name, service) {
        provided.set(name, service);
      },
    };
    nodeBarrel.default.apply(ctx);
    expect(provided.get(SKILL_UI_SERVICE_KEY)).toBe(skillClientManifest);
  });
});