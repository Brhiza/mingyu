import * as React from 'react';
import { DateField, Select } from '../../../components/ui/index';
import { cn } from '../../../lib/utils';
import {
  getActiveCaseId,
  loadPersonalCases,
  onCasesStoreChange,
  sortPersonalCases,
  type PersonalCase,
} from '../../../web/workspace/cases-store';
import {
  getCaseQuerentBackground,
  type QuerentBackground,
} from '../../../web/workspace/supplementary-info';
import { PromptSettingRow } from './PromptDeliveryPanel';

export type { QuerentBackground };
export { getCaseQuerentBackground };

export function readEligibleQuerentCases(): PersonalCase[] {
  return sortPersonalCases(loadPersonalCases(), 'recent').filter((item) => {
    const bg = getCaseQuerentBackground(item);
    return Boolean(bg.gender || bg.birthDate || bg.birthYear);
  });
}

const readActiveCaseId = () => getActiveCaseId() ?? '';

export function useQuerentCaseSelection() {
  const [cases, setCases] = React.useState<PersonalCase[]>(readEligibleQuerentCases);
  const [activeCaseId, setActiveCaseId] = React.useState<string>(readActiveCaseId);
  const [selectedCaseId, setSelectedCaseId] = React.useState<string>(() => {
    const id = readActiveCaseId();
    return id && readEligibleQuerentCases().some((item) => item.id === id) ? id : '';
  });
  const [manual, setManual] = React.useState<{ gender: '' | '男' | '女'; birthDate: string }>({
    gender: '',
    birthDate: '',
  });
  const prevActiveCaseIdRef = React.useRef(activeCaseId);

  React.useEffect(() => onCasesStoreChange(() => {
    const nextCases = readEligibleQuerentCases();
    const nextActiveId = readActiveCaseId();
    setCases(nextCases);
    setActiveCaseId(nextActiveId);
    setSelectedCaseId((prev) => (prev && !nextCases.some((item) => item.id === prev) ? '' : prev));
  }), []);

  React.useEffect(() => {
    if (activeCaseId === prevActiveCaseIdRef.current) return;
    prevActiveCaseIdRef.current = activeCaseId;
    setSelectedCaseId(activeCaseId && cases.some((item) => item.id === activeCaseId) ? activeCaseId : '');
  }, [activeCaseId, cases]);

  const selectedCase = selectedCaseId ? cases.find((item) => item.id === selectedCaseId) ?? null : null;
  const background: QuerentBackground = selectedCase
    ? getCaseQuerentBackground(selectedCase)
    : {
        gender: manual.gender,
        birthDate: manual.birthDate,
        birthYear: manual.birthDate ? manual.birthDate.slice(0, 4) : '',
      };

  return {
    cases,
    selectedCase,
    selectedCaseId: selectedCase?.id ?? '',
    setSelectedCaseId,
    manual,
    setManual,
    background,
  };
}

export interface PromptBackgroundControlProps {
  layout: 'inline' | 'rows';
  cases: readonly PersonalCase[];
  selectedCaseId: string;
  onSelectCaseId: (caseId: string) => void;
  gender: '' | '男' | '女';
  birthDate: string;
  birthYearFallback?: string;
  onChangeGender: (next: '' | '男' | '女') => void;
  onChangeBirthDate: (next: string) => void;
  testIdPrefix?: string;
}

/**
 * Shared querent case selector & optional manual gender/birthDate fallback for both desktop/foldable and mobile prompt panels.
 */
