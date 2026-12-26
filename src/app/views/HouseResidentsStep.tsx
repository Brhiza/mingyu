import { IconLabelButton } from '../components/shared/IconLabelButton';
import * as React from 'react';
import { ArrowLeft, ArrowRight, Plus, Trash2, UserCheck, UserPlus } from 'lucide-react';
import { Badge, Button, Card, Input, Select } from '../../components/ui/index';
import { cn } from '../../lib/utils';
import type { PersonalCase } from '../../web/workspace/cases-store';
import { SegmentedControl } from '../../components/ui/segmented-control';
import { personalCaseToResident, parseHouseYear, type HouseProfile, type ResidentMember } from '../components/fengshui/fengshui-store';

const constructionChoices = [
  { year: 2024, from: 2024, until: Infinity, label: '2024年后新房' },
  { year: 2008, from: 2004, until: 2023, label: '2004–2023年房' },
  { year: 1996, from: 1984, until: 2003, label: '1984–2003年房' },
  { year: 1975, from: 1964, until: 1983, label: '1983年前老房' },
] as const;

const yearFields = [
  { key: 'constructionYear', label: '建成年份', optional: false },
  { key: 'moveInYear', label: '入住或大翻新年份（选填）', optional: true },
] as const;

function yearText(value: string) {
  return value.replace(/[^\d]/g, '').slice(0, 4);
}

function HouseYearField({ draft, optional, onChange, onBlur }: {
  draft: string;
  optional?: boolean;
  onChange: (draft: string) => void;
  onBlur: () => void;
}) {
  const invalid = parseHouseYear(draft) === undefined && !(optional && draft === '');
  return (
    <>
      <Input
        inputMode="numeric"
        value={draft}
        placeholder="1864–2100"
        aria-invalid={invalid}
        onChange={(event) => onChange(yearText(event.target.value))}
        onBlur={onBlur}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
        }}
      />
      {invalid ? <span role="alert" className="workspace-ui-form-error [padding-block:9px] [padding-inline:11px] border border-[color-mix(in_srgb,_var(--danger-text)_22%,_transparent)] rounded-[9px] bg-[color-mix(in_srgb,_var(--danger-text)_6%,_var(--surface-base))] text-destructive text-[12px]">请输入 1864–2100 年</span> : null}
    </>
  );
}

