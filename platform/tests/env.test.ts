import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  RUNTIME_VERSION,
  assertSupportedNode,
  childEnv,
  isSupportedNode,
  parsePort,
  resolvePlatformEnv,
} from '../lib/env.mjs';

const NODE = 'v24.22.3';

describe('Node 版本门禁', () => {
  it('按 0.4.0-rc.2 engines 接受 24.22.3+ 与 26.13.1+，拒绝 22/23/25 与低于下限的 24.x/26.x', () => {
    expect(isSupportedNode('v24.22.3')).toBe(true);
    expect(isSupportedNode('v24.22.4')).toBe(true);
    expect(isSupportedNode('v24.23.0')).toBe(true);
    expect(isSupportedNode('v26.13.1')).toBe(true);
    expect(isSupportedNode('v26.14.0')).toBe(true);
    expect(isSupportedNode('v27.0.0')).toBe(true);
    expect(isSupportedNode('24.22.3')).toBe(true);
    expect(isSupportedNode('v24.22.2')).toBe(false);
    expect(isSupportedNode('v24.20.0')).toBe(false);
    expect(isSupportedNode('v24.0.0')).toBe(false);
    expect(isSupportedNode('v26.13.0')).toBe(false);
    expect(isSupportedNode('v26.0.0')).toBe(false);
    expect(isSupportedNode('v22.23.5')).toBe(false);
    expect(isSupportedNode('v23.11.0')).toBe(false);
    expect(isSupportedNode('v25.1.0')).toBe(false);
    expect(isSupportedNode('v20.10.0')).toBe(false);
    expect(isSupportedNode('not-a-version')).toBe(false);
  });

  it('不支持时抛出带上游范围的错误', () => {
    expect(() => assertSupportedNode('v24.20.0')).toThrowError(/\^24\.22\.3 \|\| >=26\.13\.1/);
    expect(() => assertSupportedNode('v24.20.0')).toThrowError(/0\.4\.0-rc\.2/);
    expect(assertSupportedNode(NODE)).toBe(NODE);
  });
});

describe('端口解析', () => {
  it('缺省沿用上游 3080', () => {
    expect(parsePort(undefined)).toBe(RUNTIME_VERSION.defaultPort);
    expect(parsePort('')).toBe(3080);
    expect(parsePort('  ')).toBe(3080);
  });

  it('接受合法端口并拒绝越界与非数字', () => {
    expect(parsePort('8080')).toBe(8080);
    expect(parsePort('1')).toBe(1);
    expect(parsePort('65535')).toBe(65535);
    expect(() => parsePort('0')).toThrowError(/1~65535/);
    expect(() => parsePort('65536')).toThrowError(/1~65535/);
    expect(() => parsePort('abc')).toThrowError(/1~65535/);
    expect(() => parsePort('80.5')).toThrowError(/1~65535/);
  });
});

describe('平台环境解析', () => {
  it('缺省 DSH_HOME 落在仓库内，路径全部绝对', () => {
    const env = resolvePlatformEnv({ env: {}, repoRoot: '/repo', nodeVersion: NODE });
    expect(env.dshHome).toBe(path.resolve('/repo', '.dsh-home'));
    expect(env.profileDir).toBe(path.join(env.dshHome, 'profiles', 'ontology-harness'));
    expect(env.profileName).toBe('ontology-harness');
    expect(env.baseProfile).toBe('web');
    expect(env.port).toBe(3080);
    expect(env.mode).toBe('npm');
    expect(path.isAbsolute(env.runtimeDir)).toBe(true);
    expect(env.stdoutLog.endsWith('web-stdout.log')).toBe(true);
    expect(env.stderrLog.endsWith('web-stderr.log')).toBe(true);
    expect(env.dumpConfigFile.endsWith('dump-config.yml')).toBe(true);
  });

  it('DSH_HOME 与 DSH_PORT 覆盖生效', () => {
    const env = resolvePlatformEnv({
      env: { DSH_HOME: '/tmp/custom-home', DSH_PORT: '9099' },
      repoRoot: '/repo',
      nodeVersion: NODE,
    });
    expect(env.dshHome).toBe(path.resolve('/tmp/custom-home'));
    expect(env.port).toBe(9099);
  });

  it('DSH_BIN 优先于 DSH_SOURCE_DIR', () => {
    const both = resolvePlatformEnv({
      env: { DSH_BIN: '/opt/dsh', DSH_SOURCE_DIR: '/src/dsh' },
      repoRoot: '/repo',
      nodeVersion: NODE,
    });
    expect(both.mode).toBe('bin');
    expect(both.dshBin).toBe(path.resolve('/opt/dsh'));
    const source = resolvePlatformEnv({
      env: { DSH_SOURCE_DIR: '/src/dsh' },
      repoRoot: '/repo',
      nodeVersion: NODE,
    });
    expect(source.mode).toBe('source');
    expect(source.dshSourceDir).toBe(path.resolve('/src/dsh'));
  });

  it('不支持的 Node 直接拒绝解析', () => {
    expect(() => resolvePlatformEnv({ env: {}, repoRoot: '/repo', nodeVersion: 'v24.20.0' })).toThrowError(
      /不受支持/,
    );
  });

  it('子进程环境只覆盖 DSH_HOME，不注入凭据', () => {
    const env = resolvePlatformEnv({ env: {}, repoRoot: '/repo', nodeVersion: NODE });
    const child = childEnv(env, { PATH: '/bin', DSH_HOME: '/old' });
    expect(child).toEqual({ PATH: '/bin', DSH_HOME: env.dshHome });
  });
});