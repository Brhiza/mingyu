import { WesternClockNote } from './WesternClockNote';
import { useId, useState } from 'react';
import type { PlanetaryReturnResult } from '../../../../systems/human-design/cycles';
import { CENTERS_META, CHANNELS, type CenterId } from '../../../../systems/human-design/constants';
import type { MethodData } from '../shared/method-types';
import { TermChipsBar } from '../shared/BoardPrimitives';
import { BoardDensityToggle, useBoardDensity } from '../shared/board-density';
import { BoardBadge, BoardHeader, BoardMetaGrid, BoardShell } from '../shared/BoardShell';
import { asNumber, asString, formatPersonalBoardTitle, records, strings, type BoardComponentProps } from '../shared/types';
import { AstroPanel, AstroSection, AstroTable, PANEL, formatUtcZh } from './AstroLayout';
import { readTypedAstroBoardData } from './board-utils';

type HumanDesignData = MethodData<'human-design'>;
import { svgButton } from '../shared/WheelSvg';
import { BoardTabs, TagList } from '../shared/BoardLayout';

const CENTER_FILLS: Record<CenterId, string> = {
  head: '#fef08a', ajna: '#bbf7d0', throat: '#fed7aa', g: '#fde047', heart: '#fecaca',
  spleen: '#fdba74', solarPlexus: '#fcd34d', sacral: '#fca5a5', root: '#d6d3d1',
};
const CENTER_SHORT_ZH: Record<CenterId, string> = {
  head: '头顶', ajna: '逻辑', throat: '喉咙', g: 'G中心', heart: '意志力',
  spleen: '直觉', solarPlexus: '情绪', sacral: '荐骨', root: '根部',
};

function stripEnParens(text: string): string {
  return text.replace(/\s*[（(][A-Za-z][^）)]*[）)]/g, '').replace(/\s+/g, ' ').trim();
}

const CHANNEL_MIDPOINTS: Record<string, readonly [number, number?]> = {
  '20-57': [112, 290], '20-34': [148, 300], '10-57': [132, 356], '10-34': [166, 348],
  '24-61': [186], '4-63': [214], '17-62': [186], '11-56': [214], '7-31': [186], '13-33': [214],
  '5-15': [186], '29-46': [214], '42-53': [186], '9-52': [214], '1-8': [200], '23-43': [200],
  '2-14': [200], '3-60': [200], '10-20': [162, 240], '34-57': [138, 398],
};

function channelHalfPath(centers: readonly [CenterId, CenterId], id: string, index: number) {
  const [first, second] = centers.map((center) => CENTERS_META[center].svg);
  const [mx, my = (first.y + second.y) / 2] = CHANNEL_MIDPOINTS[id] ?? [(first.x + second.x) / 2];
  const { x, y } = index === 0 ? first : second;
  return `M ${x} ${y} L ${mx} ${my}`;
}

const CENTER_POLYGONS: Partial<Record<CenterId, string>> = {
  head: '166,70 234,70 200,18', ajna: '166,94 234,94 200,146',
  g: '200,244 242,286 200,328 158,286', heart: '246,326 304,292 304,344',
  spleen: '52,358 106,392 52,426', solarPlexus: '348,358 294,392 348,426',
};
const CENTER_IDS = Object.keys(CENTERS_META) as CenterId[];

function CenterShape({ id, defined }: { id: CenterId; defined: boolean }) {
  const props = {
    fill: defined ? CENTER_FILLS[id] : 'var(--surface-base, #ffffff)',
    stroke: defined ? 'var(--wuxing-tu, #78350f)' : 'var(--border-strong, #9ca3af)',
    strokeWidth: defined ? 2.4 : 1.6,
    className: 'hd-center-shape',
  };
  const points = CENTER_POLYGONS[id];
  if (points) return <polygon points={points} {...props} />;
  const { x, y } = CENTERS_META[id].svg;
  return <rect x={x - 28} y={y - 28} width={56} height={56} rx={6} {...props} />;
}

