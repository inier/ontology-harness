import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BEHAVIORS,
  PERMISSION_IDS,
  findBehavior,
  type CordisContextLike,
} from '@ontology-harness/contracts';
import {
  PLUGIN_MENU,
  PLUGIN_PANEL_ID,
  PLUGIN_PANEL_ORDER,
  PLUGIN_SCREENS,
  PLUGIN_UI_PLUGIN_ID,
  PLUGIN_UI_SERVICE_KEY,
  pluginClientManifest,
  uiPluginPlugin,
} from '../src/index.js';
import * as nodeBarrel from '../src/index.js';

const packageJson = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  name: string;
  exports: Record<string, { import: string; default?: string }>;
  dsh: { client: { platform: string; inject: string[] } };
  ontologyHarness: {
    client: { id: string; runtime: string; entry: string; menus: string[]; screens: string[] };
  };
};

/** D5 插件扩展域本切片实现的行为台账 */
const SLICE_BEHAVIORS = ['FUNC-23', 'FUNC-24', 'FUNC-25', 'FUNC-26', 'Q-05'];

describe('MU 菜单元数据（yaml/mu L70~L78）', () => {
  it('PLUGIN_MENU 是两个叶子的逐字副本', () => {
    expect(PLUGIN_MENU.menuId).toBe('menu-plugin');
    expect(PLUGIN_MENU.name).toBe('插件扩展');
    expect(PLUGIN_MENU.children).toEqual([
      { menuId: 'menu-plugin-manage', name: '组合包与插件', screenRef: 'frmPluginManager' },
      { menuId: 'menu-plugin-query', name: '插件状态查询', screenRef: 'frmPluginQuery' },
    ]);
  });

  it('两个叶子全部有屏幕且顺序与屏幕清单一致，不存在死菜单项', () => {
    const leaves = PLUGIN_MENU.children ?? [];
    expect(leaves).toHaveLength(2);
    for (const leaf of leaves) {
      expect(PLUGIN_SCREENS.some((screen) => screen.screenId === leaf.screenRef), leaf.menuId).toBe(true);
    }
    expect(PLUGIN_SCREENS.map((screen) => screen.screenId)).toEqual(leaves.map((leaf) => leaf.screenRef));
  });

  it('一级导航顺序常量预留为 60，本切片不改平台导航台账', () => {
    expect(PLUGIN_PANEL_ID).toBe('plugin-extension');
    expect(PLUGIN_PANEL_ORDER).toBe(60);
  });
});

