import type { BundleManifest } from '@ontology-harness/contracts';

export const GOVERNANCE_BUNDLE_ID = 'governance-observability';
export const CORDIS_PATCH_FILE = 'cordis.patch.yml';

export const governanceObservabilityBundle: BundleManifest = {
  id: GOVERNANCE_BUNDLE_ID,
  patch: `./${CORDIS_PATCH_FILE}`,
  plugins: [
    { package: '@ontology-harness/governance-observability', runtime: 'host', version: '0.1.0' },
    { package: '@ontology-harness/ui-governance', runtime: 'client', version: '0.1.0' },
  ],
};
