import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function isDirectInvocation(importMetaUrl, argv = process.argv) {
  return argv[1] !== undefined && path.resolve(argv[1]) === fileURLToPath(importMetaUrl);
}

/** 直接执行时跑 main 并设置退出码；被测试 import 时不产生副作用 */
export async function runCli(importMetaUrl, main) {
  if (!isDirectInvocation(importMetaUrl)) return;
  try {
    process.exitCode = (await main()) ?? 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}