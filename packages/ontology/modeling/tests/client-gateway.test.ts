import { beforeEach, describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  isDomainError,
  permissionsOfRoles,
  type OntologyClientGateway,
} from '@ontology-harness/contracts';
import { createOntologyClientGateway } from '../src/api/client-gateway.js';
import { OntologyApi } from '../src/api/ontology-api.js';
import { createMemoryStore, type MemoryOntologyStore } from '../src/repository/repository.js';
import { ACTOR, VALID_ELEMENTS, actorAt } from './helpers.js';

const MINIMAL_YAML = [
  'model:',
  '  modelName: "网关导入本体"',
  '  businessDomain: "供应链"',
  'elementDefinitions:',
  '  - elementType: "对象类型"',
  '    elementKey: "Supplier"',
  '    elementName: "供应商"',
  '    definitionContent: "供应商对象类型"',
].join('\n');

let store: MemoryOntologyStore;
let api: OntologyApi;
let gateway: OntologyClientGateway;

beforeEach(() => {
  store = createMemoryStore();
  api = new OntologyApi(store);
  gateway = createOntologyClientGateway(api, ACTOR);
});

function codeOf(action: () => unknown): string {
  try {
    action();
  } catch (error) {
    return isDomainError(error) ? error.code : String(error);
  }
  return 'NO_ERROR';
}

/** 建出一个已发布模型，返回模型编码与首个版本编码 */
function seedPublished(): { modelCode: string; releaseCode: string } {
  const created = gateway.createModel({
    modelName: '供应链本体',
    businessDomain: '供应链',
    businessOwner: '张三',
    elementDefinitions: VALID_ELEMENTS,
  });
  gateway.validateModel({ modelCode: created.modelCode });
  const published = gateway.publishModel({
    modelCode: created.modelCode,
    releaseVersionNo: 'v1.0',
    releaseNote: '首发',
  });
  return { modelCode: created.modelCode, releaseCode: published.release.releaseCode };
}

describe('网关暴露面与执行者视图', () => {
  it('暴露 actor 与 15 个界面命令方法，无多余成员', () => {
    expect(Object.keys(gateway).sort()).toEqual(
      [
        'actor',
        'archiveModel',
        'createModel',
        'deleteDraft',
        'exportAssetList',
        'exportYaml',
        'getModelDetail',
        'importYaml',
        'listModels',
        'listReleases',
        'publishModel',
        'queryAssetList',
        'saveElements',
        'transitionRelease',
        'updateModel',
        'validateModel',
      ].sort(),
    );
  });

  it('actor 视图给出角色与已授予权限，供界面按 permissionRef 计算可用性', () => {
    expect(gateway.actor.actorId).toBe(ACTOR.actorId);
    expect(gateway.actor.roles).toEqual(ACTOR.roles);
    expect([...gateway.actor.permissions].sort()).toEqual(
      [...permissionsOfRoles(ACTOR.roles)].sort(),
    );
    expect(gateway.actor.permissions).toContain('PERM-FUNC-01');
  });

  it('显式授权位并入 actor 权限，未知角色不带来权限', () => {
    const extra = createOntologyClientGateway(api, {
      actorId: 'guest',
      roles: ['ROLE-UNKNOWN'],
      permissions: ['PERM-FUNC-01'],
      now: ACTOR.now,
    });
    expect(extra.actor.permissions).toEqual(['PERM-FUNC-01']);
    expect(createOntologyClientGateway(api, { actorId: 'x', roles: ['ROLE-UNKNOWN'], now: ACTOR.now }).actor.permissions).toEqual([]);
  });
});

