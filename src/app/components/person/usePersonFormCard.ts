import * as React from 'react';
import { createBirthPlaceModal, type BirthPlaceModalController, type BirthPlaceSelection } from '../../contexts/WorkspaceModalContext';
import { getBirthTimeDropdownOptions, getTrueSolarTimeHintLabel, setActiveCaseId, savePersonalCase, type PersonalCase, type PersonalCaseSaveDraft } from '../../../web/workspace/cases-store';
import { isCaseChinaDstApplicable, listCaseBirthRepeatedOffsets, selectRepeatedCivilTimeOffset, validatePersonalCase } from '../../../web/workspace/case-birth';
import { isOverseasZone } from '../../../web/global-time';
import { loadGlobalRules, patchGlobalTimeRules } from '../../../web/web-settings';
import { type SegmentedOption } from '../../../components/ui/segmented-control';
import { buildBirthWheelColumns } from './birth-wheel-columns';
import { copyPersonDraft, deriveInputMode, makeBirthClockPatch, normalizeInitialPerson, openingCaseSnapshot, openCasePickerModal, resolveClockFromTimeIndex, type PersonFormCardHandle, type PersonInputMode } from './person-form-helpers';
import type { PersonFormCardProps } from './PersonFormCard';

export function applyBirthPlaceSelection(previous: PersonalCase, selection: BirthPlaceSelection): PersonalCase {
  const timeZoneId = selection.timeZoneId || undefined;
  const { displayName: birthPlace, provinceId, provinceName, cityId, cityName, districtId, districtName, longitude, latitude } = selection;
  const timezone = timeZoneId
    ? timeZoneId === previous.timeZoneId ? previous.timezone : undefined
    : selection.timezone ?? (previous.timeZoneId ? undefined : previous.timezone);
  const clearChinaDst = Boolean(timeZoneId) || (timezone !== undefined && Math.abs(timezone - 8) > 1e-6);
  const clockPatch = previous.birthHour === '' || previous.birthMinute === ''
    ? (() => {
        const { hour, minute } = resolveClockFromTimeIndex(previous.timeIndex);
        return makeBirthClockPatch(hour, minute);
      })()
    : {};
  return {
    ...previous,
    ...clockPatch,
    birthPlace,
    provinceId,
    provinceName,
    cityId,
    cityName,
    districtId,
    districtName,
    longitude,
    latitude,
    timezone,
    timeZoneId,
    useTrueSolarTime: true,
    ...(clearChinaDst ? { applyChinaDst: undefined } : {}),
  };
}

