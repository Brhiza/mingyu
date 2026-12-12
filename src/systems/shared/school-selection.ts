/** Preserve the caller's order and evaluate each requested school once. */
export function selectedSchools<Id extends string>(schools?: readonly Id[]): Id[] {
  return [...new Set(schools ?? [])];
}