describe('读命令映射为中立视图', () => {
  it('listModels / getModelDetail 只暴露视图字段，不泄漏 Host 内部字段', () => {
    const { modelCode } = seedPublished();
    const page = gateway.listModels();
    expect(page.total).toBe(1);
    expect(page.rows[0]?.modelCode).toBe(modelCode);
    const detail = gateway.getModelDetail({ modelCode });
    expect(Object.keys(detail).sort()).toEqual(
      [
        'businessDomain',
        'businessOwner',
        'createdAt',
        'currentStatus',
        'currentVersionNo',
        'elementDefinitions',
        'latestValidationResult',
        'modelCode',
        'modelDescription',
        'modelName',
        'updatedAt',
      ].sort(),
    );
    expect(detail.elementDefinitions).toHaveLength(VALID_ELEMENTS.length);
    expect(detail.elementDefinitions[0]).not.toHaveProperty('flag');
    expect(detail.elementDefinitions[0]).not.toHaveProperty('id');
  });

  it('listReleases 补齐 modelName，分页参数原样透传', () => {
    const { modelCode, releaseCode } = seedPublished();
    const page = gateway.listReleases({ modelCode, page: 1, pageSize: 1 });
    expect(page.total).toBe(1);
    expect(page.rows[0]).toEqual({
      releaseCode,
      modelCode,
      modelName: '供应链本体',
      releaseVersionNo: 'v1.0',
      releaseTime: ACTOR.now,
      releaseStatus: '可用',
      releaseNote: '首发',
    });
    expect(gateway.listReleases({ page: 2, pageSize: 1 }).rows).toEqual([]);
  });

  it('queryAssetList 透传增补条件并带回汇总', () => {
    const { modelCode } = seedPublished();
    const view = gateway.queryAssetList({ modelKeyword: modelCode, releasedFrom: ACTOR.now });
    expect(view.rows.map((row) => row.modelCode)).toEqual([modelCode]);
    expect(view.summary).toEqual({
      totalModels: 1,
      publishedModels: 1,
      validationFailedModels: 0,
    });
    expect(view.reportRef).toBe('REP-01');
    expect(gateway.queryAssetList().total).toBe(1);
  });

  it('exportAssetList 返回真实字节视图', () => {
    seedPublished();
    const view = gateway.exportAssetList({ format: 'CSV' });
    expect(view.rowCount).toBe(1);
    expect(view.mimeType).toContain('text/csv');
    expect(view.content.byteLength).toBeGreaterThan(0);
  });
});

describe('写命令透传与结果映射', () => {
  it('createModel / updateModel / saveElements 返回模型视图', () => {
    const created = gateway.createModel({ modelName: '草稿甲', businessDomain: '供应链' });
    expect(created.currentStatus).toBe('草稿');
    expect(created.elementDefinitions).toEqual([]);
    const updated = gateway.updateModel({ modelCode: created.modelCode, businessOwner: '李四' });
    expect(updated.businessOwner).toBe('李四');
    const saved = gateway.saveElements({
      modelCode: created.modelCode,
      elementDefinitions: VALID_ELEMENTS,
    });
    expect(saved.elementDefinitions).toHaveLength(VALID_ELEMENTS.length);
    expect(store.models.list()[0]?.businessOwner).toBe('李四');
  });

  it('validateModel 返回六项校验视图', () => {
    const created = gateway.createModel({
      modelName: '草稿乙',
      businessDomain: '供应链',
      elementDefinitions: VALID_ELEMENTS,
    });
    const validation = gateway.validateModel({ modelCode: created.modelCode });
    expect(validation.validationConclusion).toBe('通过');
    expect(validation.totalCheckItems).toBe(6);
    expect(validation.passedCheckItems).toBe(6);
    expect(validation.checkItems.every((item) => item.passed)).toBe(true);
  });

  it('publishModel 同时映射模型与版本视图并保留语义条目数', () => {
    const { modelCode, releaseCode } = seedPublished();
    const view = gateway.publishModel({ modelCode, releaseVersionNo: 'v1.1' });
    expect(view.model.currentVersionNo).toBe('v1.1');
    expect(view.release.modelName).toBe('供应链本体');
    expect(view.release.releaseStatus).toBe('可用');
    expect(view.semanticEntryCount).toBe(8);
    expect(releaseCode).not.toBe(view.release.releaseCode);
  });

  it('transitionRelease / archiveModel / deleteDraft 结果原样透传', () => {
    const { modelCode, releaseCode } = seedPublished();
    expect(gateway.transitionRelease({ releaseCode, action: '下线' })).toEqual({
      releaseCode,
      releaseStatus: '已停用',
      invalidatedEntryCount: 8,
    });
    const archived = gateway.archiveModel({ modelCode });
    expect(archived.model.currentStatus).toBe('已归档');
    expect(archived.archivedReleaseCodes).toEqual([releaseCode]);
    expect(archived.invalidatedEntryCount).toBe(0);

    const draft = gateway.createModel({ modelName: '待删草稿', businessDomain: '供应链' });
    gateway.saveElements({ modelCode: draft.modelCode, elementDefinitions: VALID_ELEMENTS });
    expect(gateway.deleteDraft({ modelCode: draft.modelCode })).toEqual({
      modelCode: draft.modelCode,
      deletedElementCount: VALID_ELEMENTS.length,
      deletedValidationCount: 0,
    });
  });

  it('importYaml / exportYaml 走同一 FUNC-05 通道', () => {
    const imported = gateway.importYaml({ yamlText: MINIMAL_YAML });
    expect(imported.mode).toBe('新建草稿');
    expect(imported.elementCount).toBe(1);
    const exported = gateway.exportYaml({ modelCode: imported.modelCode, source: '草稿定义' });
    expect(exported.elementCount).toBe(1);
    expect(exported.yamlText).toContain('网关导入本体');
    const overwritten = gateway.importYaml({ modelCode: imported.modelCode, yamlText: MINIMAL_YAML });
    expect(overwritten.mode).toBe('覆盖草稿');
  });

  it('发布版本快照导出透传 releaseCode', () => {
    const { modelCode, releaseCode } = seedPublished();
    const exported = gateway.exportYaml({
      modelCode,
      source: '发布版本快照',
      releaseCode,
    });
    expect(exported.source).toBe('发布版本快照');
    expect(exported.releaseCode).toBe(releaseCode);
    expect(exported.elementCount).toBe(8);
  });
});

