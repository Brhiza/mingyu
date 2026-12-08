import { cn } from '../../../lib/utils';
import { Button } from '../../../components/ui/index';
import * as React from 'react';
import { ArrowLeftRight } from 'lucide-react';
import type { Method } from '../../../schemas/index';
import { createBirthPlaceModal } from '../../contexts/WorkspaceModalContext';
import { isCompatibilityChartMethod } from '../../../web/workspace/chart-tabs';
import {
  createDefaultPersonalCase,
  setActiveCaseId,
  type PersonalCase,
} from '../../../web/workspace/cases-store';
import { PersonFormCard } from './PersonFormCard';
import {
  persistOptionalPersonCase,
  persistCompatibilityPersons,
  type PersonFormSaveChoices,
  type PersonFormCardHandle,
  type PersonFormWorkspaceHandle,
  type PersonRole,
} from './person-form-helpers';

export interface PersonFormWorkspaceProps {
  mode?: 'single' | 'compatibility';
  method?: Method | string;
  initialSelf?: Partial<PersonalCase>;
  initialPartner?: Partial<PersonalCase>;
  defaultSaveToCase?: boolean;
  initialSaveChoices?: PersonFormSaveChoices;
  onRequestCasePicker?: (
    role: PersonRole,
    applyCase: (selected: PersonalCase, isTemporary: boolean) => void,
  ) => void;
  onOpenTimeReverse?: (person: PersonalCase, role: PersonRole) => void;
  onOpenRangeScan?: (person: PersonalCase, role: PersonRole) => void;
  onChange?: (state: { self: PersonalCase; partner?: PersonalCase }) => void;
  onReady?: () => void;
}

