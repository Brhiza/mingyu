import { useState } from 'react';
import { PERSONAL_CASTLES, buildKinNode, personalYearKinAtAge, type MayaData } from '../../../../systems/maya';
import { TermChipsBar } from '../shared/BoardPrimitives';
import { BoardHeader, BoardMetaGrid, BoardShell } from '../shared/BoardShell';
import { readFields, asArray, asNumber, asRecord, asString, strings, type BoardComponentProps, type UnknownRecord } from '../shared/types';
import { AstroChoices, AstroPanel, AstroSection, CHOICE, CycleStats, PANEL, STRIP, STRIP_BUTTON } from './AstroLayout';
import { readBoardData } from './board-utils';
import { CycleStrip } from '../shared/CycleStrip';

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

function leapDayCandidates(value: unknown, basisKin: number | undefined) {
  const candidates = asArray(value).map(asRecord);
  const before = asNumber(candidates.find((item) => item?.timeOfDay === 'before-noon')?.kin);
  const after = asNumber(candidates.find((item) => item?.timeOfDay === 'from-noon')?.kin);
  if (before === undefined || after === undefined) return undefined;
  return {
    label: `闰日时辰未知｜当地 12:00 前 Kin ${before}，12:00 起 Kin ${after}`,
    basis: basisKin === after ? `正午起候选 Kin ${after}` : `午前候选 Kin ${before}`,
  };
}

function hasMayaCycleFields(annual: UnknownRecord, daily: UnknownRecord | undefined) {
  const cycle = asRecord(annual.cycle);
  const age = asNumber(cycle?.age), index = asNumber(cycle?.cycleIndex), castle = asNumber(cycle?.castleNumber);
  return age !== undefined && Number.isInteger(age) && age >= 0 &&
    index !== undefined && Number.isInteger(index) && index >= 0 && index < 52 &&
    castle === Math.floor(index / 13) + 1 && Number.isInteger(annual.anchorYear) &&
    asString(daily?.date) !== undefined && asNumber(daily?.dayKin) !== undefined &&
    asString(asRecord(daily?.dayNode)?.fullName) !== undefined &&
    asNumber(daily?.compositeKin) !== undefined && asString(asRecord(daily?.compositeNode)?.fullName) !== undefined &&
    asNumber(daily?.yearBearerKin) !== undefined && asString(daily?.yearBearerName) !== undefined;
}

type ActivePersonalYear = Extract<MayaData['personalYear'], { status: 'active' }>;

const ORACLE_SLOTS = [
  ['guide', '指引'], ['antipode', '挑战'], ['destiny', '主印记'], ['analog', '支持'], ['occult', '隐藏推动'],
] as const;

function WavespellCard({ wavespell }: { wavespell: UnknownRecord }) {
  const day = Math.max(1, Math.min(13, asNumber(wavespell.day) ?? 1));
  const tone = asString(wavespell.toneNameZh);
  return <AstroPanel aria-label="波符十三日进程" heading={<>波符进程 · {asString(wavespell.nameZh) ?? '波符'}</>} headClassName="maya-card-head" badge={<span className="board-chip is-accent">第 {day} / 13 天{tone ? ` · ${tone}` : ''}</span>}>
    <div className="maya-wavespell-track grid grid-cols-13 gap-0.5" aria-label={`第${day}天`}>
      {Array.from({ length: 13 }, (_, i) => i + 1).map((step) => (
        <span key={step} aria-current={step === day ? 'step' : undefined}
          className={`maya-wavespell-step${step < day ? ' is-passed' : step === day ? ' is-current' : ''} rounded bg-muted py-1 text-center text-xs tabular-nums`}>{step}</span>
      ))}
    </div>
  </AstroPanel>;
}