describe('权限与错误提示原样透传给界面', () => {
  it('无权角色调用写命令时抛 DomainError，中文提示与错误码不变', () => {
    const guest = createOntologyClientGateway(api, {
      actorId: 'guest',
      roles: ['ROLE-UNKNOWN'],
      now: ACTOR.now,
    });
    expect(() => guest.createModel({ modelName: '越权草稿', businessDomain: '供应链' })).toThrowError(
      '所需的权限',
    );
    expect(codeOf(() => guest.listModels())).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(codeOf(() => guest.queryAssetList())).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(codeOf(() => guest.exportAssetList({ format: 'CSV' }))).toBe(
      ERROR_CODES.PERMISSION_DENIED,
    );
    expect(store.models.list()).toEqual([]);
  });

  it('业务规则错误逐字透传，不改写文案', () => {
    const created = gateway.createModel({ modelName: '草稿丙', businessDomain: '供应链' });
    expect(() => gateway.publishModel({ modelCode: created.modelCode, releaseVersionNo: 'v1.0' })).toThrowError(
      '本体发布准入校验不通过：本体模型状态必须为草稿或已发布，且最近一次校验结论必须为通过',
    );
    expect(() => gateway.getModelDetail({ modelCode: 'MDL-不存在' })).toThrowError(
      '本体模型不存在或已删除',
    );
    expect(() => gateway.updateModel({ modelCode: created.modelCode, modelName: '甲' })).toThrowError(
      '模型名称长度必须为 2～50 个字符',
    );
    expect(() => gateway.listModels({ page: 0 })).toThrowError('页码必须是大于等于 1 的整数');
  });

  it('同一网关实例绑定固定执行者，命令不接受执行者参数覆盖', () => {
    const before = actorAt('2026-05-01T00:00:00.000Z');
    const other = createOntologyClientGateway(api, before);
    const created = other.createModel({ modelName: '定时草稿', businessDomain: '供应链' });
    expect(created.createdAt).toBe(before.now);
    expect(gateway.getModelDetail({ modelCode: created.modelCode }).createdAt).toBe(before.now);
  });
});