const PersonFormWorkspace = React.forwardRef<PersonFormWorkspaceHandle, PersonFormWorkspaceProps>(
  function PersonFormWorkspace(
    {
      mode,
      method = 'bazi',
      initialSelf,
      initialPartner,
      defaultSaveToCase = false,
      initialSaveChoices,
      onRequestCasePicker,
      onOpenTimeReverse,
      onOpenRangeScan,
      onChange,
      onReady,
    },
    ref,
  ) {
    const isCompatibility =
      mode === 'compatibility' || isCompatibilityChartMethod(String(method));
    // 统一采用同一套宽容出生资料输入：不按单个术数强制锁定字段，缺省时由计算层兼容并在结果页提示补齐
    const forcePrecise = false;
    const allowUnknownTime = true;
    const allowRangeScan = !isCompatibility;

    const [activeMobileRole, setActiveMobileRole] = React.useState<PersonRole>('self');
    const selfCardRef = React.useRef<PersonFormCardHandle | null>(null);
    const partnerCardRef = React.useRef<PersonFormCardHandle | null>(null);
    const sharedPlaceModal = React.useMemo(() => createBirthPlaceModal(), []);

    const defaultPartner = React.useMemo(
      () =>
        initialPartner ??
        createDefaultPersonalCase({
          id: 'temporary_partner',
          name: '',
          gender: 'female',
          year: '1992',
          month: '6',
          day: '15',
          timeIndex: 6,
          isTemporary: true,
        }),
      [initialPartner],
    );

    React.useEffect(() => {
      onReady?.();
    }, [onReady]);

    React.useEffect(() => {
      return () => {
        sharedPlaceModal.destroy();
      };
    }, [sharedPlaceModal]);

    React.useImperativeHandle(
      ref,
      () => ({
        get selfCard() {
          return selfCardRef.current;
        },
        get partnerCard() {
          return partnerCardRef.current;
        },
        getState: () => ({
          self: selfCardRef.current?.getPerson() ?? createDefaultPersonalCase(initialSelf),
          ...(isCompatibility && partnerCardRef.current
            ? { partner: partnerCardRef.current.getPerson() }
            : {}),
        }),
        validate: () => {
          const selfVal = selfCardRef.current?.validate() ?? { ok: true };
          if (!selfVal.ok) {
            if (isCompatibility) setActiveMobileRole('self');
            return selfVal;
          }
          if (isCompatibility && partnerCardRef.current) {
            const partnerVal = partnerCardRef.current.validate();
            if (!partnerVal.ok) {
              setActiveMobileRole('partner');
              return partnerVal;
            }
          }
          return { ok: true };
        },
        persistIfRequested: () => {
          const selfCard = selfCardRef.current!;
          const partnerCard = isCompatibility ? partnerCardRef.current : null;
          if (partnerCard) return persistCompatibilityPersons(selfCard, partnerCard);
          const self = persistOptionalPersonCase(selfCard);
          if (!isCompatibility && selfCard.shouldSaveToCase() && !self.isTemporary) setActiveCaseId(self.id);
          return { self };
        },
      }),
      [initialSelf, isCompatibility],
    );

    const handleCardChange = () => {
      const self = selfCardRef.current?.getPerson();
      if (!self) return;
      const partner = isCompatibility ? partnerCardRef.current?.getPerson() : undefined;
      onChange?.({
        self,
        ...(partner ? { partner } : {}),
      });
    };

    const handleSwapPersons = () => {
      if (!isCompatibility || !selfCardRef.current || !partnerCardRef.current) return;
      const p1 = selfCardRef.current.getPerson();
      const p2 = partnerCardRef.current.getPerson();
      const selfSave = selfCardRef.current.shouldSaveToCase();
      const partnerSave = partnerCardRef.current.shouldSaveToCase();
      const selfMode = selfCardRef.current.getInputMode();
      const partnerMode = partnerCardRef.current.getInputMode();
      selfCardRef.current.setPerson(p2);
      partnerCardRef.current.setPerson(p1);
      selfCardRef.current.setInputMode(partnerMode);
      partnerCardRef.current.setInputMode(selfMode);
      selfCardRef.current.setSaveToCase(partnerSave);
      partnerCardRef.current.setSaveToCase(selfSave);
      onChange?.({ self: p2, partner: p1 });
    };

    return (
      <div
        className={cn('workspace-ui-form-layout person-form-workspace grid w-full grid-cols-1 gap-3',
          isCompatibility && 'is-two-column is-compatibility items-start min-[680px]:grid-cols-2')}
      >
        {isCompatibility ? (
          <div className="col-span-full flex items-center justify-between gap-2 min-[680px]:justify-end">
            <div
              className="compatibility-mobile-switcher grid flex-1 grid-cols-2 gap-1.5 rounded-[12px] border border-border bg-muted p-1 min-[680px]:hidden"
              role="tablist"
              aria-label="合盘人员资料切换"
            >
              {(['self', 'partner'] as const).map((role) => (
                <Button variant={null} size={null} key={role} type="button" role="tab" aria-selected={activeMobileRole === role}
                  className={cn('compatibility-mobile-switcher-btn min-h-9.5 cursor-pointer truncate rounded-lg px-2.5 py-1.5 text-[13px] font-bold transition-colors',
                    activeMobileRole === role ? 'is-active bg-accent text-accent-foreground shadow-xs' : 'text-muted-foreground')}
                  onClick={() => setActiveMobileRole(role)}>{role === 'self' ? '命主一' : '命主二'}</Button>
              ))}
            </div>
            <Button variant={null} size={null}
              type="button"
              onClick={handleSwapPersons}
              className="workspace-ui-button is-secondary is-small inline-flex shrink-0 items-center gap-1.5"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
              <span>互换甲乙</span>
            </Button>
          </div>
        ) : null}

        <PersonFormCard
          ref={selfCardRef}
          role="self"
          sectionTitle={isCompatibility ? '命主一' : '出生资料'}
          initialCase={initialSelf}
          forcePreciseBirthPlace={forcePrecise}
          allowUnknownTime={allowUnknownTime}
          showCasePickerButton={isCompatibility}
          showSaveToCaseOption
          defaultSaveToCase={initialSaveChoices?.self ?? defaultSaveToCase}
          birthPlaceModal={sharedPlaceModal}
          className={isCompatibility && activeMobileRole !== 'self' ? 'is-mobile-hidden-card max-[679px]:hidden!' : ''}
          onRequestCasePicker={onRequestCasePicker}
          onOpenTimeReverse={onOpenTimeReverse}
          onOpenRangeScan={allowRangeScan ? onOpenRangeScan : undefined}
          onChange={handleCardChange}
        />

        {isCompatibility ? (
          <PersonFormCard
            ref={partnerCardRef}
            role="partner"
            sectionTitle="命主二"
            initialCase={defaultPartner}
            forcePreciseBirthPlace={forcePrecise}
            allowUnknownTime={allowUnknownTime}
            showCasePickerButton
            showSaveToCaseOption
            defaultSaveToCase={initialSaveChoices?.partner ?? false}
            birthPlaceModal={sharedPlaceModal}
            className={activeMobileRole !== 'partner' ? 'is-mobile-hidden-card max-[679px]:hidden!' : ''}
            onRequestCasePicker={onRequestCasePicker}
            onOpenTimeReverse={onOpenTimeReverse}
            onChange={handleCardChange}
          />
        ) : null}
      </div>
    );
  },
);

export default PersonFormWorkspace;
