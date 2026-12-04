import * as React from 'react';
import { createBirthPlaceModal, type BirthPlaceModalController, type BirthPlaceSelection } from '../../contexts/WorkspaceModalContext';
import { BIRTH_TIME_OPTIONS, getBirthTimeDropdownOptions, getTrueSolarTimeHintLabel, setActiveCaseId, savePersonalCase, type PersonalCase, type PersonalCaseSaveDraft } from '../../../web/workspace/cases-store';
import { validatePersonalCase } from '../../../web/workspace/case-birth';
import { type SegmentedOption } from '../../../components/ui/segmented-control';
import { buildBirthWheelColumns } from './birth-wheel-columns';
import { copyPersonDraft, deriveInputMode, emptyBirthClock, makeBirthClockPatch, normalizeInitialPerson, openingCaseSnapshot, openCasePickerModal, type PersonFormCardHandle, type PersonInputMode } from './person-form-helpers';
import type { PersonFormCardProps } from './PersonFormCard';

export function usePersonFormCard({
  role = 'self', initialCase, forcePreciseBirthPlace = false, allowUnknownTime = true, allowPillarsMode = true,
  defaultSaveToCase = false, className, birthPlaceModal, onRequestCasePicker, onChange,
}: PersonFormCardProps, ref: React.ForwardedRef<PersonFormCardHandle>) {
  const forcePrecise = Boolean(forcePreciseBirthPlace);
  const [person, setPersonState] = React.useState(() => normalizeInitialPerson(initialCase, forcePrecise));
  const [inputMode, setInputModeState] = React.useState(() => deriveInputMode(person));
  const [saveToCase, setSaveToCaseState] = React.useState(defaultSaveToCase);
  const [wheelOpen, setWheelOpen] = React.useState(false);
  const [personRevision, setPersonRevision] = React.useState(0);
  const [manualDateMode, setManualDateMode] = React.useState(false);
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
    if (emitChange && nextPerson.id === previous.id && nextPerson.birthTimeKind === previous.birthTimeKind &&
        (nextPerson.birthHour !== previous.birthHour || nextPerson.birthMinute !== previous.birthMinute ||
          nextPerson.birthSecond !== previous.birthSecond || nextPerson.timeIndex !== previous.timeIndex)) {
      nextPerson = { ...nextPerson, birthTimeKind: undefined };
    }
    if (emitChange && previous.timeReverseBirthRange && nextPerson.timeReverseBirthRange === previous.timeReverseBirthRange &&
        (['year', 'month', 'day', 'calendar', 'isLeapMonth', 'birthHour', 'birthMinute', 'birthSecond',
          'timeIndex', 'birthTimeKind', 'birthPlace', 'timezone', 'timeZoneId', 'longitude', 'latitude',
          'useTrueSolarTime', 'reverseSource'] as const).some((key) => nextPerson[key] !== previous[key])) {
      nextPerson = { ...nextPerson, timeReverseBirthRange: undefined,
        birthTimeKind: nextPerson.birthTimeKind === 'candidate-midpoint' ? undefined : nextPerson.birthTimeKind };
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
    getPlaceModal().open({
      purpose: 'birth',
      initialPlace: personRef.current.birthPlace,
      initialDistrictId: personRef.current.districtId,
      onConfirm: (selection: BirthPlaceSelection) => {
        const previous = personRef.current;
        const timeZoneId = selection.timeZoneId || undefined;
        const { displayName: birthPlace, provinceId, provinceName, cityId, cityName, districtId, districtName, longitude, latitude } = selection;
        const timezone = timeZoneId
          ? timeZoneId === previous.timeZoneId ? previous.timezone : undefined
          : selection.timezone ?? (previous.timeZoneId ? undefined : previous.timezone);
        commitPerson({ ...previous, birthPlace, provinceId, provinceName, cityId, cityName, districtId,
          districtName, longitude, latitude, timezone, timeZoneId });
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
  const trueSolarHint = getTrueSolarTimeHintLabel(person.birthHour, person.birthMinute);
  const dropdownOptions = getBirthTimeDropdownOptions(allowUnknownTime);
  const candidateMidpoint = person.birthTimeKind === 'candidate-midpoint';
  const birthTimeLabel = candidateMidpoint ? '候选区间中点（估算）' : '精准时分（选填）';
  const currentTimeSelectValue = String(person.timeIndex);
  const openBirthWheelPicker = () => {
    const date = [
      String(Math.min(2100, Math.max(1900, Number(person.year) || 1995))),
      String(Math.min(12, Math.max(1, Number(person.month) || 1))),
      String(Math.min(31, Math.max(1, Number(person.day) || 1))),
    ];
    const time = useTrueSolarTime
      ? [(person.birthHour || '12').padStart(2, '0'), (person.birthMinute || '00').padStart(2, '0')]
      : [currentTimeSelectValue || '6'];
    setWheelDraft([...date, ...time]);
    setWheelQuickText('');
    setWheelOpen(true);
  };

  const confirmWheelPicker = (picked: string[]) => {
    const [year = '1995', month = '1', day = '1', fourth = '6', fifth = '00'] = picked;
    const base = { ...stripReverse(personRef.current), year, month, day };
    if (useTrueSolarTime) {
      commitPerson({ ...base, ...makeBirthClockPatch(fourth.padStart(2, '0'), fifth.padStart(2, '0')) });
    } else {
      const timeIndex = fourth === 'unknown' || fourth === '' ? fourth : Number(fourth);
      commitPerson({ ...base, ...emptyBirthClock, timeIndex });
    }
    setWheelOpen(false);
  };
  const wheelColumns = buildBirthWheelColumns(person, wheelDraft, isLunar, useTrueSolarTime, allowUnknownTime);

  function formatWheelTime() {
    if (useTrueSolarTime || candidateMidpoint) {
      return person.birthHour !== '' && person.birthMinute !== ''
        ? `${person.birthHour.padStart(2, '0')}:${person.birthMinute.padStart(2, '0')}${candidateMidpoint ? '（中点估算）' : ''}`
        : '精准时间';
    }
    if (person.timeIndex === 'unknown') return '未知时辰';
    if (person.timeIndex === '') return '选择时辰';
    return BIRTH_TIME_OPTIONS[Number(person.timeIndex)]?.label ?? '选择时辰';
  }

  const mobileDateDisplay = `${isLunar ? (person.isLeapMonth ? '农历闰' : '农历') : '公历'} ${
    person.year || '----'
  }-${String(person.month || '').padStart(2, '0') || '--'}-${
    String(person.day || '').padStart(2, '0') || '--'
  } · ${formatWheelTime()}`;

  const surfaceClasses = ['workspace-ui-form-surface', role === 'partner' && 'is-second-person', className].filter(Boolean).join(' ');
  return {
    surfaceClasses, handleOpenPickerDialog, person, commitPerson, personRef, inputMode, modeOptions, personRevision, isLunar, stripReverse, setManualDateMode, manualDateMode, openBirthWheelPicker, mobileDateDisplay, birthTimeLabel, candidateMidpoint, trueSolarHint, useTrueSolarTime, currentTimeSelectValue, dropdownOptions, handleOpenPlaceModal, forcePrecise, getDraft, saveToCase, inputModeRef, wheelOpen, wheelColumns, wheelDraft, wheelQuickText, setWheelQuickText, setWheelDraft, confirmWheelPicker, setWheelOpen,
  };
}
