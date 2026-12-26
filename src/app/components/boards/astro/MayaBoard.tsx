import { useState } from 'react';
import { mayaShichenText } from '../../../../systems/maya/birth-time';
import { formatMayaPairCandidate, mayaCycleComparison, mayaReferenceResonance, PERSONAL_CASTLES, personalYearKinAtAge, type MayaData } from '../../../../systems/maya';
import { TermChipsBar } from '../shared/BoardPrimitives';
import { BoardHeader, BoardMetaGrid, BoardShell } from '../shared/BoardShell';
import type { MethodData } from '../shared/method-types';
import { formatPersonalBoardTitle, type BoardComponentProps } from '../shared/types';
import { AstroChoices, AstroPanel, AstroSection, CHOICE, CycleStats, PANEL, STRIP, STRIP_BUTTON } from './AstroLayout';
import { readTypedAstroBoardData } from './board-utils';
import { CycleStrip } from '../shared/CycleStrip';

type MayaBoardData = MethodData<'maya'>;

const SEAL_COLORS: Record<string, string> = {
  red: 'border-red-500/40', white: 'border-border', blue: 'border-blue-500/40', yellow: 'border-amber-500/40',
};
const ORACLE_ROLE_DESC: Record<'guide' | 'antipode' | 'destiny' | 'analog' | 'occult', string> = {
  guide: '上方指引 · 协助对焦大方向与高阶觉察力',
  antipode: '左侧挑战 · 带来突破阻力与磨砺平衡点',
  destiny: '中心主印记 · 个人核心共振频率与天赋底色',
  analog: '右侧支持 · 天然相容、容易借力推进的同伴力量',
  occult: '下方隐藏推动 · 关键时刻涌现的直觉与暗中助力',
};

function leapDayCandidates(
  value: Array<{ timeOfDay?: string; kin?: number }> | null | undefined,
  basisKin: number | undefined,
) {
  if (!Array.isArray(value)) return undefined;
  const before = value.find((item) => item?.timeOfDay === 'before-noon')?.kin;
  const after = value.find((item) => item?.timeOfDay === 'from-noon')?.kin;
  if (typeof before !== 'number' || typeof after !== 'number') return undefined;
  return {
    label: `闰日未确定正午前后｜当地 12:00 前 Kin ${before}，12:00 起 Kin ${after}`,
    basis: basisKin === after ? `正午起候选 Kin ${after}` : `午前候选 Kin ${before}`,
  };
}

type ActivePersonalYear = Extract<MayaData['personalYear'], { status: 'active' }>;

function hasMayaCycleFields(annual: MayaBoardData['personalYear'], daily: MayaBoardData['dailyTransit'] | undefined): annual is ActivePersonalYear {
  if (annual?.status !== 'active' || !Number.isInteger(annual.node?.kin)) return false;
  const cycle = annual.cycle;
  const age = cycle?.age, index = cycle?.cycleIndex, castle = cycle?.castleNumber;
  return typeof age === 'number' && Number.isInteger(age) && age >= 0 &&
    typeof index === 'number' && Number.isInteger(index) && index >= 0 && index < 52 &&
    castle === Math.floor(index / 13) + 1 && Number.isInteger(annual.anchorYear) &&
    typeof daily?.date === 'string' && typeof daily?.dayKin === 'number' &&
    typeof daily?.dayNode?.fullName === 'string' &&
    typeof daily?.compositeKin === 'number' && typeof daily?.compositeNode?.fullName === 'string' &&
    typeof daily?.yearBearerKin === 'number' && typeof daily?.yearBearerName === 'string';
}

const ORACLE_SLOTS = [
  ['guide', '指引'], ['antipode', '挑战'], ['destiny', '主印记'], ['analog', '支持'], ['occult', '隐藏推动'],
] as const;

function WavespellCard({ wavespell }: { wavespell: NonNullable<MayaBoardData['wavespell']> }) {
  const rawDay = typeof wavespell.day === 'number' && Number.isFinite(wavespell.day) ? wavespell.day : 1;
  const day = Math.max(1, Math.min(13, rawDay));
  return <AstroPanel aria-label="波符十三日进程" heading={<>波符进程 · {wavespell.nameZh ?? '波符'}</>} headClassName="maya-card-head" badge={<span className="board-chip is-accent">第 {day} / 13 天</span>}>
    <div className="ws-scroll-fade-x ws-scroll-fade-sm overflow-x-auto overscroll-x-contain">
      <div className="maya-wavespell-track grid min-w-[360px] grid-cols-13 gap-0.5" aria-label={`第${day}天`}>
        {Array.from({ length: 13 }, (_, i) => i + 1).map((step) => (
          <span key={step} aria-current={step === day ? 'step' : undefined}
            className={`maya-wavespell-step${step < day ? ' is-passed' : step === day ? ' is-current' : ''} rounded bg-muted py-1 text-center text-xs tabular-nums`}>{step}</span>
        ))}
      </div>
    </div>
  </AstroPanel>;
}