export function usePersonFormCard({
  role = 'self', initialCase, forcePreciseBirthPlace = false, allowUnknownTime = true, allowPillarsMode = true,
  defaultSaveToCase = false, className, birthPlaceModal, onRequestCasePicker, onChange,
}: PersonFormCardProps, ref: React.ForwardedRef<PersonFormCardHandle>) {
  const forcePrecise = Boolean(forcePreciseBirthPlace);
  const [person, setPersonState] = React.useState(() => normalizeInitialPerson(initialCase, forcePrecise));
  const [inputMode, setInputModeState] = React.useState(() => deriveInputMode(person));
  const [saveToCase, setSaveToCaseState] = React.useState(defaultSaveToCase);
  const [preciseMode, setPreciseMode] = React.useState(() => hasPreciseBirthFields(person, forcePrecise));
  const [wheelOpen, setWheelOpen] = React.useState(false);
  const [personRevision, setPersonRevision] = React.useState(0);
  const [wheelDraft, setWheelDraft] = React.useState<string[]>([]);
  const [wheelQuickText, setWheelQuickText] = React.useState('');

  const personRef = React.useRef(person);
  const [initialBaseCase] = React.useState(() => openingCaseSnapshot(initialCase, person));
  const loadedCaseRef = React.useRef(initialBaseCase);
  const getDraft = () => copyPersonDraft(personRef.current, {}, loadedCaseRef.current);
  const caseInput = () => {
    const draft = personRef.current;
    const base = loadedCaseRef.current;
    if (!base) return draft;
    // Optional values cleared in the form can be absent after a remount.
    const cleared = (Object.keys(base) as (keyof PersonalCase)[]).filter((key) => !Object.hasOwn(draft, key));
    return { ...draft, ...Object.fromEntries(cleared.map((key) => [key, undefined])) };
  };
  const inputModeRef = React.useRef(inputMode);
  const saveToCaseRef = React.useRef(saveToCase);

  const getSaveDraft = (): PersonalCaseSaveDraft => ({
    input: caseInput(),
    baseCase: loadedCaseRef.current,
    validation: {
      label: role === 'partner' ? '命主二' : '命主一',
      forcePreciseBirthPlace: forcePrecise,
      allowUnknownTime,
      inputMode: inputModeRef.current,
    },
  });

  const applySavedCase = (saved: PersonalCase) => {
    loadedCaseRef.current = structuredClone(saved);
    const next = { ...saved };
    personRef.current = next;
    setPersonState(next);
  };

  const ownedModalRef = React.useRef<BirthPlaceModalController | null>(null);
  React.useEffect(() => {
    return () => {
      ownedModalRef.current?.destroy();
      ownedModalRef.current = null;
    };
  }, []);

  const getPlaceModal = () => birthPlaceModal ?? (ownedModalRef.current ??= createBirthPlaceModal());

  const commitPerson = (
    nextPerson: PersonalCase,
    nextMode: PersonInputMode = inputModeRef.current,
    nextSave: boolean = saveToCaseRef.current,
    emitChange = true,
  ) => {
    const previous = personRef.current;
    if (emitChange && !nextPerson.reverseSource && nextPerson.id === previous.id && nextPerson.birthTimeKind === previous.birthTimeKind &&
        (nextPerson.birthHour !== previous.birthHour || nextPerson.birthMinute !== previous.birthMinute ||
          nextPerson.birthSecond !== previous.birthSecond || nextPerson.timeIndex !== previous.timeIndex)) {
      nextPerson = { ...nextPerson, birthTimeKind: undefined };
    }
    if (emitChange && previous.reverseSource && !nextPerson.reverseSource && !nextPerson.timeReverseBirthRange &&
        nextPerson.birthTimeKind === 'candidate-midpoint') {
      nextPerson = { ...nextPerson, birthTimeKind: undefined, birthHour: '', birthMinute: '', birthSecond: '', timeIndex: 'unknown' };
    }
    if (emitChange && previous.timeReverseBirthRange && nextPerson.timeReverseBirthRange === previous.timeReverseBirthRange &&
        (['year', 'month', 'day', 'calendar', 'isLeapMonth', 'birthHour', 'birthMinute', 'birthSecond',
          'timeIndex', 'birthTimeKind', 'birthPlace', 'timezone', 'timeZoneId', 'applyChinaDst', 'longitude', 'latitude',
          'useTrueSolarTime', 'reverseSource'] as const).some((key) => nextPerson[key] !== previous[key])) {
      nextPerson = { ...nextPerson, timeReverseBirthRange: undefined,
        birthTimeKind: nextPerson.birthTimeKind === 'candidate-midpoint' ? undefined : nextPerson.birthTimeKind };
    }
    if (nextPerson.applyChinaDst && !isCaseChinaDstApplicable(nextPerson)) {
      nextPerson = { ...nextPerson, applyChinaDst: undefined };
    }
    personRef.current = nextPerson;
    inputModeRef.current = nextMode;
    saveToCaseRef.current = nextSave;
    setPersonState(nextPerson);
    setInputModeState(nextMode);
    setSaveToCaseState(nextSave);
    if (emitChange) onChange?.(nextPerson, { inputMode: nextMode, saveToCase: nextSave });
  };

  const replacePerson = (next: Partial<PersonalCase>, emitChange = false) => {
    const replacement = normalizeInitialPerson(next, forcePrecise);
    loadedCaseRef.current = openingCaseSnapshot(next, replacement);
    setPreciseMode(hasPreciseBirthFields(replacement, forcePrecise));
    commitPerson(replacement, deriveInputMode(replacement), saveToCaseRef.current, false);
    setPersonRevision((value) => value + 1);
    if (emitChange) onChange?.(replacement, { inputMode: inputModeRef.current, saveToCase: saveToCaseRef.current });
  };

  const stripReverse = (p: PersonalCase): PersonalCase =>
    p.reverseSource ? { ...p, reverseSource: null } : p;

  React.useImperativeHandle(
    ref,
    () => ({
      getPerson: getDraft,
      setPerson: (next) => replacePerson(next),
      updatePerson: (patch) => commitPerson({ ...personRef.current, ...patch }),
      getInputMode: () => inputModeRef.current,
      setInputMode: (mode) => {
        inputModeRef.current = mode;
        setInputModeState(mode);
      },
      shouldSaveToCase: () => saveToCaseRef.current,
      setSaveToCase: (save) => commitPerson(personRef.current, inputModeRef.current, save, false),
      validate: () => validatePersonalCase(personRef.current, getSaveDraft().validation),
      getSaveDraft,
      applySavedCase,
      saveToCasesStore: () => {
        const cur = personRef.current;
        const { input, baseCase, validation } = getSaveDraft();
        const saved = savePersonalCase(input, cur.isTemporary ? undefined : cur.id, baseCase, validation);
        applySavedCase(saved);
        return saved;
      },
    }),
    [allowUnknownTime, forcePrecise, onChange, role],
  );

  const applySelectedCase = (selected: Partial<PersonalCase>, isTemporary: boolean) => {
    if (role === 'self') setActiveCaseId(isTemporary || !selected.id ? null : selected.id);
    replacePerson(selected, true);
  };

  const handleOpenPickerDialog = () => {
    if (onRequestCasePicker) {
      onRequestCasePicker(role, applySelectedCase);
      return;
    }
    openCasePickerModal({
      roleLabel: role === 'partner' ? '命主二' : '命主一',
      activeCaseId: personRef.current.isTemporary ? null : personRef.current.id,
      allowTemporaryOption: role === 'self',
      onSelect: applySelectedCase,
    });
  };

  const handleOpenPlaceModal = () => {
    const savedTime = typeof localStorage !== 'undefined' ? loadGlobalRules().time : null;
    const isPersonOverseas = isOverseasZone({ timeZoneId: personRef.current.timeZoneId, timezone: personRef.current.timezone });
    getPlaceModal().open({
      purpose: 'birth',
      initialRegion: isPersonOverseas ? 'overseas' : (savedTime?.defaultTimeRegion ?? 'domestic'),
      initialPlace: personRef.current.birthPlace || savedTime?.defaultPlaceDisplayName,
      initialDistrictId: personRef.current.districtId,
      onConfirm: (selection: BirthPlaceSelection) => {
        const previous = personRef.current;
        const timeZoneId = selection.timeZoneId || undefined;
        if (typeof localStorage !== 'undefined') {
          const overseas = Boolean(selection.isOverseas || isOverseasZone({ timezone: selection.timezone, timeZoneId }));
          void patchGlobalTimeRules({
            defaultTimeRegion: overseas ? 'overseas' : 'domestic',
            defaultPlaceDisplayName: selection.displayName,
            defaultPlaceLongitude: selection.longitude,
            defaultPlaceLatitude: selection.latitude,
            defaultPlaceTimezone: selection.timezone ?? 8,
            defaultPlaceTimeZoneId: timeZoneId ?? '',
            defaultTimeStandard: 'true-solar',
            defaultBirthUseTrueSolar: true,
          });
        }
        commitPerson(applyBirthPlaceSelection(previous, selection));
      },
    });
  };

  const modeOptions: SegmentedOption<PersonInputMode>[] = [
    { label: '公历', value: 'solar' },
    { label: '农历', value: 'lunar' },
    ...(allowPillarsMode ? [{ label: '四柱', value: 'pillars' as const }] : []),
  ];

  const isLunar = person.calendar === 'lunar';
  const useTrueSolarTime = forcePrecise || Boolean(person.useTrueSolarTime);
  const effectivePreciseMode = forcePrecise || preciseMode;
  const trueSolarHint = getTrueSolarTimeHintLabel(person.birthHour, person.birthMinute);
  const dropdownOptions = getBirthTimeDropdownOptions(allowUnknownTime);
  const candidateMidpoint = person.birthTimeKind === 'candidate-midpoint';
  const birthTimeLabel = candidateMidpoint ? '候选区间中点（估算）' : '精准时分';
  const currentTimeSelectValue = String(person.timeIndex);
  const repeatedOffsets = React.useMemo(() => listCaseBirthRepeatedOffsets(person), [person]);
  const selectedRepeatedOffset = selectRepeatedCivilTimeOffset(repeatedOffsets, person.timezone);
  const canApplyChinaDst = React.useMemo(() => isCaseChinaDstApplicable(person), [person]);
  const openBirthWheelPicker = () => {
    setWheelDraft([
      String(Math.min(2100, Math.max(1900, Number(person.year) || 1995))),
      String(Math.min(12, Math.max(1, Number(person.month) || 1))),
      String(Math.min(31, Math.max(1, Number(person.day) || 1))),
    ]);
    setWheelQuickText('');
    setWheelOpen(true);
  };

  const confirmWheelPicker = (picked: string[]) => {
    const [year = '1995', month = '1', day = '1'] = picked;
    commitPerson({ ...stripReverse(personRef.current), year, month, day });
    setWheelOpen(false);
  };
  const wheelYear = wheelDraft[0] ?? person.year;
  const wheelMonth = wheelDraft[1] ?? person.month;
  const wheelColumns = React.useMemo(
    () => buildBirthWheelColumns({ year: wheelYear, month: wheelMonth }, [], isLunar),
    [wheelYear, wheelMonth, isLunar],
  );

  const birthDateDisplay = `${isLunar ? (person.isLeapMonth ? '农历闰' : '农历') : '公历'} ${
    person.year || '----'
  }-${String(person.month || '').padStart(2, '0') || '--'}-${
    String(person.day || '').padStart(2, '0') || '--'
  }`;

  const surfaceClasses = ['workspace-ui-form-surface', role === 'partner' && 'is-second-person', className].filter(Boolean).join(' ');
  return {
    surfaceClasses, handleOpenPickerDialog, person, commitPerson, personRef, inputMode, modeOptions, personRevision, isLunar, stripReverse, openBirthWheelPicker, birthDateDisplay, birthTimeLabel, candidateMidpoint, trueSolarHint, useTrueSolarTime, preciseMode: effectivePreciseMode, setPreciseMode, currentTimeSelectValue, dropdownOptions, repeatedOffsets, selectedRepeatedOffset, canApplyChinaDst, handleOpenPlaceModal, forcePrecise, getDraft, saveToCase, inputModeRef, wheelOpen, wheelColumns, wheelDraft, wheelQuickText, setWheelQuickText, setWheelDraft, confirmWheelPicker, setWheelOpen,
  };
}

export function hasPreciseBirthFields(person: Partial<PersonalCase>, forcePrecise = false): boolean {
  return Boolean(
    forcePrecise
    || person.useTrueSolarTime
    || (String(person.birthHour ?? '').trim() !== '' && String(person.birthMinute ?? '').trim() !== '')
    || String(person.birthPlace ?? '').trim() !== ''
    || String(person.timeZoneId ?? '').trim() !== ''
    || Number.isFinite(person.longitude)
    || Number.isFinite(person.latitude)
    || person.timeReverseBirthRange
    || person.birthTimeKind === 'candidate-midpoint',
  );
}
