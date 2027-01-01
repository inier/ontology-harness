import { describe, expect, it } from 'vitest';
import type { ActionInputRequirement, ScreenAdapter } from '@ontology-harness/client-kit';
import { createOntologyUiController } from '../src/controllers/index.js';
import { createOntologyScreenAdapters } from '../src/panel/adapters.js';
import { ONTOLOGY_SCREENS } from '../src/client.js';
import {
  ONTOLOGY_ELEMENT_EDIT_INPUTS,
  ONTOLOGY_MODEL_LIST_INPUTS,
  ONTOLOGY_QUERY_INPUTS,
  ONTOLOGY_RELEASE_LIST_INPUTS,
  ontologyActionInputs,
} from '../src/screens/action-inputs.js';
import { ONTOLOGY_ACTION_DIALOGS } from '../src/panel/action-dialogs.js';
import { createFakeGateway, FULL_PERMISSIONS, type FakeGateway } from './fake-gateway.js';

/**
 * 必填入参映射的双重核对：
 * ① 声明的键集合逐屏等于屏幕规格的行动点集合（不漏声明、不多声明）；
 * ② 每条声明的 message 逐字等于真实控制器在缺该入参时抛出的中文原文——
 *    用真实控制器 + 真实适配器实跑，而不是把文案抄一份到用例里。
 */

const MAPS: Readonly<Record<string, Readonly<Record<string, readonly ActionInputRequirement[]>>>> = {
  frmOntologyModelList: ONTOLOGY_MODEL_LIST_INPUTS,
  frmOntologyElementEdit: ONTOLOGY_ELEMENT_EDIT_INPUTS,
  frmOntologyReleaseList: ONTOLOGY_RELEASE_LIST_INPUTS,
  frmOntologyQuery: ONTOLOGY_QUERY_INPUTS,
};

interface Fixture {
  readonly fake: FakeGateway;
  readonly of: (screenId: string) => ScreenAdapter;
  readonly modelCode: string;
  readonly releaseCode: string;
}

async function fixture(): Promise<Fixture> {
  const fake = createFakeGateway({ permissions: FULL_PERMISSIONS });
  const model = fake.gateway.createModel({
    modelName: '供应商本体',
    businessDomain: '供应链',
    elementDefinitions: [
      {
        elementType: '对象类型',
        elementKey: 'Supplier',
        elementName: '供应商',
        definitionContent: '供应商对象类型',
        enabledStatus: '启用',
      },
    ],
  });
  fake.gateway.validateModel({ modelCode: model.modelCode });
  const published = fake.gateway.publishModel({ modelCode: model.modelCode, releaseVersionNo: 'V1.0.0' });
  const ui = await createOntologyUiController(fake.gateway);
  const adapters = createOntologyScreenAdapters(fake.gateway, ui);
  const of = (screenId: string): ScreenAdapter => {
    const adapter = adapters.find((item) => item.screenId === screenId);
    if (adapter === undefined) throw new Error(`缺少适配器：${screenId}`);
    return adapter;
  };
  await of('frmOntologyModelList').refresh();
  await of('frmOntologyReleaseList').refresh();
  return { fake, of, modelCode: model.modelCode, releaseCode: published.release.releaseCode };
}

/** 规格弹窗是保存类行动点的前置条件（无 binding，不入映射），按真实行动点打开 */
async function openSpecDialog(adapter: ScreenAdapter, actionId: string): Promise<void> {
  if (actionId === 'actOntoModelSave') await adapter.invoke('actOntoModelAdd');
  if (actionId === 'actReleaseConfirm') await adapter.invoke('actReleaseNew');
}

