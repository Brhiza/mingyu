import type { SynastryRelationship } from '../systems/focus-presets';
import { upsertCompatibilityRecord, withCaseRecordsWriteLock, type PersonalCase } from '../web/workspace/cases-store';
import type { CompatibilityChartTabId } from '../web/workspace/chart-tabs';
import type { buildCompatibilityChartPayload } from '../web/workspace/chart-payloads';

export async function saveCompatibilityChart(
  buildPayload: typeof buildCompatibilityChartPayload,
  person: PersonalCase,
  partner: PersonalCase,
  method: CompatibilityChartTabId,
  question: string,
  relationship: SynastryRelationship,
) {
  const payload = buildPayload(person, partner, method, question, { relationship });
  try {
    return await withCaseRecordsWriteLock(() => upsertCompatibilityRecord(person, partner, {
      method, question, relationship, inputJson: JSON.stringify(payload),
    }));
  } catch {
    // The store reports the write failure. The current chart can still open.
    return undefined;
  }
}
