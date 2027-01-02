import {
  DomainError,
  ERROR_CODES,
  REP_SUPP_S9_EXPORT_FORMATS,
  findAnyBehavior,
  isDomainError,
  type Awaitable,
  type ClientActionContribution,
  type GovernanceClientGatewayPort,
  type GovernanceExportFormat,
} from '@ontology-harness/contracts';

export interface UiActionResult<T = unknown> {
  readonly actionId: string;
  readonly ok: boolean;
  readonly message: string;
  readonly code?: string;
  readonly data?: T;
}

export function uiPrecondition(message: string, details: Record<string, unknown> = {}): DomainError {
  return new DomainError(ERROR_CODES.REQUIRED_FIELD_MISSING, message, details);
}

export function requireSelection(value: string | undefined, message: string): string {
  if (value === undefined || value.trim().length === 0) {
    throw uiPrecondition(message);
  }
  return value;
}

export function requireText(
  form: Readonly<Record<string, unknown>>,
  field: string,
  message: string,
): string {
  const value = form[field];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw uiPrecondition(message, { field });
  }
  return value;
}

export function optionalText(
  form: Readonly<Record<string, unknown>>,
  field: string,
): string | undefined {
  const value = form[field];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') {
    throw uiPrecondition(`「${field}」必须是文本`, { field });
  }
  return value.trim().length === 0 ? undefined : value;
}

export function enumValue<T extends string>(
  value: unknown,
  allowed: readonly T[],
  label: string,
): T | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const list = Array.isArray(value) ? value : [value];
  if (list.length === 0) return undefined;
  const item = list[0];
  if (typeof item !== 'string' || !allowed.includes(item as T)) {
    throw uiPrecondition(`${label}取值不在模型枚举范围内`, { value: item });
  }
  return item as T;
}

export function requireEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  label: string,
): T {
  const parsed = enumValue(value, allowed, label);
  if (parsed === undefined) {
    throw uiPrecondition(`${label}不能为空`, { value });
  }
  return parsed;
}

const EXPORT_FORMATS: readonly GovernanceExportFormat[] = REP_SUPP_S9_EXPORT_FORMATS.map(
  (item) => item.format,
);

export function assertGovernanceExportFormat(value: string): GovernanceExportFormat {
  if (!EXPORT_FORMATS.includes(value as GovernanceExportFormat)) {
    throw uiPrecondition('导出格式仅支持 XLSX 与 CSV', { format: value });
  }
  return value as GovernanceExportFormat;
}

export function assertActionPermission(
  gateway: GovernanceClientGatewayPort,
  action: ClientActionContribution,
): void {
  const granted = new Set(gateway.actor.permissions);
  const missing = action.permissionRef.filter((permission) => !granted.has(permission));
  if (missing.length === 0) return;
  const behavior = findAnyBehavior(action.behaviorRef);
  throw new DomainError(
    ERROR_CODES.PERMISSION_DENIED,
    `缺少执行「${behavior?.name ?? action.behaviorRef}」所需的权限`,
    {
      behaviorRef: action.behaviorRef,
      actionId: action.actionId,
      missingPermissions: missing,
    },
  );
}

export function failureOf(actionId: string, error: unknown): UiActionResult {
  if (isDomainError(error)) {
    return { actionId, ok: false, code: error.code, message: error.message };
  }
  return {
    actionId,
    ok: false,
    code: ERROR_CODES.PRECONDITION_FAILED,
    message: error instanceof Error ? error.message : String(error),
  };
}

function actionOf(
  actions: readonly ClientActionContribution[],
  actionId: string,
): ClientActionContribution {
  const found = actions.find((action) => action.actionId === actionId);
  if (!found) {
    throw new DomainError(ERROR_CODES.NOT_FOUND, '操作点不存在于当前界面', { actionId });
  }
  return found;
}

export async function runAction(
  gateway: GovernanceClientGatewayPort,
  actions: readonly ClientActionContribution[],
  actionId: string,
  work: () => Awaitable<{ message: string; data?: unknown }>,
): Promise<UiActionResult> {
  try {
    const action = actionOf(actions, actionId);
    assertActionPermission(gateway, action);
    const { message, data } = await work();
    return { actionId, ok: true, message, data };
  } catch (error) {
    return failureOf(actionId, error);
  }
}
