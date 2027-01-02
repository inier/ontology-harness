import {
  DomainError,
  ERROR_CODES,
  type ClientScreenSpec,
  type GovernanceClientGatewayPort,
} from '@ontology-harness/contracts';
import { createCorrectionMemoryController, type CorrectionMemoryController } from './correction-memory.js';
import { createGovernanceDashboardController, type GovernanceDashboardController } from './dashboard.js';
import { createKnowledgeFreshnessController, type KnowledgeFreshnessController } from './freshness.js';
import { failureOf, type UiActionResult } from './support.js';

export interface GovernanceUiController {
  readonly screens: readonly ClientScreenSpec[];
  readonly dashboard: GovernanceDashboardController;
  readonly freshness: KnowledgeFreshnessController;
  readonly correctionMemory: CorrectionMemoryController;
  screenOf(screenId: string): ClientScreenSpec;
  invoke(
    screenId: string,
    actionId: string,
    form?: Readonly<Record<string, unknown>>,
  ): Promise<UiActionResult>;
}

export async function createGovernanceUiController(
  gateway: GovernanceClientGatewayPort,
): Promise<GovernanceUiController> {
  const dashboard = await createGovernanceDashboardController(gateway);
  const freshness = await createKnowledgeFreshnessController(gateway);
  const correctionMemory = await createCorrectionMemoryController(gateway);
  const screens = [dashboard.screen, freshness.screen, correctionMemory.screen];
  const byScreenId = new Map<
    string,
    { invoke: (actionId: string, form?: Readonly<Record<string, unknown>>) => Promise<UiActionResult> }
  >([
    [dashboard.screen.screenId, dashboard],
    [freshness.screen.screenId, freshness],
    [correctionMemory.screen.screenId, correctionMemory],
  ]);

  return {
    screens,
    dashboard,
    freshness,
    correctionMemory,
    screenOf(screenId: string): ClientScreenSpec {
      const screen = screens.find((item) => item.screenId === screenId);
      if (!screen) {
        throw new DomainError(ERROR_CODES.NOT_FOUND, '界面不存在于治理观测域', { screenId });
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
          new DomainError(ERROR_CODES.NOT_FOUND, '界面不存在于治理观测域', { screenId }),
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
export * from './dashboard.js';
export * from './freshness.js';
export * from './correction-memory.js';
