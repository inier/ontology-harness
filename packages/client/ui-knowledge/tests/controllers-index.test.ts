import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from '@ontology-harness/contracts';
import { createKnowledgeUiController } from '../src/controllers/index.js';
import { KNOWLEDGE_SCREENS } from '../src/client.js';
import { createFakeKnowledgeGateway, seedIndexedKnowledgeBase, seedOntologyInstances } from './fake-gateway.js';

describe('六屏统一入口 createKnowledgeUiController', () => {
  it('暴露六个屏幕控制器与规格，screenOf 按编号定位', async () => {
    const fake = createFakeKnowledgeGateway();
    const ui = await createKnowledgeUiController(fake.gateway);
    expect(ui.screens.map((screen) => screen.screenId)).toEqual(KNOWLEDGE_SCREENS.map((screen) => screen.screenId));
    expect(ui.screenOf('frmKbList')).toBe(ui.kbList.screen);
    expect(ui.screenOf('frmKbSearchTest')).toBe(ui.searchTest.screen);
    expect(ui.screenOf('frmOntologyGraphQuery')).toBe(ui.ontologyGraphQuery.screen);
    expect(() => ui.screenOf('frmOntologyModelList')).toThrowError('界面不存在于知识库域');
  });

  it('invoke 按屏幕分派到对应控制器', async () => {
    const fake = createFakeKnowledgeGateway();
    const ui = await createKnowledgeUiController(fake.gateway);
    expect((await ui.invoke('frmKbList', 'actKbAdd')).ok).toBe(true);
    expect(ui.kbList.state().dialog?.mode).toBe('add');
    expect((await ui.invoke('frmKbDataSourceList', 'actDsAdd')).ok).toBe(true);
    expect((await ui.invoke('frmKbDocumentList', 'actDocUpload')).ok).toBe(true);
    expect((await ui.invoke('frmKbDocQuery', 'actDocQuery')).ok).toBe(true);
    expect((await ui.invoke('frmOntologyGraphQuery', 'actGraphQuery')).ok).toBe(true);
  });

  it('未知屏幕与未知行动点都转为可展示失败而不抛出', async () => {
    const fake = createFakeKnowledgeGateway();
    const ui = await createKnowledgeUiController(fake.gateway);
    expect(await ui.invoke('frmOntologyModelList', 'actKbAdd')).toMatchObject({
      ok: false,
      code: ERROR_CODES.NOT_FOUND,
      message: '界面不存在于知识库域',
    });
    expect((await ui.invoke('frmKbList', 'actNotExist')).code).toBe(ERROR_CODES.NOT_FOUND);
  });

  it('跨屏链路：建库→启用→建源→录入→解析→查询→检索', async () => {
    const fake = createFakeKnowledgeGateway();
    const ui = await createKnowledgeUiController(fake.gateway);

    await ui.invoke('frmKbList', 'actKbAdd');
    ui.kbList.setDialogValue('kbName', '供应商知识库');
    ui.kbList.setDialogValue('ontologyEnabled', '启用');
    expect((await ui.invoke('frmKbList', 'actKbSave')).ok).toBe(true);
    ui.kbList.select('KB-1');
    expect((await ui.invoke('frmKbList', 'actKbToggle')).message).toContain('知识库已启用');

    await ui.invoke('frmKbDataSourceList', 'actDsAdd');
    ui.dataSourceList.setDialogValue('kbCode', 'KB-1');
    ui.dataSourceList.setDialogValue('dataSourceName', '制度文件库');
    ui.dataSourceList.setDialogValue('accessType', '文件上传');
    ui.dataSourceList.setDialogValue('accessConfig', 'bucket=kb;token=secret-value');
    expect((await ui.invoke('frmKbDataSourceList', 'actDsSave')).ok).toBe(true);
    ui.dataSourceList.select('DS-1');
    expect((await ui.invoke('frmKbDataSourceList', 'actDsSync')).ok).toBe(true);

    await ui.documentList.refresh();
    ui.documentList.select('DOC-1');
    expect((await ui.invoke('frmKbDocumentList', 'actDocParse')).message).toContain('解析完成');

    expect((await ui.invoke('frmKbDocQuery', 'actDocQuery')).message).toContain('已索引 1');
    expect((await ui.invoke('frmKbDocQuery', 'actDocQueryExport')).message).toContain('已导出 1 行');

    ui.searchTest.setKb('KB-1');
    ui.searchTest.setKeyword('供应商');
    expect((await ui.invoke('frmKbSearchTest', 'actKbSearch')).message).toContain('命中 1 条');
    expect(fake.chunks).toHaveLength(1);
  });

  it('跨屏作废链路：文档作废（B-12/B-11）→ 停用知识库 → 作废知识库（FUNC-10）', async () => {
    const fake = createFakeKnowledgeGateway();
    const seeded = seedIndexedKnowledgeBase(fake);
    seedOntologyInstances(fake, seeded.kb.kbCode, seeded.document.docCode);
    const ui = await createKnowledgeUiController(fake.gateway);

    await ui.documentList.refresh();
    ui.documentList.select(seeded.document.docCode);
    expect((await ui.invoke('frmKbDocumentList', 'actDocVoid')).message).toContain('请再次点击「作废」确认');
    const docVoid = await ui.invoke('frmKbDocumentList', 'actDocVoid');
    expect(docVoid.ok).toBe(true);
    expect(docVoid.message).toContain('作废完成：供应商准入制度（已作废）');
    expect(docVoid.message).toContain('失效对象实例 2 个、链接实例 1 个');
    expect(ui.documentList.state().lastVoid).toMatchObject({ documentCount: 0, indexedDocumentCount: 0 });
    expect(fake.objectInstances.every((item) => item.objectStatus === '失效')).toBe(true);
    expect(fake.linkInstances[0]?.linkStatus).toBe('失效');

    await ui.kbList.refresh();
    ui.kbList.select(seeded.kb.kbCode);
    expect((await ui.invoke('frmKbList', 'actKbToggle')).message).toContain('知识库已停用');
    expect((await ui.invoke('frmKbList', 'actKbVoid')).message).toContain('请再次点击「作废」确认');
    const kbVoid = await ui.invoke('frmKbList', 'actKbVoid');
    expect(kbVoid.ok).toBe(true);
    expect(kbVoid.message).toContain('知识库已作废：供应商知识库（已作废）');
    expect(ui.kbList.state().lastVoid).toMatchObject({
      kbStatus: '已作废',
      voidedDocumentCount: 0,
      convergedTaskCount: 1,
      invalidatedObjectCount: 0,
      invalidatedLinkCount: 0,
    });
    expect(fake.knowledgeBases[0]?.kbStatus).toBe('已作废');
    expect(fake.calls).toContain('voidKnowledgeDocument');
    expect(fake.calls).toContain('runVoidTask');
    expect(fake.calls).toContain('voidKnowledgeBase');
  });
});
