import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PluginManagerMockSeed } from '@ontology-harness/plugin-extension';

/**
 * D5 功能块组合包装配核对：
 * - 三个已存在功能块（本体建模 / 知识库 / 技能管理）：只核对既有声明，不改动其实现与测试；
 * - D4「Agent 应用」功能块在本仓库任何分支都不存在（无 agent 包与组合包），登记 D5-OPEN-05，
 *   本模块不虚构 Agent 包名，也不把不存在的包写入装配清单；
 * - 插件扩展域（D5）自身作为第四个组合包纳入统一 profile 装配台账。
 *
 * 核对对象为磁盘上的 package.json、cordis.patch.yml 与 platform/runtime-version.json，
 * 输出只读报告；`createFunctionalBlockSeed` 生成的契约桩种子仅用于验证「独立启用/停用/卸载」
 * 组合包契约，不代表真实 DSH 已安装这些包（真实运行时装载未验证）。
 */

export interface FunctionalBlockSpec {
  readonly blockId: string;
  readonly name: string;
  readonly bundleDir: string;
  readonly bundlePackage: string;
  readonly bundleId: string;
  readonly hostDir: string;
  readonly hostPackage: string;
  readonly clientDir: string;
  readonly clientPackage: string;
  readonly hostRowId: string;
  readonly clientRowId: string;
  readonly clientMenuId: string;
  readonly dataFile: string;
  readonly toolPrefix: string;
  readonly expectedToolCount: number;
}

export interface CordisPatchRow {
  readonly id: string;
  readonly name: string;
  readonly config?: { readonly dataFile?: string };
}

export interface FunctionalBlockDeclarationAudit extends FunctionalBlockSpec {
  readonly bundleVersion: string;
  readonly hostVersion: string;
  readonly clientVersion: string;
  readonly hostTools: readonly string[];
  readonly hostProvides: readonly string[];
  readonly clientScreens: readonly string[];
  readonly clientMenus: readonly string[];
  readonly passed: boolean;
  readonly issues: readonly string[];
}

export interface AbsentFunctionalBlock {
  readonly blockId: string;
  readonly name: string;
  readonly openItem: string;
  readonly note: string;
}

export interface ProfileAssemblyAudit {
  readonly bundlePackagesIncluded: boolean;
  readonly clientPackagesIncluded: boolean;
  readonly hostRowIdsIncluded: boolean;
  readonly clientRowIdsIncluded: boolean;
  readonly linkedPackagesIncluded: boolean;
  readonly expectedToolsIncluded: boolean;
  readonly hostToolsCount: number;
  readonly issues: readonly string[];
}

export interface FunctionalBlockAuditReport {
  readonly repoRoot: string;
  /** 三个既有功能块声明核对结果 */
  readonly blocks: readonly FunctionalBlockDeclarationAudit[];
  /** 插件扩展域（D5）组合包声明核对结果 */
  readonly pluginExtension: FunctionalBlockDeclarationAudit;
  /** 缺失功能块登记（当前仅 D4 Agent 应用，D5-OPEN-05） */
  readonly absentBlocks: readonly AbsentFunctionalBlock[];
  /** platform/runtime-version.json 统一 profile 装配台账核对 */
  readonly profile: ProfileAssemblyAudit;
  readonly issues: readonly string[];
  readonly passed: boolean;
}

interface PackageManifestJson {
  readonly name?: string;
  readonly version?: string;
  readonly files?: readonly string[];
  readonly exports?: Readonly<Record<string, unknown>>;
  readonly dsh?: {
    readonly bundle?: { readonly patch?: string | readonly string[] };
    readonly client?: { readonly platform?: string };
  };
  readonly ontologyHarness?: {
    readonly bundle?: {
      readonly id?: string;
      readonly plugins?: readonly { readonly package?: string; readonly runtime?: string; readonly version?: string }[];
    };
    readonly plugin?: {
      readonly id?: string;
      readonly runtime?: string;
      readonly entry?: string;
      readonly provides?: readonly string[];
      readonly tools?: readonly string[];
    };
    readonly client?: {
      readonly id?: string;
      readonly runtime?: string;
      readonly entry?: string;
      readonly menus?: readonly string[];
      readonly screens?: readonly string[];
    };
  };
}

