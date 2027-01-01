import {
  DomainError,
  remoteFailureInfo,
  type AsyncOntologyClientGateway,
  type ClientActorView,
  type ClientRemoteLike,
  type RemoteFailureLike,
  type RemoteResultLike,
} from '@ontology-harness/contracts';

/**
 * 浏览器 Typert Remote 适配器：把 ctx.remote.ontology 的 RemoteResult 分支
 * 折成既有网关契约的「成功返回值 / 失败抛 DomainError」口径。
 * 官方 Remote 调用不 reject（上游 docs/cookbook/adding-a-remote-api.md §4），
 * 故按 result.ok 分支，不写 try/catch 兜 Remote 失败。
 * Host 的 code 与中文 violationMessage、details 原样透传，界面不另造文案。
 */
function toDomainError(error: RemoteFailureLike): DomainError {
  const info = remoteFailureInfo(error);
  return new DomainError(info.code, info.message, info.details);
}

async function unwrap<T>(result: RemoteResultLike<T>): Promise<T> {
  if (!result.ok) throw toDomainError(result.error);
  return result.value;
}

/**
 * 激活时先取 actor 视图缓存（失败即激活失败，保留 Host 原文）；
 * 进程内可选的入参（PageCommand 等）在严格 Remote 下必填，缺省显式补 {}。
 * 不手写 TypertRemoteContribution，线契约由 Host 包生成物提供。
 */
export async function createOntologyRemoteGateway(
  remote: ClientRemoteLike,
): Promise<AsyncOntologyClientGateway> {
  const actorResult = await remote.ontology.actor();
  if (!actorResult.ok) throw toDomainError(actorResult.error);
  const actor: ClientActorView = actorResult.value;

  return {
    actor,
    async listModels(input) {
      return unwrap(await remote.ontology.listModels(input ?? {}));
    },
    async getModelDetail(input) {
      return unwrap(await remote.ontology.getModelDetail(input));
    },
    async listReleases(input) {
      return unwrap(await remote.ontology.listReleases(input ?? {}));
    },
    async createModel(input) {
      return unwrap(await remote.ontology.createModel(input));
    },
    async updateModel(input) {
      return unwrap(await remote.ontology.updateModel(input));
    },
    async saveElements(input) {
      return unwrap(await remote.ontology.saveElements(input));
    },
    async validateModel(input) {
      return unwrap(await remote.ontology.validateModel(input));
    },
    async publishModel(input) {
      return unwrap(await remote.ontology.publishModel(input));
    },
    async archiveModel(input) {
      return unwrap(await remote.ontology.archiveModel(input));
    },
    async transitionRelease(input) {
      return unwrap(await remote.ontology.transitionRelease(input));
    },
    async deleteDraft(input) {
      return unwrap(await remote.ontology.deleteDraft(input));
    },
    async importYaml(input) {
      return unwrap(await remote.ontology.importYaml(input));
    },
    async exportYaml(input) {
      return unwrap(await remote.ontology.exportYaml(input));
    },
    async queryAssetList(input) {
      return unwrap(await remote.ontology.queryAssetList(input ?? {}));
    },
    async exportAssetList(input) {
      return unwrap(await remote.ontology.exportAssetList(input));
    },
  };
}