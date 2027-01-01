import { describe, expect, it } from 'vitest';
import { DomainError, ERROR_CODES, type OntologyRemoteNamespace } from '@ontology-harness/contracts';
import { createOntologyRemoteGateway } from '../src/remote/gateway.js';
import { createFakeGateway, FULL_PERMISSIONS, YAML_WITH_ONE_ELEMENT } from './fake-gateway.js';
import { createFakeClientRemote, createFakeRemoteNamespace } from './fake-remote.js';

function setup() {
  const fake = createFakeGateway({ permissions: FULL_PERMISSIONS });
  const remote = createFakeRemoteNamespace(fake.gateway);
  return { fake, remote };
}

describe('Remote 网关适配器：成功分支取 value', () => {
  it('激活时先取 actor 视图并缓存，权限口径与 Host 一致', async () => {
    const { remote } = setup();
    const gateway = await createOntologyRemoteGateway(createFakeClientRemote(remote.namespace));
    expect(gateway.actor.actorId).toBe('ui-tester');
    expect(gateway.actor.roles).toEqual(['ROLE-01']);
    expect(gateway.actor.permissions).toEqual([...FULL_PERMISSIONS]);
    await gateway.listModels({ page: 1, pageSize: 20 });
    await gateway.listReleases({ page: 1, pageSize: 20 });
    // actor 只在激活时取一次，后续调用不再重复取
    expect(remote.inputs.filter((entry) => entry.method === 'actor')).toHaveLength(1);
  });

  it('listModels/createModel 等成功分支返回 Host 视图原值', async () => {
    const { fake, remote } = setup();
    const gateway = await createOntologyRemoteGateway(createFakeClientRemote(remote.namespace));
    const created = await gateway.createModel({ modelName: '供应商本体', businessDomain: '供应链' });
    expect(created.modelCode).toBe('MDL-1');
    expect(created.modelName).toBe('供应商本体');
    const page = await gateway.listModels({ page: 1, pageSize: 20 });
    expect(page.total).toBe(1);
    expect(page.rows[0]?.modelCode).toBe(fake.models[0]?.modelCode);
    expect(fake.calls).toContain('createModel');
    expect(fake.calls).toContain('listModels');
  });

  it('15 个方法全部按端口名转发且入参透传', async () => {
    const { remote } = setup();
    const gateway = await createOntologyRemoteGateway(createFakeClientRemote(remote.namespace));
    const created = await gateway.createModel({ modelName: '供应商本体', businessDomain: '供应链' });
    await gateway.listModels({ page: 1, pageSize: 20 });
    await gateway.getModelDetail({ modelCode: created.modelCode });
    await gateway.updateModel({ modelCode: created.modelCode, modelName: '供应商本体V2', businessDomain: '供应链' });
    await gateway.saveElements({
      modelCode: created.modelCode,
      mode: 'replace',
      elementDefinitions: [
        { elementType: '对象类型', elementKey: 'Supplier', elementName: '供应商', definitionContent: '供应商对象类型', enabledStatus: '启用' },
      ],
    });
    await gateway.validateModel({ modelCode: created.modelCode });
    await gateway.publishModel({ modelCode: created.modelCode, releaseVersionNo: 'V1.0.0' });
    const releases = await gateway.listReleases({ page: 1, pageSize: 20 });
    const releaseCode = releases.rows[0]?.releaseCode ?? '';
    await gateway.transitionRelease({ releaseCode, action: '下线' });
    await gateway.exportYaml({ modelCode: created.modelCode, source: '草稿定义' });
    // 覆盖导入在替身里清空元素定义，放在发布之后，避免抹掉发布准入所需的元素与校验结论。
    await gateway.importYaml({ modelCode: created.modelCode, yamlText: YAML_WITH_ONE_ELEMENT });
    await gateway.queryAssetList({ page: 1, pageSize: 20 });
    await gateway.exportAssetList({ format: 'CSV' });
    await gateway.archiveModel({ modelCode: created.modelCode });
    const draft = await gateway.createModel({ modelName: '临时草稿', businessDomain: '供应链' });
    await gateway.deleteDraft({ modelCode: draft.modelCode });
    const methods = new Set(remote.inputs.map((entry) => entry.method));
    for (const name of [
      'actor', 'listModels', 'getModelDetail', 'listReleases', 'createModel', 'updateModel',
      'saveElements', 'validateModel', 'publishModel', 'archiveModel', 'transitionRelease',
      'deleteDraft', 'importYaml', 'exportYaml', 'queryAssetList', 'exportAssetList',
    ]) {
      expect(methods.has(name), name).toBe(true);
    }
    const publishInput = remote.inputs.find((entry) => entry.method === 'publishModel');
    expect(publishInput?.input).toEqual({ modelCode: created.modelCode, releaseVersionNo: 'V1.0.0' });
  });
});