describe('MU 屏幕与操作点元数据（S18~S19）', () => {
  it('两个屏幕编号、类型与原型编号一一对应', () => {
    expect(PLUGIN_SCREENS.map((screen) => [screen.screenId, screen.prototypeRef, screen.screenType])).toEqual([
      ['frmPluginManager', 'S18', 'LIST_MAINTENANCE'],
      ['frmPluginQuery', 'S19', 'QUERY_LIST'],
    ]);
    expect(PLUGIN_SCREENS.map((screen) => screen.name)).toEqual(['组合包与插件', '插件状态查询']);
  });

  it('操作点数量 6/2，共 8 个，actionId 全局唯一，仅确认安装为 SUBMIT', () => {
    expect(PLUGIN_SCREENS.map((screen) => screen.actions.length)).toEqual([6, 2]);
    const actions = PLUGIN_SCREENS.flatMap((screen) => screen.actions);
    expect(actions).toHaveLength(8);
    expect(new Set(actions.map((action) => action.actionId)).size).toBe(8);
    expect(actions.filter((action) => action.actionType === 'SUBMIT').map((action) => action.actionId)).toEqual([
      'actPluginInstallConfirm',
    ]);
    expect(actions.filter((action) => action.actionType === 'BUTTON')).toHaveLength(7);
  });

  it('每个操作点的 behaviorRef 存在于行为台账，permissionRef 与行为 requiredPermissions 一致', () => {
    for (const screen of PLUGIN_SCREENS) {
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
    const covered = new Set(PLUGIN_SCREENS.flatMap((screen) => screen.actions.map((action) => action.behaviorRef)));
    for (const behaviorRef of SLICE_BEHAVIORS) {
      expect(covered.has(behaviorRef), `${behaviorRef} 缺少操作点`).toBe(true);
      expect(findBehavior(behaviorRef)?.implementedInSlice, behaviorRef).toBe(true);
    }
    expect([...covered].sort()).toEqual([...SLICE_BEHAVIORS].sort());
    expect([...covered].every((behaviorRef) => BEHAVIORS.some((behavior) => behavior.id === behaviorRef))).toBe(true);
  });

  it('FUNC-25 的 B-08 同步触发在行为台账中登记，界面启停走同一操作点', () => {
    expect(findBehavior('FUNC-25')?.syncTriggers).toContain('B-08');
    const toggle = PLUGIN_SCREENS[0]?.actions.find((action) => action.actionId === 'actPluginToggle');
    expect(toggle?.behaviorRef).toBe('FUNC-25');
    expect(toggle?.permissionRef).toEqual(['PERM-FUNC-25']);
  });

  it('FUNC-24 的安装/确认安装/卸载共用行为与权限，FUNC-26 与 Q-05 各自映射', () => {
    const manager = new Map(PLUGIN_SCREENS[0]?.actions.map((action) => [action.actionId, action]));
    expect(manager.get('actPluginInstall')?.behaviorRef).toBe('FUNC-24');
    expect(manager.get('actPluginInstallConfirm')?.behaviorRef).toBe('FUNC-24');
    expect(manager.get('actPluginUninstall')?.behaviorRef).toBe('FUNC-24');
    expect(manager.get('actPluginViewCompat')?.behaviorRef).toBe('FUNC-26');
    const query = new Map(PLUGIN_SCREENS[1]?.actions.map((action) => [action.actionId, action]));
    expect(query.get('actPluginQuery')?.behaviorRef).toBe('Q-05');
    expect(query.get('actPluginQueryExport')?.behaviorRef).toBe('Q-05');
  });
});

describe('Client 插件清单与 package.json 声明一致', () => {
  it('dsh.client 的 id/platform/runtime/entry/menus/screens 与代码清单一致', () => {
    expect(packageJson.ontologyHarness.client.id).toBe(PLUGIN_UI_PLUGIN_ID);
    expect(packageJson.dsh.client.platform).toBe(pluginClientManifest.platform);
    expect(packageJson.dsh.client.platform).toBe('web');
    expect(packageJson.dsh.client.inject).toHaveLength(7);
    expect(packageJson.ontologyHarness.client.runtime).toBe('client');
    expect(packageJson.ontologyHarness.client.entry).toBe(pluginClientManifest.entry);
    expect(packageJson.exports['./client']?.default).toBe(pluginClientManifest.entry);
    expect(packageJson.exports['./client']?.default).toBe(pluginClientManifest.browserEntry);
    expect(packageJson.ontologyHarness.client.menus).toEqual(pluginClientManifest.menus.map((menu) => menu.menuId));
    expect(packageJson.ontologyHarness.client.screens).toEqual(
      pluginClientManifest.screens.map((screen) => screen.screenId),
    );
    expect(packageJson.name).toBe('@ontology-harness/ui-plugin');
    expect(pluginClientManifest.menus).toEqual([PLUGIN_MENU]);
  });

  it('apply 向 ctx 贡献 plugin-ui 清单，默认导出即插件实例', () => {
    const provided = new Map<string, unknown>();
    const ctx: CordisContextLike = {
      provide(name, service) {
        provided.set(name, service);
      },
    };
    uiPluginPlugin.apply(ctx);
    expect(uiPluginPlugin.name).toBe(PLUGIN_UI_PLUGIN_ID);
    expect(PLUGIN_UI_SERVICE_KEY).toBe('plugin-ui');
    expect(provided.get('plugin-ui')).toBe(pluginClientManifest);
  });
});

describe('cordis 挂载入口（Node barrel）', () => {
  it('包根必须导出 default 插件对象，否则 registry.plugin 判 invalid plugin 且 entry 无 fiber', () => {
    expect(nodeBarrel.default).toBe(uiPluginPlugin);
    expect(nodeBarrel.default.name).toBe(PLUGIN_UI_PLUGIN_ID);
    expect(typeof nodeBarrel.default.apply).toBe('function');
    const provided = new Map<string, unknown>();
    const ctx: CordisContextLike = {
      provide(name, service) {
        provided.set(name, service);
      },
    };
    nodeBarrel.default.apply(ctx);
    expect(provided.get(PLUGIN_UI_SERVICE_KEY)).toBe(pluginClientManifest);
  });
});
