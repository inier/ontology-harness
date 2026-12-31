import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { runCli } from './lib/cli.mjs';
import {
  buildDshCommand,
  buildNpmInstallCommand,
  dumpConfigArgs,
  linkSpecs,
  pluginAddArgs,
  profileInitArgs,
  resolveNpmCli,
  runtimePackageJson,
} from './lib/dsh-command.mjs';
import { RUNTIME_VERSION, childEnv, resolvePlatformEnv } from './lib/env.mjs';
import { runCommand } from './lib/process.mjs';

/**
 * 安装平台运行时与项目 profile：
 * npm 模式在 platform/.runtime 隔离安装锁定版本；随后创建 profile 并以 link:<绝对路径>
 * 装入锁定清单（linkedPackages）里的组合包与依赖包，最后落盘生效组合树。
 */
export async function main({
  env = process.env,
  nodeVersion = process.version,
  log = console.log,
  run = runCommand,
  exists = existsSync,
  mkdir = mkdirSync,
  write = writeFileSync,
  npmCli,
} = {}) {
  const platformEnv = resolvePlatformEnv({ env, nodeVersion });
  const childEnvironment = childEnv(platformEnv, env);
  const failures = [];

  if (platformEnv.mode === 'npm') {
    mkdir(platformEnv.runtimeDir, { recursive: true });
    const manifest = path.join(platformEnv.runtimeDir, 'package.json');
    if (!exists(manifest)) {
      write(manifest, `${JSON.stringify(runtimePackageJson(), null, 2)}\n`, 'utf8');
    }
    const install = await run(
      buildNpmInstallCommand(platformEnv, { npmCli: npmCli ?? resolveNpmCli({ env }) }),
      { env: childEnvironment, timeoutMs: 900000 },
    );
    if (install.code !== 0) {
      log(`DSH 运行时安装失败（exit=${install.code}）：${install.stderr.trim()}`);
      return 1;
    }
    log(`DSH 运行时已安装：${RUNTIME_VERSION.dshPackage}@${RUNTIME_VERSION.dshVersion}`);
  } else {
    log(`DSH 模式=${platformEnv.mode}，跳过 npm 安装`);
  }

  const dsh = (args) => buildDshCommand(platformEnv, args, { exists });

  if (exists(platformEnv.profileDir)) {
    log(`profile 已存在，保留现有插件：${platformEnv.profileDir}`);
  } else {
    const created = await run(dsh(profileInitArgs(platformEnv.profileName, platformEnv.baseProfile)), {
      env: childEnvironment,
    });
    if (created.code !== 0) {
      log(`profile 创建失败（exit=${created.code}）：${created.stderr.trim()}`);
      return 1;
    }
    log(`profile 已创建：${platformEnv.profileName}（模板 ${platformEnv.baseProfile}）`);
  }

  const specs = [...linkSpecs(platformEnv.repoRoot), ...RUNTIME_VERSION.observabilityPackages];
  for (const spec of specs) {
    const added = await run(dsh(pluginAddArgs(platformEnv.profileName, spec)), { env: childEnvironment });
    if (added.code !== 0) {
      failures.push(spec);
      log(`插件安装失败：${spec}（exit=${added.code}）${added.stderr.trim()}`);
    } else {
      log(`插件已安装：${spec}`);
    }
  }

  mkdir(platformEnv.logsDir, { recursive: true });
  const dumped = await run(dsh(dumpConfigArgs(platformEnv.profileName, [platformEnv.observabilityPatch])), { env: childEnvironment });
  if (dumped.code !== 0) {
    log(`组合树导出失败（exit=${dumped.code}）：${dumped.stderr.trim()}`);
    return 1;
  }
  write(platformEnv.dumpConfigFile, dumped.stdout, 'utf8');
  log(`组合树已落盘：${platformEnv.dumpConfigFile}`);

  if (failures.length > 0) {
    log(`安装未全部成功，失败 ${failures.length} 项`);
    return 1;
  }
  log('平台安装完成，可执行 pnpm platform:start');
  return 0;
}

await runCli(import.meta.url, main);