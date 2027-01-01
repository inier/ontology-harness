import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ERROR_CODES,
  REP01_EXPORT_FORMATS,
  type ArchiveModelView,
  type AssetExportView,
  type AssetQueryView,
  type ExportYamlView,
  type ImportYamlView,
  type OntologyModelView,
  type OntologyImpactView,
  type OntologyReleaseDiffView,
  type OntologyRuntimeArtifactView,
  type OntologyValidationView,
  type PublishModelView,
  type RuntimeArtifactExportView,
} from '@ontology-harness/contracts';
import {
  OntologyApi,
  createMemoryStore,
  createOntologyClientGateway,
  createOntologyEvolutionClientGateway,
  type ActorContext,
} from '@ontology-harness/ontology-modeling';
import {
  ONTOLOGY_EVOLUTION_SUPPLEMENTS,
  createEvolutionSupplementController,
  createOntologyUiController,
  renderWorkspaceHtml,
  type ElementRow,
  type ScreenRenderState,
  type UiActionResult,
} from '@ontology-harness/ui-ontology';

export interface UiDemoStep {
  name: string;
  screenId: string;
  actionId: string;
  ok: boolean;
  passed: boolean;
  message: string;
  code?: string;
}

export interface UiDemoReport {
  steps: UiDemoStep[];
  passedCount: number;
  failedCount: number;
  exitCode: number;
  coveredActionIds: string[];
  /** SUPP-D1-EVO 增补行动点覆盖（与既有 21 个 yaml 行动点分开计数） */
  supplementCoveredActionIds: string[];
  /** 运行时制品导出文件路径（不计入既有 CSV/XLSX 导出清单） */
  artifactExportPath: string;
  htmlPath: string;
  logPath: string;
  reportPath: string;
  exportPaths: string[];
}

type Expectation = { ok: true } | { ok: false; code: string; message?: string };

const S01 = 'frmOntologyModelList';
const S02 = 'frmOntologyElementEdit';
const S03 = 'frmOntologyReleaseList';
const S04 = 'frmOntologyQuery';

/** 覆盖六类元素且满足全部校验项的最小本体（与 modeling smoke 同口径） */
const DEMO_ELEMENTS: readonly ElementRow[] = [
  { elementType: '对象类型', elementKey: 'Supplier', elementName: '供应商', parentDefKey: '', relatedDefKey: '', definitionContent: '供应商对象类型', enabledStatus: '启用' },
  { elementType: '对象类型', elementKey: 'Material', elementName: '物料', parentDefKey: '', relatedDefKey: '', definitionContent: '物料对象类型', enabledStatus: '启用' },
  { elementType: '属性类型', elementKey: 'supplierName', elementName: '供应商名称', parentDefKey: 'Supplier', relatedDefKey: '', definitionContent: '供应商名称属性', enabledStatus: '启用' },
  { elementType: '属性类型', elementKey: 'materialCode', elementName: '物料编码', parentDefKey: 'Material', relatedDefKey: '', definitionContent: '物料编码属性', enabledStatus: '启用' },
  { elementType: '链接类型', elementKey: 'supplies', elementName: '供应关系', parentDefKey: '', relatedDefKey: 'Supplier->Material', definitionContent: '供应商供应物料', enabledStatus: '启用' },
  { elementType: '接口', elementKey: 'ISupplier', elementName: '供应商接口', parentDefKey: 'Supplier', relatedDefKey: 'supplierName', definitionContent: '供应商接口契约', enabledStatus: '启用' },
  { elementType: '操作类型', elementKey: 'renameSupplier', elementName: '重命名供应商', parentDefKey: 'Supplier', relatedDefKey: 'supplierName', definitionContent: '写回供应商名称', enabledStatus: '启用' },
  { elementType: '函数', elementKey: 'supplierLabel', elementName: '供应商标签', parentDefKey: '', relatedDefKey: 'supplierName', definitionContent: '拼接供应商标签', enabledStatus: '启用' },
];

const IMPORT_YAML = [
  'model:',
  '  modelName: "导入本体"',
  '  businessDomain: "供应链"',
  'elementDefinitions:',
  '  - elementType: "对象类型"',
  '    elementKey: "Supplier"',
  '    elementName: "供应商"',
  '    definitionContent: "供应商对象类型"',
  '    enabledStatus: "启用"',
  '    sortOrder: 1',
].join('\n');

const R06_MESSAGE = '本体发布准入校验不通过：本体模型状态必须为草稿或已发布，且最近一次校验结论必须为通过';

/** 视图接口没有索引签名，渲染器按字段名取值，故转成开放记录 */
function rowRecords(rows: readonly object[]): Record<string, unknown>[] {
  return rows.map((row) => Object.fromEntries(Object.entries(row)));
}