function MayaOracle({ oracle }: { oracle: UnknownRecord }) {
  const [selected, setSelected] = useState<keyof typeof ORACLE_ROLE_DESC>('destiny');
  const node = asRecord(oracle[selected]);
  const seal = asRecord(node?.seal);
  const tone = asRecord(node?.tone);
  const kin = asNumber(node?.kin);
  const selectedName = ORACLE_SLOTS.find(([key]) => key === selected)?.[1];

  return <AstroPanel aria-label="五方神谕十字阵" heading="五方神谕十字阵" headClassName="maya-card-head">
    <div className="maya-oracle-grid relative mx-auto grid w-full max-w-lg grid-cols-3 grid-rows-3 gap-1.5">
      <svg className="maya-oracle-links pointer-events-none absolute inset-0 size-full fill-none stroke-border-strong" viewBox="0 0 300 300" preserveAspectRatio="none" aria-hidden="true">
        <path d="M50 150H250 M150 50V250" vectorEffect="non-scaling-stroke" />
      </svg>
      {ORACLE_SLOTS.map(([key, label]) => {
        const item = asRecord(oracle[key]);
        const itemSeal = asRecord(item?.seal);
        const itemTone = asRecord(item?.tone);
        const color = SEAL_COLORS[asString(itemSeal?.color) ?? 'white'] ?? SEAL_COLORS.white;
        return <button key={key} type="button" data-role={key} aria-pressed={selected === key} onClick={() => setSelected(key)}
          className={`maya-oracle-tile ${CHOICE} ${color} relative z-1 grid h-full min-w-0 content-center gap-0.5 text-center`}>
          <span className="maya-oracle-role text-xs text-content-secondary">{label}</span>
          <strong className="maya-oracle-kin font-bold text-primary-strong">Kin {asNumber(item?.kin) ?? '—'}</strong>
          <span className="maya-oracle-name">{asString(item?.fullName) ?? '—'}</span>
          <span className="maya-oracle-sub text-xs text-content-secondary">{asString(itemTone?.actionZh)}</span>
        </button>;
      })}
    </div>
    <div className="maya-oracle-detail grid gap-1 rounded-md border border-border bg-muted p-2" aria-live="polite">
      <div className="maya-oracle-detail-head flex items-center justify-between gap-[8px] flex-wrap">
        <strong>{selectedName} · {kin === undefined ? '' : `Kin ${kin} `}{asString(node?.fullName) ?? '—'}</strong>
        {asString(seal?.mayaName) && <span className="board-chip">{asString(seal?.mayaName)}</span>}
      </div>
      <div className="maya-oracle-detail-desc text-xs/relaxed text-content-secondary">{ORACLE_ROLE_DESC[selected]}</div>
      {tone && <div className="maya-oracle-detail-power text-xs/relaxed text-content-secondary">能量特质：{asString(tone.nameZh)}（{asString(tone.powerZh)} / {asString(tone.actionZh)}）</div>}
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

  const yearKin = personalYearKinAtAge(natalKin, age);
  const annualDaily = buildKinNode(yearKin.kin + daily.dayKin);
  const isReturn = age > 0 && (age - cycleStart) % 52 === 0;
  const stats: Array<[string, string, string]> = [
    [`${birthYear + age} 流年印记`, `Kin ${yearKin.kin} · ${yearKin.fullName}`,
      isReturn ? '满 52 岁银河回归本命能量点' : `${castle.label}第 ${((age - cycleStart) % 13) + 1} 年`],
    [`${daily.date} 流日共时`, `流日 Kin ${daily.dayKin} ${daily.dayNode.fullName}`, `与本命合盘：Kin ${daily.compositeKin} ${daily.compositeNode.fullName}`],
    ['流年与流日共振', `Kin ${annualDaily.kin} ${annualDaily.fullName}`, `十三月亮历年主：Kin ${daily.yearBearerKin} ${daily.yearBearerName}`],
  ];

  return <AstroPanel aria-label="五十二年四城堡周期" heading="52 年四城堡周期" headClassName="maya-card-head" badge={<span className="board-chip">{birthYear + age}年 · {castle.label}{isReturn ? ' · 银河回归' : ''}</span>}>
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
    <CycleStats stats={stats} />
  </AstroPanel>;
}

