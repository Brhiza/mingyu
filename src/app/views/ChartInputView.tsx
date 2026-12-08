import { sameJsonValue } from '../../core/json-value';
import { DesktopFormAction, FormFallback } from './workspace-form-controls';
import * as React from 'react';
import { Settings } from 'lucide-react';
import { Button, PageHeader, Select } from '../../components/ui/index';
import { cn } from '../../lib/utils';
import type { Method } from '../../method-meta';
import {
  SYNASTRY_RELATIONSHIP_OPTIONS,
  type SynastryRelationship,
} from '../../systems/focus-presets';
import type { createBirthPlaceModal } from '../contexts/WorkspaceModalContext';
import { formatFixedTimezoneOffset } from '../../systems/shared/civil-time';
import {
  INVALID_CASE_TIME_ZONE_MESSAGE,
  listCaseBirthRepeatedOffsets,
  selectRepeatedCivilTimeOffset,
} from '../../web/workspace/case-birth';
import {
  inspectPersonBirthCompleteness,
} from '../../web/workspace/birth-completeness';
import { saveTemporaryCase, type PersonalCase } from '../../web/workspace/cases-store';
import type { PersonalChartTabId } from '../../web/workspace/chart-tabs';
import { hasInvalidCaseTimeZone } from '../../web/workspace/case-codec';
import { WorkspaceSkeleton } from '../components/WorkspaceSkeleton';
import type { PersonFormSaveChoices, PersonFormWorkspaceHandle, PersonRole } from '../components/person/person-form-helpers';

const LazyPersonFormWorkspace = React.lazy(
  () => import('../components/person/PersonFormWorkspace'),
);
const BirthRangeScanPanel = React.lazy(() =>
  import('../components/BirthRangeScanPanel').then((m) => ({ default: m.BirthRangeScanPanel })),
);

export interface ChartInputViewProps {
  isCompatibilityMode: boolean;
  isRangeMode: boolean;
  activeMethod: Method;
  preferredPersonalChartTab: PersonalChartTabId;
  compatRelationship?: SynastryRelationship;
  onCompatRelationshipChange?: (next: SynastryRelationship) => void;
  seededPerson: PersonalCase;
  personalCases?: readonly PersonalCase[];
  partnerSeed?: Partial<PersonalCase>;
  compatibilitySaveChoices?: PersonFormSaveChoices;
  rangeScanContext: {
    person: PersonalCase;
    method: 'astrolabe-range' | 'qizheng-range';
  } | null;
  sharedPlaceModal: ReturnType<typeof createBirthPlaceModal>;
  personWorkspaceRef: React.RefObject<PersonFormWorkspaceHandle | null>;
  personFormReady: boolean;
  chartError: string | null;
  onSelectSingleMode: () => void;
  onSelectCompatMode: () => void;
  onOpenSettings: () => void;
  onOpenCaseChart?: (record: PersonalCase) => void;
  onBackFromRange: () => void;
  onRangeScanComplete: (
    rangeMethod: 'astrolabe-range' | 'qizheng-range',
    payload: Record<string, unknown>,
    result: unknown,
  ) => void;
  onRequestCasePicker: (
    role: PersonRole,
    applyCase: (person: PersonalCase, isTemporary: boolean) => void,
  ) => void;
  onOpenTimeReverse: (person: PersonalCase, role: PersonRole) => void;
  onOpenRangeScan: (person: PersonalCase, role: PersonRole) => void;
  onPartnerSeedChange: (partner: Partial<PersonalCase>) => void;
  onPersonFormReady: () => void;
  onSubmit: () => void;
}

