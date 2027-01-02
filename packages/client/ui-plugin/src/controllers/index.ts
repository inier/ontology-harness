import {
  DomainError,
  ERROR_CODES,
  type ClientScreenSpec,
  type PluginClientGateway,
} from '@ontology-harness/contracts';
import { createPluginManagerController, type PluginManagerController } from './plugin-manager.js';
import { createPluginQueryController, type PluginQueryController } from './plugin-query.js';
import { failureOf, type UiActionResult } from './support.js';

export interface PluginUiController {
  readonly screens: readonly ClientScreenSpec[];
  readonly pluginManager: PluginManagerController;
  readonly pluginQuery: PluginQueryController;
  screenOf(screenId: string): ClientScreenSpec;
  invoke(
    screenId: string,
    actionId: string,
    form?: Readonly<Record<string, unknown>>,
  ): UiActionResult;
}

/** 两屏统一入口：Client 只依赖 contracts 网关契约，Host 实现由宿主注入（C-03 包独立性） */
export function createPluginUiController(gateway: PluginClientGateway): PluginUiController {
  const pluginManager = createPluginManagerController(gateway);
  const pluginQuery = createPluginQueryController(gateway);
  const screens = [pluginManager.screen, pluginQuery.screen];
  const byScreenId = new Map<
    string,
    { invoke: (actionId: string, form?: Readonly<Record<string, unknown>>) => UiActionResult }
  >([
    [pluginManager.screen.screenId, pluginManager],
    [pluginQuery.screen.screenId, pluginQuery],
  ]);

  return {
    screens,
    pluginManager,
    pluginQuery,
    screenOf(screenId: string): ClientScreenSpec {
      const screen = screens.find((item) => item.screenId === screenId);
      if (!screen) {
        throw new DomainError(ERROR_CODES.NOT_FOUND, '界面不存在于插件扩展域', { screenId });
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
          new DomainError(ERROR_CODES.NOT_FOUND, '界面不存在于插件扩展域', { screenId }),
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
export * from './plugin-manager.js';
export * from './plugin-query.js';