export function MayaBoard({ method, data, result }: BoardComponentProps) {
  const chart = readBoardData({ method, data, result });
  const kin = asNumber(chart?.kin);
  const name = asString(chart?.fullName);
  if (!chart || kin === undefined || !name) return null;

  const [oracle, wavespell, seal, tone] = readFields(chart, asRecord, 'oracle', 'wavespell', 'seal', 'tone');
  const natalCandidates = leapDayCandidates(chart.natalKinCandidates, kin);
  const annual = asRecord(chart.personalYear);
  const daily = asRecord(chart.dailyTransit);
  const beforeBirth = annual?.status === 'before_birth' || (asNumber(asRecord(annual?.cycle)?.age) ?? 0) < 0;
  const affirmation = asString(chart.affirmationZh);
  const composite = asRecord(chart.composite);
  const partnerKin = asNumber(composite?.partnerKin);
  const partnerCandidates = leapDayCandidates(composite?.partnerNatalKinCandidates, partnerKin);
  const earthFamily = (asString(chart.earthFamilyZh) ?? '—')
    .replace(/（Core：([^）]+)）/g, '（$1）')
    .replace(/\(Core:\s*([^)]+)\)/g, '（$1）');

  return <BoardShell ariaLabel="玛雅历星系印记盘">
    <BoardHeader title="玛雅历 · 星系印记" subtitle={`${asString(chart.person1Name) ?? '命主'} · ${asString(chart.inputDate) ?? ''}`}
      badges={[
        { text: natalCandidates?.basis ?? `Kin ${kin}`, tone: 'accent' },
        { text: name, tone: 'good' },
        { text: chart.isGap === true ? '星系激活门' : '', tone: 'warn' },
        { text: chart.isLeapDay === true ? '闰日静心节点' : '', tone: 'warn' },
        { text: natalCandidates?.label ?? '', tone: 'warn' },
      ]} />
    {natalCandidates && <p className="maya-comp-hint text-xs/relaxed text-muted-foreground">波符、神谕与个人流年以{natalCandidates.basis}为基准。</p>}
    <BoardMetaGrid items={[
      ['太阳图腾', asString(seal?.nameZh) ?? '—'],
      ['银河音调', [asString(tone?.nameZh), asString(tone?.powerZh)].filter(Boolean).join(' · ') || '—'],
      ['所在波符', wavespell ? `${asString(wavespell.nameZh) ?? ''} · 第 ${String(wavespell.day ?? '?')}/13 天` : '—'],
      ['所属城堡', asString(asRecord(chart.castle)?.nameZh) ?? '—'],
      ['13月亮历', asString(asRecord(chart.thirteenMoon)?.labelZh) ?? '—'],
      ['地球家族', earthFamily],
    ]} />
    <TermChipsBar items={['太阳图腾', '银河调性', '波符', '玛雅主印记']} category="人类图与玛雅" />
    {wavespell && <WavespellCard wavespell={wavespell} />}
    {annual && (
      !beforeBirth && hasMayaCycleFields(annual, daily)
        ? <MayaCycles natalKin={kin} annual={annual as ActivePersonalYear} daily={daily as MayaData['dailyTransit']} />
        : <section className={PANEL} aria-label="五十二年四城堡周期">
            {beforeBirth ? '目标日期早于出生日期，个人流年尚未开始。' : '此盘缺少个人流年资料，暂无法显示 52 年四城堡周期。'}
          </section>
    )}
    {oracle && <MayaOracle oracle={oracle} />}
    {affirmation && (
      <AstroSection title="共时祈祷词"><p className="whitespace-pre-line font-serif">{affirmation}</p></AstroSection>
    )}
    {composite && (
      <AstroPanel heading={<>双人合盘 · {asString(composite.partnerName) ?? '乙方'}</>} headClassName="maya-card-head" badge={<span className="board-chip is-accent">合盘 Kin {asNumber(composite.compositeKin)} {asString(asRecord(composite.compositeNode)?.fullName)}</span>}>
        <div className="maya-comp-partner">对方印记：{partnerCandidates?.basis ?? `Kin ${partnerKin ?? '—'}`} {asString(composite.partnerFullName)}</div>
        {([['甲方', natalCandidates], ['乙方', partnerCandidates]] as const).map(([label, candidates]) => candidates && (
          <div className="maya-comp-hint text-xs/relaxed text-muted-foreground" key={label}>{label}{candidates.label}；合盘以{candidates.basis}为基准。</div>
        ))}
        {strings(composite.relationshipHints).map((hint, index) => <div className="maya-comp-hint text-xs/relaxed text-muted-foreground" key={index}>· {hint}</div>)}
      </AstroPanel>
    )}
  </BoardShell>;
}
