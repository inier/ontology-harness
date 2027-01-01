import {
  DomainError,
  ERROR_CODES,
  findBehavior,
  isDomainError,
  type Awaitable,
  type ClientActionContribution,
  type KnowledgeClientGatewayPort,
} from '@ontology-harness/contracts';

/**
 * 界面行动点执行结果：成功给出中文提示与数据，失败给出错误码与提示。
 * 业务失败的 message 一律是 Host 抛出的 DomainError.message（yaml violationMessage 中文原文），
 * 界面不另造文案；仅界面自身的操作前置（未选行、未填必填项）由本层给出中文提示。
 */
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

export function optionalNumber(
  form: Readonly<Record<string, unknown>>,
  field: string,
): number | undefined {
  const value = form[field];
  if (value === undefined || value === null || value === '') return undefined;
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) {
    throw uiPrecondition(`「${field}」必须是数值`, { field });
  }
  return parsed;
}

/** 枚举条件：单值与多值都接受（REP-02 的 C03/C04、REP-06 的 C05/C08 是 IN 运算） */
export function enumArray<T extends string>(
  value: unknown,
  allowed: readonly T[],
  label: string,
): readonly T[] | undefined {
  if (value === undefined || value === null) return undefined;
  const list = Array.isArray(value) ? value : [value];
  if (list.length === 0) return undefined;
  for (const item of list) {
    if (typeof item !== 'string' || !allowed.includes(item as T)) {
      throw uiPrecondition(`${label}取值不在模型枚举范围内`, { value: item });
    }
  }
  return list as readonly T[];
}

export function enumValue<T extends string>(
  value: unknown,
  allowed: readonly T[],
  label: string,
): T | undefined {
  const list = enumArray(value, allowed, label);
  return list?.[0];
}

/** 必填枚举：空值与非法取值分别给出中文提示 */
export function requireEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  label: string,
): T {
  const parsed = enumValue(value === '' ? undefined : value, allowed, label);
  if (parsed === undefined) {
    throw uiPrecondition(`${label}不能为空`, { value });
  }
  return parsed;
}

/** 权限门禁：与 Host 守卫同文案（行为名逐字取自 yaml/m2 行为台账） */
export function assertActionPermission(
  gateway: KnowledgeClientGatewayPort,
  action: ClientActionContribution,
): void {
  const granted = new Set(gateway.actor.permissions);
  const missing = action.permissionRef.filter((permission) => !granted.has(permission));
  if (missing.length === 0) return;
  const behavior = findBehavior(action.behaviorRef);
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

/**
 * 行动点统一执行器：先定位操作点与权限门禁，再执行，失败转为可展示结果而不抛到界面外。
 * 网关端口放宽为 Awaitable（进程内同步 / 浏览器 Remote 异步都可），权限门禁与错误折叠顺序不变。
 */
export async function runAction(
  gateway: KnowledgeClientGatewayPort,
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
