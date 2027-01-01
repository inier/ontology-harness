import {
  DomainError,
  remoteFailureInfo,
  type AsyncKnowledgeClientGateway,
  type ClientRemoteLike,
  type RemoteFailureLike,
  type RemoteResultLike,
} from '@ontology-harness/contracts';

/**
 * 浏览器 Typert Remote → 异步网关适配器。
 * 官方 Remote 调用不 reject：一律按 result.ok 分支（contracts RemoteResultLike 口径），
 * 失败折成 DomainError 并原样保留 Host 的 code / 中文 violationMessage / details，界面不另造文案。
 * 严格 Remote 要求具名必填简参：进程内可选的列表/查询入参在此显式补 {}。
 * 数据源凭据仍只以 accessConfigMasked 出口（契约不变），本层不触碰明文/密文。
 */

function toDomainError(error: RemoteFailureLike): DomainError {
  const info = remoteFailureInfo(error);
  return new DomainError(info.code, info.message, info.details);
}

function unwrap<T>(result: RemoteResultLike<T>): T {
  if (!result.ok) throw toDomainError(result.error);
  return result.value;
}

export async function createKnowledgeRemoteGateway(
  remote: ClientRemoteLike,
): Promise<AsyncKnowledgeClientGateway> {
  const ns = remote.knowledgeBase;
  // 激活即取当前主体并缓存；失败则激活失败，保留 Host 原文
  const actor = unwrap(await ns.actor());

  return {
    actor,
    listKnowledgeBases: async (input) => unwrap(await ns.listKnowledgeBases(input ?? {})),
    getKnowledgeBase: async (input) => unwrap(await ns.getKnowledgeBase(input)),
    saveKnowledgeBase: async (input) => unwrap(await ns.saveKnowledgeBase(input)),
    toggleKnowledgeBase: async (input) => unwrap(await ns.toggleKnowledgeBase(input)),
    voidKnowledgeBase: async (input) => unwrap(await ns.voidKnowledgeBase(input)),
    listDataSources: async (input) => unwrap(await ns.listDataSources(input ?? {})),
    saveDataSource: async (input) => unwrap(await ns.saveDataSource(input)),
    toggleDataSource: async (input) => unwrap(await ns.toggleDataSource(input)),
    syncDataSource: async (input) => unwrap(await ns.syncDataSource(input)),
    listDocuments: async (input) => unwrap(await ns.listDocuments(input ?? {})),
    getDocumentDetail: async (input) => unwrap(await ns.getDocumentDetail(input)),
    uploadDocument: async (input) => unwrap(await ns.uploadDocument(input)),
    triggerParse: async (input) => unwrap(await ns.triggerParse(input)),
    runParseTask: async (input) => unwrap(await ns.runParseTask(input)),
    voidKnowledgeDocument: async (input) => unwrap(await ns.voidKnowledgeDocument(input)),
    runVoidTask: async (input) => unwrap(await ns.runVoidTask(input)),
    runExtractionTask: async (input) => unwrap(await ns.runExtractionTask(input)),
    pushDocument: async (input) => unwrap(await ns.pushDocument(input)),
    queryDocuments: async (input) => unwrap(await ns.queryDocuments(input ?? {})),
    exportDocuments: async (input) => unwrap(await ns.exportDocuments(input)),
    queryOntologyGraph: async (input) => unwrap(await ns.queryOntologyGraph(input ?? {})),
    exportOntologyGraph: async (input) => unwrap(await ns.exportOntologyGraph(input)),
    searchKnowledge: async (input) => unwrap(await ns.searchKnowledge(input)),
  };
}