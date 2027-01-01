/**
 * 面板壳层通用文案。业务文案（屏幕名、元素 label、行动点 name、失败 message）
 * 一律来自 yaml 逐字副本与 Host DomainError 原文，不进词典、不改写。
 */
export const PANEL_SHELL_KEYS = [
  'panel.loading',
  'panel.empty',
  'panel.error',
  'panel.retry',
  'panel.prev',
  'panel.next',
  'panel.page',
  'panel.pageSize',
  'panel.total',
  'panel.select',
  'panel.close',
  'panel.submit',
  'panel.cancel',
  'panel.permissionDenied',
  'panel.summary',
  'panel.subnav',
  'panel.actions',
  'panel.conditions',
  'panel.detail',
  'panel.master',
  'panel.addRow',
  'panel.deleteRow',
  'panel.guidanceHint',
  'panel.uploadFailed',
] as const;

export type PanelShellKey = (typeof PANEL_SHELL_KEYS)[number];

const ZH: Readonly<Record<PanelShellKey, string>> = {
  'panel.loading': '加载中…',
  'panel.empty': '暂无数据',
  'panel.error': '加载失败',
  'panel.retry': '重试',
  'panel.prev': '上一页',
  'panel.next': '下一页',
  'panel.page': '第 {page} / {totalPages} 页',
  'panel.pageSize': '每页',
  'panel.total': '共 {total} 条',
  'panel.select': '选择',
  'panel.close': '关闭',
  'panel.submit': '保存',
  'panel.cancel': '取消',
  'panel.permissionDenied': '缺少权限：{permissions}',
  'panel.summary': '汇总（过滤后全量）',
  'panel.subnav': '二级导航',
  'panel.actions': '操作',
  'panel.conditions': '查询条件',
  'panel.detail': '明细',
  'panel.master': '主表',
  'panel.addRow': '增加行',
  'panel.deleteRow': '删除行',
  'panel.guidanceHint': '请先在上一屏选中一行，再回到本屏维护。',
  'panel.uploadFailed': '读取上传文件失败：{reason}',
};

const EN: Readonly<Record<PanelShellKey, string>> = {
  'panel.loading': 'Loading…',
  'panel.empty': 'No data',
  'panel.error': 'Failed to load',
  'panel.retry': 'Retry',
  'panel.prev': 'Previous',
  'panel.next': 'Next',
  'panel.page': 'Page {page} of {totalPages}',
  'panel.pageSize': 'Per page',
  'panel.total': '{total} rows',
  'panel.select': 'Select',
  'panel.close': 'Close',
  'panel.submit': 'Save',
  'panel.cancel': 'Cancel',
  'panel.permissionDenied': 'Missing permissions: {permissions}',
  'panel.summary': 'Summary (filtered, unpaged)',
  'panel.subnav': 'Sections',
  'panel.actions': 'Actions',
  'panel.conditions': 'Filters',
  'panel.detail': 'Details',
  'panel.master': 'Master',
  'panel.addRow': 'Add row',
  'panel.deleteRow': 'Delete row',
  'panel.guidanceHint': 'Select a row in the previous section first, then return here.',
  'panel.uploadFailed': 'Failed to read the uploaded file: {reason}',
};

/** 一级入口 label 由各域传入（逐字取自 yaml/mu-ui-model.yaml 的菜单名）。 */
export function panelDictionaries(
  label: string,
  labelEn: string,
): Readonly<Record<string, Readonly<Record<string, string>>>> {
  return {
    zh: { ...ZH, 'panel.label': label },
    en: { ...EN, 'panel.label': labelEn },
  };
}