import type { BundleManifest } from '@ontology-harness/contracts';

export const ONTOLOGY_HARNESS_BUNDLE_ID = 'ontology-harness';
export const CORDIS_PATCH_FILE = 'cordis.patch.yml';

/**
 * 组合包声明：与 package.json 的 dsh.bundle 及 cordis.patch.yml 挂载行保持一致。
 * 上游只消费 patch；id/plugins 是本项目台账，不是装载依据。
 */
export const ontologyHarnessBundle: BundleManifest = {
  id: ONTOLOGY_HARNESS_BUNDLE_ID,
  patch: `./${CORDIS_PATCH_FILE}`,
  plugins: [
    { package: '@ontology-harness/ontology-modeling', runtime: 'host', version: '0.1.0' },
    { package: '@ontology-harness/ui-ontology', runtime: 'client', version: '0.1.0' },
  ],
};