function BodyGraph({ chart }: { chart: HumanDesignData }) {
  const patternId = useId();
  const [selection, setSelection] = useState<CenterId>();
  const definedCenters = new Set(strings(chart.definedCenters));
  const selected = selection ?? CENTER_IDS.find((id) => definedCenters.has(id)) ?? 'g';
  const meta = CENTERS_META[selected];
  const isDefined = definedCenters.has(selected);
  const colors = new Map<number, string>();
  for (const row of Array.isArray(chart.activatedGates) ? chart.activatedGates : []) {
    const gate = asNumber(row?.gate);
    const color = asString(row?.activationColor);
    if (gate !== undefined && color) colors.set(gate, color);
  }
  const strokeFor = (gate: number) => {
    const color = colors.get(gate);
    if (color === 'both') return `url(#${patternId})`;
    if (color === 'personality') return 'var(--text-strong)';
    if (color === 'design') return 'var(--danger-text)';
    return undefined;
  };

  return <div className="wb-card hd-body-svg-card grid min-w-0 gap-2 rounded-lg border border-border bg-card p-2 @max-[540px]:order-first @max-[540px]:col-span-full">
    <svg viewBox="0 0 400 546" className="hd-body-svg mx-auto block h-auto w-full max-w-[340px]" role="group" aria-label="人类图身体图">
      <defs>
        <pattern id={patternId} width="8" height="8" patternTransform="rotate(45)" patternUnits="userSpaceOnUse">
          <rect width="4" height="8" fill="var(--text-strong)" />
          <rect x="4" width="4" height="8" fill="var(--danger-text)" />
        </pattern>
      </defs>
      {CHANNELS.map(({ id, gates, centers }) => (
        <g key={id}>
          {gates.map((gate, index) => {
            const stroke = strokeFor(gate);
            return <path key={gate} d={channelHalfPath(centers, id, index)}
              fill="none" stroke={stroke ?? 'var(--border-soft, #e5e7eb)'} strokeWidth={stroke ? 5.5 : 4} strokeLinecap="round" />;
          })}
        </g>
      ))}
      {CENTER_IDS.map((id) => {
        const defined = definedCenters.has(id);
        const { x, y } = CENTERS_META[id].svg;
        const labelY = id === 'head' ? y + 10 : id === 'ajna' ? y - 6 : id === 'heart' ? y + 3 : y + 4;
        const labelX = id === 'heart' ? x + 10 : id === 'spleen' ? x - 8 : id === 'solarPlexus' ? x + 8 : x;
        return <g key={id} className={`hd-center-node${selected === id ? ' is-selected' : ''}`}
          {...svgButton(`${CENTERS_META[id].nameZh}（${defined ? '已定义' : '开放'}）`, selected === id, () => setSelection(id))}>
          <CenterShape id={id} defined={defined} />
          <text x={labelX} y={labelY} textAnchor="middle" fontSize={id === 'heart' ? 9.5 : 10.5}
            fontWeight={defined ? 700 : 500} fill={defined ? '#111827' : 'var(--text-secondary, #6b7280)'} pointerEvents="none">
            {CENTER_SHORT_ZH[id]}
          </text>
        </g>;
      })}
    </svg>
    <div className="hd-center-detail grid gap-1 rounded-md border border-border bg-muted p-2" aria-live="polite">
      <div className="hd-center-detail-head flex items-center gap-[6px] flex-wrap">
        <strong>{meta.nameZh}</strong>
        <BoardBadge tone={isDefined ? 'good' : 'neutral'}>
          {isDefined ? '已定义（稳定输出）' : '开放空白（受环境放大）'}
        </BoardBadge>
        {meta.isMotor && <span className="board-chip">动力中心</span>}
        {meta.isAwareness && <span className="board-chip">觉察中心</span>}
        {meta.isPressure && <span className="board-chip">压力中心</span>}
      </div>
      <div className="hd-center-detail-text text-xs/relaxed text-content-secondary">{isDefined ? meta.definedThemeZh : meta.undefinedThemeZh}</div>
    </div>
  </div>;
}

