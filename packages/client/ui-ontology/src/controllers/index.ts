import {
  DomainError,
  ERROR_CODES,
  type ClientScreenSpec,
  type OntologyClientGatewayPort,
} from '@ontology-harness/contracts';
import { createElementEditController, type ElementEditController } from './element-edit.js';
import { createModelListController, type ModelListController } from './model-list.js';
import { createQueryController, type QueryController } from './query.js';
import { createReleaseListController, type ReleaseListController } from './release-list.js';
import { failureOf, type UiActionResult } from './support.js';

export interface OntologyUiController {
  readonly screens: readonly ClientScreenSpec[];
  readonly modelList: ModelListController;
  readonly elementEdit: ElementEditController;
  readonly releaseList: ReleaseListController;
  readonly query: QueryController;
  screenOf(screenId: string): ClientScreenSpec;
  invoke(
    screenId: string,
    actionId: string,
    form?: Readonly<Record<string, unknown>>,
  ): Promise<UiActionResult>;
}

/**
 * 四屏统一入口：Client 只依赖 contracts 网关契约，Host 实现由宿主注入。
 * 端口异步化后工厂返回 Promise；screenOf 与本地状态操作保持同步。
 */
export async function createOntologyUiController(
  gateway: OntologyClientGatewayPort,
): Promise<OntologyUiController> {
  const modelList = await createModelListController(gateway);
  const elementEdit = await createElementEditController(gateway);
  const releaseList = await createReleaseListController(gateway);
  const query = await createQueryController(gateway);
  const screens = [modelList.screen, elementEdit.screen, releaseList.screen, query.screen];
  const byScreenId = new Map<string, { invoke: (actionId: string, form?: Readonly<Record<string, unknown>>) => Promise<UiActionResult> }>([
    [modelList.screen.screenId, modelList],
    [elementEdit.screen.screenId, elementEdit],
    [releaseList.screen.screenId, releaseList],
    [query.screen.screenId, query],
  ]);

  return {
    screens,
    modelList,
    elementEdit,
    releaseList,
    query,
    screenOf(screenId: string): ClientScreenSpec {
      const screen = screens.find((item) => item.screenId === screenId);
      if (!screen) {
        throw new DomainError(ERROR_CODES.NOT_FOUND, '界面不存在于本体建模域', { screenId });
      }
      return screen;
    },
    async invoke(
      screenId: string,
      actionId: string,
      form: Readonly<Record<string, unknown>> = {},
    ): Promise<UiActionResult> {
      const controller = byScreenId.get(screenId);
      if (!controller) {
        return failureOf(
          actionId,
          new DomainError(ERROR_CODES.NOT_FOUND, '界面不存在于本体建模域', { screenId }),
        );
      }
      try {
        return await controller.invoke(actionId, form);
      } catch (error) {
        return failureOf(actionId, error);
      }
    },
  };
}

export * from './support.js';
export * from './model-list.js';
export * from './element-edit.js';
export * from './release-list.js';
export * from './query.js';
export * from './evolution.js';