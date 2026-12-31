import {
  DomainError,
  ERROR_CODES,
  EmptySkillBindingQueryPort,
  INVOCATION_POLICIES,
  REP03_BEHAVIOR_REF,
  REP03_EXPORT_FORMATS,
  REP03_FULL_COLUMN_LABELS,
  REP03_FULL_RESULT_COLUMNS,
  REP03_ID,
  SKILL_STATUSES,
  type PagedView,
  type Rep03ExportFormat,
  type Rep03FullResultColumn,
  type Rep03FullRow,
  type Rep03Summary,
  type SkillBindingQueryPort,
  type SkillBindingView,
} from '@ontology-harness/contracts';
import type { SkillCatalogExportInput, SkillCatalogQueryInput } from '../dtos/index.js';
import type { SkillStore } from '../repository/repository.js';
import { buildCsv, type ExportCell } from './export/csv-writer.js';
import { buildXlsx } from './export/xlsx-writer.js';
import { normalizePage, paginate } from './support.js';

export interface SkillCatalogQueryResult extends PagedView<Rep03FullRow> {
  reportRef: string;
  behaviorRef: string;
  columns: readonly Rep03FullResultColumn[];
  summary: Rep03Summary;
}

export interface SkillCatalogExportResult {
  format: Rep03ExportFormat;
  fileName: string;
  mimeType: string;
  content: Uint8Array;
  rowCount: number;
}

interface JoinedRow {
  readonly sourceCode: string;
  readonly row: Rep03FullRow;
  readonly validBindings: readonly SkillBindingView[];
}

const REPORT_TITLE = '技能目录与绑定情况';

function invalidParam(message: string, attribute: string, value: unknown): DomainError {
  return new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, message, {
    reportRef: REP03_ID,
    attribute,
    value,
  });
}

function distinct(values: readonly string[]): string[] {
  return [...new Set(values)].sort((left, right) => left.localeCompare(right, 'zh-Hans-CN'));
}

/** Q-03 / REP-03：技能目录与绑定情况查询、顶部汇总与导出（yaml C01~C04 + §5.2.3 增补 C05/C06/第 11 列） */
export class SkillQueryService {
  private readonly bindingQueryPort: SkillBindingQueryPort;

  constructor(
    private readonly store: SkillStore,
    bindingQueryPort: SkillBindingQueryPort = new EmptySkillBindingQueryPort(),
  ) {
    this.bindingQueryPort = bindingQueryPort;
  }

