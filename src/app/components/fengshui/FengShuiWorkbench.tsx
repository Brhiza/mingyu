import { useGlobalRules } from '../shared/PageSchoolSettingsButton';
import { toast } from '../../../components/ui/toast';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Check, Compass, Plus, Sparkles, Trash2 } from 'lucide-react';
import { Button, Card, Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '../../../components/ui/index';
import { cn } from '../../../lib/utils';
import { createClientId } from '../../../lib/client-id';
import type { Method } from '../../../method-meta';
import { mountains } from '../../../systems/compass';
import type { PersonalCase } from '../../../web/workspace/cases-store';
import { readLocalValue } from '../../../web/browser-storage';
import { type AlmanacParticipantDraft } from '../divination/divination-shared';
import { FloorPlanOverlayTab } from './FloorPlanOverlayTab';
import { ResidentialReportView } from './ResidentialReportView';
import { RoomDirectionPicker } from './RoomDirectionPicker';
import { computeAnnualFengShuiSha, computeWorkbenchSnapshot, type FengshuiPreview } from './fengshui-engine';
import { createDefaultHouseProfile, commitHouseProfilesStore, getSimpleDirectionLabel, loadHouseProfilesStore, PROFILES_STORAGE_KEY, parseHouseYear, residentToAlmanacParticipant, subscribeHouseProfilesStore, updateHouseProfile, type HouseProfile, type HouseProfilesStore, type ResidentMember } from './fengshui-store';
import '../../../styles/fengshui-workbench.css';
import { HouseOrientationStep } from '../../views/HouseOrientationStep';
import { HouseResidentsStep } from '../../views/HouseResidentsStep';
import { bearingToEightDirection } from './house-direction';
import { HouseProfileChips } from './HouseProfileChips';

const STEPS = [[1, '1 房子朝向'], [2, '2 年份与居住人'], [3, '3 房间位置(选填)']] as const;
type WizardStep = typeof STEPS[number][0];
type HouseYearDrafts = { constructionYear?: string; moveInYear?: string };

export interface FengShuiWorkbenchProps {
  personalCases: PersonalCase[];
  onExecuteDivination: (method: Method, payload: Record<string, unknown>) => Promise<void> | void;
  onOpenAlmanacPreset: (topic: 'move' | 'renovation', participants: AlmanacParticipantDraft[]) => void;
}

function resolveFacingDegree(profile: HouseProfile): number {
  if (profile.orientationKind === 'degree') {
    return profile.degreeReading === 'facing'
      ? profile.degree
      : (profile.degree + 180) % 360;
  }
  const idx = mountains.indexOf(profile.sitMountain as (typeof mountains)[number]);
  return idx >= 0 ? ((idx + 12) % 24) * 15 : 180;
}

export default function FengShuiWorkbench({ personalCases, onExecuteDivination, onOpenAlmanacPreset }: FengShuiWorkbenchProps) {
  const [store, setStore] = useState(loadHouseProfilesStore);
  const activeProfile = store.profiles.find((profile) => profile.id === store.activeId) ?? store.profiles[0]!;
  const [wizardStep, setWizardStep] = useState<WizardStep | null>(activeProfile.hasCompletedWizard ? null : 1);
  const [yearDrafts, setYearDrafts] = useState<HouseYearDrafts>({});
  const [showProCalib, setShowProCalib] = useState(false);
  const [showCasePick, setShowCasePick] = useState(false);
  const [showAddMember, setShowAddMember] = useState(false);
  const [memberName, setMemberName] = useState('');
  const [memberYear, setMemberYear] = useState('1992');
  const [memberGender, setMemberGender] = useState<'male' | 'female'>('female');
  const [floorPlanModalOpen, setFloorPlanModalOpen] = useState(false);

  useEffect(() => {
    const unsubscribe = subscribeHouseProfilesStore(setStore);
    const latest = loadHouseProfilesStore();
    if (latest.readFailed) toast.error('部分阳宅方案无法读取，原存储数据已保留。');
    setStore(latest);
    return unsubscribe;
  }, []);

  useEffect(() => {
    setWizardStep(activeProfile.hasCompletedWizard ? null : 1);
    setYearDrafts({});
  }, [activeProfile.id]);

  const commitStore = useCallback(async (update: (live: HouseProfilesStore) => HouseProfilesStore | null) => {
    try {
      const next = await commitHouseProfilesStore(update);
      if (next) {
        // Another tab can commit as soon as the lock is released.
        const current = readLocalValue(PROFILES_STORAGE_KEY);
        setStore(current === JSON.stringify(next) ? next : loadHouseProfilesStore());
        return true;
      }
    } catch { }
    toast.error('阳宅方案未保存，请刷新后重试。');
    return false;
  }, []);

  const updateActiveProfile = useCallback(
    (updater: (prev: HouseProfile) => HouseProfile, profileId = activeProfile.id) =>
      commitStore((live) => updateHouseProfile(live, profileId, updater)),
    [activeProfile.id, commitStore],
  );

  const commitHouseYears = async () => {
    if (yearDrafts.constructionYear === undefined && yearDrafts.moveInYear === undefined) return true;
    const constructionYear = parseHouseYear(yearDrafts.constructionYear);
    const moveInYear = parseHouseYear(yearDrafts.moveInYear);
    if ((yearDrafts.constructionYear !== undefined && constructionYear === undefined) ||
      (yearDrafts.moveInYear && moveInYear === undefined)) return false;
    if (!await updateActiveProfile((prev) => ({
      ...prev,
      ...(constructionYear === undefined ? {} : { constructionYear }),
      ...(yearDrafts.moveInYear === undefined ? {} : { moveInYear }),
    }))) return false;
    setYearDrafts((drafts) => drafts === yearDrafts ? {} : drafts);
    return true;
  };

  const goToWizardStep = async (step: WizardStep) => {
    if (await commitHouseYears()) setWizardStep(step);
  };

  const commitAfterYears = async (update: Parameters<typeof commitStore>[0]) => {
    if (await commitHouseYears()) await commitStore(update);
  };
  const handleSelectProfile = (id: string) => commitAfterYears((store) =>
    store.profiles.some((profile) => profile.id === id) ? { ...store, activeId: id } : null);

  const handleAddProfile = () => commitAfterYears((prev) => {
    const source = prev.profiles.find((profile) => profile.id === activeProfile.id);
    if (!source) return null;
    const next = createDefaultHouseProfile({
      name: `候选房源 ${prev.profiles.length + 1}`,
      residents: source.residents.map((resident) => ({ ...resident })),
      primaryResidentId: source.primaryResidentId,
    });
    return { ...prev, activeId: next.id, profiles: [...prev.profiles, next] };
  });

  const handleRemoveProfile = (id: string) => commitStore((prev) => {
    const profiles = prev.profiles.filter((profile) => profile.id !== id);
    if (!profiles.length || profiles.length === prev.profiles.length) return null;
    return { ...prev, profiles, activeId: prev.activeId === id ? profiles[0]!.id : prev.activeId };
  });

  const rules = useGlobalRules();
  const [preview, setPreview] = useState<FengshuiPreview & { profileId: string }>({ profileId: activeProfile.id });
  const snapshot = useMemo(() => computeWorkbenchSnapshot(activeProfile, rules, preview.profileId === activeProfile.id ? preview : undefined),
    [activeProfile, rules, preview]);
  const flowYear = snapshot.rawResidentialResult.data.xuankong?.flow?.year.year ?? activeProfile.flowYear;
  const annualSha = useMemo(() => computeAnnualFengShuiSha(flowYear), [flowYear]);
  const rawFacingDegree = resolveFacingDegree(activeProfile);
  const facingDegree = snapshot.correctedDegree === undefined ? rawFacingDegree : (snapshot.correctedDegree + 180) % 360;
  const directionLabel = getSimpleDirectionLabel(snapshot.sitMountain);
  const { residents, primaryResidentId } = activeProfile;
  const primaryResident = residents.find(({ id }) => id === primaryResidentId) ?? residents[0]!;
  const openFloorPlan = () => setFloorPlanModalOpen(true);

  const finishWizardToReport = async () => {
    if (await commitHouseYears() && await updateActiveProfile((prev) => ({ ...prev, hasCompletedWizard: true }))) {
      setWizardStep(null);
    }
  };

  const handleAddFamilyMember = () => {
    const yr = Number.parseInt(memberYear, 10);
    if (!Number.isInteger(yr) || yr < 1900 || yr > 2100) return;
    const nextMember: ResidentMember = {
      id: createClientId('res'),
      name: memberName.trim() || `家人 ${activeProfile.residents.length + 1}`,
      birthYear: yr,
      gender: memberGender,
    };
    updateActiveProfile((prev) => ({ ...prev, residents: [...prev.residents, nextMember] }));
    setMemberName('');
    setShowAddMember(false);
  };

  const fiveShaDir = annualSha.annualPalaces.find(({ star }) => star === 5)?.direction ?? '—';
  const stepProps = { activeProfile, updateActiveProfile, goToWizardStep };

  return <div className="fengshui-workbench grid min-w-0 gap-3" data-testid="fengshui-workbench">
    {wizardStep === null ? <ResidentialReportView store={store} activeProfile={activeProfile} snapshot={snapshot} facingDegree={facingDegree} onSelectProfile={handleSelectProfile} onEditWizard={setWizardStep}
      onChangeFlowYear={(flowYear) => updateActiveProfile((prev) => ({ ...prev, flowGranularity: 'year', flowYear }))}
      onPreview={patch => setPreview(current => ({ ...(current.profileId === activeProfile.id ? current : {}), profileId: activeProfile.id, ...patch }))}
      onChangeFlowConfig={(patch) => updateActiveProfile((prev) => ({ ...prev, ...patch }))}
      onOpenFloorPlanModal={openFloorPlan} onExecuteDivination={onExecuteDivination}
      onOpenAlmanacPreset={onOpenAlmanacPreset} /> : <div className="grid gap-3">
      <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="fs-stepper flex flex-wrap items-center gap-1.5" role="tablist" aria-label="住宅体检步骤">
          {STEPS.map(([step, label]) => <Button variant={null} size={null} key={step} role="tab" aria-selected={wizardStep === step}
            onClick={() => goToWizardStep(step)}
            className={cn('fs-step-pill cursor-pointer border border-border bg-popover px-3 py-1 text-muted-foreground transition hover:border-primary hover:text-foreground inline-flex min-h-8 items-center gap-[5px] rounded-full text-xs font-bold',
              wizardStep === step && 'is-active', wizardStep > step && 'is-done')}>
            {wizardStep > step && <Check className="size-3" />}{label}
          </Button>)}
        </div>
        <Button type="button" variant="ghost" size="xs" className="self-end sm:self-auto" onClick={finishWizardToReport}>直接看报告 →</Button>
      </div>
      {wizardStep === 1 && <HouseOrientationStep {...stepProps} facingDegree={rawFacingDegree} diagramFacingDegree={facingDegree} directionLabel={directionLabel} snapshot={snapshot}
        setShowProCalib={setShowProCalib} showProCalib={showProCalib} annualSha={annualSha} fiveShaDir={fiveShaDir} onOpenAlmanacPreset={onOpenAlmanacPreset} participants={residents.map(residentToAlmanacParticipant)} />}
      {wizardStep === 2 && <HouseResidentsStep {...stepProps} setYearDrafts={setYearDrafts} yearDrafts={yearDrafts} commitHouseYears={commitHouseYears} personalCases={personalCases} setShowCasePick={setShowCasePick} setShowAddMember={setShowAddMember}
        showCasePick={showCasePick} primaryResident={primaryResident} showAddMember={showAddMember}
        memberName={memberName} setMemberName={setMemberName} memberYear={memberYear} setMemberYear={setMemberYear} memberGender={memberGender} setMemberGender={setMemberGender}
        handleAddFamilyMember={handleAddFamilyMember} finishWizardToReport={finishWizardToReport} />}
      {wizardStep === 3 && <Card className="grid gap-4 p-4 text-xs">
        <RoomDirectionPicker roomPlacements={activeProfile.roomPlacements} facingSideDir={bearingToEightDirection(facingDegree)}
          directionLabel={directionLabel}
          onChange={(next) =>
            updateActiveProfile((prev) => ({ ...prev, roomPlacements: next }))
          } />
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <Button variant="secondary" onClick={() => goToWizardStep(2)}><ArrowLeft className="size-4" /> 上一步</Button>
          <Button variant="primary" onClick={finishWizardToReport}><Sparkles className="size-4" /> 生成报告</Button>
        </div>
      </Card>}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <HouseProfileChips profiles={store.profiles} activeId={activeProfile.id} onSelect={handleSelectProfile} />
          <Button type="button" variant="ghost" size="xs" onClick={handleAddProfile}>
            <Plus className="size-3" /> 新增对比房源
          </Button>
          {store.profiles.length > 1 ? <Button type="button" variant="ghost" size="xs" onClick={() => handleRemoveProfile(activeProfile.id)}
            aria-label="删除当前房源">
            <Trash2 className="h-3 w-3" />
          </Button> : null}
        </div>
        <Button type="button" variant="ghost" size="xs" onClick={openFloorPlan}>
          <Compass className="size-3.5" /> 户型图 / 手绘体检
        </Button>
      </div>
    </div>}
    <Dialog open={floorPlanModalOpen} onOpenChange={setFloorPlanModalOpen}>
      <DialogContent aria-describedby={undefined} className="min-h-[420px] max-h-[90dvh] max-w-210" aria-label="户型图与手绘体检">
        <DialogHeader><DialogTitle>户型图 / 手绘体检</DialogTitle></DialogHeader>
        <DialogBody>
          {floorPlanModalOpen ? <FloorPlanOverlayTab key={activeProfile.id} profile={activeProfile} snapshot={snapshot}
            onUpdateProfile={(updater) => updateActiveProfile(updater, activeProfile.id)} /> : null}
        </DialogBody>
      </DialogContent>
    </Dialog>
  </div>;
}
