import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from '@ontology-harness/contracts';
import { createKnowledgeUiController } from '../src/controllers/index.js';
import { KNOWLEDGE_SCREENS } from '../src/client.js';
import { createFakeKnowledgeGateway, seedIndexedKnowledgeBase } from './fake-gateway.js';

describe('五屏统一入口 createKnowledgeUiController', () => {
  it('暴露五个屏幕控制器与规格，screenOf 按编号定位', () => {
    const fake = createFakeKnowledgeGateway();
    const ui = createKnowledgeUiController(fake.gateway);
    expect(ui.screens.map((screen) => screen.screenId)).toEqual(KNOWLEDGE_SCREENS.map((screen) => screen.screenId));
    expect(ui.screenOf('frmKbList')).toBe(ui.kbList.screen);
    expect(ui.screenOf('frmKbSearchTest')).toBe(ui.searchTest.screen);
    expect(() => ui.screenOf('frmOntologyModelList')).toThrowError('界面不存在于知识库域');
  });

  it('invoke 按屏幕分派到对应控制器', () => {
    const fake = createFakeKnowledgeGateway();
    const ui = createKnowledgeUiController(fake.gateway);
    expect(ui.invoke('frmKbList', 'actKbAdd').ok).toBe(true);
    expect(ui.kbList.state().dialog?.mode).toBe('add');
    expect(ui.invoke('frmKbDataSourceList', 'actDsAdd').ok).toBe(true);
    expect(ui.invoke('frmKbDocumentList', 'actDocUpload').ok).toBe(true);
    expect(ui.invoke('frmKbDocQuery', 'actDocQuery').ok).toBe(true);
  });

  it('未知屏幕与未知行动点都转为可展示失败而不抛出', () => {
    const fake = createFakeKnowledgeGateway();
    const ui = createKnowledgeUiController(fake.gateway);
    expect(ui.invoke('frmOntologyModelList', 'actKbAdd')).toMatchObject({
      ok: false,
      code: ERROR_CODES.NOT_FOUND,
      message: '界面不存在于知识库域',
    });
    expect(ui.invoke('frmKbList', 'actNotExist').code).toBe(ERROR_CODES.NOT_FOUND);
  });

  it('跨屏链路：建库→启用→建源→录入→解析→查询→检索', () => {
    const fake = createFakeKnowledgeGateway();
    const ui = createKnowledgeUiController(fake.gateway);

    ui.invoke('frmKbList', 'actKbAdd');
    ui.kbList.setDialogValue('kbName', '供应商知识库');
    ui.kbList.setDialogValue('ontologyEnabled', '启用');
    expect(ui.invoke('frmKbList', 'actKbSave').ok).toBe(true);
    ui.kbList.select('KB-1');
    expect(ui.invoke('frmKbList', 'actKbToggle').message).toContain('知识库已启用');

    ui.invoke('frmKbDataSourceList', 'actDsAdd');
    ui.dataSourceList.setDialogValue('kbCode', 'KB-1');
    ui.dataSourceList.setDialogValue('dataSourceName', '制度文件库');
    ui.dataSourceList.setDialogValue('accessType', '文件上传');
    ui.dataSourceList.setDialogValue('accessConfig', 'bucket=kb;token=secret-value');
    expect(ui.invoke('frmKbDataSourceList', 'actDsSave').ok).toBe(true);
    ui.dataSourceList.select('DS-1');
    expect(ui.invoke('frmKbDataSourceList', 'actDsSync').ok).toBe(true);

    ui.documentList.refresh();
    ui.documentList.select('DOC-1');
    expect(ui.invoke('frmKbDocumentList', 'actDocParse').message).toContain('解析完成');

    expect(ui.invoke('frmKbDocQuery', 'actDocQuery').message).toContain('已索引 1');
    expect(ui.invoke('frmKbDocQuery', 'actDocQueryExport').message).toContain('已导出 1 行');

    ui.searchTest.setKb('KB-1');
    ui.searchTest.setKeyword('供应商');
    expect(ui.invoke('frmKbSearchTest', 'actKbSearch').message).toContain('命中 1 条');
    expect(fake.chunks).toHaveLength(1);
  });

  it('两个 Slice 4 行动点在统一入口同样被拒绝', () => {
    const fake = createFakeKnowledgeGateway();
    seedIndexedKnowledgeBase(fake);
    const ui = createKnowledgeUiController(fake.gateway);
    ui.kbList.select('KB-1');
    ui.documentList.select('DOC-1');
    expect(ui.invoke('frmKbList', 'actKbVoid').message).toBe('「作废知识库」属 Slice 4 非目标，本切片未实现');
    expect(ui.invoke('frmKbDocumentList', 'actDocVoid').message).toBe('「作废知识文档」属 Slice 4 非目标，本切片未实现');
    expect(fake.knowledgeBases[0]?.kbStatus).toBe('已启用');
    expect(fake.documents[0]?.docStatus).toBe('已索引');
  });
});