function MayaOracle({ oracle }: { oracle: NonNullable<MayaBoardData['oracle']> }) {
  const [selected, setSelected] = useState<keyof typeof ORACLE_ROLE_DESC>('destiny');
  const node = oracle[selected];
  const seal = node?.seal;
  const tone = node?.tone;
  const kin = node?.kin;
  const selectedName = ORACLE_SLOTS.find(([key]) => key === selected)?.[1];

  return <AstroPanel aria-label="五方神谕十字阵" heading="五方神谕十字阵" headClassName="maya-card-head">
    <div className="maya-oracle-grid relative mx-auto grid w-full max-w-lg grid-cols-3 grid-rows-3 gap-1.5">
      <svg className="maya-oracle-links pointer-events-none absolute inset-0 size-full fill-none stroke-border-strong" viewBox="0 0 300 300" preserveAspectRatio="none" aria-hidden="true">
        <path d="M50 150H250 M150 50V250" vectorEffect="non-scaling-stroke" />
      </svg>
      {ORACLE_SLOTS.map(([key, label]) => {
        const item = oracle[key];
        const color = SEAL_COLORS[item?.seal?.color ?? 'white'] ?? SEAL_COLORS.white;
        return <button key={key} type="button" data-role={key} aria-pressed={selected === key} onClick={() => setSelected(key)}
          className={`maya-oracle-tile ${CHOICE} ${color} relative z-1 grid h-full min-w-0 content-center gap-0.5 text-center`}>
          <span className="maya-oracle-role text-xs text-content-secondary">{label}</span>
          <strong className="maya-oracle-kin font-bold text-primary-strong">Kin {item?.kin ?? '—'}</strong>
          <span className="maya-oracle-name">{item?.fullName ?? '—'}</span>
          <span className="maya-oracle-sub text-xs text-content-secondary">{item?.tone?.actionZh}</span>
        </button>;
      })}
    </div>
    <div className="maya-oracle-detail grid gap-1 rounded-md border border-border bg-muted p-2" aria-live="polite">
      <div className="maya-oracle-detail-head flex items-center justify-between gap-[8px] flex-wrap">
        <strong>{selectedName} · {kin === undefined ? '' : `Kin ${kin} `}{node?.fullName ?? '—'}</strong>
        {seal?.mayaName && <span className="board-chip">{seal.mayaName}</span>}
      </div>
      <div className="maya-oracle-detail-desc text-xs/relaxed text-content-secondary">{ORACLE_ROLE_DESC[selected]}</div>
      {tone && <div className="maya-oracle-detail-power text-xs/relaxed text-content-secondary">能量特质：{tone.nameZh}（{tone.powerZh} / {tone.actionZh}）</div>}
    </div>
  </AstroPanel>;
}

