import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  ONTOLOGY_EVOLUTION_ACTIONS,
  ONTOLOGY_EVOLUTION_TOOLS,
  type CordisContextLike,
  type OntologyRuntimeArtifact,
  type ToolDefinitionLike,
} from '@ontology-harness/contracts';
import {
  DEFAULT_DATA_FILE,
  createMemoryStore,
  createOntologyPlugin,
  parseRestrictedYaml,
  type OntologyPluginConfig,
} from '@ontology-harness/ontology-modeling';
import { ONTOLOGY_EVOLUTION_SUPPLEMENTS, ONTOLOGY_SCREENS } from '@ontology-harness/ui-ontology';
import { CORDIS_PATCH_FILE, runUiDemo, type UiDemoReport } from '../src/index.js';

interface PatchRow {
  id: string;
  name: string;
  config?: Record<string, unknown>;
}

interface PatchOperation {
  insert?: PatchRow[];
}

interface StubContext extends CordisContextLike {
  registered: ToolDefinitionLike[];
}

function stubContext(): StubContext {
  const registered: ToolDefinitionLike[] = [];
  const ctx: StubContext = {
    registered,
    provide() {},
    logger: { info() {} },
  };
  (ctx as { tools?: unknown }).tools = {
    register: (tool: ToolDefinitionLike) => registered.push(tool),
  };
  return ctx;
}

const patch = parseRestrictedYaml(
  readFileSync(fileURLToPath(new URL(`../${CORDIS_PATCH_FILE}`, import.meta.url)), 'utf8'),
) as PatchOperation[];
const insertedRows = patch.flatMap((operation) => operation.insert ?? []);

const outDir = mkdtempSync(join(tmpdir(), 'ontology-harness-evolution-it-'));
let report: UiDemoReport;

beforeAll(async () => {
  report = await runUiDemo(outDir);
});

afterAll(() => {
  rmSync(outDir, { recursive: true, force: true });
});

describe('组合包按补丁配置装载增补工具面', () => {
  it('补丁仍只有 1 个 insert 操作与 2 行，Host 行显式开启增补工具', () => {
    expect(patch).toHaveLength(1);
    expect(insertedRows.map((row) => row.id)).toEqual(['ontology-modeling', 'ui-ontology']);
    expect(insertedRows[0]?.config?.dataFile).toBe(DEFAULT_DATA_FILE);
    expect(insertedRows[0]?.config?.evolutionTools).toBe(true);
    expect(insertedRows[1]?.config).toBeUndefined();
  });

  it('按补丁 config 装载注册 12 个工具，5 个增补工具名逐字取自台账', () => {
    const ctx = stubContext();
    const hostConfig = (insertedRows[0]?.config ?? {}) as OntologyPluginConfig;
    createOntologyPlugin({ ...hostConfig, store: createMemoryStore() }).apply(ctx);
    expect(ctx.registered).toHaveLength(12);
    for (const spec of ONTOLOGY_EVOLUTION_TOOLS) {
      const tool = ctx.registered.find((item) => item.name === spec.toolName);
      expect(tool?.behaviorRef).toBe(spec.behaviorRef);
      expect(tool?.description).toBe(spec.description);
    }
  });

  it('不带补丁 config 时仍只注册既有 7 个工具（缺省不扩面）', () => {
    const ctx = stubContext();
    createOntologyPlugin({ store: createMemoryStore() }).apply(ctx);
    expect(ctx.registered).toHaveLength(7);
    for (const spec of ONTOLOGY_EVOLUTION_TOOLS) {
      expect(ctx.registered.some((item) => item.name === spec.toolName)).toBe(false);
    }
  });
});

