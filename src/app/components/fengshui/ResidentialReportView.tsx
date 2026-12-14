import { annualFengShuiOverview, HOURLY_STAR_SCOPE } from '../../../systems/xuankong/rules';
import { IconLabelButton } from '../shared/IconLabelButton';
import { fsPalaceCellClass, fsMiniTagClass } from './fengshui-styles';
import * as React from 'react';
import {
  AlertTriangle, BedDouble, BookOpen, CalendarDays, ChevronDown, ChevronLeft, ChevronRight,
  ChevronUp, Compass, DoorOpen, Hammer, Home, PencilLine, Sparkles,
} from 'lucide-react';
import { Badge, Button, Card, DateField, Input, Select } from '../../../components/ui/index';
import { SegmentedControl } from '../../../components/ui/segmented-control';
import { FengShuiFactRows } from './FengShuiFactRows';
import { cn } from '../../../lib/utils';
import type { Method } from '../../../method-meta';
import type { AlmanacParticipantDraft } from '../divination/divination-shared';
import { NinePalaceBoardTab } from './NinePalaceBoardTab';
import { HouseProfileChips } from './HouseProfileChips';
import {
  LUOSHU_DIR_BY_EARTH, LUOSHU_GRID_ORDER, NINE_STAR_SHORT, buildPlainLayoutSummary,
  computeAnnualFengShuiSha, evaluateRoomPlacements, type WorkbenchSnapshot, type FengshuiPreview,
} from './fengshui-engine';
import { residentToAlmanacParticipant, type HouseProfile, type HouseProfilesStore } from './fengshui-store';

const reportGrid = 'fs-plain-cards-grid grid grid-cols-2 gap-2.5 max-[680px]:grid-cols-1';
const reportTitle = 'text-sm font-extrabold text-foreground';
const FACT_CARDS = 'grid gap-1.5 rounded-xl border border-border bg-muted p-2.5';
const noticeClass = 'm-0 rounded-lg px-2.5 py-1.5 text-[11.5px]';
const diagnosisBadge = { 宜: ['good', '合适'], 慎: ['warn', '需注意'], 平: ['default', '一般'] } as const;

function ReportFact({ title, badge, children }: {
  title: string; badge: React.ReactNode; children: React.ReactNode;
}) {
  return <div className={FACT_CARDS}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong className="font-bold text-foreground">{title}</strong>{badge}
    </div>
    <p className="leading-relaxed text-content-secondary">{children}</p>
  </div>;
}

function EditableReportSection({ title, action, onEdit, children, className }: {
  title: string; action: string; onEdit: () => void; children: React.ReactNode; className: string;
}) {
  return <Card className="grid gap-2.5 p-3.5 text-xs">
    <div className="flex items-center justify-between gap-2">
      <strong className={reportTitle}>{title}</strong>
      <Button variant="ghost" size="xs" onClick={onEdit}>{action}</Button>
    </div>
    <div className={className}>{children}</div>
  </Card>;
}

export interface ResidentialReportViewProps {
  store: HouseProfilesStore; activeProfile: HouseProfile; snapshot: WorkbenchSnapshot;
  facingDegree: number;
  onSelectProfile: (id: string) => void;
  onPreview?: (patch: FengshuiPreview) => void;
  onEditWizard: (step: 1 | 2 | 3) => void;
  onChangeFlowYear: (year: number) => void;
  onChangeFlowConfig?: (patch: Partial<Pick<HouseProfile, 'flowGranularity' | 'flowYear' | 'flowDate' | 'flowHour' | 'flowMinute' | 'flowSecond'>>) => void;
  onOpenFloorPlanModal: () => void;
  onExecuteDivination: (method: Method, payload: Record<string, unknown>) => Promise<void> | void;
  onOpenAlmanacPreset: (topic: 'move' | 'renovation', participants: AlmanacParticipantDraft[]) => void;
}

