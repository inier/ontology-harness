import type { ClientScreenSpec } from '@ontology-harness/contracts';
import { S06_LAYOUT } from './layouts.js';
import { ACCESS_TYPE_VALUES, KNOWLEDGE_LIST_PAGINATION } from './knowledge-ui-options.js';

/**
 * S06 frmKbDataSourceList：10 个元素 + 5 个操作点，逐字取自 yaml/mu-ui-model.yaml L554~L649。
 * 接入配置（txtaAccessConfig）是明文写入口：新增必填，编辑时回填脱敏值，
 * 未改动则保存命令省略 accessConfig，由 Host 保留原密文（M1「凭据加密保存、展示脱敏」）。
 */
export const KB_DATA_SOURCE_LIST_SCREEN: ClientScreenSpec = {
  screenId: 'frmKbDataSourceList',
  name: '知识数据源',
  screenType: 'LIST_MAINTENANCE',
  prototypeRef: 'S06',
  layoutSourceRef: 'yaml/mu-ui-model.yaml L558~L576',
  layout: S06_LAYOUT,
  elements: [
    { id: 'btnAdd', type: 'BUTTON', label: '新增' },
    { id: 'grdList', type: 'GRID', label: '知识数据源列表', io: 'O' },
    { id: 'pslKb', type: 'POPUP_SELECT', label: '所属知识库', io: 'I_O', required: true, dataBinding: 'kbCode' },
    { id: 'txtDataSourceName', type: 'TEXTBOX', label: '数据源名称', io: 'I_O', required: true, dataBinding: 'dataSourceName' },
    { id: 'cboAccessType', type: 'COMBO', label: '接入类型', io: 'I_O', required: true, dataBinding: 'accessType', optionValues: ACCESS_TYPE_VALUES },
    { id: 'txtaAccessConfig', type: 'TEXTAREA', label: '接入配置', io: 'I_O', required: true, dataBinding: 'accessConfig' },
    { id: 'cboEnabled', type: 'COMBO', label: '启用状态', io: 'I_O', required: true, dataBinding: 'enabledStatus', optionsRef: 'ENABLED_STATUSES' },
    { id: 'btnSaveDataSource', type: 'BUTTON', label: '保存' },
    { id: 'btnCancel', type: 'BUTTON', label: '取消' },
    { id: 'btnExit', type: 'BUTTON', label: '界面操作' },
  ],
  grids: [
    {
      elementId: 'grdList',
      columns: [
        { field: 'kbName', label: '所属知识库' },
        { field: 'dataSourceName', label: '数据源名称' },
        { field: 'accessType', label: '接入类型', optionValues: ACCESS_TYPE_VALUES },
        { field: 'enabledStatus', label: '启用状态', optionsRef: 'ENABLED_STATUSES' },
        { field: 'lastSyncTime', label: '最后同步时间', controlType: 'DATEPICKER' },
      ],
      rowActionIds: ['actDsEdit', 'actDsSync', 'actDsToggle'],
      inlineEditable: false,
    },
  ],
  dialogs: [
    {
      dialogId: 'dlgDataSource',
      title: '新增/编辑知识数据源',
      elementIds: ['pslKb', 'txtDataSourceName', 'cboAccessType', 'cboEnabled', 'txtaAccessConfig'],
      controlsPerRow: 2,
      openedByActionId: 'actDsAdd',
      submitActionId: 'actDsSave',
      cancelElementId: 'btnCancel',
    },
  ],
  pagination: KNOWLEDGE_LIST_PAGINATION,
  actions: [
    { actionId: 'actDsAdd', name: '新增', actionType: 'BUTTON', behaviorRef: 'FUNC-33', permissionRef: ['PERM-FUNC-33'] },
    { actionId: 'actDsEdit', name: '编辑', actionType: 'BUTTON', behaviorRef: 'FUNC-33', permissionRef: ['PERM-FUNC-33'] },
    { actionId: 'actDsSave', name: '保存', actionType: 'BUTTON', behaviorRef: 'FUNC-33', permissionRef: ['PERM-FUNC-33'] },
    { actionId: 'actDsToggle', name: '启用/停用', actionType: 'BUTTON', behaviorRef: 'FUNC-33', permissionRef: ['PERM-FUNC-33'] },
    { actionId: 'actDsSync', name: '同步', actionType: 'BUTTON', behaviorRef: 'FUNC-34', permissionRef: ['PERM-FUNC-34'] },
  ],
};