describe('增补链路端到端演示', () => {
  it('全部步骤通过，既有 21 个行动点覆盖口径不变', () => {
    expect(report.steps.filter((step) => !step.passed).map((step) => `${step.name} :: ${step.message}`)).toEqual([]);
    expect(report.exitCode).toBe(0);
    const hostActionIds = ONTOLOGY_SCREENS.flatMap((screen) => screen.actions.map((action) => action.actionId));
    expect(hostActionIds).toHaveLength(21);
    expect([...report.coveredActionIds].sort()).toEqual([...hostActionIds].sort());
  });

  it('5 个增补行动点单独计数并全覆盖，不混入既有行动点清单', () => {
    const ledgerIds = ONTOLOGY_EVOLUTION_ACTIONS.map((action) => action.actionId);
    expect([...report.supplementCoveredActionIds].sort()).toEqual([...ledgerIds].sort());
    for (const actionId of ledgerIds) {
      expect(report.coveredActionIds).not.toContain(actionId);
    }
  });

  it('EVO-01/02/03 与制品版本守卫的异常路径都被演示', () => {
    const codes = report.steps.filter((step) => !step.ok).map((step) => step.code);
    expect(codes).toContain(ERROR_CODES.EVOLUTION_REF_INVALID);
    expect(codes).toContain(ERROR_CODES.EVOLUTION_CYCLE);
    expect(codes).toContain(ERROR_CODES.EVOLUTION_ALIAS_INVALID);
    expect(codes).toContain(ERROR_CODES.ARTIFACT_RELEASE_UNAVAILABLE);
    expect(codes).toContain(ERROR_CODES.INVALID_QUERY_PARAM);
    const names = report.steps.map((step) => step.name);
    expect(names).toContain('EVO 空对象清除演化标记');
    expect(names).toContain('EVO 已停用版本拒绝编译制品');
    expect(names).toContain('EVO 同一版本比对拒绝');
  });

  it('导出运行时制品文件落盘，内容与摘要自洽且不计入既有导出清单', () => {
    expect(existsSync(report.artifactExportPath)).toBe(true);
    const artifact = JSON.parse(readFileSync(report.artifactExportPath, 'utf8')) as OntologyRuntimeArtifact;
    expect(artifact.schemaVersion).toBe('ontology-runtime-artifact/v1');
    expect(artifact.artifactDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(artifact.lineage.compiledFrom).toBe('frozen-version-snapshot');
    expect(artifact.interfaces.find((item) => item.interfaceKey === 'ISupplier')?.evolution.deprecated).toBe(true);
    expect(artifact.functions.find((item) => item.functionKey === 'vendorLabel')?.evolution.aliases).toContain('supplierLabel');
    expect(report.exportPaths).toEqual([
      join(outDir, 'ontology-asset-list.csv'),
      join(outDir, 'ontology-asset-list.xlsx'),
    ]);
    expect(report.exportPaths).not.toContain(report.artifactExportPath);
  });

  it('离线 HTML 含全部增补区、元素与行动点，日志以零退出码收尾', () => {
    const html = readFileSync(report.htmlPath, 'utf8');
    for (const supplement of ONTOLOGY_EVOLUTION_SUPPLEMENTS) {
      expect(html).toContain(`data-supplement-id="${supplement.supplementId}"`);
      expect(html).toContain(`data-supplement-for="${supplement.hostScreenId}"`);
      expect(html).toContain(supplement.supplementRef);
      for (const element of supplement.elements) {
        expect(html).toContain(element.id);
        expect(html).toContain(element.supplementRef);
      }
      for (const action of supplement.actions) {
        expect(html).toContain(`data-action-id="${action.actionId}"`);
      }
    }
    const log = readFileSync(report.logPath, 'utf8');
    expect(log).toContain('PASS SUPP-D1-EVO 5 个增补行动点全覆盖');
    expect(log.trimEnd().endsWith('exitCode=0')).toBe(true);
    const parsed = JSON.parse(readFileSync(report.reportPath, 'utf8')) as UiDemoReport;
    expect(parsed.supplementCoveredActionIds).toEqual(report.supplementCoveredActionIds);
    expect(parsed.artifactExportPath).toBe(report.artifactExportPath);
  });
});
