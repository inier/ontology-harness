import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildDshCommand,
  buildNpmInstallCommand,
  dumpConfigArgs,
  linkSpec,
  linkSpecs,
  patchArgs,
  npmInstallArgs,
  pluginAddArgs,
  profileInitArgs,
  resolveNpmCli,
  runtimePackageJson,
  webStartArgs,
} from '../lib/dsh-command.mjs';
import { RUNTIME_VERSION } from '../lib/env.mjs';

const NODE = 'v24.22.3';
const platformEnv = {
  repoRoot: path.resolve('/repo'),
  runtimeDir: path.resolve('/repo/platform/.runtime'),
  profileName: 'ontology-harness',
  baseProfile: 'web',
  port: 3080,
  mode: 'npm',
  dshBin: undefined,
  dshSourceDir: undefined,
};

describe('link: 安装 spec', () => {
  it('生成绝对路径 spec（相对路径与 workspace:* 会被上游拒绝）', () => {
    const spec = linkSpec('/repo', 'packages/bundle/ontology-harness');
    expect(spec).toBe(`link:${path.resolve('/repo', 'packages/bundle/ontology-harness')}`);
    expect(spec.startsWith('link:')).toBe(true);
    expect(path.isAbsolute(spec.slice('link:'.length))).toBe(true);
  });

  it('含空格的路径原样保留，不做 shell 拼接', () => {
    const spec = linkSpec('/my repo', 'packages/shared/contracts');
    expect(spec).toContain('my repo');
  });

  it('十四个包按锁定清单生成（D1/共享五包 + D2 三包 + D3 三包 + 治理观测三包）', () => {
    const specs = linkSpecs('/repo');
    expect(specs).toHaveLength(RUNTIME_VERSION.linkedPackages.length);
    expect(specs[0]).toContain('ontology-harness');
    expect(specs.map((spec) => spec.slice(5))).toEqual(
      RUNTIME_VERSION.linkedPackages.map((dir) => path.resolve('/repo', dir)),
    );
  });
});

describe('dsh 参数组装', () => {
  it('profile 初始化基于 web 模板并顺带导出组合树', () => {
    expect(profileInitArgs('ontology-harness', 'web')).toEqual([
      '--profile',
      'ontology-harness',
      '--from-default-profile',
      'web',
      '--dump-config',
    ]);
  });

  it('plugin add 转发 spec；web 启动禁用自动开浏览器并指定端口', () => {
    expect(pluginAddArgs('ontology-harness', 'link:/repo/x')).toEqual([
      'plugin',
      '--profile',
      'ontology-harness',
      'add',
      'link:/repo/x',
    ]);
    expect(dumpConfigArgs('ontology-harness')).toEqual(['--profile', 'ontology-harness', '--dump-config']);
    expect(webStartArgs('ontology-harness', 8080)).toEqual([
      '--profile',
      'ontology-harness',
      '--no-open',
      '--port',
      '8080',
    ]);
  });

  it('--patch 可重复，且 web 启动时排在 app 参数之前', () => {
    expect(patchArgs()).toEqual([]);
    expect(patchArgs(['/a.yml', '/b.yml'])).toEqual(['--patch', '/a.yml', '--patch', '/b.yml']);
    expect(dumpConfigArgs('p', ['/a.yml'])).toEqual([
      '--profile',
      'p',
      '--dump-config',
      '--patch',
      '/a.yml',
    ]);
    const args = webStartArgs('p', 8080, ['/a.yml']);
    expect(args).toEqual(['--profile', 'p', '--patch', '/a.yml', '--no-open', '--port', '8080']);
    expect(args.indexOf('--patch')).toBeLessThan(args.indexOf('--no-open'));
  });
});

