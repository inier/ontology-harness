/** Host 应用服务入参：与 Client 网关命令同构（字段名不变），避免两侧口径漂移 */
export interface ActorContext {
  readonly actorId: string;
  readonly roles: readonly string[];
  readonly permissions?: readonly string[];
  readonly now?: string;
}

export type {
  DataSourceListCommand as DataSourceListInput,
  DataSourceRefCommand as DataSourceRefInput,
  DocExportCommand as DocExportInput,
  DocQueryCommand as DocQueryInput,
  DocumentListCommand as DocumentListInput,
  DocumentRefCommand as DocumentRefInput,
  GraphExportCommand as GraphExportInput,
  GraphQueryCommand as GraphQueryInput,
  KbListCommand as KbListInput,
  KbRefCommand as KbRefInput,
  KbSearchCommand as KbSearchInput,
  PushDocumentCommand as PushDocumentInput,
  RunExtractionTaskCommand as RunExtractionTaskInput,
  RunParseTaskCommand as RunParseTaskInput,
  RunVoidTaskCommand as RunVoidTaskInput,
  SaveDataSourceCommand as SaveDataSourceInput,
  SaveKnowledgeBaseCommand as SaveKnowledgeBaseInput,
  ToggleDataSourceCommand as ToggleDataSourceInput,
  ToggleKnowledgeBaseCommand as ToggleKnowledgeBaseInput,
  UploadDocumentCommand as UploadDocumentInput,
} from '@ontology-harness/contracts';
export type { PageCommand as PageInput } from '@ontology-harness/contracts';
