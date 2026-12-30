import {
  DomainError,
  ERROR_CODES,
  type ClientScreenSpec,
  type KnowledgeClientGateway,
} from '@ontology-harness/contracts';
import { createDataSourceListController, type DataSourceListController } from './data-source-list.js';
import { createDocQueryController, type DocQueryController } from './doc-query.js';
import { createDocumentListController, type DocumentListController } from './document-list.js';
import { createKbListController, type KbListController } from './kb-list.js';
import { createSearchTestController, type SearchTestController } from './search-test.js';
import { failureOf, type UiActionResult } from './support.js';

export interface KnowledgeUiController {
  readonly screens: readonly ClientScreenSpec[];
  readonly kbList: KbListController;
  readonly dataSourceList: DataSourceListController;
  readonly documentList: DocumentListController;
  readonly docQuery: DocQueryController;
  readonly searchTest: SearchTestController;
  screenOf(screenId: string): ClientScreenSpec;
  invoke(
    screenId: string,
    actionId: string,
    form?: Readonly<Record<string, unknown>>,
  ): UiActionResult;
}

/** 五屏统一入口：Client 只依赖 contracts 网关契约，Host 实现由宿主注入（C-03 包独立性） */
export function createKnowledgeUiController(gateway: KnowledgeClientGateway): KnowledgeUiController {
  const kbList = createKbListController(gateway);
  const dataSourceList = createDataSourceListController(gateway);
  const documentList = createDocumentListController(gateway);
  const docQuery = createDocQueryController(gateway);
  const searchTest = createSearchTestController(gateway);
  const screens = [
    kbList.screen,
    dataSourceList.screen,
    documentList.screen,
    docQuery.screen,
    searchTest.screen,
  ];
  const byScreenId = new Map<
    string,
    { invoke: (actionId: string, form?: Readonly<Record<string, unknown>>) => UiActionResult }
  >([
    [kbList.screen.screenId, kbList],
    [dataSourceList.screen.screenId, dataSourceList],
    [documentList.screen.screenId, documentList],
    [docQuery.screen.screenId, docQuery],
    [searchTest.screen.screenId, searchTest],
  ]);

  return {
    screens,
    kbList,
    dataSourceList,
    documentList,
    docQuery,
    searchTest,
    screenOf(screenId: string): ClientScreenSpec {
      const screen = screens.find((item) => item.screenId === screenId);
      if (!screen) {
        throw new DomainError(ERROR_CODES.NOT_FOUND, '界面不存在于知识库域', { screenId });
      }
      return screen;
    },
    invoke(
      screenId: string,
      actionId: string,
      form: Readonly<Record<string, unknown>> = {},
    ): UiActionResult {
      const controller = byScreenId.get(screenId);
      if (!controller) {
        return failureOf(
          actionId,
          new DomainError(ERROR_CODES.NOT_FOUND, '界面不存在于知识库域', { screenId }),
        );
      }
      try {
        return controller.invoke(actionId, form);
      } catch (error) {
        return failureOf(actionId, error);
      }
    },
  };
}

export * from './support.js';
export * from './kb-list.js';
export * from './data-source-list.js';
export * from './document-list.js';
export * from './doc-query.js';
export * from './search-test.js';