describe('npm 隔离安装', () => {
  it('隔离目录有自己的 package.json，避免污染仓库根', () => {
    const manifest = runtimePackageJson();
    expect(manifest.private).toBe(true);
    expect(manifest.name).not.toBe('ontology-harness');
  });

  it('安装参数锁定精确版本', () => {
    expect(npmInstallArgs()).toContain('--save-exact');
    expect(npmInstallArgs()).toContain('@deepseek-ai/dsh@0.4.0-rc.2');
  });

  it('用 node 执行 npm-cli.js，避开 Windows .cmd 的 shell 引号问题', () => {
    const cli = path.resolve('/node/lib/node_modules/npm/bin/npm-cli.js');
    const spec = buildNpmInstallCommand(platformEnv, { execPath: '/node/bin/node', npmCli: cli });
    expect(spec.command).toBe('/node/bin/node');
    expect(spec.args[0]).toBe(cli);
    expect(spec.cwd).toBe(platformEnv.runtimeDir);
  });

  it('npm-cli.js 按候选顺序探测，全部缺失时明确报错', () => {
    const execPath = '/node/bin/node';
    const sibling = path.resolve(
      path.join(path.dirname(execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    );
    const prefixed = path.resolve(
      path.join(path.dirname(execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    );
    expect(resolveNpmCli({ env: {}, execPath, exists: (p) => p === sibling })).toBe(sibling);
    expect(resolveNpmCli({ env: {}, execPath, exists: (p) => p === prefixed })).toBe(prefixed);
    expect(resolveNpmCli({ env: {}, execPath, exists: () => true })).toBe(sibling);
    expect(
      resolveNpmCli({ env: { NPM_CLI_JS: '/custom/npm-cli.js' }, execPath, exists: () => true }),
    ).toBe(path.resolve('/custom/npm-cli.js'));
    expect(() => resolveNpmCli({ env: {}, execPath, exists: () => false })).toThrowError(
      /NPM_CLI_JS/,
    );
  });
});

describe('dsh 调用模式', () => {
  it('npm 模式执行隔离目录内的 bin', () => {
    const spec = buildDshCommand(platformEnv, ['--help'], { execPath: '/node/bin/node', exists: () => true });
    expect(spec.command).toBe('/node/bin/node');
    expect(spec.args[0]).toBe(
      path.join(platformEnv.runtimeDir, 'node_modules', '@deepseek-ai/dsh', 'lib/bin.js'),
    );
    expect(spec.args.slice(1)).toEqual(['--help']);
    expect(spec.cwd).toBe(platformEnv.repoRoot);
  });

  it('npm 模式未安装时提示先 install', () => {
    expect(() => buildDshCommand(platformEnv, [], { exists: () => false })).toThrowError(/platform:install/);
  });

  it('源码模式用 tsx 执行上游 CLI，cwd 落在只读源码目录', () => {
    const source = { ...platformEnv, mode: 'source', dshSourceDir: path.resolve('/src/dsh') };
    const spec = buildDshCommand(source, ['web'], { execPath: '/node/bin/node', exists: () => true });
    expect(spec.args.slice(0, 3)).toEqual([
      '--import',
      'tsx/esm',
      path.join(source.dshSourceDir, 'apps', 'cli', 'src', 'bin.ts'),
    ]);
    expect(spec.cwd).toBe(source.dshSourceDir);
  });

  it('源码模式缺 CLI 入口时明确报错', () => {
    const source = { ...platformEnv, mode: 'source', dshSourceDir: '/src/dsh' };
    expect(() => buildDshCommand(source, [], { exists: () => false })).toThrowError(/apps\/cli\/src\/bin\.ts/);
  });

  it('bin 模式直接调用指定可执行文件', () => {
    const bin = { ...platformEnv, mode: 'bin', dshBin: '/opt/dsh' };
    const spec = buildDshCommand(bin, ['--version'], { exists: () => false });
    expect(spec.command).toBe('/opt/dsh');
    expect(spec.args).toEqual(['--version']);
  });
});

describe('运行环境常量', () => {
  it('版本锁定文件与脚本断言一致', () => {
    expect(RUNTIME_VERSION.dshVersion).toBe('0.4.0-rc.2');
    expect(RUNTIME_VERSION.upstreamTag).toBe('dsh-v0.4.0-rc.2');
    expect(RUNTIME_VERSION.upstreamCommit).toBe('29eacede0b60be1d4943f53ab40854d55a207ffd');
    expect(RUNTIME_VERSION.nodeRange).toBe('^24.22.3 || >=26.13.1');
    expect(RUNTIME_VERSION.expectedTools).toHaveLength(43);
    expect(RUNTIME_VERSION.expectedSkillProviders).toEqual(['ontology-harness-skills']);
    expect(RUNTIME_VERSION.linkedPackages).toHaveLength(14);
    expect(RUNTIME_VERSION.linkedPackages).toContain('packages/governance/observability');
    expect(RUNTIME_VERSION.linkedPackages).toContain('packages/client/ui-governance');
    expect(RUNTIME_VERSION.linkedPackages).toContain('packages/bundle/governance-observability');
    expect(RUNTIME_VERSION.linkedPackages).toContain('packages/client/client-kit');
    expect(RUNTIME_VERSION.observabilityPackages).toEqual([
      '@deepseek-ai/cordis-plugin-logger-console@1.3.0',
    ]);
    expect(NODE).toMatch(/^v24/);
  });
});