export function PromptBackgroundControl({
  layout,
  cases,
  selectedCaseId,
  onSelectCaseId,
  gender,
  birthDate,
  birthYearFallback,
  onChangeGender,
  onChangeBirthDate,
  testIdPrefix = 'live-dock',
}: PromptBackgroundControlProps) {
  const selectedCase = selectedCaseId ? cases.find((item) => item.id === selectedCaseId) ?? null : null;
  const caseOptions = React.useMemo(
    () => [
      { value: '', label: '不使用案例' },
      ...cases.map((item) => ({ value: item.id, label: `案例 · ${item.name}` })),
    ],
    [cases],
  );
  const yearFallback = birthYearFallback?.trim() || '';
  const datePlaceholder = yearFallback ? `${yearFallback}年（选填完整日期）` : '出生日期（选填）';
  const defaultPickerValue = yearFallback ? `${yearFallback}-01-01` : '1995-01-01';

  if (layout === 'rows') {
    return (
      <>
        {cases.length > 0 ? (
          <PromptSettingRow label="问测人案例">
            <Select
              size="sm"
              data-testid={`${testIdPrefix}-case-select`}
              aria-label="问测人案例"
              className="w-auto min-w-32 max-w-44 shrink-0"
              value={selectedCase?.id ?? ''}
              options={caseOptions}
              onValueChange={onSelectCaseId}
            />
          </PromptSettingRow>
        ) : null}
        {!selectedCase ? (
          <>
            <PromptSettingRow label="问测人性别">
              <div
                className="live-dock-gender-group inline-flex h-8 items-center gap-0.5 rounded-lg border border-border bg-muted p-0.5"
                role="group"
                aria-label="问测人性别（选填）"
              >
                {(['男', '女'] as const).map((value) => {
                  const active = gender === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onChangeGender(active ? '' : value)}
                      className={cn(
                        'inline-flex h-6.5 cursor-pointer items-center rounded-md px-2.5 text-xs font-semibold transition-colors',
                        active
                          ? 'bg-popover font-bold text-primary-strong shadow-xs'
                          : 'text-content-secondary hover:text-foreground',
                      )}
                    >
                      {value}
                    </button>
                  );
                })}
              </div>
            </PromptSettingRow>
            <PromptSettingRow label="出生日期">
              <DateField
                value={birthDate}
                onChange={onChangeBirthDate}
                placeholder={yearFallback ? `${yearFallback}年（选填）` : '选填'}
                ariaLabel="出生日期（选填）"
                className="live-dock-date-input w-auto"
                defaultPickerValue={defaultPickerValue}
                clearable
                compact
              />
            </PromptSettingRow>
          </>
        ) : null}
      </>
    );
  }

  return (
    <div className="live-dock-bg-bar grid gap-1.5">
      {cases.length > 0 ? (
        <Select
          size="sm"
          data-testid={`${testIdPrefix}-case-select`}
          aria-label="问测人案例"
          className="w-full"
          value={selectedCase?.id ?? ''}
          options={caseOptions}
          onValueChange={onSelectCaseId}
        />
      ) : null}
      {!selectedCase ? (
        <div className="live-dock-bg-row flex flex-wrap items-center gap-1.5">
          <div
            className="live-dock-gender-group inline-flex h-7 items-center rounded-md bg-muted p-0.5"
            role="group"
            aria-label="问测人性别（选填）"
          >
            {(['男', '女'] as const).map((value) => {
              const active = gender === value;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChangeGender(active ? '' : value)}
                  className={cn(
                    'live-dock-gender-pill inline-flex h-6 cursor-pointer items-center justify-center rounded-md px-2 py-0 text-xs leading-none',
                    active && 'is-active bg-popover text-primary-strong',
                  )}
                >
                  {value}
                </button>
              );
            })}
          </div>
          <DateField
            value={birthDate}
            onChange={onChangeBirthDate}
            placeholder={datePlaceholder}
            ariaLabel="出生日期（选填）"
            className="live-dock-date-input w-auto flex-none [&_.ui-date-trigger]:h-7 [&_.ui-date-trigger]:min-h-7 [&_.ui-date-trigger]:w-auto [&_.ui-date-trigger]:rounded-md [&_.ui-date-trigger]:py-0 [&_.ui-date-trigger]:text-xs"
            defaultPickerValue={defaultPickerValue}
            clearable
            compact
          />
        </div>
      ) : null}
    </div>
  );
}