describe('Remote 网关适配器：失败分支抛 DomainError 且原文保留', () => {
  it('Host 的 code/中文 message/details 原样透传，界面不另造文案', async () => {
    const { fake, remote } = setup();
    const gateway = await createOntologyRemoteGateway(createFakeClientRemote(remote.namespace));
    fake.failOn('createModel', new DomainError(ERROR_CODES.REF_01, '模型名称长度必须为 2～50 个字符', { field: 'modelName' }));
    await expect(gateway.createModel({ modelName: '物', businessDomain: '供应链' })).rejects.toMatchObject({
      name: 'DomainError',
      code: ERROR_CODES.REF_01,
      message: '模型名称长度必须为 2～50 个字符',
      details: { field: 'modelName' },
    });
  });

  it('业务失败不 reject Remote 本身，适配器按 ok:false 分支折叠', async () => {
    const { fake, remote } = setup();
    const gateway = await createOntologyRemoteGateway(createFakeClientRemote(remote.namespace));
    fake.failOn('getModelDetail', new DomainError(ERROR_CODES.NOT_FOUND, '本体模型不存在或已删除', { modelCode: 'MDL-404' }));
    const result = await remote.namespace.getModelDetail({ modelCode: 'MDL-404' });
    expect(result.ok).toBe(false);
    await expect(gateway.getModelDetail({ modelCode: 'MDL-404' })).rejects.toMatchObject({
      code: ERROR_CODES.NOT_FOUND,
      message: '本体模型不存在或已删除',
      details: { modelCode: 'MDL-404' },
    });
  });

  it('error.details 缺席时回落为空对象', async () => {
    const { remote } = setup();
    const namespace: OntologyRemoteNamespace = {
      ...remote.namespace,
      getModelDetail: async () => ({ ok: false, error: { code: ERROR_CODES.NOT_FOUND, message: '本体模型不存在或已删除' } }),
    };
    const gateway = await createOntologyRemoteGateway(createFakeClientRemote(namespace));
    await expect(gateway.getModelDetail({ modelCode: 'MDL-404' })).rejects.toMatchObject({ details: {} });
  });

  it('actor() 失败即激活失败，保留 Host 原文', async () => {
    const { remote } = setup();
    const namespace: OntologyRemoteNamespace = {
      ...remote.namespace,
      actor: async () => ({ ok: false, error: { code: ERROR_CODES.PERMISSION_DENIED, message: '缺少访问本体建模域的权限' } }),
    };
    await expect(createOntologyRemoteGateway(createFakeClientRemote(namespace))).rejects.toMatchObject({
      name: 'DomainError',
      code: ERROR_CODES.PERMISSION_DENIED,
      message: '缺少访问本体建模域的权限',
    });
  });
});

describe('Remote 网关适配器：严格 Remote 的必填入参', () => {
  it('进程内可选入参（listModels/listReleases/queryAssetList）缺省显式补 {}', async () => {
    const { remote } = setup();
    const gateway = await createOntologyRemoteGateway(createFakeClientRemote(remote.namespace));
    await gateway.listModels();
    await gateway.listReleases();
    await gateway.queryAssetList();
    for (const method of ['listModels', 'listReleases', 'queryAssetList']) {
      expect(remote.inputs.find((entry) => entry.method === method)?.input, method).toEqual({});
    }
  });

  it('显式入参不被 {} 覆盖', async () => {
    const { remote } = setup();
    const gateway = await createOntologyRemoteGateway(createFakeClientRemote(remote.namespace));
    await gateway.listModels({ page: 2, pageSize: 50 });
    expect(remote.inputs.find((entry) => entry.method === 'listModels')?.input).toEqual({ page: 2, pageSize: 50 });
  });
});