function MayaCycles({ natalKin, annual, daily }: {
  natalKin: number;
  annual: ActivePersonalYear;
  daily: MayaData['dailyTransit'];
}) {
  const currentAge = annual.cycle.age;
  const cycleStart = currentAge - annual.cycle.cycleIndex;
  const birthYear = annual.anchorYear - currentAge;
  const [selection, setSelection] = useState<number>();
  const age = selection !== undefined && selection >= cycleStart && selection < cycleStart + 52 ? selection : currentAge;
  const castleIndex = Math.floor((age - cycleStart) / 13);
  const castle = PERSONAL_CASTLES[castleIndex];

  const preview = age !== currentAge;
  const yearKin = preview ? personalYearKinAtAge(natalKin, age) : annual.node;
  const annualDaily = mayaReferenceResonance(annual, daily);
  const isReturn = age > 0 && (age - cycleStart) % 52 === 0;
  const stats: Array<[string, string, string]> = [
    [`${birthYear + age} 流年印记${preview ? '（预览）' : ''}`, `Kin ${yearKin.kin} · ${yearKin.fullName}`,
      isReturn ? `满 ${age} 岁银河回归本命能量点` : `${castle.label}第 ${((age - cycleStart) % 13) + 1} 年`],
    [`${daily.date} 流日共时`, `流日 Kin ${daily.dayKin} ${daily.dayNode.fullName}`, `与本命合盘：Kin ${daily.compositeKin} ${daily.compositeNode.fullName}`],
    [`${annual.anchorYear} 流年与流日共振`, `Kin ${annualDaily.kin} ${annualDaily.fullName}`, `十三月亮历年主：Kin ${daily.yearBearerKin} ${daily.yearBearerName}`],
  ];

  return <AstroPanel aria-label="五十二年四城堡周期" heading="52 年四城堡周期" headClassName="maya-card-head" badge={<span className="board-chip">{birthYear + age}年 · {castle.label}{isReturn ? ` · ${age}岁银河回归` : ''}</span>}>
    <AstroChoices className="maya-castle-strip" label="选择城堡" active={castleIndex}
      onSelect={(index) => { if (index !== castleIndex) setSelection(cycleStart + index * 13); }}
      options={PERSONAL_CASTLES.map(({ color, label }, value) => ({
        value, label: <><span className={`maya-seal-dot is-${color} mr-1 inline-block size-2 rounded-full border border-border`} />{label}</>,
      }))} />
    <CycleStrip className={STRIP} buttonClassName={`maya-year-btn ${STRIP_BUTTON}`} label="选择流年印记"
      active={age} layoutKey={castleIndex} onSelect={setSelection}
      choices={Array.from({ length: 13 }, (_, index) => {
        const value = cycleStart + castleIndex * 13 + index;
        const node = personalYearKinAtAge(natalKin, value);
        return { value, current: value === currentAge, content: (
          <>
            <span className="maya-year-top text-xs text-content-secondary">{birthYear + value}年</span>
            <strong className="maya-year-kin font-bold text-primary-strong">Kin {node.kin}</strong>
            <span className="maya-year-name text-xs text-content-secondary">{node.fullName}</span>
          </>
        ) };
      })}
    />
    {preview && <p className="text-xs text-content-secondary">预览不改变参考日，共振仍按参考日所属流年 Kin {annual.node.kin} 计算。</p>}
    <CycleStats stats={stats} />
  </AstroPanel>;
}

