import type { PanelActionDialog } from '@ontology-harness/client-kit';

/**
 * 面板层参数弹窗：S01/S02 的发布与导入行动点在控制器里要求 releaseVersionNo / yamlText，
 * 但 yaml 的这两屏没有对应可写元素。为不改 MU 逐字副本，输入路径声明在面板层——
 * 不新增 MU 元素、不进 ClientScreenSpec.dialogs、不改 yaml 编号。
 * 标题与标签沿用 yaml 既有原文（S03 dlgOntologyRelease 的「发布本体模型版本」/「发布版本号」/「发布说明」）。
 */

const PUBLISH_FIELDS = [
  { binding: 'releaseVersionNo', label: '发布版本号', kind: 'text', required: true, sourceRef: 'FUNC-03' },
  { binding: 'releaseNote', label: '发布说明', kind: 'textarea', required: false, sourceRef: 'FUNC-03' },
] as const;

const IMPORT_FIELDS = [
  {
    binding: 'yamlText',
    label: '本体定义 YAML',
    kind: 'upload',
    required: true,
    accept: '.yaml,.yml',
    sourceRef: 'FUNC-05',
  },
] as const;

export const ONTOLOGY_ACTION_DIALOGS: readonly PanelActionDialog[] = [
  {
    screenId: 'frmOntologyModelList',
    actionId: 'actOntoModelPublish',
    title: '发布本体模型版本',
    fields: PUBLISH_FIELDS,
    submitLabel: '确认发布',
    cancelLabel: '取消',
  },
  {
    screenId: 'frmOntologyModelList',
    actionId: 'actOntoModelImport',
    title: '导入本体定义',
    fields: IMPORT_FIELDS,
    submitLabel: '导入',
    cancelLabel: '取消',
  },
  {
    screenId: 'frmOntologyElementEdit',
    actionId: 'actElementPublish',
    title: '发布本体模型版本',
    fields: PUBLISH_FIELDS,
    submitLabel: '确认发布',
    cancelLabel: '取消',
  },
  {
    screenId: 'frmOntologyElementEdit',
    actionId: 'actElementImport',
    title: '导入本体定义',
    fields: IMPORT_FIELDS,
    submitLabel: '导入',
    cancelLabel: '取消',
  },
];