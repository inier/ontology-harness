import { DomainError, ERROR_CODES, type DocType } from '@ontology-harness/contracts';
import {
  PARSE_MODALITIES,
  type ParseModality,
  type ParseOutcome,
  type ParseProvider,
  type ParseRequest,
} from '../contracts/parse-provider.js';

/** DOC_TYPE → 多模态片段类别（扫描件需真实 OCR provider，本地适配器按文本处理） */
const MODALITY_BY_DOC_TYPE: Readonly<Record<DocType, ParseModality>> = {
  PDF: '文本',
  WORD: '文本',
  MARKDOWN: '文本',
  TXT: '文本',
  HTML: '文本',
  URL: '文本',
  EXCEL: '表格',
  IMAGE: '图片',
  AUDIO: '音频',
  VIDEO: '视频',
};

/**
 * 本地解析适配器：零外网、零第三方依赖，直接解析入库正文。
 * 未提供正文（如仅登记了远端 fileSource）时抛 PROVIDER_UNAVAILABLE，
 * 由 B-07 失败分支置「解析失败」并记录原因，可重新解析。
 */
export class LocalParseProvider implements ParseProvider {
  readonly name = 'local-multimodal-parser';

  supports(docType: DocType): boolean {
    return PARSE_MODALITIES.includes(MODALITY_BY_DOC_TYPE[docType]);
  }

  parse(request: ParseRequest): ParseOutcome {
    const text = (request.content ?? '').trim();
    if (text.length === 0) {
      throw new DomainError(
        ERROR_CODES.PROVIDER_UNAVAILABLE,
        `本地解析适配器未取到文档正文，无法解析「${request.docName}」`,
        { provider: this.name, docCode: request.docCode, fileSource: request.fileSource },
      );
    }
    const modality = MODALITY_BY_DOC_TYPE[request.docType];
    return { segments: [{ modality, text }], text };
  }
}
