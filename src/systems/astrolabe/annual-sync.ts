/** Keep one aspect for each shared transit body before filling the remaining slots. */
export function selectAnnualSyncAspects<T extends Record<string, unknown>>(
  aspects: readonly T[], sharedBodies: readonly string[], limit: number,
): T[] {
  const required = new Set(sharedBodies.map((name) => aspects.find((aspect) => aspect.transitName === name)));
  required.delete(undefined);
  let remaining = Math.max(0, limit - required.size);
  return aspects.filter((aspect) => {
    if (required.has(aspect)) return true;
    if (remaining === 0) return false;
    remaining--;
    return true;
  });
}
