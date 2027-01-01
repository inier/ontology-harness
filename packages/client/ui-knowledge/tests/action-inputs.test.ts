import { describe, expect, it } from 'vitest';
import type { ActionInputRequirement, ScreenAdapter } from '@ontology-harness/client-kit';
import { createKnowledgeUiController } from '../src/controllers/index.js';
import { createKnowledgeScreenAdapters } from '../src/panel/adapters.js';
import { KNOWLEDGE_SCREENS } from '../src/client.js';
import {
  ACCESS_TYPE_VALUES,
  DOC_TYPE_VALUES,
  ENABLED_STATUS_VALUES,
} from '../src/screens/knowledge-ui-options.js';
import {
  KB_DATA_SOURCE_INPUTS,
  KB_DOCUMENT_INPUTS,
  KB_DOC_QUERY_INPUTS,
  KB_LIST_INPUTS,
  KB_SEARCH_TEST_INPUTS,
  ONTOLOGY_GRAPH_QUERY_INPUTS,
  knowledgeActionInputs,
} from '../src/screens/action-inputs.js';
import { KNOWLEDGE_ACTION_DIALOGS } from '../src/panel/action-dialogs.js';
import { createFakeKnowledgeGateway } from './fake-gateway.js';

/**
 * 必填入参映射的双重核对：
 * ① 声明的键集合逐屏等于屏幕规格的行动点集合（19 个，不漏不多）；
 * ② 每条 message 逐字等于真实控制器在缺该入参时抛出的中文原文——实跑控制器，不抄文案。
 */

const MAPS: Readonly<Record<string, Readonly<Record<string, readonly ActionInputRequirement[]>>>> = {
  frmKbList: KB_LIST_INPUTS,
  frmKbDataSourceList: KB_DATA_SOURCE_INPUTS,
  frmKbDocumentList: KB_DOCUMENT_INPUTS,
  frmKbDocQuery: KB_DOC_QUERY_INPUTS,
  frmKbSearchTest: KB_SEARCH_TEST_INPUTS,
  frmOntologyGraphQuery: ONTOLOGY_GRAPH_QUERY_INPUTS,
};

/** 规格弹窗是保存类行动点的前置条件（无 binding，不入映射），按真实行动点打开 */
const SPEC_DIALOG_OPENER: Readonly<Record<string, string>> = {
  actKbSave: 'actKbAdd',
  actDsSave: 'actDsAdd',
  actDocSave: 'actDocUpload',
};

function valueOf(binding: string): string {
  switch (binding) {
    case 'kbCode':
      return 'KB-SEED';
    case 'accessType':
      return ACCESS_TYPE_VALUES[0] ?? '';
    case 'enabledStatus':
    case 'ontologyEnabled':
      return ENABLED_STATUS_VALUES[0] ?? '';
    case 'docType':
      return DOC_TYPE_VALUES[0] ?? '';
    default:
      return '界面必填项取值';
  }
}

async function adapterOf(screenId: string): Promise<ScreenAdapter> {
  const fake = createFakeKnowledgeGateway();
  const controller = await createKnowledgeUiController(fake.gateway);
  const adapters = createKnowledgeScreenAdapters(controller, fake.gateway.actor.permissions);
  const adapter = adapters.find((item) => item.screenId === screenId);
  if (adapter === undefined) throw new Error(`缺少适配器：${screenId}`);
  return adapter;
}