export function HouseResidentsStep({
  activeProfile, setYearDrafts, updateActiveProfile, yearDrafts, commitHouseYears, personalCases, setShowCasePick, setShowAddMember, showCasePick, primaryResident, showAddMember, memberName, setMemberName, memberYear, setMemberYear, memberGender, setMemberGender, handleAddFamilyMember, goToWizardStep, finishWizardToReport,
}: {
  activeProfile: HouseProfile;
  setYearDrafts: React.Dispatch<React.SetStateAction<{ constructionYear?: string; moveInYear?: string; }>>;
  updateActiveProfile: (updater: (prev: HouseProfile) => HouseProfile, profileId?: string) => Promise<boolean>;
  yearDrafts: { constructionYear?: string; moveInYear?: string; };
  commitHouseYears: () => Promise<boolean>;
  personalCases: PersonalCase[];
  setShowCasePick: React.Dispatch<React.SetStateAction<boolean>>;
  setShowAddMember: React.Dispatch<React.SetStateAction<boolean>>;
  showCasePick: boolean;
  primaryResident: ResidentMember;
  showAddMember: boolean;
  memberName: string;
  setMemberName: React.Dispatch<React.SetStateAction<string>>;
  memberYear: string;
  setMemberYear: React.Dispatch<React.SetStateAction<string>>;
  memberGender: "male" | "female";
  setMemberGender: React.Dispatch<React.SetStateAction<"male" | "female">>;
  handleAddFamilyMember: () => void;
  goToWizardStep: (step: 1 | 2 | 3) => Promise<void>;
  finishWizardToReport: () => Promise<void>;
}) {
  const otherResidents = activeProfile.residents.filter(({ id }) => id !== primaryResident.id);
  const [importError, setImportError] = React.useState('');
  const editPrimary = (patch: Partial<ResidentMember>) => updateActiveProfile((previous) => ({
    ...previous,
    residents: previous.residents.map((resident) =>
      resident.id === primaryResident.id ? { ...resident, ...patch } : resident),
  }));
  const choosePrimary = (record: PersonalCase) => {
    let resident: ResidentMember;
    try {
      resident = personalCaseToResident(record);
    } catch (error) {
      setImportError(error instanceof Error ? error.message : '请核对档案的出生日期和时区。');
      return;
    }
    setImportError('');
    void updateActiveProfile((previous) => {
      const hasResident = previous.residents.some(({ id }) => id === resident.id);
      const residents = hasResident
        ? previous.residents.map((member) => member.id === resident.id ? resident : member)
        : [...previous.residents, resident];
      return { ...previous, residents, primaryResidentId: resident.id };
    });
    setShowCasePick(false);
  };
  const chooseConstructionYear = (constructionYear: number) => {
    setYearDrafts((drafts) => ({ ...drafts, constructionYear: undefined }));
    void updateActiveProfile((previous) => ({ ...previous, constructionYear }));
  };

  return (
    <Card className="grid gap-4 p-4 text-xs">
      <div className="grid gap-2">
        <strong className="text-sm font-extrabold text-[var(--text-strong)]">
          房子什么时候建的？
        </strong>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {constructionChoices.map(({ year, from, until, label }) => <Button key={year}
            type="button" variant={null} size={null} onClick={() => chooseConstructionYear(year)}
            className={cn('fs-simple-dir-btn',
              activeProfile.constructionYear >= from && activeProfile.constructionYear <= until && 'is-active')}>
            {label}
          </Button>)}
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {yearFields.map(({ key, label, optional }) => <label key={key}
            className="grid gap-1 font-semibold text-[var(--text-secondary)]">
            <span>{label}</span>
            <HouseYearField draft={yearDrafts[key] ?? activeProfile[key]?.toString() ?? ''}
              optional={optional} onBlur={commitHouseYears}
              onChange={(value) => setYearDrafts((drafts) => ({ ...drafts, [key]: value }))} />
          </label>)}
          <label className="grid gap-1 font-semibold text-[var(--text-secondary)]">
            <span>房源名称（选填）</span>
            <Input
              value={activeProfile.name}
              placeholder="例如：现住房 / 备选A"
              onChange={(event) => {
                const name = event.currentTarget.value.slice(0, 60);
                void updateActiveProfile((prev) => ({ ...prev, name }));
              }}
            />
          </label>
        </div>
      </div>

      <div className="grid gap-2.5 border-t border-[var(--border-soft)] pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong className="text-sm font-extrabold text-[var(--text-strong)]">
            谁来住这套房？
          </strong>
          <div className="flex flex-wrap items-center gap-1.5">
            {personalCases.length > 0 ? (
              <IconLabelButton icon={UserCheck} variant="secondary" size="xs"
                onClick={() => setShowCasePick((s) => !s)}>选择档案</IconLabelButton>
            ) : null}
            <IconLabelButton icon={UserPlus} variant="secondary" size="xs"
              onClick={() => setShowAddMember((s) => !s)}>添加家人</IconLabelButton>
          </div>
        </div>

        {showCasePick && importError && <p role="alert" className="text-xs text-destructive">{importError}</p>}
        {showCasePick && personalCases.length > 0 ? (
          <div className="flex flex-wrap gap-1.5 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)] p-2">
            {personalCases.map((c) => (
              <Button variant={null} size={null}
                key={c.id}
                type="button"
                onClick={() => choosePrimary(c)}
                className="fs-profile-chip"
              >
                {`${c.name}（${c.year}·${c.gender === 'female' ? '女' : '男'}）`}
              </Button>
            ))}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--surface-soft)] p-2.5">
          <Badge variant="accent">主居住人</Badge>
          <Input
            className="h-8 w-24"
            aria-label="主居住人称呼"
            value={primaryResident.name}
            onChange={(event) => void editPrimary({ name: event.currentTarget.value.slice(0, 20) })}
          />
          <Input
            className="h-8 w-24"
            aria-label="出生年份"
            placeholder="出生年"
            value={String(primaryResident.birthYear)}
            onChange={(event) => {
              const birthYear = Number.parseInt(event.currentTarget.value.replace(/[^\d]/g, ''), 10);
              if (birthYear >= 1900 && birthYear <= 2100 && birthYear !== primaryResident.birthYear) {
                void editPrimary({ birthYear, birthMonth: undefined, birthDay: undefined, clock: undefined, timezone: undefined,
                  timeZoneId: undefined, applyChinaDst: undefined, trueSolarLongitude: undefined, caseId: undefined });
              }
            }}
          />
          <SegmentedControl<'male' | 'female'>
            ariaLabel="主居住人性别"
            value={primaryResident.gender}
            options={[
              { value: 'male', label: '男' },
              { value: 'female', label: '女' },
            ]}
            onChange={(gender) => void editPrimary({ gender, caseId: undefined })}
          />
          {primaryResident.birthMonth && primaryResident.birthDay && <small className="text-muted-foreground">
            已带入公历 {primaryResident.birthMonth} 月 {primaryResident.birthDay} 日及原档案时间信息。修改年份将改为仅按年份排盘。
          </small>}
        </div>

        {otherResidents.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {otherResidents.map((r) => (
                <div key={r.id} className="fs-profile-chip">
                  <span>{`${r.name} · ${r.birthYear}年${r.gender === 'female' ? '女' : '男'}`}</span>
                  <Button variant={null} size={null}
                    type="button"
                    aria-label={`移除 ${r.name}`}
                    onClick={() =>
                      updateActiveProfile((prev) => ({
                        ...prev,
                        residents: prev.residents.filter((item) => item.id !== r.id),
                      }))
                    }
                    className="border-0 bg-transparent p-0 text-[var(--text-muted)] cursor-pointer hover:text-[var(--danger-text)]"
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              ))}
          </div>
        ) : null}

        {showAddMember ? (
          <div className="grid grid-cols-2 gap-2 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)] p-2.5 sm:grid-cols-4">
            <Input
              placeholder="称呼（如：配偶/孩子）"
              value={memberName}
              onChange={(e) => setMemberName(e.target.value.slice(0, 20))}
            />
            <Input
              placeholder="出生年"
              value={memberYear}
              onChange={(e) => setMemberYear(yearText(e.target.value))}
            />
            <Select
              value={memberGender}
              onChange={(e) => setMemberGender(e.target.value as 'male' | 'female')}
            >
              <option value="female">女</option>
              <option value="male">男</option>
            </Select>
            <IconLabelButton icon={Plus} variant="primary" size="sm" onClick={handleAddFamilyMember}>
              确认添加
            </IconLabelButton>
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-soft)] pt-3">
        <IconLabelButton icon={ArrowLeft} iconClassName="h-4 w-4" variant="secondary" size="md"
          onClick={() => goToWizardStep(1)}>上一步</IconLabelButton>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="ghost" size="md" onClick={finishWizardToReport}>
            直接看报告
          </Button>
          <Button type="button" variant="primary" size="md" onClick={() => goToWizardStep(3)}>
            <span>下一步</span>
            <ArrowRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </Card>
  );
}