describe('必填入参映射：声明集合与屏幕规格一致', () => {
  it('四屏 21 个行动点逐一声明，键集合不多不少', () => {
    const declared: string[] = [];
    for (const screen of ONTOLOGY_SCREENS) {
      const map = MAPS[screen.screenId];
      expect(map, screen.screenId).toBeDefined();
      expect(Object.keys(map ?? {}).sort()).toEqual(screen.actions.map((action) => action.actionId).sort());
      for (const action of screen.actions) {
        expect(ontologyActionInputs(screen.screenId, action.actionId)).toBe(map?.[action.actionId]);
        declared.push(`${screen.screenId}:${action.actionId}`);
      }
    }
    expect(declared).toHaveLength(21);
    expect(new Set(declared).size).toBe(21);
  });

  it('S04 查询与导出的条件均非必填，声明为空数组而非漏声明', () => {
    expect(ONTOLOGY_QUERY_INPUTS['actOntoQuery']).toEqual([]);
    expect(ONTOLOGY_QUERY_INPUTS['actOntoQueryExport']).toEqual([]);
  });

  it('未声明的屏幕/行动点返回空声明，不抛错（装载期由 validatePanelSpec 把触达性缺口拦下）', () => {
    expect(ontologyActionInputs('frmUnknown', 'actUnknown')).toEqual([]);
    expect(ontologyActionInputs('frmOntologyQuery', 'actUnknown')).toEqual([]);
  });

  it('S02 六个行动点全部依赖跨屏上下文，S01 同名入参走行选中', () => {
    for (const requirements of Object.values(ONTOLOGY_ELEMENT_EDIT_INPUTS)) {
      expect(requirements[0]).toMatchObject({ binding: 'modelCode', kind: 'context' });
    }
    expect(ONTOLOGY_MODEL_LIST_INPUTS['actOntoModelEdit']).toEqual([
      { binding: 'modelCode', kind: 'selection', message: '请先在列表中选择一行本体模型' },
    ]);
  });

  it('面板层弹窗的必填字段都在映射里，且 binding 与 kind 对得上', () => {
    for (const dialog of ONTOLOGY_ACTION_DIALOGS) {
      const requirements = ontologyActionInputs(dialog.screenId, dialog.actionId);
      for (const field of dialog.fields.filter((item) => item.required)) {
        const requirement = requirements.find((item) => item.binding === field.binding);
        expect(requirement, `${dialog.actionId}:${field.binding}`).toBeDefined();
        expect(requirement?.kind).toBe(field.kind === 'upload' ? 'upload' : 'field');
      }
    }
  });
});

describe('必填入参映射：message 逐字等于控制器原文', () => {
  const cases: readonly { screenId: string; actionId: string; index: number }[] = [];
  for (const screen of ONTOLOGY_SCREENS) {
    for (const action of screen.actions) {
      const requirements = ontologyActionInputs(screen.screenId, action.actionId);
      for (let index = 0; index < requirements.length; index += 1) {
        cases.push({ screenId: screen.screenId, actionId: action.actionId, index });
      }
    }
  }

  it('缺第 N 条必填入参时，控制器抛出的中文原文与映射逐字一致', async () => {
    expect(cases.length).toBeGreaterThan(0);
    const covered: string[] = [];
    for (const item of cases) {
      const requirements = ontologyActionInputs(item.screenId, item.actionId);
      const missing = requirements[item.index];
      expect(missing).toBeDefined();
      const { of, modelCode, releaseCode } = await fixture();
      const adapter = of(item.screenId);
      await openSpecDialog(adapter, item.actionId);
      const form: Record<string, string> = {};
      // 先按真实输入路径补齐前 N-1 条，只留第 N 条缺失
      for (const satisfied of requirements.slice(0, item.index)) {
        if (satisfied.kind === 'selection') {
          adapter.select(item.screenId === 'frmOntologyReleaseList' ? releaseCode : modelCode);
        } else if (satisfied.kind === 'context') {
          await adapter.activate?.({ modelCode });
          await adapter.refresh();
        } else {
          const value = satisfied.binding === 'modelCode' ? modelCode : satisfied.binding === 'modelName' ? '供应商本体' : '供应链';
          form[satisfied.binding] = value;
          if (adapter.view().dialog !== undefined) adapter.setDialogValue(satisfied.binding, value);
        }
      }
      // 弹窗若给该项预置了默认值，缺省态要由「用户清空该项」造出来
      const current = adapter.view();
      const filled = current.dialog?.values[missing?.binding ?? ''] ?? current.form[missing?.binding ?? ''] ?? '';
      if (missing?.kind === 'field' && filled !== '') {
        if (current.dialog !== undefined) adapter.setDialogValue(missing.binding, '');
        else form[missing.binding] = '';
      }
      const result = await adapter.invoke(item.actionId, form);
      const where = `${item.screenId}:${item.actionId}:${missing?.binding}`;
      expect(result.ok, where).toBe(false);
      expect(result.message, where).toBe(missing?.message);
      covered.push(where);
    }
    expect(new Set(covered).size).toBe(cases.length);
  });
});