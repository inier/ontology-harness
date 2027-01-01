import {
  DOC_TYPES,
  type DocumentDetailView,
  type KnowledgeClientGatewayPort,
  type KnowledgeDocumentView,
  type ParseDocumentView,
  type VoidDocumentResultView,
} from '@ontology-harness/contracts';
import { KB_DOCUMENT_LIST_SCREEN } from '../screens/kb-document-list.js';
import {
  optionalNumber,
  optionalText,
  requireEnum,
  requireSelection,
  requireText,
  runAction,
  uiPrecondition,
  type UiActionResult,
} from './support.js';

export interface DocumentDialogState {
  readonly values: Record<string, string>;
}

export interface DocumentListState {
  readonly rows: readonly KnowledgeDocumentView[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly totalPages: number;
  readonly selectedDocCode?: string;
  readonly dialog?: DocumentDialogState;
  readonly lastParse?: ParseDocumentView;
  readonly lastDetail?: DocumentDetailView;
  readonly lastVoid?: VoidDocumentResultView;
  /** 待确认作废的文档编码：首次触发只登记，二次触发同一行才提交（V9 FUNC-29 步骤2，S-06） */
  readonly voidConfirmDocCode?: string;
  readonly voidConfirmMessage?: string;
}

/**
 * S07 知识文档：4 个行动点（FUNC-07 上传/录入与保存、FUNC-08 解析/重新解析、FUNC-29 作废）。
 * actDocParse 先入队解析任务（FUNC-08），再驱动 B-07 执行该任务并回写终态；
 * actDocVoid 先入队作废清理任务（FUNC-29），再驱动 B-12 执行清理与 B-11 实例失效；
 * 真实宿主可把执行环节交给 worker/调度器，本切片由界面显式驱动（无消息队列）。
 * 文件大小与正文是文件上传载荷，MU 未建模为界面元素，由 form 传入。
 */
export async function createDocumentListController(gateway: KnowledgeClientGatewayPort) {
  const screen = KB_DOCUMENT_LIST_SCREEN;
  let state: DocumentListState = {
    rows: [],
    total: 0,
    page: 1,
    pageSize: screen.pagination?.defaultPageSize ?? 20,
    totalPages: 0,
  };

  async function refresh(page = state.page, pageSize = state.pageSize): Promise<void> {
    const view = await gateway.listDocuments({ page, pageSize });
    state = { ...state, ...view };
  }

  function selectedDoc(): string {
    return requireSelection(state.selectedDocCode, '请先在列表中选择一行知识文档');
  }

  function dialogValues(): DocumentDialogState {
    if (!state.dialog) {
      throw uiPrecondition('请先打开上传/录入知识文档对话框');
    }
    return state.dialog;
  }

  await refresh();

  return {
    screen,
    state: (): DocumentListState => state,
    refresh,
    async gotoPage(page: number): Promise<void> {
      await refresh(page);
    },
    async setPageSize(pageSize: number): Promise<void> {
      await refresh(1, pageSize);
    },
    select(docCode: string | undefined): void {
      // 换行即撤销待确认态，避免确认态跟着选择漂移到另一行
      state = {
        ...state,
        selectedDocCode: docCode,
        voidConfirmDocCode: undefined,
        voidConfirmMessage: undefined,
      };
    },
    setDialogValue(field: string, value: string): void {
      const dialog = dialogValues();
      state = { ...state, dialog: { values: { ...dialog.values, [field]: value } } };
    },
    closeDialog(): void {
      state = { ...state, dialog: undefined };
    },
    /** 本地读操作：查看文档详情（分块与解析任务），MU 未建模为操作点 */
    async loadDetail(): Promise<DocumentDetailView> {
      const detail = await gateway.getDocumentDetail({ docCode: selectedDoc() });
      state = { ...state, lastDetail: detail };
      return detail;
    },
    async invoke(actionId: string, form: Readonly<Record<string, unknown>> = {}): Promise<UiActionResult> {
      return runAction(gateway, screen.actions, actionId, async () => {
        switch (actionId) {
          case 'actDocUpload': {
            state = { ...state, dialog: { values: {} } };
            return { message: '已打开上传/录入知识文档对话框' };
          }
          case 'actDocSave': {
            const dialog = dialogValues();
            const kbCode = requireText(dialog.values, 'kbCode', '所属知识库不能为空');
            const docName = requireText(dialog.values, 'docName', '文档名称不能为空');
            const docType = requireEnum(dialog.values.docType, DOC_TYPES, '文档类型');
            const fileSource = requireText(dialog.values, 'fileSource', '文件来源不能为空');
            const fileSizeKb = optionalNumber(form, 'fileSizeKb');
            if (fileSizeKb === undefined) {
              throw uiPrecondition('文件大小不能为空', { field: 'fileSizeKb' });
            }
            const dataSourceCode = optionalText(dialog.values, 'dataSourceCode');
            const uploaded = await gateway.uploadDocument({
              kbCode,
              ...(dataSourceCode === undefined ? {} : { dataSourceCode }),
              docName,
              docType,
              fileSource,
              fileSizeKb,
              contentSummary: optionalText(form, 'contentSummary'),
              content: optionalText(form, 'content'),
            });
            state = { ...state, dialog: undefined, selectedDocCode: uploaded.document.docCode };
            await refresh();
            return {
              message: `知识文档已录入：${uploaded.document.docName}（${uploaded.document.docStatus}），知识库文档总数 ${uploaded.documentCount}`,
              data: uploaded,
            };
          }
          case 'actDocParse': {
            const docCode = selectedDoc();
            const queued = await gateway.triggerParse({ docCode });
            const parsed = await gateway.runParseTask({ parseTaskId: queued.task.parseTaskId });
            state = { ...state, lastParse: parsed };
            await refresh();
            if (parsed.task.taskStatus === '失败') {
              return {
                message: `解析失败：${parsed.document.docName}，原因 ${parsed.task.failureReason ?? parsed.document.parseFailureReason ?? '未记录'}`,
                data: parsed,
              };
            }
            return {
              message: `解析完成：${parsed.document.docName}（${parsed.document.docStatus}），分块 ${parsed.chunkCount} 个，已索引文档 ${parsed.indexedDocumentCount} 篇；${parsed.parseResult}`,
              data: parsed,
            };
          }
          case 'actDocVoid': {
            const docCode = selectedDoc();
            if (state.voidConfirmDocCode !== docCode) {
              const current =
                state.rows.find((row) => row.docCode === docCode) ??
                (await gateway.getDocumentDetail({ docCode })).document;
              const message = `作废不可恢复：「${current.docName}」的向量索引与分块将被清理，其来源的本体对象/链接实例同步失效。请再次点击「作废」确认（V9 FUNC-29 操作步骤2）`;
              state = { ...state, voidConfirmDocCode: docCode, voidConfirmMessage: message };
              return { message };
            }
            const queued = await gateway.voidKnowledgeDocument({ docCode });
            const cleaned = await gateway.runVoidTask({ voidTaskId: queued.task.voidTaskId });
            state = {
              ...state,
              lastVoid: cleaned,
              voidConfirmDocCode: undefined,
              voidConfirmMessage: undefined,
            };
            await refresh();
            if (cleaned.task.taskStatus === '失败') {
              return {
                message: `作废失败：${cleaned.document.docName}，原因 ${cleaned.task.failureReason ?? '未记录'}`,
                data: cleaned,
              };
            }
            return {
              message: `作废完成：${cleaned.document.docName}（${cleaned.document.docStatus}），失效对象实例 ${cleaned.invalidatedObjectCount} 个、链接实例 ${cleaned.invalidatedLinkCount} 个；知识库文档 ${cleaned.documentCount} 篇、已索引 ${cleaned.indexedDocumentCount} 篇`,
              data: cleaned,
            };
          }
          default:
            throw uiPrecondition('操作点未在本界面实现', { actionId });
        }
      });
    },
  };
}

export type DocumentListController = Awaited<ReturnType<typeof createDocumentListController>>;
