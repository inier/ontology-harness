import type { BundleManifest } from '@ontology-harness/contracts';

export const PLUGIN_EXTENSION_BUNDLE_ID = 'plugin-extension';
export const CORDIS_PATCH_FILE = 'cordis.patch.yml';

/** 组合包声明：与 package.json 的 dsh.bundle 及 cordis.patch.yml 挂载行保持一致 */
export const pluginExtensionBundle: BundleManifest = {
  id: PLUGIN_EXTENSION_BUNDLE_ID,
  patch: `./${CORDIS_PATCH_FILE}`,
  plugins: [
    { package: '@ontology-harness/plugin-extension', runtime: 'host', version: '0.1.0' },
    { package: '@ontology-harness/ui-plugin', runtime: 'client', version: '0.1.0' },
  ],
};