interface RuntimeVersionJson {
  readonly bundlePackages?: readonly string[];
  readonly clientPackages?: readonly string[];
  readonly hostRowIds?: readonly string[];
  readonly clientRowIds?: readonly string[];
  readonly linkedPackages?: readonly string[];
  readonly expectedTools?: readonly string[];
}

export const EXISTING_FUNCTIONAL_BLOCK_SPECS: readonly FunctionalBlockSpec[] = [
  {
    blockId: 'ontology-modeling',
    name: '本体建模',
    bundleDir: 'packages/bundle/ontology-harness',
    bundlePackage: '@ontology-harness/ontology-harness-bundle',
    bundleId: 'ontology-harness',
    hostDir: 'packages/ontology/modeling',
    hostPackage: '@ontology-harness/ontology-modeling',
    clientDir: 'packages/client/ui-ontology',
    clientPackage: '@ontology-harness/ui-ontology',
    hostRowId: 'ontology-modeling',
    clientRowId: 'ui-ontology',
    clientMenuId: 'menu-ontology',
    dataFile: 'data/ontology-harness.json',
    toolPrefix: 'ontology_',
    expectedToolCount: 7,
  },
  {
    blockId: 'knowledge-base',
    name: '知识库',
    bundleDir: 'packages/bundle/knowledge-base',
    bundlePackage: '@ontology-harness/knowledge-base-bundle',
    bundleId: 'knowledge-base',
    hostDir: 'packages/knowledge/knowledge-base',
    hostPackage: '@ontology-harness/knowledge-base',
    clientDir: 'packages/client/ui-knowledge',
    clientPackage: '@ontology-harness/ui-knowledge',
    hostRowId: 'knowledge-base',
    clientRowId: 'ui-knowledge',
    clientMenuId: 'menu-kb',
    dataFile: 'data/knowledge-base.json',
    toolPrefix: 'kb_',
    expectedToolCount: 16,
  },
  {
    blockId: 'skill-management',
    name: '技能管理',
    bundleDir: 'packages/bundle/skill-management',
    bundlePackage: '@ontology-harness/skill-management-bundle',
    bundleId: 'skill-management',
    hostDir: 'packages/skill/management',
    hostPackage: '@ontology-harness/skill-management',
    clientDir: 'packages/client/ui-skill',
    clientPackage: '@ontology-harness/ui-skill',
    hostRowId: 'skill-management',
    clientRowId: 'ui-skill',
    clientMenuId: 'menu-skill',
    dataFile: 'data/skill-management.json',
    toolPrefix: 'skill_',
    expectedToolCount: 9,
  },
];

export const PLUGIN_EXTENSION_FUNCTIONAL_BLOCK_SPEC: FunctionalBlockSpec = {
  blockId: 'plugin-extension',
  name: '插件扩展',
  bundleDir: 'packages/bundle/plugin-extension',
  bundlePackage: '@ontology-harness/plugin-extension-bundle',
  bundleId: 'plugin-extension',
  hostDir: 'packages/plugin/extension',
  hostPackage: '@ontology-harness/plugin-extension',
  clientDir: 'packages/client/ui-plugin',
  clientPackage: '@ontology-harness/ui-plugin',
  hostRowId: 'plugin-extension',
  clientRowId: 'ui-plugin',
  clientMenuId: 'menu-plugin',
  dataFile: 'data/plugin-extension.json',
  toolPrefix: 'plugin_',
  expectedToolCount: 8,
};

/**
 * 缺失功能块登记：D4「Agent 应用」在仓库所有分支均无对应包/组合包，
 * 按工单不虚构 Agent 包名，只登记缺口（D5-OPEN-05）。
 */
export const ABSENT_FUNCTIONAL_BLOCKS: readonly AbsentFunctionalBlock[] = [
  {
    blockId: 'agent',
    name: 'Agent 应用',
    openItem: 'D5-OPEN-05',
    note: 'D4 Agent 应用功能块在仓库当前所有分支均无 Host/Client/组合包，本切片不虚构包名、不写入装配清单，待 D4 交付后补挂',
  },
];

