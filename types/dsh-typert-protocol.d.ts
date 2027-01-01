/**
 * 仅用于官方 Typert 生成器分析阶段的协议声明形状。
 *
 * 生成器通过 `ts.Program` 识别 `@Remote` / `TypertRemoteService` 时必须把协议符号
 * 归入 `@deepseek-ai/dsh-typert-protocol` 模块；运行时与 tsc 编译仍使用 npm 包本身。
 */
declare module '@deepseek-ai/dsh-typert-protocol' {
  export interface RemoteErrorDetailsMap {}
  export class RemoteError extends Error {
    constructor(code: string, message: string, details?: Readonly<Record<string, unknown>>);
  }
  export function Remote(nameOrOptions?: string | Readonly<Record<string, unknown>>): any;
  export function RemoteScope(key: string, nameOrOptions?: string | Readonly<Record<string, unknown>>): any;
  export abstract class TypertRemoteService<T = never> {
    protected constructor(ctx: unknown, serviceKey: string, options?: { namespace?: string });
    readonly typertRemote: unknown;
  }
  export function bindTypertRemote(service: object, serviceKey: string, options?: { namespace?: string }): unknown;
  export function principalOf(invocation: unknown): { readonly kind: string } | undefined;
  export interface RemoteResult<T> {
    readonly ok: boolean;
    readonly value?: T;
    readonly error?: unknown;
  }
  export type RemoteDecoded<T> = T;
  export interface TypertRemoteInfo {
    readonly package: string;
    readonly descriptors: readonly unknown[];
  }
  export interface TypertRemoteMethod<A = unknown, B = unknown> {
    readonly input: (...args: any[]) => any;
    readonly invoke: (...args: any[]) => any;
  }
}