function PlanetColumn({ title, items, side }: { title: string; items: HumanDesignData['design']; side: 'design' | 'personality' }) {
  return <div className={`${PANEL} hd-col-${side} @max-[540px]:p-1`}>
    <AstroTable aria-label={`${title}闸门与爻线表`} rows={items}
      caption={<caption className={`mb-1 text-left text-xs font-bold ${side === 'design' ? 'text-destructive' : ''}`}>{title}</caption>}
      columns={[
        ['', (item) => <>{asString(item.symbol)} {asString(item.nameZh)}</>],
        ['', (item) => <span className={side === 'design' ? 'text-destructive' : undefined}>{asString(item.gateLine)}{item.retrograde ? ' ℞' : ''}</span>],
      ]} />
  </div>;
}

function channelLabel(item: { id?: string; nameZh?: string }) {
  return [asString(item.id), asString(item.nameZh)].filter(Boolean).join(' ');
}

function formatChannels(value: unknown) {
  return records(value).map(channelLabel).filter(Boolean).join('、') || '无';
}

function TransitCard({ transit }: { transit: NonNullable<HumanDesignData['transitOverlay']> }) {
  const reference = asString(transit.referenceTimeUtc);
  if (!reference || !asString(transit.status) ||
      (transit.status === 'ok' && (!Array.isArray(transit.electromagneticChannels) || !Array.isArray(transit.pureTransitChannels)))) return null;
  const note = transit.status === 'ok' ? asString(transit.shiftSummary) : '参考时刻超出星历范围（1900–2100 年）';
  return <section aria-label="过境合成通道">
    <AstroSection title={<>过境合成通道 <span className="board-chip">{formatUtcZh(reference)}</span></>}>
      {transit.status === 'ok' && <BoardMetaGrid items={[
        ['电磁接通通道', formatChannels(transit.electromagneticChannels)],
        ['纯过境通道', formatChannels(transit.pureTransitChannels)],
      ]} />}
      {note && <p className="wb-subtitle">{note}</p>}
    </AstroSection>
  </section>;
}

function returnPasses(result: PlanetaryReturnResult) {
  const status = {
    ok: '', partial_range: '部分搜寻窗口超出星历范围',
    out_of_range: '超出 1900–2100 年星历', not_found: '窗口内无精确交会',
  }[result.status];
  const times = result.passes.map(({ exactTimeUtc, direction }) =>
    `${formatUtcZh(exactTimeUtc)} ${direction === 'direct' ? '顺行' : direction === 'retrograde' ? '逆行' : '停驻'}`);
  return [...times, status].filter(Boolean).join(' ｜ ') || '无交会记录';
}

function ReturnsCard({ returns }: { returns: HumanDesignData['lifeReturns'] }) {
  const [selected, setSelected] = useState(0);
  const { solarReturn, saturnReturns, uranusOpposition, chironReturn } = returns;
  const valid = (item: PlanetaryReturnResult | undefined) =>
    asString(item?.status) && Array.isArray(item?.passes) &&
    item.passes.every((pass) => asString(pass?.exactTimeUtc) && asString(pass.direction));
  if (asNumber(solarReturn?.year) === undefined || !Array.isArray(saturnReturns) ||
      ![solarReturn.personalityReturn, saturnReturns[0], saturnReturns[1], uranusOpposition, chironReturn].every(valid) ||
      (solarReturn.designReturn && !valid(solarReturn.designReturn))) return null;

  const solarRows: Array<[string, string]> = [];
  if (solarReturn.status === 'before_birth') {
    solarRows.push(['太阳回归', '参考时刻早于出生，尚无个人太阳回归']);
  } else {
    solarRows.push([`${solarReturn.year} 年本命太阳回归`, returnPasses(solarReturn.personalityReturn)]);
    if (solarReturn.designReturn) solarRows.push(['设计太阳回归（-88°）', returnPasses(solarReturn.designReturn)]);
    const core = solarReturn.coreGates;
    if (core && [core.sunGate, core.sunLine, core.earthGate, core.earthLine, core.southNodeGate, core.northNodeGate].every(Number.isFinite)) {
      solarRows.push(['流年核心闸门', `太阳 ${core.sunGate}.${core.sunLine} ｜ 地球 ${core.earthGate}.${core.earthLine} ｜ 南北交点 ${core.southNodeGate}／${core.northNodeGate} ｜ ${solarReturn.incarnationCrossAngleZh}`]);
      if (Array.isArray(solarReturn.newlyBridgedChannels)) {
        solarRows.push(['流年接通通道', formatChannels(solarReturn.newlyBridgedChannels)]);
      }
    }
  }
  const groups: Array<{ label: string; rows: Array<[string, string]> }> = [
    { label: '太阳回归', rows: solarRows },
    { label: '土星回归', rows: [['第一次土星回归', returnPasses(saturnReturns[0])], ['第二次土星回归', returnPasses(saturnReturns[1])]] },
    { label: '天王对分', rows: [['天王星对分', returnPasses(uranusOpposition)]] },
    { label: '凯龙回归', rows: [['凯龙星回归', returnPasses(chironReturn)]] },
  ];
  return <AstroPanel aria-label="四大生命回归" heading="四大生命回归" headClassName="hd-card-head" badge={<span className="board-chip is-accent">{groups[selected].label}</span>}>
    <BoardTabs label="选择回归周期" active={selected} onSelect={setSelected}
      options={groups.map(({ label }, value) => ({ label, value }))} />
    <div aria-live="polite"><BoardMetaGrid items={groups[selected].rows} /></div>
  </AstroPanel>;
}