function readJsonFile<T>(repoRoot: string, relativePath: string): T {
  return JSON.parse(readFileSync(path.join(repoRoot, relativePath), 'utf8')) as T;
}

/** 只解析组合包补丁用到的 `- insert:` 子集（行 id/name/config.dataFile），不复用其他域解析器（C-03） */
export function parseCordisPatchRows(text: string): CordisPatchRow[] {
  const rows: CordisPatchRow[] = [];
  let activeRows: CordisPatchRow[] | undefined;
  let current: { id?: string; name?: string; config?: { dataFile?: string } } | undefined;
  let nested: 'config' | undefined;
  let lineNo = 0;

  for (const line of text.split(/\r?\n/)) {
    lineNo += 1;
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith('#')) continue;
    const indent = line.length - line.trimStart().length;
    if (indent === 0) {
      if (trimmed !== '- insert:') {
        throw new Error(`cordis.patch.yml 第 ${lineNo} 行：仅支持顶层 - insert: 操作，实际为 ${trimmed}`);
      }
      activeRows = rows;
      current = undefined;
      nested = undefined;
      continue;
    }
    if (!activeRows) throw new Error(`cordis.patch.yml 第 ${lineNo} 行：缺少顶层 - insert:`);
    if (indent === 4 && trimmed.startsWith('- ')) {
      const [key, value] = splitPair(trimmed.slice(2), lineNo);
      current = { [key]: unquote(value) } as { id?: string; name?: string; config?: { dataFile?: string } };
      activeRows.push(current as CordisPatchRow);
      nested = undefined;
      continue;
    }
    if (!current) throw new Error(`cordis.patch.yml 第 ${lineNo} 行：字段缺少所属挂载行`);
    const [key, value] = splitPair(trimmed, lineNo);
    if (indent === 6) {
      if (value.length === 0 && key === 'config') {
        current.config = {};
        nested = 'config';
      } else {
        (current as Record<string, unknown>)[key] = unquote(value);
        nested = undefined;
      }
      continue;
    }
    if (indent === 8 && nested === 'config' && current.config) {
      (current.config as Record<string, unknown>)[key] = unquote(value);
      continue;
    }
    throw new Error(`cordis.patch.yml 第 ${lineNo} 行：不支持的缩进层级 ${indent}`);
  }
  for (const [index, row] of rows.entries()) {
    if (typeof row.id !== 'string' || typeof row.name !== 'string') {
      throw new Error(`cordis.patch.yml 第 ${index + 1} 行：缺少 id 或 name`);
    }
  }
  return rows;
}

function splitPair(text: string, lineNo: number): [string, string] {
  const position = text.indexOf(':');
  if (position < 0) throw new Error(`cordis.patch.yml 第 ${lineNo} 行：缺少键值分隔符`);
  return [text.slice(0, position).trim(), text.slice(position + 1).trim()];
}

function unquote(value: string): string {
  return value.replace(/^'(.*)'$/, '$1').replace(/^"(.*)"$/, '$1');
}

function defaultExportOf(manifest: PackageManifestJson, subpath: string): string | undefined {
  const entry = manifest.exports?.[subpath];
  if (typeof entry === 'string') return entry;
  if (entry && typeof entry === 'object' && typeof (entry as Record<string, unknown>).default === 'string') {
    return (entry as Record<string, unknown>).default as string;
  }
  return undefined;
}

