import type { AsyncGenerationToken } from '../../lib/async-generation';
import {
  compatibilityRecordRevision,
  getCompatibilityRecordById,
  getPersonalCaseById,
  isSamePersonalCaseRevision,
  type PersonalCase,
} from '../../web/workspace/cases-store';
import type { ResultPageContext, ResultPublicationContext, ResultViewState } from '../components/result/result-state';
import type { ActiveResultMeta, buildCompatibilityRestoreContext } from '../workspace-result-restore';
import { loadResultSnapshot, type ParsedWorkspaceLocation } from '../workspace-router';
import type { CompatibilityResultContext, CompatibilityResultSnapshot } from './useWorkspaceResultActions';

export interface PendingCaseOpen {
  generation: AsyncGenerationToken;
  context: ResultPageContext;
  finish?: () => void;
  replacementPerson?: PersonalCase;
}

export function enrichCompatibilityOpenContext(
  ctx: ResultPublicationContext,
  activeMeta: ActiveResultMeta,
): ResultPublicationContext {
  const record = ctx.mode === 'compatibility' && activeMeta.mode === 'compatibility'
    ? getCompatibilityRecordById(activeMeta.recordId)
    : undefined;
  if (record && (ctx as CompatibilityResultContext).compatibilityRecordRevision === undefined) {
    return {
      ...ctx,
      compatibilityRecordRevision: compatibilityRecordRevision(record),
    } as CompatibilityResultContext;
  }
  return ctx;
}

export function resolveCompatibilityRestoreOpenContext(
  ctx: ResultPublicationContext,
  parsed: ParsedWorkspaceLocation,
  viewState: ResultViewState | undefined,
  refreshCompatibility: boolean,
  buildContext: typeof buildCompatibilityRestoreContext,
): ResultPublicationContext {
  const record = getCompatibilityRecordById(parsed.resultRef?.recordId);
  const saved = ctx.initialResult && typeof window !== 'undefined'
    ? loadResultSnapshot(window.history.state?.mingyuResultEntryId) as CompatibilityResultSnapshot | null
    : null;
  if (record) {
    const revision = compatibilityRecordRevision(record);
    if (refreshCompatibility || (ctx.initialResult && saved?.compatibilityRecordRevision !== revision)) {
      const current = buildContext(record);
      ctx = { ...current, activeMethod: ctx.activeMethod, viewState: ctx.viewState };
    }
    ctx = { ...ctx, compatibilityRecordRevision: revision } as CompatibilityResultContext;
  }
  const view = viewState ?? ctx.viewState;
  return view && !ctx.initialResult
    ? { ...ctx, viewState: { ...view, relationship: ctx.compatibilityRelationship } }
    : ctx;
}

export function attachPersonalCasePublishGuard(
  pending: PendingCaseOpen,
  isCurrent: () => boolean,
  getPending: () => PendingCaseOpen | null,
): void {
  const person = pending.context.person;
  if (!person || person.isTemporary || person.id === 'temporary') return;
  const context: ResultPublicationContext = {
    ...pending.context,
    canPublishResult: () => {
      if (getPending() !== pending) return undefined;
      if (!isCurrent()) return false;
      const latest = getPersonalCaseById(person.id);
      if (!latest) return undefined;
      if (isSamePersonalCaseRevision(latest, person)) return true;
      pending.replacementPerson = latest;
      return false;
    },
  };
  pending.context = context;
}

export function verifyPendingPersonalCaseForPublish(
  pending: PendingCaseOpen,
  owner: ResultPublicationContext | undefined,
): { ok: boolean; deleted?: boolean } {
  const person = pending.context.person;
  const savedPerson = Boolean(owner && person && !person.isTemporary && person.id !== 'temporary');
  if (!savedPerson || !person) return { ok: true };
  const latest = getPersonalCaseById(person.id);
  if (latest && isSamePersonalCaseRevision(latest, person)) return { ok: true };
  if (latest) {
    pending.replacementPerson = latest;
    return { ok: false };
  }
  return { ok: false, deleted: true };
}
