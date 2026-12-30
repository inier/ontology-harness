import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BEHAVIORS,
  PERMISSION_IDS,
  findBehavior,
  type CordisContextLike,
} from '@ontology-harness/contracts';
import {
  KNOWLEDGE_MENU,
  KNOWLEDGE_MENU_DEFERRED_LEAVES,
  KNOWLEDGE_MENU_DEFERRED_REASON,
  KNOWLEDGE_MENU_MU,
  KNOWLEDGE_SCREENS,
  KNOWLEDGE_UI_PLUGIN_ID,
  KNOWLEDGE_UI_SERVICE_KEY,
  knowledgeClientManifest,
  uiKnowledgePlugin,
} from '../src/index.js';
import * as nodeBarrel from '../src/index.js';

const packageJson = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  name: string;
  exports: Record<string, { import: string }>;
  dsh: { client: { id: string; runtime: string; entry: string; menus: string[]; screens: string[] } };
};

/** 本切片实现的行为（FUNC-10 / FUNC-29 属 Slice 4，只保留禁用入口） */
const SLICE_BEHAVIORS = ['FUNC-06', 'FUNC-07', 'FUNC-08', 'FUNC-09', 'FUNC-11', 'FUNC-33', 'FUNC-34', 'Q-02'];
const DEFERRED_BEHAVIORS = ['FUNC-10', 'FUNC-29'];

describe('MU 菜单元数据（yaml/mu L22~L40）', () => {
  it('KNOWLEDGE_MENU_MU 是六个叶子的逐字副本', () => {
    expect(KNOWLEDGE_MENU_MU.menuId).toBe('menu-kb');
    expect(KNOWLEDGE_MENU_MU.name).toBe('知识库');
    expect(KNOWLEDGE_MENU_MU.children).toEqual([
      { menuId: 'menu-kb-base', name: '知识库维护', screenRef: 'frmKbList' },
      { menuId: 'menu-kb-datasource', name: '知识数据源', screenRef: 'frmKbDataSourceList' },
      { menuId: 'menu-kb-document', name: '知识文档', screenRef: 'frmKbDocumentList' },
      { menuId: 'menu-kb-doc-query', name: '知识库查询', screenRef: 'frmKbDocQuery' },
      { menuId: 'menu-kb-search', name: '知识检索测试', screenRef: 'frmKbSearchTest' },
      { menuId: 'menu-kb-graph-query', name: '本体图谱查询', screenRef: 'frmOntologyGraphQuery' },
    ]);
  });

  it('实际贡献菜单剔除 Slice 4 叶子，其余顺序与 yaml 一致且都有屏幕', () => {
    expect(KNOWLEDGE_MENU.children).toEqual((KNOWLEDGE_MENU_MU.children ?? []).slice(0, 5));
    expect(KNOWLEDGE_MENU_DEFERRED_LEAVES).toEqual([
      { menuId: 'menu-kb-graph-query', name: '本体图谱查询', screenRef: 'frmOntologyGraphQuery' },
    ]);
    expect(KNOWLEDGE_MENU_DEFERRED_REASON).toContain('Slice 4');
    for (const leaf of KNOWLEDGE_MENU.children ?? []) {
      expect(KNOWLEDGE_SCREENS.some((screen) => screen.screenId === leaf.screenRef)).toBe(true);
    }
    for (const leaf of KNOWLEDGE_MENU_DEFERRED_LEAVES) {
      expect(KNOWLEDGE_SCREENS.some((screen) => screen.screenId === leaf.screenRef)).toBe(false);
    }
  });
});

