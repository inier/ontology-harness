// 能力问题评测入口：Node 的类型剥离无法把 .js 说明符改写为 .ts，故统一执行构建产物 lib/types。
// 先执行 pnpm build，再运行 pnpm eval:capability 或 node packages/testing/evals/scripts/eval.mjs。
import { runEvalCli } from '../lib/types/cli.js';

try {
  const result = await runEvalCli(process.argv.slice(2));
  process.exitCode = result.exitCode;
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