  private joinedRows(input: SkillCatalogQueryInput): JoinedRow[] {
    for (const value of input.skillStatus ?? []) {
      if (!SKILL_STATUSES.includes(value)) {
        throw invalidParam('技能状态不在允许范围内', 'skillStatus', value);
      }
    }
    for (const value of input.invocationPolicy ?? []) {
      if (!INVOCATION_POLICIES.includes(value)) {
        throw invalidParam('调用策略不在允许范围内', 'invocationPolicy', value);
      }
    }

    const sources = new Map(this.store.sources.list().map((source) => [source.sourceCode, source]));
    const bySkill = new Map<string, SkillBindingView[]>();
    for (const binding of this.bindingQueryPort.listAllSkillBindings()) {
      if (binding.bindingType !== '技能') continue;
      const bucket = bySkill.get(binding.bindingTargetKey);
      if (bucket === undefined) bySkill.set(binding.bindingTargetKey, [binding]);
      else bucket.push(binding);
    }
    const keyword = input.keyword?.trim().toLowerCase();

    return this.store.skills
      .list()
      .map((skill) => {
        const own = bySkill.get(skill.skillCode) ?? [];
        const validBindings = own.filter((binding) => binding.bindingStatus === '有效');
        const row: Rep03FullRow = {
          skillCode: skill.skillCode,
          skillKey: skill.skillKey,
          displayName: skill.displayName,
          sourceName: sources.get(skill.sourceCode)?.sourceName ?? null,
          currentVersionNo: skill.currentVersionNo,
          invocationPolicy: skill.invocationPolicy,
          skillStatus: skill.skillStatus,
          enabledAt: skill.enabledAt ?? null,
          // REP03_PRE_AGGREGATION：按 bindingTargetKey 分组、按 appCode 去重计数
          validAppCount: distinct(validBindings.map((binding) => binding.appCode)).length,
          invalidAppCount: distinct(
            own.filter((binding) => binding.bindingStatus === '失效').map((binding) => binding.appCode),
          ).length,
          boundAppNames: distinct(validBindings.map((binding) => binding.appName)),
        };
        return { sourceCode: skill.sourceCode, row, validBindings };
      })
      .filter((item) => input.sourceCode === undefined || item.sourceCode === input.sourceCode)
      // C02/C03 的 skipWhenParameterEmpty：空多选等于不限，不是零结果
      .filter(
        (item) =>
          input.skillStatus === undefined ||
          input.skillStatus.length === 0 ||
          input.skillStatus.includes(item.row.skillStatus),
      )
      .filter(
        (item) =>
          input.invocationPolicy === undefined ||
          input.invocationPolicy.length === 0 ||
          input.invocationPolicy.includes(item.row.invocationPolicy),
      )
      .filter(
        (item) =>
          keyword === undefined ||
          keyword === '' ||
          item.row.skillKey.toLowerCase().includes(keyword) ||
          item.row.displayName.toLowerCase().includes(keyword),
      )
      .filter(
        (item) => input.hasValidBinding === undefined || (item.row.validAppCount > 0) === input.hasValidBinding,
      )
      .filter(
        (item) =>
          input.boundAppCode === undefined ||
          item.validBindings.some((binding) => binding.appCode === input.boundAppCode),
      )
      .sort(
        (left, right) =>
          right.row.validAppCount - left.row.validAppCount ||
          left.row.skillCode.localeCompare(right.row.skillCode),
      );
  }

  query(input: SkillCatalogQueryInput = {}): SkillCatalogQueryResult {
    const { page, pageSize } = normalizePage(input, { reportRef: REP03_ID });
    const rows = this.joinedRows(input).map((item) => item.row);
    return {
      ...paginate(rows, page, pageSize),
      reportRef: REP03_ID,
      behaviorRef: REP03_BEHAVIOR_REF,
      columns: REP03_FULL_RESULT_COLUMNS,
      // 顶部汇总基于过滤后全量结果集，与分页无关
      summary: {
        totalSkills: rows.length,
        enabledSkills: rows.filter((row) => row.skillStatus === '已启用').length,
        boundSkills: rows.filter((row) => row.validAppCount > 0).length,
      },
    };
  }

  export(input: SkillCatalogExportInput): SkillCatalogExportResult {
    const definition = REP03_EXPORT_FORMATS.find((item) => item.format === input.format);
    if (!definition) {
      throw invalidParam('导出格式仅支持 XLSX 与 CSV', 'format', input.format);
    }
    const rows = this.joinedRows(input).map((item) => item.row);
    const headers = REP03_FULL_RESULT_COLUMNS.map((column) => REP03_FULL_COLUMN_LABELS[column]);
    const cells: ExportCell[][] = rows.map((row) =>
      REP03_FULL_RESULT_COLUMNS.map((column) => {
        const value = row[column];
        return Array.isArray(value) ? value.join(',') : (value as ExportCell);
      }),
    );
    const content =
      definition.format === 'CSV'
        ? buildCsv(headers, cells)
        : buildXlsx({ name: REPORT_TITLE, headers, rows: cells });
    return {
      format: definition.format,
      fileName: `${REP03_ID}-${REPORT_TITLE}.${definition.extension}`,
      mimeType: definition.mimeType,
      content,
      rowCount: rows.length,
    };
  }
}