describe('MU 屏幕与操作点元数据（S05~S09）', () => {
  it('五个屏幕编号、类型与原型编号一一对应', () => {
    expect(KNOWLEDGE_SCREENS.map((screen) => [screen.screenId, screen.prototypeRef, screen.screenType])).toEqual([
      ['frmKbList', 'S05', 'LIST_MAINTENANCE'],
      ['frmKbDataSourceList', 'S06', 'LIST_MAINTENANCE'],
      ['frmKbDocumentList', 'S07', 'LIST_MAINTENANCE'],
      ['frmKbDocQuery', 'S08', 'QUERY_LIST'],
      ['frmKbSearchTest', 'S09', 'QUERY_LIST'],
    ]);
    expect(KNOWLEDGE_SCREENS.map((screen) => screen.name)).toEqual([
      '知识库维护',
      '知识数据源',
      '知识文档',
      '知识库查询',
      '知识检索测试',
    ]);
  });

  it('操作点数量 5/5/4/2/1，共 17 个，actionId 全局唯一且全部为 BUTTON', () => {
    expect(KNOWLEDGE_SCREENS.map((screen) => screen.actions.length)).toEqual([5, 5, 4, 2, 1]);
    const actions = KNOWLEDGE_SCREENS.flatMap((screen) => screen.actions);
    expect(actions).toHaveLength(17);
    expect(new Set(actions.map((action) => action.actionId)).size).toBe(17);
    expect(actions.every((action) => action.actionType === 'BUTTON')).toBe(true);
  });

  it('每个操作点的 behaviorRef 存在于行为台账，permissionRef 与行为 requiredPermissions 一致', () => {
    for (const screen of KNOWLEDGE_SCREENS) {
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

  it('本切片全部功能与查询行为都有界面入口，Slice 4 行为标记为未实现', () => {
    const covered = new Set(KNOWLEDGE_SCREENS.flatMap((screen) => screen.actions.map((action) => action.behaviorRef)));
    for (const behaviorRef of SLICE_BEHAVIORS) {
      expect(covered.has(behaviorRef), `${behaviorRef} 缺少操作点`).toBe(true);
      expect(findBehavior(behaviorRef)?.implementedInSlice).toBe(true);
    }
    for (const behaviorRef of DEFERRED_BEHAVIORS) {
      expect(covered.has(behaviorRef), `${behaviorRef} 应保留禁用入口`).toBe(true);
      expect(findBehavior(behaviorRef)?.implementedInSlice).toBe(false);
    }
    expect([...covered].every((behaviorRef) => BEHAVIORS.some((behavior) => behavior.id === behaviorRef))).toBe(true);
  });
});

describe('Client 插件清单与 package.json 声明一致', () => {
  it('dsh.client 的 id/runtime/entry/menus/screens 与代码清单一致', () => {
    expect(packageJson.dsh.client.id).toBe(KNOWLEDGE_UI_PLUGIN_ID);
    expect(packageJson.dsh.client.runtime).toBe('client');
    expect(packageJson.dsh.client.entry).toBe(knowledgeClientManifest.entry);
    expect(packageJson.dsh.client.menus).toEqual(knowledgeClientManifest.menus.map((menu) => menu.menuId));
    expect(packageJson.dsh.client.screens).toEqual(knowledgeClientManifest.screens.map((screen) => screen.screenId));
    expect(packageJson.exports['./client']?.import).toBe(knowledgeClientManifest.entry);
    expect(packageJson.name).toBe('@ontology-harness/ui-knowledge');
  });

  it('apply 向 ctx 贡献 knowledge-ui 清单，默认导出即插件实例', () => {
    const provided = new Map<string, unknown>();
    const ctx: CordisContextLike = {
      provide(name, service) {
        provided.set(name, service);
      },
    };
    uiKnowledgePlugin.apply(ctx);
    expect(uiKnowledgePlugin.name).toBe(KNOWLEDGE_UI_PLUGIN_ID);
    expect(KNOWLEDGE_UI_SERVICE_KEY).toBe('knowledge-ui');
    expect(provided.get('knowledge-ui')).toBe(knowledgeClientManifest);
  });
});
describe('cordis 挂载入口（Node barrel）', () => {
  it('包根必须导出 default 插件对象，否则 registry.plugin 判 invalid plugin 且 entry 无 fiber', () => {
    expect(nodeBarrel.default).toBe(uiKnowledgePlugin);
    expect(nodeBarrel.default.name).toBe(KNOWLEDGE_UI_PLUGIN_ID);
    expect(typeof nodeBarrel.default.apply).toBe('function');
    const provided = new Map<string, unknown>();
    const ctx: CordisContextLike = {
      provide(name, service) {
        provided.set(name, service);
      },
    };
    nodeBarrel.default.apply(ctx);
    expect(provided.get(KNOWLEDGE_UI_SERVICE_KEY)).toBe(knowledgeClientManifest);
  });
});