function CompositeCard({ composite, chart, simple }: {
  composite: NonNullable<HumanDesignData['composite']>; chart: HumanDesignData; simple: boolean;
}) {
  const partner = composite.person2;
  const channels = composite.channels;
  const p1 = asString(composite.person1Name) ?? '命主一';
  const p2 = asString(composite.person2Name) ?? '命主二';
  const groups = [
    ['电磁吸引（各自补全一半，产生火花）', records(channels?.electromagnetic)],
    ['伴侣共鸣（双方皆已定义，天然同步）', records(channels?.companionship)],
    ['主导牵引（一方整条覆盖另一方空白）', records(channels?.dominance)],
    ['妥协磨合（一方整条覆另一方单闸门）', records(channels?.compromise)],
  ] as const;
  const summary = (person: { type?: { nameZh?: string }; profile?: { code?: string }; authority?: { nameZh?: string } } | undefined) => [
    asString(person?.type?.nameZh), asString(person?.profile?.code), asString(person?.authority?.nameZh),
  ].filter(Boolean).join(' · ');
  const centers = (value: unknown) => strings(value).map((id) => CENTER_SHORT_ZH[id as CenterId] ?? id).join('、') || '无';
  return <>
    <BoardHeader title="人类图双人合图" subtitle={`${p1} × ${p2}`} action={<BoardDensityToggle />} badges={[
      { text: asString(composite.centerRatioLabelZh) ?? asString(composite.centerRatio) ?? '', tone: 'accent' },
      { text: `电磁 ${groups[0][1].length} · 伴侣 ${groups[1][1].length}`, tone: 'good' },
      { text: `主导 ${groups[2][1].length} · 妥协 ${groups[3][1].length}` },
    ]} />
    <BoardMetaGrid items={[
      [p1, summary(chart)], [p2, summary(partner)],
      ['合图新点亮中心', centers(composite.newlyDefinedCenters)], ['共同开放中心', centers(composite.combinedOpenCenters)],
    ]} />
    {!simple && <BoardMetaGrid items={groups.map(([label, items]) => [`${label}（${items.length}）`, formatChannels(items)])} />}
  </>;
}

