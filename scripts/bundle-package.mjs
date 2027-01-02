import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function ensureTypertArtifacts() {
  const required = [
    'packages/ontology/modeling/lib/typert.remote-client.js',
    'packages/knowledge/knowledge-base/lib/typert.remote-client.js',
    'packages/governance/observability/lib/typert.remote-client.js',
  ];
  if (required.some((file) => !existsSync(path.join(root, file)))) {
    execFileSync(process.execPath, [path.join(root, 'scripts/generate-typert.mjs')], {
      cwd: root,
      stdio: 'inherit',
    });
  }
}

async function bundleHost(packageDir, manifest) {
  if (manifest.main !== './lib/index.js') return;
  await build({
    absWorkingDir: packageDir,
    entryPoints: [path.join(packageDir, 'src/index.ts')],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    outfile: path.join(packageDir, 'lib/index.js'),
    packages: 'external',
    sourcemap: true,
    logLevel: 'silent',
  });
}

export async function bundlePackage(packageDir) {
  const manifest = JSON.parse(readFileSync(path.join(packageDir, 'package.json'), 'utf8'));
  if (manifest.exports?.['./client'] !== undefined || manifest.exports?.['./typert'] !== undefined) {
    ensureTypertArtifacts();
  }
  mkdirSync(path.join(packageDir, 'lib'), { recursive: true });
  await bundleHost(packageDir, manifest);
  if (manifest.exports?.['./client'] !== undefined) {
    const clientScript = path.join(packageDir, 'scripts/build-client.mjs');
    if (!existsSync(clientScript)) throw new Error(`缺少客户端构建脚本：${clientScript}`);
    execFileSync(process.execPath, [clientScript], { cwd: packageDir, stdio: 'inherit' });
  }
}

function packageDirs(dir = path.join(root, 'packages')) {
  const result = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const child = path.join(dir, entry.name);
    for (const inner of readdirSync(child, { withFileTypes: true })) {
      if (!inner.isDirectory()) continue;
      const dirPath = path.join(child, inner.name);
      if (existsSync(path.join(dirPath, 'package.json'))) result.push(dirPath);
    }
  }
  return result;
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  if (process.argv[2] === '--all') {
    for (const dir of packageDirs()) await bundlePackage(dir);
  } else {
    await bundlePackage(process.argv[2] ? path.resolve(process.argv[2]) : process.cwd());
  }
}
