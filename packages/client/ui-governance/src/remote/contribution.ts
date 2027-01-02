export async function loadGovernanceRemoteContribution(
  load: () => Promise<{ default: unknown }> = () =>
    import('@ontology-harness/governance-observability/remote'),
): Promise<unknown> {
  const { default: contribution } = await load();
  return contribution;
}
