/**
 * 评测断言收集器：每条断言都留「期望 / 实测」两侧原文，报告不做主观归纳。
 * 断言失败不抛异常，交由运行器判定状态，保证一次运行能看全所有缺口。
 */

import { isDomainError, type DomainErrorDetails } from '@ontology-harness/contracts';

export interface EvalAssertion {
  readonly name: string;
  readonly passed: boolean;
  readonly expected: string;
  readonly actual: string;
}

/** 实测值原文：字符串直出，其余走 JSON，undefined 显式成文，避免报告出现空白 */
export function show(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (typeof value === 'string') return value;
  if (value instanceof Uint8Array) return `<bytes:${value.length}>`;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

export interface EvalDeniedExpectation {
  readonly code: string;
  readonly message?: string;
  readonly detail?: { readonly key: string; readonly value: unknown };
}

export class EvalProbe {
  private readonly items: EvalAssertion[] = [];
  private readonly noteItems: string[] = [];

  get assertions(): readonly EvalAssertion[] {
    return this.items;
  }

  get notes(): readonly string[] {
    return this.noteItems;
  }

  /** 口径说明与已验证边界：不参与判定，但必须进报告，避免把进程内结论冒充真机结论 */
  note(text: string): void {
    this.noteItems.push(text);
  }

  eq(name: string, actual: unknown, expected: unknown): void {
    this.items.push({
      name,
      passed: show(actual) === show(expected),
      expected: show(expected),
      actual: show(actual),
    });
  }

  ok(name: string, condition: boolean, actual: unknown, expected: string): void {
    this.items.push({ name, passed: condition, expected, actual: show(actual) });
  }

  /** 期望正常返回：抛异常即记失败并留异常原文，不吞错 */
  succeeds(name: string, action: () => unknown): void {
    try {
      const value = action();
      this.items.push({ name, passed: true, expected: '正常返回', actual: show(value) });
    } catch (error) {
      this.items.push({
        name,
        passed: false,
        expected: '正常返回',
        actual: `抛出 ${show(error instanceof Error ? error.message : error)}`,
      });
    }
  }

  has(name: string, list: readonly string[], item: string): void {
    this.items.push({
      name,
      passed: list.includes(item),
      expected: `包含 ${item}`,
      actual: show(list),
    });
  }

  /**
   * 期望被拒绝：捕获领域异常并核对码/中文原因/明细字段。
   * 未抛异常同样记一条失败断言（实测为「未拒绝」），不静默放过。
   */
  async denied(
    name: string,
    action: () => Promise<unknown>,
    expectation: EvalDeniedExpectation,
  ): Promise<DomainErrorDetails | undefined> {
    let caught: unknown;
    let returned: unknown;
    try {
      returned = await action();
    } catch (error) {
      caught = error;
    }
    if (caught === undefined) {
      this.items.push({
        name,
        passed: false,
        expected: `${expectation.code}：${expectation.message ?? '中文拒绝原因'}`,
        actual: `未拒绝，返回 ${show(returned)}`,
      });
      return undefined;
    }
    if (!isDomainError(caught)) {
      this.items.push({
        name,
        passed: false,
        expected: expectation.code,
        actual: `非领域异常：${show(caught instanceof Error ? caught.message : caught)}`,
      });
      return undefined;
    }
    const parts = [caught.code === expectation.code];
    if (expectation.message !== undefined) parts.push(caught.message === expectation.message);
    if (expectation.detail !== undefined) {
      parts.push(show(caught.details[expectation.detail.key]) === show(expectation.detail.value));
    }
    this.items.push({
      name,
      passed: parts.every(Boolean),
      expected: `${expectation.code}：${expectation.message ?? caught.message}${
        expectation.detail === undefined
          ? ''
          : `；${expectation.detail.key}=${show(expectation.detail.value)}`
      }`,
      actual: `${caught.code}：${caught.message}；details=${show(caught.details)}`,
    });
    return caught.details;
  }
}
