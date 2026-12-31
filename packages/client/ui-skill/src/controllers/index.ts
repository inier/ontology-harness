import {
  DomainError,
  ERROR_CODES,
  type ClientScreenSpec,
  type SkillClientGateway,
} from '@ontology-harness/contracts';
import { createSkillListController, type SkillListController } from './skill-list.js';
import { createSkillQueryController, type SkillQueryController } from './skill-query.js';
import {
  createSkillSourceListController,
  type SkillSourceListController,
} from './skill-source-list.js';
import { failureOf, type UiActionResult } from './support.js';

export interface SkillUiController {
  readonly screens: readonly ClientScreenSpec[];
  readonly skillSourceList: SkillSourceListController;
  readonly skillList: SkillListController;
  readonly skillQuery: SkillQueryController;
  screenOf(screenId: string): ClientScreenSpec;
  invoke(
    screenId: string,
    actionId: string,
    form?: Readonly<Record<string, unknown>>,
  ): UiActionResult;
}

/** 三屏统一入口：Client 只依赖 contracts 网关契约，Host 实现由宿主注入（C-03 包独立性） */
export function createSkillUiController(gateway: SkillClientGateway): SkillUiController {
  const skillSourceList = createSkillSourceListController(gateway);
  const skillList = createSkillListController(gateway);
  const skillQuery = createSkillQueryController(gateway);
  const screens = [skillSourceList.screen, skillList.screen, skillQuery.screen];
  const byScreenId = new Map<
    string,
    { invoke: (actionId: string, form?: Readonly<Record<string, unknown>>) => UiActionResult }
  >([
    [skillSourceList.screen.screenId, skillSourceList],
    [skillList.screen.screenId, skillList],
    [skillQuery.screen.screenId, skillQuery],
  ]);

  return {
    screens,
    skillSourceList,
    skillList,
    skillQuery,
    screenOf(screenId: string): ClientScreenSpec {
      const screen = screens.find((item) => item.screenId === screenId);
      if (!screen) {
        throw new DomainError(ERROR_CODES.NOT_FOUND, '界面不存在于技能管理域', { screenId });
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
          new DomainError(ERROR_CODES.NOT_FOUND, '界面不存在于技能管理域', { screenId }),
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
export * from './skill-source-list.js';
export * from './skill-list.js';
export * from './skill-query.js';