import {
  DomainError,
  ERROR_CODES,
  permissionsOfRoles,
  type AssetExportCommand,
  type AssetExportView,
  type AssetQueryCommand,
  type AssetQueryView,
  type CreateModelCommand,
  type ExportYamlCommand,
  type ExportYamlView,
  type ImportYamlCommand,
  type ImportYamlView,
  type ModelRefCommand,
  type OntologyClientGateway,
  type OntologyElementView,
  type OntologyModelView,
  type OntologyReleaseView,
  type OntologyValidationView,
  type PageCommand,
  type PublishModelCommand,
  type PublishModelView,
  type ReleaseQueryCommand,
  type ReleaseTransitionCommand,
  type Rep01Row,
  type SaveElementsCommand,
  type UpdateModelCommand,
} from '@ontology-harness/contracts';
import { REP01_RESULT_COLUMNS } from '@ontology-harness/contracts';

/**
 * 测试替身：按契约实现网关，供界面控制器单测使用（Client 运行期不依赖 Host 实现包）。
 * 只覆盖控制器会走到的分支；真实 Host 行为与 yaml 中文文案由 bundle 集成测试用真实网关核对。
 */
export interface FakeGatewayOptions {
  readonly permissions?: readonly string[];
  readonly now?: string;
}

export interface FakeGateway {
  readonly gateway: OntologyClientGateway;
  readonly calls: string[];
  readonly models: OntologyModelView[];
  readonly releases: OntologyReleaseView[];
  failOn(method: string, error: Error): void;
}

const NOW = '2026-01-01T00:00:00.000Z';

function notFound(message: string): DomainError {
  return new DomainError(ERROR_CODES.NOT_FOUND, message, {});
}

