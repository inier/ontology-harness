// smoke 入口：Node 的类型剥离无法把 .js 说明符改写为 .ts，故统一跑构建产物
import { runSmoke } from '../lib/types/smoke.js';

const report = runSmoke();
process.exitCode = report.exitCode;
