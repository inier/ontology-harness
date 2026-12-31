import type {
  ClientActorView,
  DataSourceListCommand,
  DataSourceRefCommand,
  DocExportCommand,
  DocExportView,
  DocQueryCommand,
  DocQueryView,
  DocumentDetailView,
  DocumentListCommand,
  DocumentRefCommand,
  ExtractionResultView,
  GraphExportCommand,
  GraphExportView,
  GraphQueryCommand,
  GraphQueryView,
  KnowledgeBaseView,
  KnowledgeClientGateway,
  KnowledgeDataSourceView,
  KnowledgeDocumentView,
  KbListCommand,
  KbRefCommand,
  KbSearchCommand,
  KbSearchView,
  PagedView,
  ParseDocumentView,
  PushDocumentCommand,
  PushDocumentView,
  RunExtractionTaskCommand,
  RunParseTaskCommand,
  RunVoidTaskCommand,
  SaveDataSourceCommand,
  SaveKnowledgeBaseCommand,
  SyncDataSourceView,
  ToggleDataSourceCommand,
  ToggleKnowledgeBaseCommand,
  ToggleKnowledgeBaseView,
  TriggerParseView,
  UploadDocumentCommand,
  UploadDocumentView,
  VoidDocumentResultView,
  VoidDocumentView,
  VoidKnowledgeBaseView,
} from '@ontology-harness/contracts';
import type { ActorContext } from '../dtos/index.js';
import type { KnowledgeApi } from './knowledge-api.js';
import { grantedPermissionsOf } from './permission-guard.js';

/**
 * Client → Host 网关的 in-process 适配器：把界面命令转成 KnowledgeApi 调用。
 * 真实 DSH Client→Host 传输由宿主接线（本切片未真机验证）。
 * 权限守卫仍在 KnowledgeApi 内，DomainError 中文提示原样透传给界面。
 */
export function createKnowledgeClientGateway(api: KnowledgeApi, actor: ActorContext): KnowledgeClientGateway {
  const actorView: ClientActorView = {
    actorId: actor.actorId,
    roles: actor.roles,
    permissions: grantedPermissionsOf(actor),
  };

  return {
    actor: actorView,
    listKnowledgeBases: (input: KbListCommand = {}): PagedView<KnowledgeBaseView> =>
      api.listKnowledgeBases(actor, input),
    getKnowledgeBase: (input: KbRefCommand): KnowledgeBaseView => api.getKnowledgeBase(actor, input),
    saveKnowledgeBase: (input: SaveKnowledgeBaseCommand): KnowledgeBaseView => api.saveKnowledgeBase(actor, input),
    toggleKnowledgeBase: (input: ToggleKnowledgeBaseCommand): ToggleKnowledgeBaseView =>
      api.toggleKnowledgeBase(actor, input),
    voidKnowledgeBase: (input: KbRefCommand): VoidKnowledgeBaseView => api.voidKnowledgeBase(actor, input),
    listDataSources: (input: DataSourceListCommand = {}): PagedView<KnowledgeDataSourceView> =>
      api.listDataSources(actor, input),
    saveDataSource: (input: SaveDataSourceCommand): KnowledgeDataSourceView => api.saveDataSource(actor, input),
    toggleDataSource: (input: ToggleDataSourceCommand): KnowledgeDataSourceView => api.toggleDataSource(actor, input),
    syncDataSource: (input: DataSourceRefCommand): SyncDataSourceView => api.syncDataSource(actor, input),
    listDocuments: (input: DocumentListCommand = {}): PagedView<KnowledgeDocumentView> =>
      api.listDocuments(actor, input),
    getDocumentDetail: (input: DocumentRefCommand): DocumentDetailView => api.getDocumentDetail(actor, input),
    uploadDocument: (input: UploadDocumentCommand): UploadDocumentView => api.uploadDocument(actor, input),
    triggerParse: (input: DocumentRefCommand): TriggerParseView => api.triggerParse(actor, input),
    runParseTask: (input: RunParseTaskCommand): ParseDocumentView => api.runParseTask(actor, input),
    voidKnowledgeDocument: (input: DocumentRefCommand): VoidDocumentView => api.voidKnowledgeDocument(actor, input),
    runVoidTask: (input: RunVoidTaskCommand): VoidDocumentResultView => api.runVoidTask(actor, input),
    runExtractionTask: (input: RunExtractionTaskCommand): ExtractionResultView => api.runExtractionTask(actor, input),
    pushDocument: (input: PushDocumentCommand): PushDocumentView => api.pushDocument(actor, input),
    queryDocuments: (input: DocQueryCommand = {}): DocQueryView => api.queryDocuments(actor, input),
    exportDocuments: (input: DocExportCommand): DocExportView => api.exportDocuments(actor, input),
    queryOntologyGraph: (input: GraphQueryCommand = {}): GraphQueryView => api.queryOntologyGraph(actor, input),
    exportOntologyGraph: (input: GraphExportCommand): GraphExportView => api.exportOntologyGraph(actor, input),
    searchKnowledge: (input: KbSearchCommand): KbSearchView => api.searchKnowledge(actor, input),
  };
}
