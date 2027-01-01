import { REP02_COLUMN_LABELS } from '@ontology-harness/contracts';
import type { PanelActionDialog } from '@ontology-harness/client-kit';

/**
 * 面板层参数弹窗：S07 录入知识文档时控制器要求 form.fileSizeKb，
 * 但 yaml 的 S07 规格里没有文件大小输入元素（只有 S08 查询条件的文件大小上下限）。
 * 为不改 MU 逐字副本，这一条入参的输入路径声明在面板层——不新增 MU 元素、
 * 不进 ClientScreenSpec.dialogs、不改 yaml 编号。
 * 其余入参（所属知识库/文档名称/文档类型/文件来源）仍由规格弹窗 dlgDocument 收集，
 * 控制器从 dialog.values 读它们、从 form 读 fileSizeKb，两条路径互不覆盖。
 * 标签取 REP02 列标签原文「文件大小(KB)」，不另造文案。
 */
export const KNOWLEDGE_ACTION_DIALOGS: readonly PanelActionDialog[] = [
  {
    screenId: 'frmKbDocumentList',
    actionId: 'actDocSave',
    title: '上传/录入知识文档',
    fields: [
      {
        binding: 'fileSizeKb',
        label: REP02_COLUMN_LABELS.fileSizeKb,
        kind: 'text',
        required: true,
        sourceRef: 'FUNC-07',
      },
    ],
    submitLabel: '保存',
    cancelLabel: '取消',
  },
];