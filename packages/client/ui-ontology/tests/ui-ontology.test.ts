import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BEHAVIORS,
  PERMISSION_IDS,
  findBehavior,
  type CordisContextLike,
} from '@ontology-harness/contracts';
import {
  ONTOLOGY_MENU,
  ONTOLOGY_SCREENS,
  ONTOLOGY_UI_PLUGIN_ID,
  ONTOLOGY_UI_SERVICE_KEY,
  ontologyClientManifest,
  uiOntologyPlugin,
} from '../src/index.js';

const packageJson = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  name: string;
  exports: Record<string, { import: string }>;
  dsh: { client: { id: string; runtime: string; entry: string; menus: string[]; screens: string[] } };
};

const SLICE_BEHAVIORS = ['FUNC-01', 'FUNC-02', 'FUNC-03', 'FUNC-04', 'FUNC-05', 'FUNC-27', 'FUNC-28', 'Q-01'];

describe('MU 菜单元数据（yaml/mu L7~L21）', () => {
  it('menu-ontology 含四个叶子菜单并指向对应屏幕', () => {
    expect(ONTOLOGY_MENU.menuId).toBe('menu-ontology');
    expect(ONTOLOGY_MENU.name).toBe('本体建模');
    expect(ONTOLOGY_MENU.children).toEqual([
      { menuId: 'menu-onto-model', name: '本体模型维护', screenRef: 'frmOntologyModelList' },
      { menuId: 'menu-onto-element', name: '本体元素定义', screenRef: 'frmOntologyElementEdit' },
      { menuId: 'menu-onto-release', name: '本体发布版本', screenRef: 'frmOntologyReleaseList' },
      { menuId: 'menu-onto-query', name: '本体资产查询', screenRef: 'frmOntologyQuery' },
    ]);
    for (const leaf of ONTOLOGY_MENU.children ?? []) {
      expect(ONTOLOGY_SCREENS.some((screen) => screen.screenId === leaf.screenRef)).toBe(true);
    }
  });
});

describe('MU 屏幕与操作点元数据（S01~S04）', () => {
  it('四个屏幕编号、类型与原型编号一一对应', () => {
    expect(ONTOLOGY_SCREENS.map((screen) => [screen.screenId, screen.prototypeRef, screen.screenType])).toEqual([
      ['frmOntologyModelList', 'S01', 'LIST_MAINTENANCE'],
      ['frmOntologyElementEdit', 'S02', 'MASTER_DETAIL_FORM'],
      ['frmOntologyReleaseList', 'S03', 'LIST_MAINTENANCE'],
      ['frmOntologyQuery', 'S04', 'QUERY_LIST'],
    ]);
    expect(ONTOLOGY_SCREENS.map((screen) => screen.name)).toEqual([
      '本体模型维护',
      '本体元素定义',
      '本体发布版本',
      '本体资产查询',
    ]);
  });

  it('操作点数量 9/6/4/2，共 21 个，actionId 全局唯一', () => {
    expect(ONTOLOGY_SCREENS.map((screen) => screen.actions.length)).toEqual([9, 6, 4, 2]);
    const actionIds = ONTOLOGY_SCREENS.flatMap((screen) => screen.actions.map((action) => action.actionId));
    expect(actionIds).toHaveLength(21);
    expect(new Set(actionIds).size).toBe(21);
  });

  it('S03 的发布新版本与确认发布为 SUBMIT，其余为 BUTTON', () => {
    const release = ONTOLOGY_SCREENS[2]!;
    expect(release.actions.map((action) => [action.actionId, action.actionType])).toEqual([
      ['actReleaseNew', 'SUBMIT'],
      ['actReleaseConfirm', 'SUBMIT'],
      ['actReleaseOffline', 'BUTTON'],
      ['actReleaseArchive', 'BUTTON'],
    ]);
    const others = ONTOLOGY_SCREENS.filter((screen) => screen.screenId !== 'frmOntologyReleaseList');
    expect(others.flatMap((screen) => screen.actions).every((action) => action.actionType === 'BUTTON')).toBe(true);
  });

  it('每个操作点的 behaviorRef 存在于行为台账，permissionRef 与行为 requiredPermissions 一致', () => {
    for (const screen of ONTOLOGY_SCREENS) {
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

  it('本切片全部功能与查询行为都有界面入口', () => {
    const covered = new Set(ONTOLOGY_SCREENS.flatMap((screen) => screen.actions.map((action) => action.behaviorRef)));
    for (const behaviorRef of SLICE_BEHAVIORS) {
      expect(covered.has(behaviorRef), `${behaviorRef} 缺少操作点`).toBe(true);
    }
    expect([...covered].every((behaviorRef) => BEHAVIORS.some((behavior) => behavior.id === behaviorRef))).toBe(true);
  });
});

describe('Client 插件清单与 package.json 声明一致', () => {
  it('dsh.client 的 id/runtime/entry/menus/screens 与代码清单一致', () => {
    expect(packageJson.ontologyHarness.client.id).toBe(ONTOLOGY_UI_PLUGIN_ID);
    expect(packageJson.ontologyHarness.client.runtime).toBe('client');
    expect(packageJson.ontologyHarness.client.entry).toBe(ontologyClientManifest.entry);
    expect(packageJson.ontologyHarness.client.menus).toEqual(ontologyClientManifest.menus.map((menu) => menu.menuId));
    expect(packageJson.ontologyHarness.client.screens).toEqual(ontologyClientManifest.screens.map((screen) => screen.screenId));
    expect(packageJson.exports['./client']?.default).toBe(ontologyClientManifest.entry);
    expect(packageJson.name).toBe('@ontology-harness/ui-ontology');
  });

  it('apply 向 ctx 贡献 ontology-ui 清单，默认导出即插件实例', async () => {
    const provided = new Map<string, unknown>();
    const ctx: CordisContextLike = {
      provide(name, service) {
        provided.set(name, service);
      },
    };
    // apply 异步化：Node 台账口径（seam 缺席）依旧只 provide 不注册
    await uiOntologyPlugin.apply(ctx);
    expect(uiOntologyPlugin.name).toBe(ONTOLOGY_UI_PLUGIN_ID);
    expect(ONTOLOGY_UI_SERVICE_KEY).toBe('ontology-ui');
    expect(provided.get('ontology-ui')).toBe(ontologyClientManifest);
  });
});