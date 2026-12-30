import type { BundleManifest } from '@ontology-harness/contracts';

export const KNOWLEDGE_BASE_BUNDLE_ID = 'knowledge-base';
export const CORDIS_PATCH_FILE = 'cordis.patch.yml';

/** 组合包声明：与 package.json 的 dsh.bundle 及 cordis.patch.yml 挂载行保持一致 */
export const knowledgeBaseBundle: BundleManifest = {
  id: KNOWLEDGE_BASE_BUNDLE_ID,
  patch: `./${CORDIS_PATCH_FILE}`,
  plugins: [
    { package: '@ontology-harness/knowledge-base', runtime: 'host', version: '0.1.0' },
    { package: '@ontology-harness/ui-knowledge', runtime: 'client', version: '0.1.0' },
  ],
};