describe('必填入参映射：声明集合与屏幕规格一致', () => {
  it('六屏 19 个行动点逐一声明，键集合不多不少', () => {
    const declared: string[] = [];
    for (const screen of KNOWLEDGE_SCREENS) {
      const map = MAPS[screen.screenId];
      expect(map, screen.screenId).toBeDefined();
      expect(Object.keys(map ?? {}).sort()).toEqual(screen.actions.map((action) => action.actionId).sort());
      for (const action of screen.actions) {
        expect(knowledgeActionInputs(screen.screenId, action.actionId)).toBe(map?.[action.actionId]);
        declared.push(`${screen.screenId}:${action.actionId}`);
      }
    }
    expect(declared).toHaveLength(19);
    expect(new Set(declared).size).toBe(19);
  });

  it('两个查询屏的条件与导出格式均非必填，声明为空数组而非漏声明', () => {
    expect(KB_DOC_QUERY_INPUTS['actDocQuery']).toEqual([]);
    expect(KB_DOC_QUERY_INPUTS['actDocQueryExport']).toEqual([]);
    expect(ONTOLOGY_GRAPH_QUERY_INPUTS['actGraphQuery']).toEqual([]);
    expect(ONTOLOGY_GRAPH_QUERY_INPUTS['actGraphQueryExport']).toEqual([]);
  });

  it('未声明的屏幕/行动点返回空声明，不抛错', () => {
    expect(knowledgeActionInputs('frmUnknown', 'actUnknown')).toEqual([]);
    expect(knowledgeActionInputs('frmKbDocQuery', 'actUnknown')).toEqual([]);
  });

  it('行操作走选中键，保存类走输入元素；数据源/文档的选中键不是 kbCode', () => {
    expect(KB_LIST_INPUTS['actKbVoid']).toEqual([
      { binding: 'kbCode', kind: 'selection', message: '请先在列表中选择一行知识库' },
    ]);
    expect(KB_DATA_SOURCE_INPUTS['actDsSync']).toEqual([
      { binding: 'dataSourceCode', kind: 'selection', message: '请先在列表中选择一行知识数据源' },
    ]);
    expect(KB_DOCUMENT_INPUTS['actDocParse']).toEqual([
      { binding: 'docCode', kind: 'selection', message: '请先在列表中选择一行知识文档' },
    ]);
  });

  it('S07 文件大小是唯一由面板层弹窗补的入参，其余四项仍在规格弹窗里', () => {
    expect(KNOWLEDGE_ACTION_DIALOGS).toHaveLength(1);
    const dialog = KNOWLEDGE_ACTION_DIALOGS[0];
    expect(dialog?.screenId).toBe('frmKbDocumentList');
    expect(dialog?.actionId).toBe('actDocSave');
    expect(dialog?.fields.map((field) => field.binding)).toEqual(['fileSizeKb']);
    const docScreen = KNOWLEDGE_SCREENS.find((screen) => screen.screenId === 'frmKbDocumentList');
    const bindings = (docScreen?.elements ?? []).map((element) => element.dataBinding ?? element.id);
    expect(bindings).not.toContain('fileSizeKb');
    for (const binding of ['kbCode', 'docName', 'docType', 'fileSource']) {
      expect(bindings, binding).toContain(binding);
    }
  });
});

describe('必填入参映射：message 逐字等于控制器原文', () => {
  const cases: readonly { screenId: string; actionId: string; index: number }[] = [];
  for (const screen of KNOWLEDGE_SCREENS) {
    for (const action of screen.actions) {
      const requirements = knowledgeActionInputs(screen.screenId, action.actionId);
      for (let index = 0; index < requirements.length; index += 1) {
        cases.push({ screenId: screen.screenId, actionId: action.actionId, index });
      }
    }
  }

  it('缺第 N 条必填入参时，控制器抛出的中文原文与映射逐字一致', async () => {
    expect(cases.length).toBeGreaterThan(0);
    const covered: string[] = [];
    for (const item of cases) {
      const requirements = knowledgeActionInputs(item.screenId, item.actionId);
      const missing = requirements[item.index];
      expect(missing).toBeDefined();
      const adapter = await adapterOf(item.screenId);
      const opener = SPEC_DIALOG_OPENER[item.actionId];
      if (opener !== undefined) await adapter.invoke(opener);
      const write = (binding: string, value: string): void => {
        if (adapter.view().dialog !== undefined) adapter.setDialogValue(binding, value);
        else adapter.setField(binding, value);
      };
      // 先按真实输入路径补齐前 N-1 条
      for (const satisfied of requirements.slice(0, item.index)) {
        if (satisfied.kind === 'selection') adapter.select(String(adapter.view().rows[0]?.[satisfied.binding] ?? ''));
        else write(satisfied.binding, valueOf(satisfied.binding));
      }
      // 新增弹窗给枚举项预置了默认值，缺省态要由「用户清空该项」造出来
      const current = adapter.view();
      const filled = current.dialog?.values[missing?.binding ?? ''] ?? current.form[missing?.binding ?? ''] ?? '';
      if (missing?.kind === 'field' && filled !== '') write(missing.binding, '');
      const result = await adapter.invoke(item.actionId);
      const where = `${item.screenId}:${item.actionId}:${missing?.binding}`;
      expect(result.ok, where).toBe(false);
      expect(result.message, where).toBe(missing?.message);
      covered.push(where);
    }
    expect(new Set(covered).size).toBe(cases.length);
  });
});