export function MayaBoard({ method, data, result, personName }: BoardComponentProps) {
  const chart = readTypedAstroBoardData<'maya'>({ method, data, result });
  const kin = chart?.kin;
  const name = chart?.fullName;
  if (!chart || typeof kin !== 'number' || !name) return null;

  const { oracle, wavespell, seal, tone, composite } = chart;
  const natalCandidates = leapDayCandidates(chart.natalKinCandidates, kin);
  const annual = chart.personalYear;
  const daily = chart.dailyTransit;
  const beforeBirth = annual?.status === 'before_birth' || (annual?.cycle?.age ?? 0) < 0;
  const affirmation = chart.affirmationZh;
  const partnerKin = composite?.partnerKin;
  const partnerCandidates = leapDayCandidates(composite?.partnerNatalKinCandidates, partnerKin);
  const earthFamily = (chart.earthFamilyZh ?? '—')
    .replace(/（Core：([^）]+)）/g, '（$1）')
    .replace(/\(Core:\s*([^)]+)\)/g, '（$1）');

  const subjectName = personName?.trim() || (chart.person1Name && chart.person1Name !== '命主' ? chart.person1Name.trim() : undefined);
  const rawPartnerName = composite?.partnerName?.trim();
  const partnerName = rawPartnerName && rawPartnerName !== '乙方' ? rawPartnerName : undefined;
  const mayaTitle = composite
    ? (subjectName && partnerName ? `${subjectName} × ${partnerName} 的玛雅合盘`
      : subjectName || partnerName ? `${subjectName ?? partnerName} 的玛雅合盘` : '玛雅历 · 双人合盘')
    : formatPersonalBoardTitle('玛雅历 · 星系印记', subjectName, '玛雅历');

  return <BoardShell ariaLabel="玛雅历星系印记盘">
    <BoardHeader title={mayaTitle} subtitle={subjectName ? (chart.inputDate ?? '') : `${chart.person1Name ?? '命主'} · ${chart.inputDate ?? ''}`}
      badges={[
        { text: natalCandidates?.basis ?? `Kin ${kin}`, tone: 'accent' },
        { text: name, tone: 'good' },
        { text: chart.isGap === true ? '星系激活门' : '', tone: 'warn' },
        { text: chart.isLeapDay === true ? '闰日静心节点' : '', tone: 'warn' },
        { text: natalCandidates?.label ?? '', tone: 'warn' },
      ]} />
    {chart.input?.person1?.shichenIndex !== undefined && chart.hunabKuNote && <p className="maya-comp-hint text-xs/relaxed text-muted-foreground">{chart.hunabKuNote}</p>}
    {natalCandidates && <p className="maya-comp-hint text-xs/relaxed text-muted-foreground">波符、神谕与个人流年以{natalCandidates.basis}为基准。</p>}
    {composite && (
      <AstroPanel heading={<>双人合盘 · {partnerName ?? '乙方'}</>} headClassName="maya-card-head" badge={<span className="board-chip is-accent">合盘 Kin {composite.compositeKin} {composite.compositeNode?.fullName}</span>}>
        <div className="maya-comp-partner">{partnerName ?? '对方'}印记：{partnerCandidates?.basis ?? `Kin ${partnerKin ?? '—'}`} {composite.partnerFullName}</div>
        {chart.input?.person2?.shichenIndex !== undefined && <p className="maya-comp-hint text-xs/relaxed text-muted-foreground">{mayaShichenText(chart.input.person2.shichenIndex)}</p>}
        {([[subjectName ?? '甲方', natalCandidates], [partnerName ?? '乙方', partnerCandidates]] as const).map(([label, candidates], index) => candidates && (
          <div className="maya-comp-hint text-xs/relaxed text-muted-foreground" key={index}>{label}{candidates.label}；合盘以{candidates.basis}为基准。</div>
        ))}
        {Array.isArray(composite.candidates) && composite.candidates.map((pair, index) =>
          <div className="maya-comp-hint text-xs/relaxed text-muted-foreground" key={index}>{formatMayaPairCandidate(pair)}</div>)}
        {!composite.candidates && (composite.relationshipHints ?? []).map((hint, index) => <div className="maya-comp-hint text-xs/relaxed text-muted-foreground" key={index}>· {hint}</div>)}
      </AstroPanel>
    )}
    <BoardMetaGrid items={[
      ['太阳图腾', seal?.nameZh ?? '—'],
      ['银河音调', [tone?.nameZh, tone?.powerZh].filter(Boolean).join(' · ') || '—'],
      ['所在波符', wavespell ? `${wavespell.nameZh ?? ''} · 第 ${String(wavespell.day ?? '?')}/13 天` : '—'],
      ['所属城堡', chart.castle?.nameZh ?? '—'],
      ['13月亮历', chart.thirteenMoon?.labelZh ?? '—'],
      ['地球家族', earthFamily],
    ]} />
    <TermChipsBar items={['太阳图腾', '银河调性', '波符', '玛雅主印记']} category="人类图与玛雅" />
    {wavespell && <WavespellCard wavespell={wavespell} />}
    {chart.classicalLongCount?.calendarRound && chart.targetClassicalLongCount?.calendarRound && (
      <AstroPanel heading="古典长历与历轮 · GMT 584283" headClassName="maya-card-head">
        <BoardMetaGrid items={[
          ['出生长历', chart.classicalLongCount.longCountText],
          ['出生历轮', chart.classicalLongCount.calendarRound.label],
          ['参考日历轮', chart.targetClassicalLongCount.calendarRound.label],
          ['出生后首次同历轮日', chart.classicalLongCount.calendarRound.nextDate],
        ]} />
        <p className="text-xs text-content-secondary">卓尔金历与哈布历每 18,980 日重合一次，公历闰日也计入天数。</p>
      </AstroPanel>
    )}
    {natalCandidates && daily?.dayNode && chart.natalKinCandidates && (
      <AstroSection title="参考日双候选">
        {mayaCycleComparison(chart).map(line => <p className="text-xs/relaxed text-muted-foreground" key={line}>{line}</p>)}
      </AstroSection>
    )}
    {annual && (
      !beforeBirth && hasMayaCycleFields(annual, daily)
        ? <MayaCycles key={`${kin}-${daily.date}-${annual.cycle.age}`} natalKin={kin} annual={annual} daily={daily} />
        : <section className={PANEL} aria-label="五十二年四城堡周期">
            {beforeBirth ? '目标日期早于出生日期，个人流年尚未开始。' : '此盘缺少个人流年资料，暂无法显示 52 年四城堡周期。'}
          </section>
    )}
    {oracle && <MayaOracle oracle={oracle} />}
    {affirmation && (
      <AstroSection title="共时祈祷词"><p className="whitespace-pre-line font-serif">{affirmation}</p></AstroSection>
    )}
  </BoardShell>;
}