/**
 * UI 端到端演示：Client 控制器经 in-process 网关驱动**真实 Host 服务**，
 * 逐个执行 MU S01~S04 的 21 个行动点（含弹窗、行内增删行、分页、重置、导出、
 * 权限拒绝、非法状态迁移与 R-06 准入拒绝），输出离线 HTML、逐步日志与导出文件。
 * 真实 DSH Client→Host 传输未验证，本演示只覆盖同进程接线。
 */
export async function runUiDemo(outDir: string): Promise<UiDemoReport> {
  mkdirSync(outDir, { recursive: true });

  const steps: UiDemoStep[] = [];
  const lines: string[] = [];
  const covered = new Set<string>();
  const lastMessage: Record<string, string> = {};

  const log = (line: string): void => {
    lines.push(line);
    console.log(line);
  };

  const record = (
    name: string,
    screenId: string,
    result: UiActionResult,
    expect: Expectation,
  ): void => {
    const passed = expect.ok
      ? result.ok
      : !result.ok &&
        result.code === expect.code &&
        (expect.message === undefined || result.message === expect.message);
    covered.add(result.actionId);
    lastMessage[screenId] = result.message;
    steps.push({
      name,
      screenId,
      actionId: result.actionId,
      ok: result.ok,
      passed,
      message: result.message,
      code: result.code,
    });
    log(`${passed ? 'PASS' : 'FAIL'} ${name} :: ${result.message}`);
  };

  const local = (name: string, screenId: string, elementId: string, passed: boolean, detail: string): void => {
    steps.push({ name, screenId, actionId: elementId, ok: passed, passed, message: detail });
    log(`${passed ? 'PASS' : 'FAIL'} ${name} :: ${detail}`);
  };

  const store = createMemoryStore();
  const actor: ActorContext = { actorId: 'ui-demo', roles: ['ROLE-01'] };
  const gateway = createOntologyClientGateway(new OntologyApi(store), actor);
  const ui = await createOntologyUiController(gateway);

  const act = async (
    name: string,
    screenId: string,
    actionId: string,
    form: Readonly<Record<string, unknown>> = {},
    expect: Expectation = { ok: true },
  ): Promise<UiActionResult> => {
    const result = await ui.invoke(screenId, actionId, form);
    record(name, screenId, result, expect);
    return result;
  };

  // ---- S01 本体模型维护（9 个行动点）----
  await act('S01 打开新增对话框', S01, 'actOntoModelAdd');
  ui.modelList.setDialogValue('modelName', '供应链本体');
  ui.modelList.setDialogValue('businessDomain', '供应链');
  ui.modelList.setDialogValue('businessOwner', '张三');
  ui.modelList.setDialogValue('modelDescription', 'UI 端到端演示模型');
  const created = (await act('S01 保存新建本体模型', S01, 'actOntoModelSave')).data as OntologyModelView;
  const modelCode = created.modelCode;
  local('S01 保存后自动选中新行', S01, 'grdList', ui.modelList.state().selectedModelCode === modelCode, `selected=${ui.modelList.state().selectedModelCode ?? 'null'}`);

  await act('S01 打开编辑对话框', S01, 'actOntoModelEdit');
  ui.modelList.setDialogValue('businessOwner', '李四');
  const updated = (await act('S01 保存编辑本体模型', S01, 'actOntoModelSave')).data as OntologyModelView;
  local('S01 编辑写回业务负责人', S01, 'txtOwner', updated.businessOwner === '李四', `businessOwner=${updated.businessOwner ?? 'null'}`);

  const emptyValidation = (await act('S01 校验空元素模型', S01, 'actOntoModelValidate')).data as OntologyValidationView;
  local('S01 空元素模型校验不通过', S01, 'grdList', emptyValidation.validationConclusion === '不通过', `${emptyValidation.passedCheckItems}/${emptyValidation.totalCheckItems}`);
  await act('S01 R-06 未通过校验禁止发布', S01, 'actOntoModelPublish', { releaseVersionNo: 'v1.0' }, { ok: false, code: ERROR_CODES.R06, message: R06_MESSAGE });

  const emptyExport = (await act('S01 导出草稿定义', S01, 'actOntoModelExport', { source: '草稿定义' })).data as ExportYamlView;
  local('S01 导出元素数与从表一致', S01, 'btnExport', emptyExport.elementCount === 0, `elementCount=${emptyExport.elementCount}`);
  await act('S01 非法导出来源拒绝', S01, 'actOntoModelExport', { source: '任意来源' }, { ok: false, code: ERROR_CODES.REQUIRED_FIELD_MISSING, message: '导出来源只支持草稿定义或发布版本快照' });

  await act('S01 打开新增对话框（名称长度用例）', S01, 'actOntoModelAdd');
  ui.modelList.setDialogValue('modelName', 'x');
  ui.modelList.setDialogValue('businessDomain', '供应链');
  await act('S01 REF-01 名称长度下限拒绝', S01, 'actOntoModelSave', {}, { ok: false, code: ERROR_CODES.REF_01, message: '模型名称长度必须为 2～50 个字符' });
  ui.modelList.setDialogValue('modelName', '供应链本体');
  await act('S01 模型名称重复拒绝', S01, 'actOntoModelSave', {}, { ok: false, code: ERROR_CODES.DUPLICATE_CODE, message: '本体模型名称不可重复' });
  ui.modelList.closeDialog();

  const imported = (await act('S01 导入 YAML 新建草稿', S01, 'actOntoModelImport', { yamlText: IMPORT_YAML })).data as ImportYamlView;
  const importedModelCode = imported.modelCode;
  await act('S01 打开待删除草稿对话框', S01, 'actOntoModelAdd');
  ui.modelList.setDialogValue('modelName', '待删除草稿');
  ui.modelList.setDialogValue('businessDomain', '供应链');
  const draft = (await act('S01 保存待删除草稿', S01, 'actOntoModelSave')).data as OntologyModelView;
  await act('S01 删除草稿（逻辑删除）', S01, 'actOntoModelDelete');
  local('S01 删除后列表不再可见', S01, 'grdList', !ui.modelList.state().rows.some((row) => row.modelCode === draft.modelCode), `rows=${ui.modelList.state().total}`);

  await act('S01 打开归档演示模型对话框', S01, 'actOntoModelAdd');
  ui.modelList.setDialogValue('modelName', '归档演示本体');
  ui.modelList.setDialogValue('businessDomain', '供应链');
  await act('S01 保存归档演示模型', S01, 'actOntoModelSave');
  const archivedModel = (await act('S01 归档模型', S01, 'actOntoModelArchive')).data as ArchiveModelView;
  local('S01 草稿直接归档且无版本联动', S01, 'grdList', archivedModel.model.currentStatus === '已归档' && archivedModel.archivedReleaseCodes.length === 0, `status=${archivedModel.model.currentStatus} archivedReleases=${archivedModel.archivedReleaseCodes.length}`);

  // ---- S02 本体元素定义（6 个行动点 + 行内增删行）----
  const master = await ui.elementEdit.load(modelCode);
  local('S02 主从表加载', S02, 'grdElements', master.modelName === '供应链本体' && ui.elementEdit.state().rows.length === 0, `master=${master.modelName} rows=${ui.elementEdit.state().rows.length}`);
  for (const [index, row] of DEMO_ELEMENTS.entries()) {
    ui.elementEdit.addRow();
    ui.elementEdit.updateRow(index, row);
  }
  ui.elementEdit.addRow();
  ui.elementEdit.deleteRow(DEMO_ELEMENTS.length);
  local('S02 增加行/删除行本地编辑', S02, 'btnAddRow', ui.elementEdit.state().rows.length === DEMO_ELEMENTS.length && ui.elementEdit.state().dirty, `rows=${ui.elementEdit.state().rows.length} dirty=${ui.elementEdit.state().dirty}`);
  await act('S02 保存元素定义', S02, 'actElementSave');
  const validation = (await act('S02 校验六项全通过', S02, 'actElementValidate')).data as OntologyValidationView;
  local('S02 校验结论通过', S02, 'grdElements', validation.validationConclusion === '通过' && validation.passedCheckItems === validation.totalCheckItems, `${validation.passedCheckItems}/${validation.totalCheckItems}`);
  const exportedYaml = (await act('S02 导出草稿定义', S02, 'actElementExport')).data as ExportYamlView;
  await act('S02 导入覆盖草稿', S02, 'actElementImport', { yamlText: exportedYaml.yamlText });
  local('S02 导入后校验结论重置', S02, 'grdElements', ui.elementEdit.state().master?.latestValidationResult === '未校验', `latestValidationResult=${ui.elementEdit.state().master?.latestValidationResult ?? 'null'}`);
  await act('S02 导入后重新校验', S02, 'actElementValidate');

  ui.elementEdit.addRow();
  ui.elementEdit.updateRow(DEMO_ELEMENTS.length, {
    elementType: '链接类型',
    elementKey: 'brokenLink',
    elementName: '非法链接',
    parentDefKey: '',
    relatedDefKey: 'NoSuchObject->Material',
    definitionContent: '端点不存在',
    enabledStatus: '启用',
  });
  await act('S02 INV-16 非法链接端点拒绝', S02, 'actElementSave', {}, { ok: false, code: ERROR_CODES.INV_16, message: '链接类型的源/目标对象类型标识必须存在于同一模型的对象类型定义中' });
  ui.elementEdit.deleteRow(DEMO_ELEMENTS.length);
  await act('S02 移除非法行后保存成功', S02, 'actElementSave');

  const publishedV10 = (await act('S02 发布 v1.0', S02, 'actElementPublish', { releaseVersionNo: 'v1.0', releaseNote: '首次发布' })).data as PublishModelView;
  local('S02 语义条目登记 8 条', S02, 'grdElements', publishedV10.semanticEntryCount === DEMO_ELEMENTS.length, `semanticEntryCount=${publishedV10.semanticEntryCount}`);

  await ui.elementEdit.load(importedModelCode);
  await act('S02 归档导入的草稿模型', S02, 'actElementArchive');
  await ui.elementEdit.load(modelCode);

  // ---- S03 本体发布版本（4 个行动点）----
  await ui.releaseList.filterByModel(modelCode);
  local('S03 按所属模型过滤', S03, 'grdList', ui.releaseList.state().rows.every((row) => row.modelCode === modelCode) && ui.releaseList.state().total === 1, `total=${ui.releaseList.state().total}`);
  await act('S03 打开发布新版本对话框', S03, 'actReleaseNew');
  local('S03 弹出选择候选来自读接口', S03, 'pslModel', (ui.releaseList.state().dialog?.candidates.length ?? 0) > 0, `candidates=${ui.releaseList.state().dialog?.candidates.length ?? 0}`);
  ui.releaseList.setDialogValue('modelCode', modelCode);
  ui.releaseList.setDialogValue('releaseVersionNo', 'v1.1');
  ui.releaseList.setDialogValue('releaseNote', '第二次发布');
  const publishedV11 = (await act('S03 确认发布 v1.1', S03, 'actReleaseConfirm')).data as PublishModelView;

  await act('S03 再次打开发布对话框', S03, 'actReleaseNew');
  ui.releaseList.setDialogValue('modelCode', modelCode);
  ui.releaseList.setDialogValue('releaseVersionNo', 'v1.1');
  await act('S03 INV-04 重复版本号拒绝', S03, 'actReleaseConfirm', {}, { ok: false, code: ERROR_CODES.INV_04, message: '同一本体模型下发布版本号不可重复' });
  ui.releaseList.closeDialog();

  ui.releaseList.select(publishedV10.release.releaseCode);
  await act('S03 下线 v1.0', S03, 'actReleaseOffline');
  ui.releaseList.select(publishedV11.release.releaseCode);
  await act('S03 归档 v1.1', S03, 'actReleaseArchive');
  await act('S03 已归档版本不可再下线', S03, 'actReleaseOffline', {}, { ok: false, code: ERROR_CODES.INVALID_STATE_TRANSITION, message: '本体发布版本不允许从「已归档」迁移到「已停用」' });
  await ui.releaseList.filterByModel(undefined);

  // ---- S04 本体资产查询（2 个行动点 + 条件/分页/重置本地操作）----
  ui.query.setCondition('modelKeyword', '供应链');
  const byName = (await act('S04 OPEN-01 关键词匹配名称', S04, 'actOntoQuery')).data as AssetQueryView;
  local('S04 关键词命中模型名称', S04, 'grdResult', byName.rows.some((row) => row.modelCode === modelCode), `total=${byName.total}`);
  ui.query.setCondition('modelKeyword', modelCode);
  const byCode = (await act('S04 OPEN-01 关键词匹配编码', S04, 'actOntoQuery')).data as AssetQueryView;
  local('S04 关键词命中模型编码', S04, 'txtModelKeyword', byCode.total === 1 && byCode.rows[0]?.modelCode === modelCode, `total=${byCode.total}`);

  await ui.query.reset();
  local('S04 重置清空条件', S04, 'btnReset', ui.query.state().conditions.modelKeyword === undefined, `total=${ui.query.state().total}`);
  ui.query.setCondition('releasedFrom', '2000-01-01T00:00:00.000Z');
  ui.query.setCondition('releasedTo', '2999-12-31T23:59:59.999Z');
  const byReleaseTime = (await act('S04 OPEN-02 最近发布时间范围', S04, 'actOntoQuery')).data as AssetQueryView;
  local('S04 无发布版本的模型被排除', S04, 'dtpReleasedFrom', byReleaseTime.rows.some((row) => row.modelCode === modelCode) && !byReleaseTime.rows.some((row) => row.modelCode === importedModelCode), `total=${byReleaseTime.total}`);

  await ui.query.reset();
  const summaryView = (await act('S04 OPEN-03 顶部汇总', S04, 'actOntoQuery')).data as AssetQueryView;
  local(
    'S04 汇总与过滤后全量一致',
    S04,
    'grdResult',
    summaryView.summary.totalModels === summaryView.total &&
      summaryView.summary.publishedModels === summaryView.rows.filter((row) => row.currentStatus === '已发布').length &&
      summaryView.summary.validationFailedModels === summaryView.rows.filter((row) => row.latestValidationResult === '不通过').length,
    `totalModels=${summaryView.summary.totalModels} published=${summaryView.summary.publishedModels} failed=${summaryView.summary.validationFailedModels}`,
  );
  await ui.query.setPageSize(20);
  await ui.query.gotoPage(1);
  local('S04 分页控件回到首页', S04, 'grdResult', ui.query.state().page === 1 && ui.query.state().pageSize === 20, `page=${ui.query.state().page} pageSize=${ui.query.state().pageSize}`);

  let enumRejected = '';
  try {
    ui.query.setCondition('currentStatus', ['非法状态']);
  } catch (error) {
    enumRejected = error instanceof Error ? error.message : String(error);
  }
  local('S04 非法枚举条件拒绝', S04, 'cboModelStatus', enumRejected === '当前状态取值不在模型枚举范围内', enumRejected);

  ui.query.setExportFormat('CSV');
  const csv = (await act('S04 OPEN-04 导出 CSV', S04, 'actOntoQueryExport')).data as AssetExportView;
  ui.query.setExportFormat('XLSX');
  const xlsx = (await act('S04 OPEN-04 导出 XLSX', S04, 'actOntoQueryExport')).data as AssetExportView;
  await act('S04 非法导出格式拒绝', S04, 'actOntoQueryExport', { format: 'PDF' }, { ok: false, code: ERROR_CODES.REQUIRED_FIELD_MISSING, message: '导出格式只支持 XLSX 或 CSV' });
  local('S04 导出行数与查询总数一致', S04, 'btnExport', csv.rowCount === summaryView.total && xlsx.rowCount === summaryView.total, `csv=${csv.rowCount} xlsx=${xlsx.rowCount}`);

  // ---- 权限拒绝：Host 读接口本身受守卫，无权限角色装载界面即被拒绝 ----
  const flowMessages = { ...lastMessage };

  // ---- SUPP-D1-EVO 增补链路：演化标记 → 发布 → 运行时制品 → 版本差异 → 影响分析 ----
  // 增补行动点单独计数：既有 21 个 yaml 行动点的覆盖口径与断言不受影响。
  const supplementCovered = new Set<string>();
  const evolution = createEvolutionSupplementController(
    createOntologyEvolutionClientGateway(new OntologyApi(store), actor),
  );
  const sup = (
    name: string,
    supplementId: string,
    actionId: string,
    form: Readonly<Record<string, unknown>> = {},
    expect: Expectation = { ok: true },
  ): UiActionResult => {
    const result = evolution.invoke(actionId, form);
    const passed = expect.ok
      ? result.ok
      : !result.ok &&
        result.code === expect.code &&
        (expect.message === undefined || result.message === expect.message);
    supplementCovered.add(result.actionId);
    steps.push({
      name,
      screenId: supplementId,
      actionId: result.actionId,
      ok: result.ok,
      passed,
      message: result.message,
      code: result.code,
    });
    log(`${passed ? 'PASS' : 'FAIL'} ${name} :: ${result.message}`);
    return result;
  };

  await act('EVO 打开新增对话框', S01, 'actOntoModelAdd');
  ui.modelList.setDialogValue('modelName', '演化治理本体');
  ui.modelList.setDialogValue('businessDomain', '供应链');
  const evoModelCode = ((await act('EVO 保存演化演示模型', S01, 'actOntoModelSave')).data as OntologyModelView).modelCode;
  await ui.elementEdit.load(evoModelCode);
  for (const [index, row] of DEMO_ELEMENTS.entries()) {
    ui.elementEdit.addRow();
    ui.elementEdit.updateRow(index, row);
  }
  await act('EVO 保存元素定义', S02, 'actElementSave');
  await act('EVO 校验六项全通过', S02, 'actElementValidate');
  const evoV1 = ((await act('EVO 发布 v1.0', S02, 'actElementPublish', { releaseVersionNo: 'v1.0', releaseNote: '演化基线' })).data as PublishModelView).release;

  evolution.selectModel(evoModelCode);
  evolution.selectElement('属性类型', 'supplierName');
  sup('EVO 维护别名与变更说明', 'supOntoEvolution', 'actOntoEvolutionSave', {
    aliases: '供应商名号;供应商称谓',
    changeSummary: '补充别名口径',
    effectiveRelease: 'v1.0',
  });
  sup('EVO EVO-01 替代元素不存在拒绝', 'supOntoEvolution', 'actOntoEvolutionSave', { supersededBy: 'NoSuchElement' }, {
    ok: false,
    code: ERROR_CODES.EVOLUTION_REF_INVALID,
    message: '替代元素标识必须指向同一模型下同一元素类型的既有元素，且不能指向自身',
  });
  sup('EVO EVO-03 别名占用其他元素标识拒绝', 'supOntoEvolution', 'actOntoEvolutionSave', { aliases: 'Material' }, {
    ok: false,
    code: ERROR_CODES.EVOLUTION_ALIAS_INVALID,
    message: '别名不能与自身元素标识、其他元素标识或其他元素的别名重复',
  });
  evolution.selectElement('对象类型', 'Material');
  sup('EVO 登记 Material 替代关系', 'supOntoEvolution', 'actOntoEvolutionSave', { supersededBy: 'Supplier' });
  evolution.selectElement('对象类型', 'Supplier');
  sup('EVO EVO-02 替代关系成环拒绝', 'supOntoEvolution', 'actOntoEvolutionSave', { supersededBy: 'Material' }, {
    ok: false,
    code: ERROR_CODES.EVOLUTION_CYCLE,
    message: '元素替代关系不得成环',
  });
  evolution.selectElement('对象类型', 'Material');
  const cleared = sup('EVO 空对象清除演化标记', 'supOntoEvolution', 'actOntoEvolutionSave', {});
  local('EVO 清除后标记不再出现', 'supOntoEvolution', 'grdEvolutionMarks', (cleared.data as { evolution?: unknown }).evolution === undefined, `evolution=${JSON.stringify((cleared.data as { evolution?: unknown }).evolution ?? null)}`);

  await ui.elementEdit.load(evoModelCode);
  const rowsBefore = ui.elementEdit.state().rows;
  const labelIndex = rowsBefore.findIndex((row) => row.elementKey === 'supplierLabel');
  ui.elementEdit.deleteRow(labelIndex);
  const addedIndex = ui.elementEdit.state().rows.length;
  ui.elementEdit.addRow();
  ui.elementEdit.updateRow(addedIndex, {
    elementType: '函数',
    elementKey: 'vendorLabel',
    elementName: '供应商标签（新标识）',
    parentDefKey: '',
    relatedDefKey: 'supplierName',
    definitionContent: '承接 supplierLabel 的函数',
    enabledStatus: '启用',
  });
  ui.elementEdit.addRow();
  ui.elementEdit.updateRow(addedIndex + 1, {
    elementType: '属性类型',
    elementKey: 'materialSpec',
    elementName: '物料规格',
    parentDefKey: 'Material',
    relatedDefKey: '',
    definitionContent: '新增物料规格属性',
    enabledStatus: '启用',
  });
  await act('EVO 保存重命名与新增元素', S02, 'actElementSave');
  evolution.selectElement('函数', 'vendorLabel');
  sup('EVO 新标识承接旧标识别名', 'supOntoEvolution', 'actOntoEvolutionSave', {
    aliases: 'supplierLabel',
    changeSummary: '函数标识重命名为 vendorLabel',
    effectiveRelease: 'v2.0',
  });
  evolution.selectElement('接口', 'ISupplier');
  sup('EVO 标记接口废弃', 'supOntoEvolution', 'actOntoEvolutionSave', {
    deprecated: true,
    changeSummary: '接口废弃，改由操作类型直接承接',
    effectiveRelease: 'v2.0',
  });
  local('EVO 整表保存不抹掉演化标记', 'supOntoEvolution', 'grdEvolutionMarks', evolution.state().marks.some((row) => row.elementKey === 'supplierName' && row.aliases.length > 0), `marks=${evolution.state().marks.length}`);
  await act('EVO 变更后重新校验', S02, 'actElementValidate');
  const evoV2 = ((await act('EVO 发布 v2.0', S02, 'actElementPublish', { releaseVersionNo: 'v2.0', releaseNote: '演化后发布' })).data as PublishModelView).release;

  evolution.selectRelease(evoV2.releaseCode);
  const artifactView = sup('EVO 查看运行时制品', 'supOntoArtifact', 'actOntoArtifactView').data as OntologyRuntimeArtifactView;
  local('EVO 制品含 O-R-R-A 全要素与规则', 'supOntoArtifact', 'grdArtifactElements', artifactView.elementCounts.objectTypes === 2 && (artifactView.elementCounts.rules ?? 0) > 0 && (artifactView.elementCounts.permissionMappings ?? 0) > 0, `objectTypes=${artifactView.elementCounts.objectTypes} rules=${artifactView.elementCounts.rules}`);
  local('EVO 制品标注废弃元素', 'supOntoArtifact', 'grdArtifactElements', artifactView.deprecatedElementKeys.includes('接口::ISupplier'), `deprecated=${artifactView.deprecatedElementKeys.join(',') || '无'}`);
  const artifactExport = sup('EVO 导出运行时制品', 'supOntoArtifactExport', 'actOntoArtifactExport').data as RuntimeArtifactExportView;
  const artifactAgain = sup('EVO 重复导出制品', 'supOntoArtifactExport', 'actOntoArtifactExport').data as RuntimeArtifactExportView;
  local('EVO 同一冻结快照重复导出字节一致', 'supOntoArtifactExport', 'txtaExportContent', artifactAgain.content === artifactExport.content && artifactAgain.artifactDigest === artifactExport.artifactDigest, `digest=${artifactExport.artifactDigest.slice(0, 12)}`);
  sup('EVO 按指定版本查看制品（v1.0 仍可用）', 'supOntoArtifact', 'actOntoArtifactView', { releaseCode: evoV1.releaseCode });
  await ui.releaseList.filterByModel(evoModelCode);
  ui.releaseList.select(evoV1.releaseCode);
  await act('EVO 下线 v1.0', S03, 'actReleaseOffline');
  sup('EVO 已停用版本拒绝编译制品', 'supOntoArtifact', 'actOntoArtifactView', { releaseCode: evoV1.releaseCode }, {
    ok: false,
    code: ERROR_CODES.ARTIFACT_RELEASE_UNAVAILABLE,
    message: '只能从已发布且可用的本体版本编译运行时制品',
  });
  await ui.releaseList.filterByModel(undefined);

  evolution.selectReleasePair(evoV1.releaseCode, evoV2.releaseCode);
  const diff = sup('EVO 版本差异比对', 'supOntoReleaseDiff', 'actOntoReleaseDiff').data as OntologyReleaseDiffView;
  local('EVO 差异覆盖四类变更', 'supOntoReleaseDiff', 'grdChanges', diff.counts['新增'] >= 1 && diff.counts['修改'] >= 1 && diff.counts['废弃'] >= 1 && diff.counts['重命名'] >= 1 && diff.changes.some((change) => change.changeType === '重命名' && change.previousElementKey === 'supplierLabel' && change.elementKey === 'vendorLabel'), `counts=${JSON.stringify(diff.counts)}`);
  local('EVO 差异含演化字段修改', 'supOntoReleaseDiff', 'grdChanges', diff.changes.some((change) => change.changedFields.some((field) => field.startsWith('evolution.'))), `changes=${diff.changes.length}`);
  sup('EVO 同一版本比对拒绝', 'supOntoReleaseDiff', 'actOntoReleaseDiff', { fromReleaseCode: evoV2.releaseCode, toReleaseCode: evoV2.releaseCode }, {
    ok: false,
    code: ERROR_CODES.INVALID_QUERY_PARAM,
    message: '差异比对的两个发布版本不能相同',
  });

  const impact = sup('EVO 变更影响分析（跨域端口未装配）', 'supOntoImpact', 'actOntoImpactAnalyze', {
    fromReleaseCode: evoV1.releaseCode,
    toReleaseCode: evoV2.releaseCode,
  }).data as OntologyImpactView;
  local('EVO 未装配端口显式标注不可用', 'supOntoImpact', 'txtaImpactUnavailable', !impact.knowledgeSectionAvailable && !impact.agentAppSectionAvailable && impact.unavailableReasons.length === 2, `unavailable=${impact.unavailableReasons.join('；')}`);
  local('EVO 未装配端口不伪造计数', 'supOntoImpact', 'grdImpactKnowledge', impact.knowledgeBases.length === 0 && impact.instanceUsage.length === 0 && impact.agentApps.length === 0, `kb=${impact.knowledgeBases.length} usage=${impact.instanceUsage.length} apps=${impact.agentApps.length}`);
  const supplementActionIds = ONTOLOGY_EVOLUTION_SUPPLEMENTS.flatMap((item) => item.actions.map((action) => action.actionId));
  const supplementMissing = supplementActionIds.filter((actionId) => !supplementCovered.has(actionId));
  local('SUPP-D1-EVO 5 个增补行动点全覆盖', 'all', 'supplementActions', supplementMissing.length === 0 && supplementActionIds.length === 5, `covered=${supplementCovered.size}/${supplementActionIds.length} missing=${supplementMissing.join(',') || '无'}`);

  const deniedGateway = createOntologyClientGateway(new OntologyApi(store), { actorId: 'ui-demo-denied', roles: [] });
  let loadDenied = '';
  try {
    await createOntologyUiController(deniedGateway);
  } catch (error) {
    loadDenied = error instanceof Error ? error.message : String(error);
  }
  local('无权限角色装载界面被 Host 读接口拒绝', S01, 'grdList', loadDenied.includes('所需的权限'), loadDenied);

  const readOnlyGateway = createOntologyClientGateway(new OntologyApi(store), {
    actorId: 'ui-demo-readonly',
    roles: [],
    permissions: ['PERM-FUNC-01', 'PERM-FUNC-03'],
  });
  const readOnlyUi = await createOntologyUiController(readOnlyGateway);
  const deniedActions: readonly (readonly [string, string])[] = [
    [S01, 'actOntoModelValidate'],
    [S01, 'actOntoModelDelete'],
    [S02, 'actElementValidate'],
    [S03, 'actReleaseOffline'],
    [S04, 'actOntoQuery'],
  ];
  const deniedMessages = new Map<string, string>();
  for (const [screenId, actionId] of deniedActions) {
    const result = await readOnlyUi.invoke(screenId, actionId);
    deniedMessages.set(`${screenId}:${actionId}`, result.message);
    record(`权限拒绝 ${actionId}`, screenId, result, { ok: false, code: ERROR_CODES.PERMISSION_DENIED });
  }
  let hostDenied = '';
  try {
    readOnlyGateway.validateModel({ modelCode });
  } catch (error) {
    hostDenied = error instanceof Error ? error.message : String(error);
  }
  local('Host 侧权限守卫与界面同文案', S01, 'actOntoModelValidate', hostDenied === deniedMessages.get(`${S01}:actOntoModelValidate`), hostDenied);

  // ---- 行动点覆盖与渲染产物 ----
  const allActionIds = ui.screens.flatMap((screen) => screen.actions.map((action) => action.actionId));
  const missing = allActionIds.filter((actionId) => !covered.has(actionId));
  local('MU 21 个行动点全覆盖', 'all', 'actions', missing.length === 0 && allActionIds.length === 21, `covered=${covered.size}/${allActionIds.length} missing=${missing.join(',') || '无'}`);

  const permissions = gateway.actor.permissions;
  const modelListState = ui.modelList.state();
  const elementState = ui.elementEdit.state();
  const releaseState = ui.releaseList.state();
  const queryState = ui.query.state();
  const states: Record<string, ScreenRenderState> = {
    [S01]: {
      permissions,
      rows: rowRecords(modelListState.rows),
      total: modelListState.total,
      page: modelListState.page,
      pageSize: modelListState.pageSize,
      totalPages: modelListState.totalPages,
      selectedKey: modelListState.selectedModelCode,
      dialogOpen: modelListState.dialog !== undefined,
      values: modelListState.dialog?.values ?? {},
      message: flowMessages[S01],
    },
    [S02]: {
      permissions,
      rows: rowRecords(elementState.rows),
      selectedKey: elementState.modelCode,
      values: {
        modelName: elementState.master?.modelName ?? '',
        businessDomain: elementState.master?.businessDomain ?? '',
        businessOwner: elementState.master?.businessOwner ?? '',
      },
      message: flowMessages[S02],
    },
    [S03]: {
      permissions,
      rows: rowRecords(releaseState.rows),
      total: releaseState.total,
      page: releaseState.page,
      pageSize: releaseState.pageSize,
      totalPages: releaseState.totalPages,
      selectedKey: releaseState.selectedReleaseCode,
      dialogOpen: releaseState.dialog !== undefined,
      values: releaseState.dialog?.values ?? {},
      options: { pslModel: (releaseState.dialog?.candidates ?? []).map((item) => item.modelCode) },
      message: flowMessages[S03],
    },
    [S04]: {
      permissions,
      rows: rowRecords(queryState.rows),
      total: queryState.total,
      page: queryState.page,
      pageSize: queryState.pageSize,
      totalPages: queryState.totalPages,
      summary: { ...queryState.summary },
      values: { ...queryState.conditions, format: queryState.exportFormat },
      options: { cboExportFormat: REP01_EXPORT_FORMATS.map((item) => item.format) },
      message: flowMessages[S04],
    },
  };
  const html = renderWorkspaceHtml(
    ui.screens,
    { ...states, ...evolution.renderStates() },
    '本体驱动 Harness 管理台 · 本体建模域',
    ONTOLOGY_EVOLUTION_SUPPLEMENTS,
  );
  const declaredIds = ui.screens.flatMap((screen) => [
    ...screen.elements.map((element) => element.id),
    ...screen.actions.map((action) => action.actionId),
  ]);
  const missingInHtml = declaredIds.filter((id) => !html.includes(id));
  local('渲染产物含全部屏幕元素与行动点', 'all', 'render', missingInHtml.length === 0, `missing=${missingInHtml.join(',') || '无'}`);

  const htmlPath = join(outDir, 'ui-demo.html');
  const logPath = join(outDir, 'ui-demo.log');
  const reportPath = join(outDir, 'ui-demo-report.json');
  writeFileSync(htmlPath, html, 'utf8');
  const artifactExportPath = join(outDir, artifactExport.fileName);
  writeFileSync(artifactExportPath, artifactExport.content, 'utf8');
  const supplementIds = ONTOLOGY_EVOLUTION_SUPPLEMENTS.flatMap((item) => [
    item.supplementId,
    ...item.elements.map((element) => element.id),
    ...item.actions.map((action) => action.actionId),
  ]);
  const supplementMissingInHtml = supplementIds.filter((id) => !html.includes(id));
  local('渲染产物含全部增补区元素与行动点', 'all', 'supplementRender', supplementMissingInHtml.length === 0, `missing=${supplementMissingInHtml.join(',') || '无'}`);
  const exportPaths = [csv, xlsx].map((view) => {
    const path = join(outDir, view.fileName);
    writeFileSync(path, view.content);
    return path;
  });

  const passedCount = steps.filter((step) => step.passed).length;
  const failedCount = steps.length - passedCount;
  const exitCode = failedCount === 0 ? 0 : 1;
  const summaryLine = `UI 端到端汇总：${passedCount}/${steps.length} 通过，行动点 ${covered.size}/${allActionIds.length}，exitCode=${exitCode}`;
  log(summaryLine);
  writeFileSync(logPath, `${lines.join('\n')}\n`, 'utf8');

  const report: UiDemoReport = {
    steps,
    passedCount,
    failedCount,
    exitCode,
    coveredActionIds: [...covered],
    supplementCoveredActionIds: [...supplementCovered],
    artifactExportPath,
    htmlPath,
    logPath,
    reportPath,
    exportPaths,
  };
  writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  return report;
}