export function ResidentialReportView({ store, activeProfile, snapshot, facingDegree, onSelectProfile,
  onEditWizard, onChangeFlowYear, onChangeFlowConfig, onOpenFloorPlanModal, onExecuteDivination, onOpenAlmanacPreset, onPreview,
}: ResidentialReportViewProps) {
  const flow = snapshot.rawResidentialResult.data.xuankong?.flow;
  const calendarMonth = flow?.month?.date.month;
  const [selectedMonth, setSelectedMonth] = React.useState<number>(() => calendarMonth ?? new Date().getMonth() + 1);
  React.useEffect(() => { if (calendarMonth) setSelectedMonth(calendarMonth); }, [calendarMonth]);
  const [showMonthlyTable, setShowMonthlyTable] = React.useState(false);
  const [showProBoard, setShowProBoard] = React.useState(false);

  const { roomPlacements, residents } = activeProfile;
  const flowYear = flow?.year.year ?? activeProfile.flowYear;
  const annual = React.useMemo(() => computeAnnualFengShuiSha(flowYear), [flowYear]);
  const calendarYear = flow?.month?.date.year ?? flowYear;
  const monthReport = React.useMemo(() => calendarYear === flowYear ? annual : computeAnnualFengShuiSha(calendarYear), [annual, calendarYear, flowYear]);
  const plain = React.useMemo(() => buildPlainLayoutSummary(snapshot, annual), [snapshot, annual]);
  const diagnoses = React.useMemo(() => evaluateRoomPlacements(roomPlacements, snapshot), [roomPlacements, snapshot]);
  const participants = residents.map(residentToAlmanacParticipant);
  const { residentAnalyses, moveInCycleNotice, fallbackNotice } = snapshot;
  const MonthlyChevron = showMonthlyTable ? ChevronUp : ChevronDown;
  const BoardChevron = showProBoard ? ChevronUp : ChevronDown;

  const findDirByStar = (star: number) =>
    annual.annualPalaces.find((p) => p.star === star)?.direction ?? '—';

  return <div className="grid gap-3">
    <Card className="flex flex-wrap items-center justify-between gap-2.5 p-3.5 text-xs">
      <div className="grid gap-1">
        <HouseProfileChips profiles={store.profiles} activeId={activeProfile.id} onSelect={onSelectProfile} />
        <div className="flex flex-wrap items-center gap-1.5">
          <strong className="text-sm font-extrabold text-foreground">{activeProfile.name || '我的住宅体检'}</strong>
          <Badge variant="accent">{`${plain.directionLabel}（面向 ${Math.round(facingDegree)}°）`}</Badge>
          <Badge variant="outline">{`${activeProfile.constructionYear}年建`}</Badge>
          {activeProfile.moveInYear ? <Badge variant="outline">{`${activeProfile.moveInYear}年入住`}</Badge> : null}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <IconLabelButton icon={PencilLine} iconClassName="size-3.5" variant="secondary" size="sm"
          onClick={() => onEditWizard(1)}>修改资料</IconLabelButton>
        <IconLabelButton icon={Sparkles} iconClassName="size-3.5" variant="primary" size="sm"
          onClick={() => void onExecuteDivination('residential', snapshot.residentialPayload)}>
          AI 解读
        </IconLabelButton>
      </div>
    </Card>
    <Card className="grid gap-2 p-3.5 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={plain.isMatch ? 'good' : 'warn'}>{plain.isMatch ? '人宅相合' : '分层布局'}</Badge>
        <strong className="text-[14px] font-extrabold text-foreground">{plain.headline}</strong>
      </div>
      {snapshot.chartNotice && <p className={noticeClass}>{snapshot.chartNotice}</p>}
      {onPreview && snapshot.chartOptions.length > 1 && <label>宅盘预览
        <Select value={snapshot.selectedChart} onChange={event => onPreview({ chart: event.target.value })}>
          {snapshot.chartOptions.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
        </Select>
      </label>}
      {onPreview && residentAnalyses.filter(a => a.candidateYears.length > 1).map(({ member, selectedBirthYear, candidateYears }) =>
        <label key={member.id}>{member.name}命卦预览
          <Select value={String(selectedBirthYear)} onChange={event => onPreview({
            birthYears: Object.fromEntries(residentAnalyses.map(a => [a.member.id, a.member.id === member.id ? Number(event.target.value) : a.selectedBirthYear])),
          })}>
            {candidateYears.map(year => <option key={year} value={year}>{year}年</option>)}
          </Select>
        </label>)}
      {moveInCycleNotice && <p className={`${noticeClass} bg-muted text-content-secondary`}>{moveInCycleNotice}</p>}
      {fallbackNotice && <p className={`${noticeClass} fs-report-fallback text-destructive`}>{fallbackNotice}</p>}
    </Card>
    {diagnoses.length > 0 && <EditableReportSection title="你家房间位置诊断" action="修改房间" onEdit={() => onEditWizard(3)}
      className="grid gap-2 sm:grid-cols-2">
      {diagnoses.map(({ kind, kindLabel, direction, status, summary }) => {
        const [tone, label] = diagnosisBadge[status];
        return <ReportFact key={kind} title={`${kindLabel} · ${direction === '房子中心' ? direction : `${direction}方`}`}
          badge={<Badge variant={tone}>{label}</Badge>}>{summary}</ReportFact>;
      })}
    </EditableReportSection>}
    <div className={`${reportGrid} text-xs`}>
      {[
        { label: '主卧与床头', Icon: BedDouble, tone: 'text-[var(--success-text)]', dirs: plain.bedroomDirs, tip: plain.bedroomTip },
        { label: '书桌与财位', Icon: BookOpen, tone: 'text-primary-strong', dirs: plain.studyDirs, tip: plain.studyTip },
        { label: '大门与客厅', Icon: DoorOpen, tone: 'text-foreground', iconTone: 'text-primary-strong', dirs: plain.doorDirs, tip: plain.doorTip },
        { label: '卫浴与避坑', Icon: AlertTriangle, tone: 'text-destructive', dirs: plain.avoidDirs, tip: plain.avoidTip },
      ].map(({ label, Icon, tone, iconTone, dirs, tip }) => <Card key={label} className="grid gap-1.5 p-3.5">
        <div className={cn('flex items-center gap-1.5', tone)}>
          <Icon className={cn('h-4 w-4', iconTone)} />
          <span className="font-bold">{label}</span>
        </div>
        <strong className="text-[15px] font-extrabold text-foreground">{dirs}</strong>
        <p className="m-0 leading-relaxed text-content-secondary">{tip}</p>
      </Card>)}
    </div>
    {residentAnalyses.length > 1 && <EditableReportSection title="全家分房参考" action="管理家人" onEdit={() => onEditWizard(2)}
      className="fs-resident-grid grid grid-cols-[repeat(auto-fit,minmax(250px,1fr))] gap-2.5">
      {residentAnalyses.map(({ member, matchWithHouse, bestSleepDir, bestStudyDir, unluckyDirections }) => {
        const sameGroup = matchWithHouse === '同组';
        const avoid = unluckyDirections.slice(0, 2).map(({ direction }) => direction).join('、');
        return <ReportFact key={member.id} title={`${member.name}（${member.birthYear}年${member.gender === 'female' ? '女' : '男'}）`}
          badge={<Badge variant={sameGroup ? 'good' : 'warn'}>{sameGroup ? '与房子合拍' : '错开布局'}</Badge>}>
          {`首选卧室：${bestSleepDir} · 书桌：${bestStudyDir} · 避开：${avoid}`}
        </ReportFact>;
      })}
    </EditableReportSection>}
    <Card className="grid gap-3 p-3.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Button type="button" variant="secondary" size="xs" aria-label="上一年"
            onClick={() => onChangeFlowYear(Math.max(1900, annual.year - 1))}>
            <ChevronLeft className="size-3.5" />
          </Button>
          <Input className="h-8 w-20 text-center font-bold" aria-label="查看年份" value={String(annual.year)}
            onChange={(event) => {
              const year = Number.parseInt(event.target.value.replace(/[^\d]/g, ''), 10);
              if (year >= 1900 && year <= 2100) onChangeFlowYear(year);
            }} />
          <Button type="button" variant="secondary" size="xs" aria-label="下一年"
            onClick={() => onChangeFlowYear(Math.min(2100, annual.year + 1))}>
            <ChevronRight className="size-3.5" />
          </Button>
          <strong className="text-sm font-extrabold text-foreground">{annual.year}年（{annual.ganZhi}）动土与旺位</strong>
          {onChangeFlowConfig ? (
            <SegmentedControl<'year' | 'date'>
              value={activeProfile.flowGranularity}
              options={[{ value: 'year', label: '流年' }, { value: 'date', label: '流日流时' }]}
              onChange={(flowGranularity) => {
                const yearNum = Number.parseInt((activeProfile.flowDate || '').slice(0, 4), 10);
                onChangeFlowConfig({
                  flowGranularity,
                  ...(flowGranularity === 'date' && Number.isInteger(yearNum) && yearNum >= 1900 && yearNum <= 2100
                    ? { flowYear: yearNum }
                    : {}),
                });
              }}
            />
          ) : null}
          {onChangeFlowConfig && activeProfile.flowGranularity === 'date' ? (
            <>
              <DateField
                compact
                showTodayAction
                title="流日日期"
                ariaLabel="流日日期"
                className="w-auto min-w-36"
                value={activeProfile.flowDate}
                onChange={(flowDate) => {
                  if (!flowDate) return;
                  const yearNum = Number.parseInt(flowDate.slice(0, 4), 10);
                  onChangeFlowConfig({
                    flowGranularity: 'date',
                    flowDate,
                    ...(Number.isInteger(yearNum) && yearNum >= 1900 && yearNum <= 2100 ? { flowYear: yearNum } : {}),
                  });
                }}
              />
              <Input
                type="time" step={1} aria-label="流时（北京时间，留空按正午定月、不排流时）"
                title="北京时间，留空按正午定月、不排流时"
                className="w-auto"
                value={activeProfile.flowHour === undefined ? '' : [activeProfile.flowHour, activeProfile.flowMinute ?? 0, activeProfile.flowSecond ?? 0]
                  .map(value => String(value).padStart(2, '0')).join(':')}
                onChange={(event) => {
                  const raw = event.target.value;
                  const [flowHour, flowMinute, flowSecond] = raw ? raw.split(':').map(Number) : [];
                  onChangeFlowConfig({ flowHour, flowMinute, flowSecond });
                }}
              />
            </>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {([['move', Home, '搬家择吉'], ['renovation', Hammer, '装修择吉']] as const).map(([topic, Icon, label]) => <IconLabelButton icon={Icon} iconClassName="size-3.5" key={topic} variant="secondary" size="xs"
            onClick={() => onOpenAlmanacPreset(topic, participants)}>{label}</IconLabelButton>)}
        </div>
      </div>
      {flow?.month && <p>{flow.month.rule}{flow.day?.rule}</p>}
      {flow?.hour && <p>{HOURLY_STAR_SCOPE}</p>}
      <div className={reportGrid}>
        {([{
          title: '今年忌装修动土', tone: 'bg-destructive/5 text-destructive',
          rows: [['五黄大煞（忌敲墙动土）', findDirByStar(5)], ['二黑病符（宜整洁静置）', findDirByStar(2)],
          ['太岁 / 岁破 / 三煞', `${annual.taiSui.direction} / ${annual.suiPo.direction} / ${annual.sanSha.direction}`]],
        }, {
          title: '今年好运方位', tone: 'bg-muted text-[var(--success-text)]',
          rows: [['喜庆人缘旺位（九紫）', findDirByStar(9)], ['正财置业方位（八白）', findDirByStar(8)],
          ['文昌学习 / 桃花贵人', `${findDirByStar(4)} / ${findDirByStar(1)}`]],
        }] as const).map(({ title, tone, rows }) => <div key={title} className={`grid gap-1.5 rounded-xl p-2.5 ${tone}`}>
          <strong>{title}</strong><FengShuiFactRows layout="annual" rows={rows} />
        </div>)}
      </div>
      <div>
        <Button type="button" variant="ghost" size="xs" onClick={() => setShowMonthlyTable((s) => !s)}>
          <CalendarDays className="size-3.5" />
          <span>{showMonthlyTable ? '收起月度飞星' : '展开月度飞星'}</span>
          <MonthlyChevron className="size-3.5" />
        </Button>
        {showMonthlyTable && <MonthlyPalaces annual={monthReport} snapshot={snapshot} month={selectedMonth} onMonthChange={setSelectedMonth} />}
      </div>
    </Card>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <IconLabelButton icon={BoardChevron} iconClassName="size-3.5" variant="secondary" size="sm"
        onClick={() => setShowProBoard((s) => !s)}>{showProBoard ? '收起专业九宫盘' : '展开专业九宫盘'}</IconLabelButton>
      <IconLabelButton icon={Compass} iconClassName="size-3.5" variant="ghost" size="sm"
        onClick={onOpenFloorPlanModal}>户型图 / 手绘体检</IconLabelButton>
    </div>
    {showProBoard ? <NinePalaceBoardTab snapshot={snapshot} /> : null}
  </div>;
}

function MonthlyPalaces({ annual, snapshot, month, onMonthChange }: {
  annual: ReturnType<typeof computeAnnualFengShuiSha>; snapshot: WorkbenchSnapshot; month: number; onMonthChange: (month: number) => void;
}) {
  const plates = annual.monthlyPlates.filter(plate => plate.month === month);
  return <div className="mt-2.5 grid gap-2.5">
    <p>{annual.year} 年公历月内按实际交节时刻分段，含起不含止。立春起同时换年盘。</p>
    <div className="fs-month-strip grid grid-cols-6 gap-1.5 max-[680px]:grid-cols-4">
      {Array.from({ length: 12 }, (_, idx) => idx + 1).map(value => <button key={value} type="button" onClick={() => onMonthChange(value)}
        className={cn('fs-month-btn flex cursor-pointer flex-col items-center gap-0.5 rounded-lg border border-border bg-popover px-1 py-1.5 text-xs', month === value && 'is-active')}>
        <strong>{value}月</strong>
        <span className="text-[10px] text-muted-foreground">{annual.monthlyPlates.filter(p => p.month === value).map(p => p.monthBranch).join('→')}</span>
      </button>)}
    </div>
    {plates.map(plate => {
      const { annualPalaces } = annualFengShuiOverview(plate.yearPlate);
      return <React.Fragment key={plate.startTimestamp}>
    <p>{plate.span} · {plate.yearPlate.year} 年盘 · {plate.monthGanZhi}月 · 五黄{LUOSHU_DIR_BY_EARTH[plate.fiveEarth]}</p>
    <div className="fs-nine-grid grid grid-cols-3 gap-2">
      {LUOSHU_GRID_ORDER.map((earth) => {
        const { avoidDigging, tone, direction, palaceName, star, tag } = annualPalaces.find((p) => p.earth === earth)!;
        const monthStar = plate.plate[earth - 1]!;
        const xuankong = snapshot.palaces.find((p) => p.earth === earth)?.xuankong;
        const warn = avoidDigging || monthStar === 5 || monthStar === 2;
        return <div key={earth} className={cn(fsPalaceCellClass, 'cursor-default', warn ? 'is-warn' : tone === 'good' && 'is-good')}>
          <div className="fs-palace-head flex items-center justify-between gap-1 text-[11.5px] font-bold text-muted-foreground">
            <span>{earth === 5 ? '中宫' : `${direction} · ${palaceName}`}</span>
            {avoidDigging && <span className={`${fsMiniTagClass} is-warn`}>忌动土</span>}
          </div>
          <div className="fs-palace-stars flex items-baseline justify-between gap-1.5">
            <span className="fs-star-pair text-base font-extrabold text-foreground tabular-nums max-[680px]:text-sm">{`年${star} · 月${monthStar}`}</span>
            {xuankong && <span className="fs-star-sub text-[11px] font-semibold tabular-nums text-muted-foreground">
              {`山${xuankong.mountainStar}向${xuankong.waterStar}`}
            </span>}
          </div>
          <span className="text-[10.5px] text-muted-foreground">{monthStar === 5 ? `月${NINE_STAR_SHORT[5]}` : tag}</span>
        </div>;
      })}
    </div>
    </React.Fragment>;
    })}
  </div>;
}