export function createFakeGateway(options: FakeGatewayOptions = {}): FakeGateway {
  const calls: string[] = [];
  const failures = new Map<string, Error>();
  const models: OntologyModelView[] = [];
  const releases: OntologyReleaseView[] = [];
  let modelSeq = 0;
  let releaseSeq = 0;

  function track<T>(method: string, work: () => T): T {
    calls.push(method);
    const failure = failures.get(method);
    if (failure) throw failure;
    return work();
  }

  function requireModel(modelCode: string): OntologyModelView {
    const found = models.find((model) => model.modelCode === modelCode);
    if (!found) throw notFound('本体模型不存在或已删除');
    return found;
  }

  function replaceModel(next: OntologyModelView): OntologyModelView {
    const index = models.findIndex((model) => model.modelCode === next.modelCode);
    models[index] = next;
    return next;
  }

  function elementsOf(command: { elementDefinitions?: readonly unknown[] }): OntologyElementView[] {
    return (command.elementDefinitions ?? []).map((raw, index) => {
      const element = raw as Record<string, string>;
      return {
        definitionCode: `DEF-${index + 1}`,
        elementType: element.elementType as OntologyElementView['elementType'],
        elementKey: element.elementKey ?? '',
        elementName: element.elementName ?? '',
        parentDefKey: element.parentDefKey,
        relatedDefKey: element.relatedDefKey,
        definitionContent: element.definitionContent ?? '',
        enabledStatus: (element.enabledStatus ?? '启用') as OntologyElementView['enabledStatus'],
      };
    });
  }

  function paged<T>(rows: readonly T[], input: PageCommand) {
    const page = input.page ?? 1;
    const pageSize = input.pageSize ?? 20;
    return {
      rows: rows.slice((page - 1) * pageSize, page * pageSize),
      total: rows.length,
      page,
      pageSize,
      totalPages: Math.ceil(rows.length / pageSize),
    };
  }

  function rowOf(model: OntologyModelView): Rep01Row {
    const own = releases.filter((release) => release.modelCode === model.modelCode);
    return {
      modelCode: model.modelCode,
      modelName: model.modelName,
      businessDomain: model.businessDomain,
      currentStatus: model.currentStatus,
      currentVersionNo: model.currentVersionNo ?? null,
      latestValidationResult: model.latestValidationResult,
      elementCount: model.elementDefinitions.length,
      releaseCount: own.length,
      businessOwner: model.businessOwner ?? null,
      updatedAt: model.updatedAt,
    };
  }

  function matched(input: AssetQueryCommand): Rep01Row[] {
    const keyword = input.modelKeyword?.trim();
    return models
      .map(rowOf)
      .filter((row) => {
        if (keyword && !row.modelName.includes(keyword) && !row.modelCode.includes(keyword)) return false;
        if (input.businessDomain && row.businessDomain !== input.businessDomain) return false;
        if (input.currentStatus?.length && !input.currentStatus.includes(row.currentStatus as never)) return false;
        if (
          input.latestValidationResult?.length &&
          !input.latestValidationResult.includes(row.latestValidationResult as never)
        ) {
          return false;
        }
        const times = releases
          .filter((release) => release.modelCode === row.modelCode)
          .map((release) => Date.parse(release.releaseTime));
        if (input.releasedFrom || input.releasedTo) {
          if (times.length === 0) return false;
          const latest = Math.max(...times);
          if (input.releasedFrom && latest < Date.parse(input.releasedFrom)) return false;
          if (input.releasedTo && latest > Date.parse(input.releasedTo)) return false;
        }
        return true;
      });
  }

  const gateway: OntologyClientGateway = {
    actor: {
      actorId: 'ui-tester',
      roles: ['ROLE-01'],
      permissions: options.permissions ?? permissionsOfRoles(['ROLE-01']),
    },
    listModels: (input: PageCommand = {}) => track('listModels', () => paged(models, input)),
    getModelDetail: (input: ModelRefCommand) => track('getModelDetail', () => requireModel(input.modelCode)),
    listReleases: (input: ReleaseQueryCommand = {}) =>
      track('listReleases', () =>
        paged(
          releases.filter((release) => !input.modelCode || release.modelCode === input.modelCode),
          input,
        ),
      ),
    createModel: (input: CreateModelCommand) =>
      track('createModel', () => {
        if (input.modelName.trim().length === 0) {
          throw new DomainError(ERROR_CODES.REQUIRED_FIELD_MISSING, '模型名称不能为空', {});
        }
        if ([...input.modelName].length < 2 || [...input.modelName].length > 50) {
          throw new DomainError(ERROR_CODES.REF_01, '模型名称长度必须为 2～50 个字符', {});
        }
        if (models.some((model) => model.modelName === input.modelName)) {
          throw new DomainError(ERROR_CODES.DUPLICATE_CODE, '模型名称已存在', {});
        }
        modelSeq += 1;
        const created: OntologyModelView = {
          modelCode: `MDL-${modelSeq}`,
          modelName: input.modelName,
          businessDomain: input.businessDomain,
          modelDescription: input.modelDescription,
          businessOwner: input.businessOwner,
          currentStatus: '草稿',
          latestValidationResult: '未校验',
          createdAt: options.now ?? NOW,
          updatedAt: options.now ?? NOW,
          elementDefinitions: elementsOf(input),
        };
        models.push(created);
        return created;
      }),
    updateModel: (input: UpdateModelCommand) =>
      track('updateModel', () => {
        const current = requireModel(input.modelCode);
        return replaceModel({
          ...current,
          modelName: input.modelName ?? current.modelName,
          businessDomain: input.businessDomain ?? current.businessDomain,
          businessOwner: input.businessOwner ?? current.businessOwner,
          modelDescription: input.modelDescription ?? current.modelDescription,
        });
      }),
    saveElements: (input: SaveElementsCommand) =>
      track('saveElements', () => {
        const current = requireModel(input.modelCode);
        const incoming = elementsOf(input);
        return replaceModel({
          ...current,
          latestValidationResult: '未校验',
          elementDefinitions: input.mode === 'replace' ? incoming : [...current.elementDefinitions, ...incoming],
        });
      }),
    validateModel: (input: ModelRefCommand): OntologyValidationView =>
      track('validateModel', () => {
        const current = requireModel(input.modelCode);
        const structurePassed = current.elementDefinitions.length > 0;
        const passed = structurePassed ? 6 : 5;
        const next = replaceModel({
          ...current,
          latestValidationResult: structurePassed ? '通过' : '不通过',
        });
        return {
          modelCode: next.modelCode,
          validationCode: `VAL-${next.modelCode}`,
          totalCheckItems: 6,
          passedCheckItems: passed,
          validationConclusion: structurePassed ? '通过' : '不通过',
          checkItems: [
            {
              checkItem: '元素结构完整性',
              passed: structurePassed,
              violations: structurePassed ? [] : ['本体模型至少需要一个本体元素定义'],
            },
            { checkItem: '元素标识唯一性（INV-01）', passed: true, violations: [] },
            { checkItem: '链接类型端点有效性（INV-16）', passed: true, violations: [] },
            { checkItem: '引用定义有效性（INV-17）', passed: true, violations: [] },
            { checkItem: '接口实现一致性', passed: true, violations: [] },
            { checkItem: '操作类型写回目标与函数引用有效', passed: true, violations: [] },
          ],
        };
      }),
    publishModel: (input: PublishModelCommand): PublishModelView =>
      track('publishModel', () => {
        const current = requireModel(input.modelCode);
        if (current.latestValidationResult !== '通过') {
          throw new DomainError(
            ERROR_CODES.R06,
            '本体发布准入校验不通过：本体模型状态必须为草稿或已发布，且最近一次校验结论必须为通过',
            {},
          );
        }
        if (releases.some((release) => release.modelCode === input.modelCode && release.releaseVersionNo === input.releaseVersionNo)) {
          throw new DomainError(ERROR_CODES.INV_04, '同一本体模型下发布版本号必须唯一', {});
        }
        releaseSeq += 1;
        const release: OntologyReleaseView = {
          releaseCode: `REL-${releaseSeq}`,
          modelCode: current.modelCode,
          modelName: current.modelName,
          releaseVersionNo: input.releaseVersionNo,
          releaseTime: options.now ?? NOW,
          releaseStatus: '可用',
          releaseNote: input.releaseNote,
        };
        releases.push(release);
        const model = replaceModel({ ...current, currentStatus: '已发布', currentVersionNo: input.releaseVersionNo });
        return { model, release, semanticEntryCount: current.elementDefinitions.length };
      }),
    archiveModel: (input: ModelRefCommand) =>
      track('archiveModel', () => {
        const current = requireModel(input.modelCode);
        if (current.currentStatus === '已归档') {
          throw new DomainError(ERROR_CODES.INVALID_STATE_TRANSITION, '本体模型不允许从「已归档」迁移到「已归档」', {});
        }
        const own = releases.filter((release) => release.modelCode === input.modelCode && release.releaseStatus !== '已归档');
        for (const release of own) {
          releases[releases.indexOf(release)] = { ...release, releaseStatus: '已归档' };
        }
        const model = replaceModel({ ...current, currentStatus: '已归档' });
        return {
          model,
          archivedReleaseCodes: own.map((release) => release.releaseCode),
          invalidatedEntryCount: own.filter((release) => release.releaseStatus === '可用').length * current.elementDefinitions.length,
        };
      }),
    transitionRelease: (input: ReleaseTransitionCommand) =>
      track('transitionRelease', () => {
        const index = releases.findIndex((release) => release.releaseCode === input.releaseCode);
        const current = releases[index];
        if (!current) throw notFound('本体发布版本不存在或已删除');
        const target = input.action === '下线' ? '已停用' : '已归档';
        const allowed = input.action === '下线' ? current.releaseStatus === '可用' : current.releaseStatus !== '已归档';
        if (!allowed) {
          throw new DomainError(
            ERROR_CODES.INVALID_STATE_TRANSITION,
            `本体发布版本不允许从「${current.releaseStatus}」迁移到「${target}」`,
            {},
          );
        }
        releases[index] = { ...current, releaseStatus: target };
        const model = requireModel(current.modelCode);
        return {
          releaseCode: current.releaseCode,
          releaseStatus: target,
          invalidatedEntryCount: current.releaseStatus === '可用' ? model.elementDefinitions.length : 0,
        };
      }),
    deleteDraft: (input: ModelRefCommand) =>
      track('deleteDraft', () => {
        const current = requireModel(input.modelCode);
        if (current.currentStatus !== '草稿') {
          throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '仅草稿状态的本体模型允许删除', {});
        }
        models.splice(models.indexOf(current), 1);
        return {
          modelCode: current.modelCode,
          deletedElementCount: current.elementDefinitions.length,
          deletedValidationCount: 0,
        };
      }),
    importYaml: (input: ImportYamlCommand): ImportYamlView =>
      track('importYaml', () => {
        const elementCount = input.yamlText.split('\n').filter((line) => line.includes('- elementType:')).length;
        if (elementCount === 0) {
          throw new DomainError(ERROR_CODES.INVALID_YAML, '本体定义 YAML 缺少 elementDefinitions 列表', {});
        }
        if (input.modelCode) {
          const current = requireModel(input.modelCode);
          replaceModel({ ...current, elementDefinitions: [], latestValidationResult: '未校验' });
          return { modelCode: input.modelCode, mode: '覆盖草稿', elementCount };
        }
        modelSeq += 1;
        const modelCode = `MDL-${modelSeq}`;
        models.push({
          modelCode,
          modelName: `导入模型${modelSeq}`,
          businessDomain: '供应链',
          currentStatus: '草稿',
          latestValidationResult: '未校验',
          createdAt: options.now ?? NOW,
          updatedAt: options.now ?? NOW,
          elementDefinitions: [],
        });
        return { modelCode, mode: '新建草稿', elementCount };
      }),
    exportYaml: (input: ExportYamlCommand): ExportYamlView =>
      track('exportYaml', () => {
        const current = requireModel(input.modelCode);
        if (current.currentStatus === '已归档') {
          throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '已归档的本体模型不允许导出本体定义', {});
        }
        return {
          modelCode: current.modelCode,
          source: input.source,
          releaseCode: input.releaseCode,
          elementCount: current.elementDefinitions.length,
          yamlText: `model:\n  modelName: "${current.modelName}"\n`,
        };
      }),
    queryAssetList: (input: AssetQueryCommand = {}): AssetQueryView =>
      track('queryAssetList', () => {
        const rows = matched(input);
        return {
          ...paged(rows, input),
          reportRef: 'REP-01',
          behaviorRef: 'Q-01',
          columns: REP01_RESULT_COLUMNS,
          summary: {
            totalModels: rows.length,
            publishedModels: rows.filter((row) => row.currentStatus === '已发布').length,
            validationFailedModels: rows.filter((row) => row.latestValidationResult === '不通过').length,
          },
        };
      }),
    exportAssetList: (input: AssetExportCommand): AssetExportView =>
      track('exportAssetList', () => {
        if (input.format !== 'CSV' && input.format !== 'XLSX') {
          throw new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, '导出格式只支持 XLSX 或 CSV', {});
        }
        const rows = matched(input);
        return {
          format: input.format,
          fileName: `ontology-asset-list.${input.format === 'CSV' ? 'csv' : 'xlsx'}`,
          mimeType: input.format === 'CSV' ? 'text/csv;charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          content: new Uint8Array([1, 2, 3]),
          rowCount: rows.length,
        };
      }),
  };

  return {
    gateway,
    calls,
    models,
    releases,
    failOn(method: string, error: Error): void {
      failures.set(method, error);
    },
  };
}

export const YAML_WITH_ONE_ELEMENT = [
  'model:',
  '  modelName: "导入本体"',
  '  businessDomain: "供应链"',
  'elementDefinitions:',
  '  - elementType: "对象类型"',
  '    elementKey: "Supplier"',
  '    elementName: "供应商"',
  '    definitionContent: "供应商对象类型"',
].join('\n');

export const FULL_PERMISSIONS = permissionsOfRoles(['ROLE-01']);