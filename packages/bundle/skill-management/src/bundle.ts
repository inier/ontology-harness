import type { BundleManifest } from '@ontology-harness/contracts';

export const SKILL_MANAGEMENT_BUNDLE_ID = 'skill-management';
export const CORDIS_PATCH_FILE = 'cordis.patch.yml';

/** 组合包声明：与 package.json 的 dsh.bundle 及 cordis.patch.yml 挂载行保持一致 */
export const skillManagementBundle: BundleManifest = {
  id: SKILL_MANAGEMENT_BUNDLE_ID,
  patch: `./${CORDIS_PATCH_FILE}`,
  plugins: [
    { package: '@ontology-harness/skill-management', runtime: 'host', version: '0.1.0' },
    { package: '@ontology-harness/ui-skill', runtime: 'client', version: '0.1.0' },
  ],
};