function auditBlockDeclaration(
  repoRoot: string,
  spec: FunctionalBlockSpec,
): FunctionalBlockDeclarationAudit {
  const issues: string[] = [];
  const check = (condition: boolean, message: string): void => {
    if (!condition) issues.push(`${spec.name}（${spec.blockId}）：${message}`);
  };
  const bundlePath = path.join(repoRoot, spec.bundleDir, 'package.json');
  const hostPath = path.join(repoRoot, spec.hostDir, 'package.json');
  const clientPath = path.join(repoRoot, spec.clientDir, 'package.json');
  const patchPath = path.join(repoRoot, spec.bundleDir, 'cordis.patch.yml');
  for (const [label, filePath] of [
    ['组合包 manifest', bundlePath],
    ['Host manifest', hostPath],
    ['Client manifest', clientPath],
    ['补丁文件', patchPath],
  ] as const) {
    check(existsSync(filePath), `缺少${label} ${path.relative(repoRoot, filePath)}`);
  }

  const bundleJson: PackageManifestJson = existsSync(bundlePath)
    ? readJsonFile<PackageManifestJson>(repoRoot, `${spec.bundleDir}/package.json`)
    : {};
  const hostJson: PackageManifestJson = existsSync(hostPath)
    ? readJsonFile<PackageManifestJson>(repoRoot, `${spec.hostDir}/package.json`)
    : {};
  const clientJson: PackageManifestJson = existsSync(clientPath)
    ? readJsonFile<PackageManifestJson>(repoRoot, `${spec.clientDir}/package.json`)
    : {};
  const rows = existsSync(patchPath)
    ? parseCordisPatchRows(readFileSync(patchPath, 'utf8'))
    : [];

  const hostTools = hostJson.ontologyHarness?.plugin?.tools ?? [];
  const hostProvides = hostJson.ontologyHarness?.plugin?.provides ?? [];
  const clientScreens = clientJson.ontologyHarness?.client?.screens ?? [];
  const clientMenus = clientJson.ontologyHarness?.client?.menus ?? [];

  check(bundleJson.name === spec.bundlePackage, `package.json name 应为 ${spec.bundlePackage}`);
  check(bundleJson.dsh?.bundle?.patch === './cordis.patch.yml', 'dsh.bundle.patch 应为 ./cordis.patch.yml');
  check(defaultExportOf(bundleJson, './cordis.patch.yml') === './cordis.patch.yml', 'exports["./cordis.patch.yml"] 未导出补丁');
  check(bundleJson.files?.includes('cordis.patch.yml') === true, 'files 未包含 cordis.patch.yml');
  check(bundleJson.ontologyHarness?.bundle?.id === spec.bundleId, `ontologyHarness.bundle.id 应为 ${spec.bundleId}`);
  const bundlePlugins = bundleJson.ontologyHarness?.bundle?.plugins ?? [];
  const expectedPlugins = [
    { package: spec.hostPackage, runtime: 'host', version: hostJson.version },
    { package: spec.clientPackage, runtime: 'client', version: clientJson.version },
  ];
  check(
    bundlePlugins.length === 2 &&
      expectedPlugins.every(
        (expected) =>
          bundlePlugins.some(
            (item) =>
              item.package === expected.package &&
              item.runtime === expected.runtime &&
              item.version === expected.version,
          ),
      ),
    `ontologyHarness.bundle.plugins 应与 Host/Client 包名与版本一致：${JSON.stringify(expectedPlugins)}`,
  );

  check(rows.length === 2, `cordis.patch.yml 应恰有两条 insert 行，实际 ${rows.length} 条`);
  const hostRow = rows[0];
  const clientRow = rows[1];
  check(
    hostRow?.id === spec.hostRowId && hostRow?.name === spec.hostPackage,
    `补丁 Host 行应为 id=${spec.hostRowId} name=${spec.hostPackage}`,
  );
  check(hostRow?.config?.dataFile === spec.dataFile, `补丁 Host 行 config.dataFile 应为 ${spec.dataFile}`);
  check(
    clientRow?.id === spec.clientRowId && clientRow?.name === spec.clientPackage && clientRow?.config === undefined,
    `补丁 Client 行应为 id=${spec.clientRowId} name=${spec.clientPackage} 且无 config`,
  );

  check(hostJson.name === spec.hostPackage, `Host manifest name 应为 ${spec.hostPackage}`);
  const hostPlugin = hostJson.ontologyHarness?.plugin;
  check(hostPlugin?.id === spec.hostRowId, `Host ontologyHarness.plugin.id 应为 ${spec.hostRowId}`);
  check(hostPlugin?.runtime === 'host', 'Host ontologyHarness.plugin.runtime 应为 host');
  check(hostPlugin?.entry === './lib/index.js', 'Host ontologyHarness.plugin.entry 应为 ./lib/index.js');
  check(hostProvides.length > 0, 'Host ontologyHarness.plugin.provides 不能为空');
  check(hostTools.length === spec.expectedToolCount, `Host 工具数应为 ${spec.expectedToolCount}，实际 ${hostTools.length}`);
  check(hostTools.every((name) => name.startsWith(spec.toolPrefix)), `Host 工具应全部以 ${spec.toolPrefix} 开头`);

  check(clientJson.name === spec.clientPackage, `Client manifest name 应为 ${spec.clientPackage}`);
  check(clientJson.dsh?.client?.platform === 'web', 'Client dsh.client.platform 应为 web');
  const clientManifest = clientJson.ontologyHarness?.client;
  check(clientManifest?.id === spec.clientRowId, `Client ontologyHarness.client.id 应为 ${spec.clientRowId}`);
  check(clientManifest?.runtime === 'client', 'Client ontologyHarness.client.runtime 应为 client');
  check(clientManifest?.entry === './lib/client.js', 'Client ontologyHarness.client.entry 应为 ./lib/client.js');
  check(
    defaultExportOf(clientJson, './client') === './lib/client.js',
    'Client exports["./client"].default 应为 ./lib/client.js',
  );
  check(clientMenus.includes(spec.clientMenuId), `Client menus 应包含 ${spec.clientMenuId}`);
  check(clientScreens.length > 0, 'Client screens 不能为空');

  return {
    ...spec,
    bundleVersion: bundleJson.version ?? '',
    hostVersion: hostJson.version ?? '',
    clientVersion: clientJson.version ?? '',
    hostTools,
    hostProvides,
    clientScreens,
    clientMenus,
    passed: issues.length === 0,
    issues,
  };
}