export function ChartInputView({
  isCompatibilityMode,
  isRangeMode,
  activeMethod,
  preferredPersonalChartTab,
  compatRelationship = 'general',
  onCompatRelationshipChange,
  seededPerson,
  personalCases = [],
  partnerSeed,
  compatibilitySaveChoices,
  rangeScanContext,
  sharedPlaceModal,
  personWorkspaceRef,
  personFormReady,
  chartError,
  onSelectSingleMode,
  onSelectCompatMode,
  onOpenSettings,
  onOpenCaseChart,
  onBackFromRange,
  onRangeScanComplete,
  onRequestCasePicker,
  onOpenTimeReverse,
  onOpenRangeScan,
  onPartnerSeedChange,
  onPersonFormReady,
  onSubmit,
}: ChartInputViewProps) {
  const [liveSelf, setLiveSelf] = React.useState<PersonalCase>(seededPerson);
  const [livePartner, setLivePartner] = React.useState<Partial<PersonalCase> | undefined>(
    partnerSeed,
  );
  const initialTempSnapshotRef = React.useRef<PersonalCase | null>(null);

  React.useEffect(() => {
    initialTempSnapshotRef.current = null;
  }, [isCompatibilityMode]);

  React.useEffect(() => {
    setLiveSelf(seededPerson);
  }, [seededPerson]);

  React.useEffect(() => {
    const card = personWorkspaceRef?.current?.selfCard;
    if (!personFormReady || !card) return;
    const current = card.getPerson();
    if (!initialTempSnapshotRef.current && (current.isTemporary || current.id === 'temporary')) {
      initialTempSnapshotRef.current = structuredClone(current);
    }
    if (!seededPerson.isTemporary && seededPerson.id !== 'temporary' &&
        (current.isTemporary || current.id === 'temporary')) {
      const baseline = initialTempSnapshotRef.current;
      if (baseline && sameJsonValue({ ...current, createdAt: baseline.createdAt, updatedAt: baseline.updatedAt }, baseline)) {
        card.setPerson(seededPerson);
        initialTempSnapshotRef.current = null;
      }
    }
  }, [personFormReady, personWorkspaceRef, seededPerson]);

  React.useEffect(() => {
    setLivePartner(partnerSeed);
  }, [partnerSeed]);

  const people = isCompatibilityMode
    ? [{ role: 'self' as const, person: liveSelf }, { role: 'partner' as const, person: livePartner }]
    : [{ role: 'self' as const, person: liveSelf }];
  const invalidTimeZone = people.some(({ person }) => hasInvalidCaseTimeZone(person));
  const completeness = people.map(({ person }) => inspectPersonBirthCompleteness(person));
  const selfOffsets = React.useMemo(() => listCaseBirthRepeatedOffsets(liveSelf), [liveSelf]);
  const partnerOffsets = React.useMemo(() => livePartner ? listCaseBirthRepeatedOffsets(livePartner) : [], [livePartner]);
  const offsetFields = people.map(({ role, person }) => {
    const offsets = role === 'self' ? selfOffsets : partnerOffsets;
    return { role, offsets, selected: selectRepeatedCivilTimeOffset(offsets, person?.timezone) };
  }).filter(({ offsets }) => offsets.length > 0);
  const missing = [
    completeness.some((info) => !info.hasDate) ? '出生日期' : '',
    completeness.some((info) => !info.hasExactTime) ? '精准出生时间' : '',
    completeness.some((info) => !info.hasBirthPlace) ? '出生地' : '',
  ].filter(Boolean);
  const updatePeople = (state: { self: PersonalCase; partner?: PersonalCase }) => {
    setLiveSelf(state.self);
    if (state.self.isTemporary) saveTemporaryCase(state.self);
    if (state.partner) {
      setLivePartner(state.partner);
      onPartnerSeedChange(state.partner);
    }
  };

  return (
    <div
      className={cn(
        'workspace-ui-screen workspace-input-page mx-auto grid w-full min-w-0 grid-cols-1 gap-3 max-[679px]:gap-1.5',
        isCompatibilityMode ? 'is-wide is-compatibility' : 'is-narrow max-w-[var(--workspace-canvas-form,760px)]',
      )}
    >
      <PageHeader
        title="命盘排盘"
        tabsAriaLabel="排盘模式切换"
        activeTab={isCompatibilityMode ? 'compat' : 'single'}
        tabs={[
          { id: 'single', label: '单人排盘' },
          { id: 'compat', label: '双人合盘' },
        ]}
        onTabChange={(nextMode) => {
          if (nextMode === 'compat') {
            onSelectCompatMode();
          } else {
            onSelectSingleMode();
          }
        }}
        rightSlot={<DesktopFormAction icon={Settings} decorative={false} onClick={onOpenSettings}>排盘偏好</DesktopFormAction>}
      />

      {isRangeMode ? (
        <BirthRangeScanPanel
          birthPlaceModal={sharedPlaceModal}
          initialMethod={
            activeMethod === 'qizheng-range'
              ? 'qizheng-range'
              : rangeScanContext?.method ??
                (preferredPersonalChartTab === 'qizheng' ? 'qizheng-range' : 'astrolabe-range')
          }
          initialPerson={rangeScanContext?.person ?? seededPerson}
          onBack={onBackFromRange}
          onScanComplete={onRangeScanComplete}
        />
      ) : (
        <>
          {!isCompatibilityMode && personalCases.length > 0 && onOpenCaseChart ? (
            <div
              data-testid="chart-quick-cases"
              className="flex min-w-0 items-center gap-2"
              aria-label="已存档案直出排盘"
            >
              <span className="shrink-0 text-[11.5px] font-semibold text-[var(--text-muted)]">
                档案直排
              </span>
              <div className="ws-scroll-fade-x ws-scroll-fade-sm -mx-1 -my-1 flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto px-1 py-1 scrollbar-none">
                {personalCases.slice(0, 8).map((item) => (
                  <Button variant={null} size={null}
                    key={item.id}
                    type="button"
                    onClick={() => onOpenCaseChart(item)}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] px-3 text-[12px] font-semibold text-[var(--text-strong)] cursor-pointer transition-colors hover:border-[var(--accent)] hover:bg-[var(--state-selected-surface)] hover:text-[var(--state-selected-text)]"
                  >
                    <span className="max-w-[96px] truncate">{item.name || '未命名'}</span>
                    <span className="text-[10.5px] text-[var(--text-muted)]">
                      {item.gender === 'male' ? '男' : '女'}
                    </span>
                  </Button>
                ))}
              </div>
            </div>
          ) : null}

          <FormFallback>
            <LazyPersonFormWorkspace
              key={isCompatibilityMode ? 'compat' : 'single'}
              ref={personWorkspaceRef}
              mode={isCompatibilityMode ? 'compatibility' : 'single'}
              method={isCompatibilityMode ? 'bazi-synastry' : 'bazi'}
              initialSelf={seededPerson}
              initialPartner={partnerSeed ?? undefined}
              defaultSaveToCase
              initialSaveChoices={isCompatibilityMode ? compatibilitySaveChoices : undefined}
              onRequestCasePicker={onRequestCasePicker}
              onOpenTimeReverse={onOpenTimeReverse}
              onOpenRangeScan={onOpenRangeScan}
              onChange={updatePeople}
              onReady={onPersonFormReady}
            />
          </FormFallback>

          <div className="workspace-chart-actions-surface bg-transparent border-0 shadow-[none] pt-0.5 pr-0 pb-0 pl-0">
            {personFormReady && offsetFields.map(({ role, offsets, selected }) => (
              <label key={role} className="mb-2.5 grid gap-1 text-xs text-[var(--text-secondary)]">
                {isCompatibilityMode ? (role === 'self' ? '命主一' : '命主二') : '出生时间'}夏令时回拨偏移
                <Select
                  value={selected ?? ''}
                  onChange={(event) => {
                    const workspace = personWorkspaceRef.current;
                    const card = role === 'self' ? workspace?.selfCard : workspace?.partnerCard;
                    if (!workspace || !card) return;
                    const timezone = event.target.value ? Number(event.target.value) : undefined;
                    card.updatePerson({ timezone });
                  }}
                >
                  <option value="">选择回拨前或回拨后</option>
                  {offsets.map((offset, index) => (
                    <option key={offset} value={offset}>
                      {index === 0 ? '回拨前' : '回拨后'} UTC{formatFixedTimezoneOffset(offset)}
                    </option>
                  ))}
                </Select>
              </label>
            ))}
            {isCompatibilityMode ? (
              <div
                role="group"
                aria-label="合盘关系场景"
                className="mb-3 flex flex-wrap items-center gap-1.5"
              >
                {SYNASTRY_RELATIONSHIP_OPTIONS.map((item) => {
                  const active = compatRelationship === item.value;
                  return (
                    <Button variant={null} size={null}
                      key={item.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onCompatRelationshipChange?.(item.value)}
                      className={cn(
                        'workspace-prompt-focus-pill',
                        active && 'is-active',
                      )}
                    >
                      {item.label}
                    </Button>
                  );
                })}
              </div>
            ) : null}
            {missing.length > 0 && !chartError ? (
              <p className="mb-2.5 text-xs text-[var(--text-secondary)]">
                待补充{missing.join('、')}。
              </p>
            ) : null}
            {invalidTimeZone || chartError ? (
              <div className="workspace-ui-form-error">{invalidTimeZone ? INVALID_CASE_TIME_ZONE_MESSAGE : chartError}</div>
            ) : null}
            <div className="workspace-ui-form-actions is-sticky-mobile max-[679.01px]:static max-[679.01px]:justify-center max-[679.01px]:w-full max-[679.01px]:m-0 max-[679.01px]:[padding-top:7px] max-[679.01px]:pr-0 max-[679.01px]:pb-0 max-[679.01px]:pl-0 max-[679.01px]:bg-transparent max-[679.01px]:[backdrop-filter:none]">
              {personFormReady ? (
                <Button
                  variant="primary"
                  size="lg"
                  disabled={invalidTimeZone || offsetFields.some(({ selected }) => selected === undefined)}
                  className="w-full min-[680px]:w-auto min-[680px]:min-w-[168px]"
                  onClick={onSubmit}
                >
                  {isCompatibilityMode ? '开始合盘' : '开始排盘'}
                </Button>
              ) : (
                <div className="w-full" aria-busy="true" aria-label="正在加载排盘表单">
                  <WorkspaceSkeleton variant="form" />
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default ChartInputView;