export function HumanDesignBoard({ method, data, result, personName }: BoardComponentProps) {
  const [density] = useBoardDensity();
  const simple = density === 'simple';
  const chart = readTypedAstroBoardData<'human-design'>({ method, data, result });
  const type = chart?.type;
  if (!chart || !type || !Array.isArray(chart.personality) || !Array.isArray(chart.design)) return null;
  const profile = chart.profile;
  const composite = chart.composite;
  const channels = Array.isArray(chart.definedChannels) ? chart.definedChannels : [];
  const hanging = Array.isArray(chart.hangingGates) ? chart.hangingGates : [];
  const transit = chart.transitOverlay;
  const returns = chart.lifeReturns;
  const rollbackDays = asNumber(chart.basis?.rollbackDays);
  const typeName = asString(type.nameZh) ?? '';

  const personalShell = <BoardShell className="human-design-board-shell" ariaLabel="人类图身体图">
    <BoardHeader title={composite ? `${asString(composite.person1Name) ?? '命主一'} 个人人类图` : formatPersonalBoardTitle('人类图 BodyGraph', personName, '人类图')}
      action={composite ? undefined : <BoardDensityToggle />}
      badges={[
        { text: typeName, tone: 'accent' },
        { text: [asString(profile?.code), asString(profile?.nameZh)].filter(Boolean).join(' '), tone: 'good' },
        { text: asString(chart.definition?.nameZh) ?? '' },
      ]} />
    <WesternClockNote />
    {strings(chart.basis?.solarProjection).map(text => <p className="wb-note-box" key={text}>{composite ? '命主一' : ''}{text}</p>)}
    {strings(composite?.person2?.basis?.solarProjection).map(text => <p className="wb-note-box" key={'second'+text}>命主二{text}</p>)}
    <BoardMetaGrid items={[
      ['人生策略', stripEnParens(asString(type.strategyZh) ?? '—')],
      ['内在权威', stripEnParens(asString(chart.authority?.nameZh) ?? '—')],
      ['轮回交叉', stripEnParens(asString(chart.incarnationCross?.summary) ?? '—')],
      ...(!simple ? [
        ['变量箭头', asString(chart.variables?.code) ?? '—'] as [string, string],
        ['正念 / 非我', `${stripEnParens(asString(type.signatureZh) ?? '')} / ${stripEnParens(asString(type.notSelfZh) ?? '')}`] as [string, string],
        ['设计回溯', rollbackDays === undefined ? '—' : `-${Number(rollbackDays.toFixed(4))} 天（太阳 -88°）`] as [string, string],
      ] : []),
    ]} />
    {!simple && <TermChipsBar items={[stripEnParens(typeName), '内在权威', '人生角色', '能量中心']} category="人类图与玛雅" />}
    <div className="hd-body-grid grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1fr)] items-start gap-2 @max-[540px]:grid-cols-2">
      <PlanetColumn title="设计（红 · 潜意识）" items={chart.design} side="design" />
      <BodyGraph chart={chart} />
      <PlanetColumn title="个性（黑 · 意识）" items={chart.personality} side="personality" />
    </div>
    <AstroPanel heading={<>已定义通道（{channels.length}/36）</>} headClassName="hd-card-head" badge={<span className="board-chip">{channels.length ? `${channels.length} 条接通` : '反映者全开放'}</span>}>
      {channels.length > 0 ? <TagList className="wb-chip-wrap" tagClassName="board-chip is-accent"
        tags={channels.map((item) => ({ text: channelLabel(item) }))} /> : <p className="wb-subtitle">无已定义通道（全开放反映者结构）</p>}
      {!!hanging.length && <details>
        <summary className="cursor-pointer text-sm">悬空闸门（等待对接通道 · {hanging.length} 个）</summary>
        <TagList className="wb-chip-wrap pt-1" tagClassName="board-chip"
          tags={hanging.map((gate) => ({ text: `${asNumber(gate.gate) ?? asString(gate.gate)} ${asString(gate.nameZh) ?? ''}` }))} />
      </details>}
    </AstroPanel>
    {!simple && transit && <TransitCard transit={transit} />}
    {!simple && returns && <ReturnsCard returns={returns} />}
  </BoardShell>;

  if (!composite) return personalShell;
  return <div className="synastry-board-stack grid min-w-0 gap-4 max-[679px]:gap-2">
    <BoardShell className="human-design-composite-shell" ariaLabel="人类图双人合图">
      <CompositeCard composite={composite} chart={chart} simple={simple} />
    </BoardShell>
    {personalShell}
  </div>;
}
