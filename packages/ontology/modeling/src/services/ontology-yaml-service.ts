import { DomainError, ERROR_CODES } from '@ontology-harness/contracts';
import type { ActorContext, ExportYamlInput, ImportYamlInput } from '../dtos/index.js';
import type { OntologyStore } from '../repository/repository.js';
import { decodeOntologyYaml, encodeModelYaml, encodeOntologyYaml } from './ontology-yaml-document.js';
import { OntologyModelService } from './ontology-model-service.js';
import { parseVersionSnapshot } from './ontology-release-service.js';
import { requireModel, requireRelease } from './support.js';

export interface ImportYamlResult {
  modelCode: string;
  mode: '新建草稿' | '覆盖草稿';
  elementCount: number;
}

export interface ExportYamlResult {
  modelCode: string;
  source: ExportYamlInput['source'];
  releaseCode?: string;
  elementCount: number;
  yamlText: string;
}

/** FUNC-05 导入/导出本体定义 YAML（受限子集，编码本地生成，不沿用外部编码） */
export class OntologyYamlService {
  private readonly models: OntologyModelService;

  constructor(private readonly store: OntologyStore) {
    this.models = new OntologyModelService(store);
  }

  importYaml(actor: ActorContext, input: ImportYamlInput): ImportYamlResult {
    const document = decodeOntologyYaml(input.yamlText);
    // 业务编码本地生成（约束 3）：导入不沿用 YAML 中的 definitionCode
    const elements = document.elementDefinitions.map(({ definitionCode: _ignored, ...rest }) => rest);

    if (input.modelCode === undefined) {
      const created = this.models.createModel(actor, {
        modelName: document.model.modelName,
        businessDomain: document.model.businessDomain,
        modelDescription: document.model.modelDescription,
        businessOwner: document.model.businessOwner,
        elementDefinitions: elements,
      });
      return { modelCode: created.modelCode, mode: '新建草稿', elementCount: elements.length };
    }

    const model = requireModel(this.store, input.modelCode);
    if (model.currentStatus !== '草稿') {
      throw new DomainError(
        ERROR_CODES.PRECONDITION_FAILED,
        '仅草稿状态的本体模型允许导入本体定义',
        { behaviorRef: 'FUNC-05', modelCode: model.modelCode, currentStatus: model.currentStatus },
      );
    }

    this.models.updateModel(actor, {
      modelCode: model.modelCode,
      modelName: document.model.modelName,
      businessDomain: document.model.businessDomain,
      ...(document.model.modelDescription === undefined
        ? {}
        : { modelDescription: document.model.modelDescription }),
      ...(document.model.businessOwner === undefined ? {} : { businessOwner: document.model.businessOwner }),
    });
    this.models.saveElements(actor, {
      modelCode: model.modelCode,
      elementDefinitions: elements,
      mode: 'replace',
    });
    this.models.resetValidationAfterImport(actor, model.modelCode);

    return { modelCode: model.modelCode, mode: '覆盖草稿', elementCount: elements.length };
  }

  exportYaml(actor: ActorContext, input: ExportYamlInput): ExportYamlResult {
    const model = requireModel(this.store, input.modelCode);
    if (model.currentStatus === '已归档') {
      throw new DomainError(
        ERROR_CODES.PRECONDITION_FAILED,
        '已归档的本体模型不允许导出本体定义',
        { behaviorRef: 'FUNC-05', modelCode: model.modelCode, currentStatus: model.currentStatus },
      );
    }

    if (input.source === '草稿定义') {
      const elementCount = model.elementDefinitions.filter((element) => element.flag === 0).length;
      return {
        modelCode: model.modelCode,
        source: input.source,
        elementCount,
        yamlText: encodeModelYaml(model),
      };
    }

    if (input.releaseCode === undefined) {
      throw new DomainError(
        ERROR_CODES.REQUIRED_FIELD_MISSING,
        '导出发布版本快照时必须指定发布版本编码',
        { behaviorRef: 'FUNC-05', attribute: 'releaseCode' },
      );
    }
    const release = requireRelease(this.store, input.releaseCode);
    if (release.modelCode !== model.modelCode) {
      throw new DomainError(
        ERROR_CODES.PRECONDITION_FAILED,
        '发布版本不属于该本体模型',
        { behaviorRef: 'FUNC-05', modelCode: model.modelCode, releaseCode: release.releaseCode },
      );
    }
    const snapshot = parseVersionSnapshot(release);
    return {
      modelCode: model.modelCode,
      source: input.source,
      releaseCode: release.releaseCode,
      elementCount: snapshot.elementDefinitions.length,
      yamlText: encodeOntologyYaml(
        {
          modelCode: snapshot.modelCode,
          modelName: snapshot.modelName,
          businessDomain: snapshot.businessDomain,
          modelDescription: snapshot.modelDescription,
        },
        snapshot.elementDefinitions,
      ),
    };
  }
}