function auditProfile(repoRoot: string, audits: readonly FunctionalBlockDeclarationAudit[]): ProfileAssemblyAudit {
  const runtimePath = path.join(repoRoot, 'platform/runtime-version.json');
  if (!existsSync(runtimePath)) {
    return {
      bundlePackagesIncluded: false,
      clientPackagesIncluded: false,
      hostRowIdsIncluded: false,
      clientRowIdsIncluded: false,
      linkedPackagesIncluded: false,
      expectedToolsIncluded: false,
      hostToolsCount: 0,
      issues: ['缺少 platform/runtime-version.json 统一装配台账'],
    };
  }
  const runtime = readJsonFile<RuntimeVersionJson>(repoRoot, 'platform/runtime-version.json');
  const bundlePackages = runtime.bundlePackages ?? [];
  const clientPackages = runtime.clientPackages ?? [];
  const hostRowIds = runtime.hostRowIds ?? [];
  const clientRowIds = runtime.clientRowIds ?? [];
  const linkedPackages = runtime.linkedPackages ?? [];
  const expectedTools = new Set(runtime.expectedTools ?? []);
  const issues: string[] = [];

  for (const audit of audits) {
    if (!bundlePackages.includes(audit.bundlePackage)) {
      issues.push(`platform/runtime-version.json bundlePackages 缺少 ${audit.bundlePackage}`);
    }
    if (!clientPackages.includes(audit.clientPackage)) {
      issues.push(`platform/runtime-version.json clientPackages 缺少 ${audit.clientPackage}`);
    }
    if (!hostRowIds.includes(audit.hostRowId)) {
      issues.push(`platform/runtime-version.json hostRowIds 缺少 ${audit.hostRowId}`);
    }
    if (!clientRowIds.includes(audit.clientRowId)) {
      issues.push(`platform/runtime-version.json clientRowIds 缺少 ${audit.clientRowId}`);
    }
    for (const dir of [audit.bundleDir, audit.hostDir, audit.clientDir]) {
      if (!linkedPackages.includes(dir)) {
        issues.push(`platform/runtime-version.json linkedPackages 缺少 ${dir}`);
      }
    }
    for (const tool of audit.hostTools) {
      if (!expectedTools.has(tool)) {
        issues.push(`platform/runtime-version.json expectedTools 缺少 ${tool}`);
      }
    }
  }

  return {
    bundlePackagesIncluded: audits.every((audit) => bundlePackages.includes(audit.bundlePackage)),
    clientPackagesIncluded: audits.every((audit) => clientPackages.includes(audit.clientPackage)),
    hostRowIdsIncluded: audits.every((audit) => hostRowIds.includes(audit.hostRowId)),
    clientRowIdsIncluded: audits.every((audit) => clientRowIds.includes(audit.clientRowId)),
    linkedPackagesIncluded: audits.every((audit) =>
      [audit.bundleDir, audit.hostDir, audit.clientDir].every((dir) => linkedPackages.includes(dir)),
    ),
    expectedToolsIncluded: audits.every((audit) => audit.hostTools.every((tool) => expectedTools.has(tool))),
    hostToolsCount: audits.reduce((sum, audit) => sum + audit.hostTools.length, 0),
    issues,
  };
}

