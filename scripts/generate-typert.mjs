import { resolve } from 'node:path';
import {
  WorkspaceTypertGenerator,
  writeWorkspaceArtifacts,
} from '@deepseek-ai/dsh-typert-generator';

const root = resolve(import.meta.dirname, '..');

export function generateTypertArtifacts() {
  const generator = new WorkspaceTypertGenerator(root);
  const artifacts = generator.generateContributors();
  writeWorkspaceArtifacts(root, artifacts);
  return artifacts;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const artifacts = generateTypertArtifacts();
  console.log(
    `typert artifacts: ${artifacts.length}` +
      (artifacts.length === 0 ? '' : ` (${artifacts.map((item) => item.packageRoot).join(', ')})`),
  );
}
