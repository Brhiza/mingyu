import { sameJsonValue } from '../../core/json-value';
import {
  INVALID_CASE_TIME_ZONE_MESSAGE, resolveCaseBirthClock, validatePersonalCase, validatePersonalCaseCivilClock,
  type ValidatePersonalCaseOptions,
} from './case-birth-validation';
import { buildBirthText, createDefaultPersonalCase, hasInvalidCaseTimeZone, type PersonalCase } from './case-codec';
import { DEFAULT_CASE_NAME, PersonalCaseConflictError, generateId, nextCaseVersion } from './cases-store-shared';

export interface PersonalCaseSaveDraft {
  input: Partial<PersonalCase>;
  baseCase?: PersonalCase | null;
  validation?: ValidatePersonalCaseOptions;
}

export type CaseDrafts = readonly [PersonalCaseSaveDraft, ...PersonalCaseSaveDraft[]];

const DERIVED_CASE_FIELDS = new Set<keyof PersonalCase>([
  'id', 'createdAt', 'updatedAt', 'lastUsedAt', 'isTemporary', 'birthText', 'generatedName',
]);

const CASE_EDIT_GROUPS = [
  ['calendar', 'year', 'month', 'day', 'isLeapMonth'],
  ['birthTimeKind', 'timeIndex', 'birthHour', 'birthMinute', 'birthSecond', 'useTrueSolarTime', 'applyChinaDst', 'timezone', 'timeZoneId', 'longitude', 'latitude'],
] as const satisfies readonly (readonly (keyof PersonalCase)[])[];

function resolveAvailableCaseName(existingCases: readonly PersonalCase[]): string {
  const used = new Set(existingCases.map((item) => item.name.trim().toLowerCase()));
  let name = DEFAULT_CASE_NAME;
  for (let suffix = 2; used.has(name.toLowerCase()); suffix++) name = `${DEFAULT_CASE_NAME}${suffix}`;
  return name;
}

function caseChanges(input: Partial<PersonalCase>, base: PersonalCase): Partial<PersonalCase> {
  return Object.fromEntries((Object.keys(input) as (keyof PersonalCase)[])
    .filter((key) => !DERIVED_CASE_FIELDS.has(key) && !sameJsonValue(input[key], base[key]))
    .map((key) => [key, input[key]]));
}

function rejectCaseEditConflict(
  left: Partial<PersonalCase>, right: Partial<PersonalCase>, message = '存在冲突',
): void {
  const conflict = (field: string): never => {
    throw new PersonalCaseConflictError(`档案${field}${message}，请重新打开档案后重试。`);
  };
  for (const key of Object.keys(left) as (keyof PersonalCase)[]) {
    if (Object.hasOwn(right, key) && !sameJsonValue(left[key], right[key])) conflict(`字段「${key}」`);
  }
  for (const [index, group] of CASE_EDIT_GROUPS.entries()) {
    const mine = group.filter((key) => Object.hasOwn(left, key));
    const theirs = group.filter((key) => Object.hasOwn(right, key));
    if (mine.length && theirs.length && (mine.length !== theirs.length || mine.some((key) => !Object.hasOwn(right, key)))) {
      conflict(index === 0 ? '出生日期' : '出生时刻与地点');
    }
  }
}

const PLACE_FIELDS = [
  'birthPlace', 'provinceId', 'provinceName', 'cityId', 'cityName', 'districtId', 'districtName',
  'longitude', 'latitude', 'timezone', 'timeZoneId',
] as const satisfies readonly (keyof PersonalCase)[];

function personalCaseEdits(input: Partial<PersonalCase>, base: PersonalCase, existing: PersonalCase): Partial<PersonalCase> {
  const edits = caseChanges(input, base);
  if (PLACE_FIELDS.some((key) => Object.hasOwn(edits, key))) {
    for (const key of PLACE_FIELDS) {
      if (Object.hasOwn(input, key)) edits[key] = input[key] as never;
    }
  }
  // 地点解析模块异步就绪后重新解码的 existing 会补全空省市与经纬度，先对基线执行同样补全以免误判为跨标签页冲突。
  const enrichedBase = createDefaultPersonalCase(base);
  // Decoding can omit optional fields that were present in the opening revision.
  const live = { ...Object.fromEntries(Object.keys(enrichedBase).map((key) => [key, undefined])), ...existing };
  rejectCaseEditConflict(edits, caseChanges(live, enrichedBase), '已被其他标签页修改');
  return edits;
}

export function preparePersonalCase(
  drafts: CaseDrafts,
  retained: readonly PersonalCase[],
  existing?: PersonalCase,
): PersonalCase {
  let input = drafts[0].input;
  if (existing) {
    const edits = drafts.map(({ input, baseCase }) => baseCase?.id === existing.id
      ? personalCaseEdits(input, baseCase, existing)
      : drafts.length > 1 ? caseChanges(input, existing) : input);
    input = {};
    for (const changes of edits) {
      rejectCaseEditConflict(changes, input);
      input = { ...input, ...changes };
    }
  }

  const explicitName = (input.name ?? existing?.name ?? '').trim();
  const generatedName = input.name === undefined ? existing?.generatedName ?? !explicitName : !explicitName;
  const finalName = explicitName || existing?.name || resolveAvailableCaseName(retained);
  const latestCreation = retained.reduce((latest, person) => person.createdAt > latest ? person.createdAt : latest, '');
  const now = nextCaseVersion(existing?.updatedAt ?? latestCreation);

  const merged = {
    ...existing,
    ...input,
  };
  const candidate = createDefaultPersonalCase({
    ...merged,
    name: finalName,
    generatedName,
    isTemporary: false,
    updatedAt: now,
    lastUsedAt: now,
  });

  const invalidClock = candidate.birthTimeKind === 'exact' && resolveCaseBirthClock(candidate).kind !== 'exact' ||
    ([[candidate.birthHour, 24], [candidate.birthMinute, 60], [candidate.birthSecond, 60]] as const)
      .some(([part, limit]) => part !== '' && (!/^\d+$/.test(part) || Number(part) >= limit));
  const rejectCandidate = (message: string): never => {
    throw new PersonalCaseConflictError(existing ? `${message}请重新打开档案后重试。` : message);
  };
  for (const { validation } of drafts) {
    const checked = validatePersonalCase(candidate, validation);
    const message = hasInvalidCaseTimeZone(merged) ? INVALID_CASE_TIME_ZONE_MESSAGE
      : !checked.ok ? checked.message : invalidClock ? '出生时刻无效，请重新填写。' : undefined;
    if (message) rejectCandidate(message);
  }
  const civil = validatePersonalCaseCivilClock(candidate);
  if (!civil.ok) rejectCandidate(civil.message);

  return {
    ...candidate,
    id: existing?.id ?? generateId('case'),
    createdAt: existing?.createdAt ?? now,
    pinned: input.pinned !== undefined ? Boolean(input.pinned) : Boolean(existing?.pinned),
    birthText: buildBirthText(candidate),
  };
}
