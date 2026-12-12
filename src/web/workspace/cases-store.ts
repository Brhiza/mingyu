import { createDivinationStore } from './cases-store-divination';

/**
 * 工作台本地存储读写统一导出门面（拆分自原 cases-store）。
 * 拆分模块：`cases-store-shared`、`cases-store-personal`、`cases-store-compat`、`cases-store-divination`。
 */
export { BIRTH_TIME_OPTIONS, MAX_DIVINATION_RECORDS, buildBirthText, caseRowId, createDefaultPersonalCase, decodeCompatibilityRecord, decodeHistoryInput, enrichPlaceCoordinates, ensureCaseLocationResolverLoaded, formatBirthTimeText, formatCaseBirthSummary, formatCaseLifeEventsForPrompt, formatCaseSummary, getBirthTimeDropdownOptions, getTimeIndexFromClock, getTrueSolarTimeHintLabel, normalizeCaseLifeEvents, normalizeTimeIndex, type BaziReversePillars, type BaziReverseSource, type BirthTimeDropdownOption, type CaseLifeEvent, type CompatibilityRecord, type CompatibilityViewState, type PersonalCase, type ShichenOption, type TimeIndexValue } from './case-codec';
export { extractSummaryTitleFromResult, hasRenderableDivinationResult, type DivinationRecord } from './divination-codec';

export {
  CASES_STORE_EVENT, HISTORY_RECORDS_EVENT, PERSONAL_CASE_DELETED_ERROR,
  PersonalCaseCapacityError, PersonalCaseConflictError, PersonalCaseWriteError,
  withCaseRecordsWriteLock, type CaseSortMode,
} from './cases-store-shared';

export {
  clampNumericField, deletePersonalCase, getActiveCaseId,
  getActiveOrTemporaryCase, getPersonalCaseById, isSamePersonalCaseRevision,
  loadPersonalCases, loadStoredTemporaryCase, loadTemporaryCase,
  readStoredPersonalCaseAvailability, readStoredPersonalCaseRows, savePersonalCase, savePersonalCaseDrafts,
  savePersonalCaseTargets, saveTemporaryCase, setActiveCaseId, sortPersonalCases, togglePersonalCasePin,
  trySaveTemporaryCase, upsertPersonalCase, writePersonalCaseRows, type PersonalCaseSaveDraft,
} from './cases-store-personal';

export {
  compatibilityRecordRevision, deleteCompatibilityRecord, getCompatibilityRecordById,
  loadCompatibilityRecords, persistCompatibilityRecords, updateCompatibilityRecordViewState, upsertCompatibilityRecord,
} from './cases-store-compat';

export type { HistoryStoreOpsBridge } from './cases-store-divination';

const divinationStore = createDivinationStore();

export const {
  deleteDivinationRecord,
  ensureDivinationHistoryReady,
  exportAllDivinationRecordsForBackup,
  hasAuthoritativeDivinationHistory,
  importDivinationRecords,
  loadDivinationRecordResult,
  loadDivinationRecordResultAtRevision,
  loadDivinationRecords,
  onCasesStoreChange,
  saveDivinationRecord,
} = divinationStore;