/** 定位 ontology-harness 仓库根目录：优先模块所在目录向上查找，其次当前工作目录向上查找 */
export function resolveRepoRoot(startDir: string = path.dirname(fileURLToPath(import.meta.url))): string {
  const marker = (candidate: string): boolean =>
    existsSync(path.join(candidate, 'pnpm-workspace.yaml')) &&
    existsSync(path.join(candidate, 'packages/shared/contracts/package.json'));
  for (const base of [path.resolve(startDir), path.resolve(process.cwd())]) {
    let current = base;
    while (true) {
      if (marker(current)) return current;
      const parent = path.dirname(current);
      if (parent === current) break;
      current = parent;
    }
  }
  throw new Error('无法定位 ontology-harness 仓库根目录（未找到 pnpm-workspace.yaml 与 packages/shared/contracts）');
}

export function auditFunctionalBlocks(repoRoot: string = resolveRepoRoot()): FunctionalBlockAuditReport {
  const blocks = EXISTING_FUNCTIONAL_BLOCK_SPECS.map((spec) => auditBlockDeclaration(repoRoot, spec));
  const pluginExtension = auditBlockDeclaration(repoRoot, PLUGIN_EXTENSION_FUNCTIONAL_BLOCK_SPEC);
  const profile = auditProfile(repoRoot, [...blocks, pluginExtension]);
  const issues = [
    ...blocks.flatMap((block) => block.issues),
    ...pluginExtension.issues,
    ...profile.issues,
  ];
  return {
    repoRoot,
    blocks,
    pluginExtension,
    absentBlocks: ABSENT_FUNCTIONAL_BLOCKS,
    profile,
    issues,
    passed: issues.length === 0,
  };
}

export function assertFunctionalBlocksAudit(report: FunctionalBlockAuditReport): void {
  if (!report.passed) {
    throw new Error(`功能块装配核对未通过：${report.issues.join('；')}`);
  }
}

/**
 * 既有三个功能块的契约桩种子：由声明核对结果生成（host + client 各一个插件项），
 * 用于验证功能块组合包独立启用/停用/卸载互不影响，不代表真实 DSH 已安装这些包。
 */
export function createFunctionalBlockSeed(
  report: FunctionalBlockAuditReport = auditFunctionalBlocks(),
): PluginManagerMockSeed {
  const blocks = report.blocks;
  const bundles = blocks.map((block) => ({
    bundleName: block.bundlePackage,
    bundleVersion: block.bundleVersion,
    bundleDescription: `${block.name}功能块组合包（声明核对契约桩，非真实 DSH 安装）`,
    installStatus: '已安装' as const,
    enableStatus: '已启用' as const,
  }));
  const plugins = blocks.flatMap((block) => [
    {
      pluginName: block.hostPackage,
      pluginVersion: block.hostVersion,
      pluginDescription: `${block.name} Host 插件（声明核对契约桩）`,
      bundleName: block.bundlePackage,
      compatStatus: '兼容' as const,
    },
    {
      pluginName: block.clientPackage,
      pluginVersion: block.clientVersion,
      pluginDescription: `${block.name} Client 界面插件（声明核对契约桩）`,
      bundleName: block.bundlePackage,
      compatStatus: '兼容' as const,
    },
  ]);
  return {
    bundles,
    plugins,
    profileEnablement: bundles.map((bundle) => ({
      bundleName: bundle.bundleName,
      enableStatus: bundle.enableStatus,
    })),
  };
}
