import type {
  ExportYamlView,
  OntologyClientGatewayPort,
  OntologyModelView,
  OntologyValidationView,
} from '@ontology-harness/contracts';
import { ONTOLOGY_MODEL_LIST_SCREEN } from '../screens/ontology-model-list.js';
import {
  optionalText,
  requireSelection,
  requireText,
  runAction,
  uiPrecondition,
  type UiActionResult,
} from './support.js';

export interface ModelDialogState {
  readonly mode: 'add' | 'edit';
  readonly values: Record<string, string>;
}

export interface ModelListState {
  readonly rows: readonly OntologyModelView[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly totalPages: number;
  readonly selectedModelCode?: string;
  readonly dialog?: ModelDialogState;
  /** 本地表单暂存（仅界面状态，不发请求）：供屏幕适配器 setField 写入 */
  readonly form: Readonly<Record<string, string>>;
  readonly lastValidation?: OntologyValidationView;
  readonly lastExport?: ExportYamlView;
}

const YAML_SOURCES = ['草稿定义', '发布版本快照'] as const;

/** S01 本体模型维护：9 个行动点（FUNC-01/02/03/04/05/28）。网关端口异步化，业务语义不变。 */
export async function createModelListController(gateway: OntologyClientGatewayPort) {
  const screen = ONTOLOGY_MODEL_LIST_SCREEN;
  let state: ModelListState = {
    rows: [],
    total: 0,
    page: 1,
    pageSize: screen.pagination?.defaultPageSize ?? 20,
    totalPages: 0,
    form: {},
  };

  async function refresh(page = state.page, pageSize = state.pageSize): Promise<void> {
    const view = await gateway.listModels({ page, pageSize });
    state = { ...state, ...view };
  }

  function selectedModel(): string {
    return requireSelection(state.selectedModelCode, '请先在列表中选择一行本体模型');
  }

  function openDialog(mode: 'add' | 'edit', values: Record<string, string>): void {
    state = { ...state, dialog: { mode, values } };
  }

  function dialogValues(): ModelDialogState {
    if (!state.dialog) {
      throw uiPrecondition('请先打开新增或编辑本体模型对话框');
    }
    return state.dialog;
  }

  await refresh();

  return {
    screen,
    state: (): ModelListState => state,
    refresh,
    select(modelCode: string | undefined): void {
      state = { ...state, selectedModelCode: modelCode };
    },
    /** 纯本地表单写入：只改界面状态，不发请求 */
    setField(field: string, value: string): void {
      state = { ...state, form: { ...state.form, [field]: value } };
    },
    setDialogValue(field: string, value: string): void {
      const dialog = dialogValues();
      state = { ...state, dialog: { mode: dialog.mode, values: { ...dialog.values, [field]: value } } };
    },
    closeDialog(): void {
      state = { ...state, dialog: undefined };
    },
    async invoke(actionId: string, form: Readonly<Record<string, unknown>> = {}): Promise<UiActionResult> {
      return runAction(gateway, screen.actions, actionId, async () => {
        switch (actionId) {
          case 'actOntoModelAdd': {
            openDialog('add', {});
            return { message: '已打开新增本体模型对话框' };
          }
          case 'actOntoModelEdit': {
            const detail = await gateway.getModelDetail({ modelCode: selectedModel() });
            openDialog('edit', {
              modelCode: detail.modelCode,
              modelName: detail.modelName,
              businessDomain: detail.businessDomain,
              businessOwner: detail.businessOwner ?? '',
              modelDescription: detail.modelDescription ?? '',
            });
            return { message: `已打开编辑本体模型对话框：${detail.modelName}`, data: detail };
          }
          case 'actOntoModelSave': {
            const dialog = dialogValues();
            const modelName = requireText(dialog.values, 'modelName', '模型名称不能为空');
            const businessDomain = requireText(dialog.values, 'businessDomain', '业务域不能为空');
            const businessOwner = optionalText(dialog.values, 'businessOwner');
            const modelDescription = optionalText(dialog.values, 'modelDescription');
            const saved =
              dialog.mode === 'add'
                ? await gateway.createModel({ modelName, businessDomain, businessOwner, modelDescription })
                : await gateway.updateModel({
                    modelCode: dialog.values.modelCode ?? '',
                    modelName,
                    businessDomain,
                    businessOwner,
                    modelDescription,
                  });
            state = { ...state, dialog: undefined, selectedModelCode: saved.modelCode };
            await refresh();
            return { message: `本体模型已保存：${saved.modelName}`, data: saved };
          }
          case 'actOntoModelDelete': {
            const modelCode = selectedModel();
            const deleted = await gateway.deleteDraft({ modelCode });
            state = { ...state, selectedModelCode: undefined };
            await refresh();
            return {
              message: `草稿已删除：${deleted.modelCode}，清理元素 ${deleted.deletedElementCount} 个、校验记录 ${deleted.deletedValidationCount} 条`,
              data: deleted,
            };
          }
          case 'actOntoModelValidate': {
            const validation = await gateway.validateModel({ modelCode: selectedModel() });
            state = { ...state, lastValidation: validation };
            await refresh();
            const violations = validation.checkItems.flatMap((item) => item.violations);
            const suffix = violations.length === 0 ? '' : `：${violations.join('；')}`;
            return {
              message: `校验${validation.validationConclusion}（${validation.passedCheckItems}/${validation.totalCheckItems} 项通过）${suffix}`,
              data: validation,
            };
          }
          case 'actOntoModelPublish': {
            const modelCode = selectedModel();
            const releaseVersionNo = requireText(form, 'releaseVersionNo', '发布版本号不能为空');
            const published = await gateway.publishModel({
              modelCode,
              releaseVersionNo,
              releaseNote: optionalText(form, 'releaseNote'),
            });
            await refresh();
            return {
              message: `已发布版本 ${published.release.releaseVersionNo}，登记语义条目 ${published.semanticEntryCount} 条`,
              data: published,
            };
          }
          case 'actOntoModelArchive': {
            const archived = await gateway.archiveModel({ modelCode: selectedModel() });
            await refresh();
            return {
              message: `模型已归档：${archived.model.modelName}，联动归档版本 ${archived.archivedReleaseCodes.length} 个、失效语义条目 ${archived.invalidatedEntryCount} 条`,
              data: archived,
            };
          }
          case 'actOntoModelImport': {
            const yamlText = requireText(form, 'yamlText', '导入内容不能为空');
            const imported = await gateway.importYaml({
              modelCode: optionalText(form, 'modelCode'),
              yamlText,
            });
            state = { ...state, selectedModelCode: imported.modelCode };
            await refresh();
            return {
              message: `已导入本体定义（${imported.mode}），元素 ${imported.elementCount} 个`,
              data: imported,
            };
          }
          case 'actOntoModelExport': {
            const modelCode = selectedModel();
            const source = optionalText(form, 'source') ?? '草稿定义';
            if (!YAML_SOURCES.includes(source as (typeof YAML_SOURCES)[number])) {
              throw uiPrecondition('导出来源只支持草稿定义或发布版本快照', { source });
            }
            const exported = await gateway.exportYaml({
              modelCode,
              source: source as (typeof YAML_SOURCES)[number],
              releaseCode: optionalText(form, 'releaseCode'),
            });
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

export type ModelListController = Awaited<ReturnType<typeof createModelListController>>;