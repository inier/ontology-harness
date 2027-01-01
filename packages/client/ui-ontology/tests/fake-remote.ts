import {
  isDomainError,
  type ClientRemoteLike,
  type OntologyClientGateway,
  type OntologyRemoteNamespace,
  type RemoteResultLike,
} from '@ontology-harness/contracts';

/**
 * 测试替身：把同步假网关包成官方 RemoteResult 形状的 ontology 命名空间。
 * 成功分支 {ok:true,value}；DomainError 折成 {ok:false,error:{code,message,details}}，
 * 与 Host 门面边界的失败口径一致；非 DomainError 直接抛出（Remote 不吞本地缺陷）。
 */
export interface FakeRemoteNamespace {
  readonly namespace: OntologyRemoteNamespace;
  /** 逐调用记录入参，供「可选入参显式补 {}」与透传断言 */
  readonly inputs: { method: string; input: unknown }[];
}

export function createFakeRemoteNamespace(gateway: OntologyClientGateway): FakeRemoteNamespace {
  const inputs: { method: string; input: unknown }[] = [];

  function call<T>(method: string, input: unknown, work: () => T): Promise<RemoteResultLike<T>> {
    inputs.push({ method, input });
    try {
      return Promise.resolve({ ok: true, value: work() });
    } catch (error) {
      if (isDomainError(error)) {
        return Promise.resolve({
          ok: false,
          error: { code: error.code, message: error.message, details: error.details },
        });
      }
      return Promise.reject(error);
    }
  }

  const namespace: OntologyRemoteNamespace = {
    actor: () => call('actor', undefined, () => gateway.actor),
    listModels: (input) => call('listModels', input, () => gateway.listModels(input)),
    getModelDetail: (input) => call('getModelDetail', input, () => gateway.getModelDetail(input)),
    listReleases: (input) => call('listReleases', input, () => gateway.listReleases(input)),
    createModel: (input) => call('createModel', input, () => gateway.createModel(input)),
    updateModel: (input) => call('updateModel', input, () => gateway.updateModel(input)),
    saveElements: (input) => call('saveElements', input, () => gateway.saveElements(input)),
    validateModel: (input) => call('validateModel', input, () => gateway.validateModel(input)),
    publishModel: (input) => call('publishModel', input, () => gateway.publishModel(input)),
    archiveModel: (input) => call('archiveModel', input, () => gateway.archiveModel(input)),
    transitionRelease: (input) => call('transitionRelease', input, () => gateway.transitionRelease(input)),
    deleteDraft: (input) => call('deleteDraft', input, () => gateway.deleteDraft(input)),
    importYaml: (input) => call('importYaml', input, () => gateway.importYaml(input)),
    exportYaml: (input) => call('exportYaml', input, () => gateway.exportYaml(input)),
    queryAssetList: (input) => call('queryAssetList', input, () => gateway.queryAssetList(input)),
    exportAssetList: (input) => call('exportAssetList', input, () => gateway.exportAssetList(input)),
  };
  return { namespace, inputs };
}

/** 最小 ClientRemoteLike：本域用例只驱动 ontology 命名空间与 $mount/$on 记录 */
export function createFakeClientRemote(namespace: OntologyRemoteNamespace): ClientRemoteLike {
  return {
    ontology: namespace,
    knowledgeBase: {} as never,
    async $mount() {
      return async () => {};
    },
    $on() {
      return () => {};
    },
  };
}