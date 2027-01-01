import {
  ELEMENT_TYPES,
  ENABLED_STATUSES,
  type ElementType,
  type EnabledStatus,
  type ExportYamlView,
  type OntologyElementCommand,
  type OntologyElementView,
  type OntologyClientGatewayPort,
  type OntologyModelView,
  type OntologyValidationView,
} from '@ontology-harness/contracts';
import { ONTOLOGY_ELEMENT_EDIT_SCREEN } from '../screens/ontology-element-edit.js';
import {
  optionalText,
  requireSelection,
  requireText,
  runAction,
  uiPrecondition,
  type UiActionResult,
} from './support.js';

/** 从表待保存行：yaml 七列，全部可表格内编辑 */
export interface ElementRow {
  elementType: string;
  elementKey: string;
  elementName: string;
  parentDefKey: string;
  relatedDefKey: string;
  definitionContent: string;
  enabledStatus: string;
}

export interface ElementEditState {
  readonly modelCode?: string;
  readonly master?: OntologyModelView;
  readonly rows: readonly ElementRow[];
  readonly dirty: boolean;
  /** 本地表单暂存（仅界面状态，不发请求）：供屏幕适配器 setField 写入 */
  readonly form: Readonly<Record<string, string>>;
  readonly lastValidation?: OntologyValidationView;
  readonly lastExport?: ExportYamlView;
}

const EMPTY_ROW: ElementRow = {
  elementType: '对象类型',
  elementKey: '',
  elementName: '',
  parentDefKey: '',
  relatedDefKey: '',
  definitionContent: '',
  enabledStatus: '启用',
};

function toRow(element: OntologyElementView): ElementRow {
  return {
    elementType: element.elementType,
    elementKey: element.elementKey,
    elementName: element.elementName,
    parentDefKey: element.parentDefKey ?? '',
    relatedDefKey: element.relatedDefKey ?? '',
    definitionContent: element.definitionContent,
    enabledStatus: element.enabledStatus,
  };
}

function toCommand(row: ElementRow, index: number): OntologyElementCommand {
  if (!ELEMENT_TYPES.includes(row.elementType as ElementType)) {
    throw uiPrecondition(`第 ${index + 1} 行的元素类型取值不在模型枚举范围内`, { row: index + 1 });
  }
  if (!ENABLED_STATUSES.includes(row.enabledStatus as EnabledStatus)) {
    throw uiPrecondition(`第 ${index + 1} 行的启停取值不在模型枚举范围内`, { row: index + 1 });
  }
  return {
    elementType: row.elementType as ElementType,
    elementKey: row.elementKey,
    elementName: row.elementName,
    parentDefKey: row.parentDefKey.trim().length === 0 ? undefined : row.parentDefKey,
    relatedDefKey: row.relatedDefKey.trim().length === 0 ? undefined : row.relatedDefKey,
    definitionContent: row.definitionContent,
    enabledStatus: row.enabledStatus as EnabledStatus,
  };
}

/** S02 本体元素定义（主从表）：6 个行动点 + 表格内增加行/删除行本地编辑。网关端口异步化，业务语义不变。 */
export async function createElementEditController(gateway: OntologyClientGatewayPort) {
  const screen = ONTOLOGY_ELEMENT_EDIT_SCREEN;
  let state: ElementEditState = { rows: [], dirty: false, form: {} };

  function requireModel(): string {
    return requireSelection(state.modelCode, '请先选择要维护的本体模型');
  }

  async function load(modelCode: string): Promise<OntologyModelView> {
    const master = await gateway.getModelDetail({ modelCode });
    state = {
      ...state,
      modelCode,
      master,
      rows: master.elementDefinitions.map(toRow),
      dirty: false,
    };
    return master;
  }

  async function reload(): Promise<void> {
    if (state.modelCode !== undefined) await load(state.modelCode);
  }

  function rowAt(index: number): ElementRow {
    const row = state.rows[index];
    if (!row) {
      throw uiPrecondition('从表行号超出范围', { index });
    }
    return row;
  }

  return {
    screen,
    state: (): ElementEditState => state,
    load,
    addRow(): void {
      state = { ...state, rows: [...state.rows, { ...EMPTY_ROW }], dirty: true };
    },
    deleteRow(index: number): void {
      rowAt(index);
      state = { ...state, rows: state.rows.filter((_, position) => position !== index), dirty: true };
    },
    updateRow(index: number, patch: Partial<ElementRow>): void {
      const row = rowAt(index);
      const next = { ...row, ...patch };
      state = {
        ...state,
        rows: state.rows.map((item, position) => (position === index ? next : item)),
        dirty: true,
      };
    },
    /** 纯本地表单写入：只改界面状态，不发请求 */
    setField(field: string, value: string): void {
      state = { ...state, form: { ...state.form, [field]: value } };
    },
    async invoke(actionId: string, form: Readonly<Record<string, unknown>> = {}): Promise<UiActionResult> {
      return runAction(gateway, screen.actions, actionId, async () => {
        const modelCode = requireModel();
        switch (actionId) {
          case 'actElementSave': {
            if (state.rows.length === 0) {
              throw uiPrecondition('本体模型至少需要一个本体元素定义');
            }
            const saved = await gateway.saveElements({
              modelCode,
              mode: 'replace',
              elementDefinitions: state.rows.map(toCommand),
            });
            state = {
              ...state,
              master: saved,
              rows: saved.elementDefinitions.map(toRow),
              dirty: false,
            };
            return {
              message: `本体元素定义已保存，共 ${saved.elementDefinitions.length} 个元素`,
              data: saved,
            };
          }
          case 'actElementValidate': {
            const validation = await gateway.validateModel({ modelCode });
            state = { ...state, lastValidation: validation };
            await reload();
            const violations = validation.checkItems.flatMap((item) => item.violations);
            const suffix = violations.length === 0 ? '' : `：${violations.join('；')}`;
            return {
              message: `校验${validation.validationConclusion}（${validation.passedCheckItems}/${validation.totalCheckItems} 项通过）${suffix}`,
              data: validation,
            };
          }
          case 'actElementPublish': {
            const releaseVersionNo = requireText(form, 'releaseVersionNo', '发布版本号不能为空');
            const published = await gateway.publishModel({
              modelCode,
              releaseVersionNo,
              releaseNote: optionalText(form, 'releaseNote'),
            });
            await reload();
            return {
              message: `已发布版本 ${published.release.releaseVersionNo}，登记语义条目 ${published.semanticEntryCount} 条`,
              data: published,
            };
          }
          case 'actElementArchive': {
            const archived = await gateway.archiveModel({ modelCode });
            await reload();
            return {
              message: `模型已归档：${archived.model.modelName}，联动归档版本 ${archived.archivedReleaseCodes.length} 个`,
              data: archived,
            };
          }
          case 'actElementImport': {
            const yamlText = requireText(form, 'yamlText', '导入内容不能为空');
            const imported = await gateway.importYaml({ modelCode, yamlText });
            await reload();
            return {
              message: `已导入本体定义（${imported.mode}），元素 ${imported.elementCount} 个`,
              data: imported,
            };
          }
          case 'actElementExport': {
            const exported = await gateway.exportYaml({ modelCode, source: '草稿定义' });
            state = { ...state, lastExport: exported };
            return {
              message: `已导出${exported.source}，元素 ${exported.elementCount} 个`,
              data: exported,
            };
          }
          default:
            throw uiPrecondition('操作点未在本界面实现', { actionId });
        }
      });
    },
  };
}

export type ElementEditController = Awaited<ReturnType<typeof createElementEditController>>;