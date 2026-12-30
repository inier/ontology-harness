import { DomainError, ERROR_CODES, type AccessType } from '@ontology-harness/contracts';
import { SYNCABLE_ACCESS_TYPES } from '../models/knowledge-data-source.js';
import type { DataSourceProvider, PullRequest, RemoteDocument } from '../contracts/data-source-provider.js';

interface PullConfig {
  readonly endpoint?: string;
  readonly bucket?: string;
  readonly documents?: readonly RemoteDocument[];
}

/**
 * 本地出站拉取适配器：从接入配置的 documents 清单取回文档，不发起外网请求。
 * 真实 API 拉取 / 对象存储 provider 后续替换本实现（接口不变）。
 */
export class LocalDataSourceProvider implements DataSourceProvider {
  readonly name = 'local-outbound-pull';

  supports(accessType: AccessType): boolean {
    return SYNCABLE_ACCESS_TYPES.includes(accessType);
  }

  pull(request: PullRequest): readonly RemoteDocument[] {
    let config: PullConfig;
    try {
      config = JSON.parse(request.accessConfig) as PullConfig;
    } catch {
      throw new DomainError(ERROR_CODES.CREDENTIAL_INVALID, '数据源接入配置不是合法 JSON，无法拉取', {
        provider: this.name,
        dataSourceCode: request.dataSourceCode,
      });
    }
    const documents = config.documents;
    if (!Array.isArray(documents)) {
      throw new DomainError(
        ERROR_CODES.PROVIDER_UNAVAILABLE,
        '本地数据源适配器未配置 documents 清单，无法拉取远端文档',
        { provider: this.name, dataSourceCode: request.dataSourceCode, accessType: request.accessType },
      );
    }
    return documents;
  }
}
