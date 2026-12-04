import { Fragment, useState } from 'react';
import type { QizhengMansionBoundary } from '../../../../systems/qizheng/mansions';
import { qizhengAnnualMinorLimit, resolveDongweiMajorLimit, type QizhengMajorLimit } from '../../../../systems/qizheng/time-lords';
import { qizhengStarName } from '../../../../systems/qizheng/tradition';
import { BoardDetailBar, BoardModalTrigger, TermChipsBar } from '../shared/BoardPrimitives';
import { BoardHeader, BoardMetaGrid, BoardSection, BoardShell } from '../shared/BoardShell';
import { BoardClassicsTrigger } from '../shared/ClassicsCard';
import { BadgeList } from '../shared/BoardLayout';
import { buildWedgePath, polarXY, svgButton, WheelRings } from '../shared/WheelSvg';
import { asArray, asNumber, asRecord, asString, records, strings, type BoardComponentProps, type UnknownRecord } from '../shared/types';
import { AstroTable, CHOICE } from './AstroLayout';
import { readBoardData } from './board-utils';
import { CycleStrip } from '../shared/CycleStrip';

const SIGN_BRANCHES = ['戌', '酉', '申', '未', '午', '巳', '辰', '卯', '寅', '丑', '子', '亥'] as const;
const QUADRANTS = [
  ['east', '角亢氐房心尾箕'], ['north', '斗牛女虚危室壁'],
  ['west', '奎娄胃昴毕觜参'], ['south', '井鬼柳星张翼轸'],
] as const;
const STAR_ROLES = [
  { key: 'en', label: '恩' }, { key: 'nan', label: '难' }, { key: 'yong', label: '用' }, { key: 'chou', label: '仇' },
] as const;

type Selection = { star: number } | { palace: number } | null;
type Roles = ReturnType<typeof getRoles>;

function getRoles(enNan: UnknownRecord | undefined) {
  return STAR_ROLES.map((role) => ({
    ...role,
    names: new Set(strings(enNan?.[`${role.key}Stars`])),
  }));
}

function starRole(star: UnknownRecord, roles: Roles) {
  const name = asString(star.name) ?? '';
  return roles.find(({ names }) => names.has(qizhengStarName(name) ?? name));
}

function starPosition(star: UnknownRecord) {
  const xiu = asString(star.xiu);
  const degree = asNumber(star.xiuDegree);
  return xiu ? `${xiu}宿${degree === undefined ? '' : ` ${degree.toFixed(1)}°`}` : '—';
}

function starSignIndex(star: UnknownRecord) {
  return asNumber(star.signIndex) ?? SIGN_BRANCHES.findIndex((branch) => branch === star.signBranch);
}

const CENTER = 220;
const R_MANSION = 208;
const R_OUTER = 178;
const R_MIDDLE = 142;
const R_INNER = 104;
const R_CORE = 52;

function wheelPoint(radius: number, longitude: number) {
  return polarXY(CENTER, CENTER, radius, longitude);
}

function wheelLine(longitude: number, from: number, to: number) {
  const [x1, y1] = wheelPoint(from, longitude);
  const [x2, y2] = wheelPoint(to, longitude);
  return { x1, y1, x2, y2 };
}

function spacedMansions(boundaries: UnknownRecord[]) {
  const entries = boundaries.flatMap((row) => {
    const longitude = asNumber(row.longitude);
    const width = asNumber(row.widthDegrees);
    const name = asString(row.mansion);
    return longitude === undefined || width === undefined || !name
      ? [] : [{ name, longitude, label: (longitude + width / 2) % 360 }];
  }).sort((a, b) => a.label - b.label);

  for (let pass = 0; pass < 3 && entries.length > 1; pass += 1) {
    entries.forEach((entry, index) => {
      const next = entries[(index + 1) % entries.length];
      const distance = (next.label - entry.label + 360) % 360;
      if (distance >= 7.2) return;
      const push = (7.2 - distance) / 2;
      entry.label = (entry.label - push + 360) % 360;
      next.label = (next.label + push) % 360;
    });
  }
  return entries;
}

function spacedStars(stars: UnknownRecord[]) {
  const entries = stars.flatMap((star, index) => {
    const value = asNumber(star.longitude);
    if (value === undefined) return [];
    const longitude = (value % 360 + 360) % 360;
    return [{ star, index, longitude, label: longitude }];
  }).sort((a, b) => a.longitude - b.longitude);

  for (let pass = 0; pass < 100; pass += 1) {
    let moved = false;
    for (const [index, entry] of entries.entries()) {
      for (let j = index + 1; j < entries.length; j += 1) {
        const other = entries[j];
        const delta = (other.label - entry.label + 540) % 360 - 180;
        const overlap = 14 - Math.abs(delta);
        if (overlap < 0.01) continue;
        const push = (delta < 0 ? -overlap : overlap) / 2;
        entry.label = (entry.label - push + 360) % 360;
        other.label = (other.label + push + 360) % 360;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return entries;
}

function QizhengWheel({ chart, stars, palaces, roles, selection, onSelect }: {
  chart: UnknownRecord;
  stars: UnknownRecord[];
  palaces: UnknownRecord[];
  roles: Roles;
  selection: Selection;
  onSelect: (selection: Selection) => void;
}) {
  const mingDu = asRecord(chart.mingDu);
  const mingDuLon = asNumber(mingDu?.longitude);
  const mingZhu = asString(chart.mingZhu);
  const sect = asString(asRecord(chart.enNan)?.sect);
  const moonName = asString(asRecord(chart.moonPhase)?.eightPhaseName);
  const activeStarIndex = selection && 'star' in selection ? selection.star : undefined;
  const activeStar = activeStarIndex === undefined ? undefined : stars[activeStarIndex];
  const activePalace = selection && 'palace' in selection ? selection.palace : undefined;
  const activePalaceName = activePalace === undefined ? undefined : [
    SIGN_BRANCHES[activePalace],
    asString(palaces.find((item) => item.signIndex === activePalace)?.palace),
  ].filter(Boolean).join('');
  const activePalaceStars = activePalace === undefined ? undefined : stars
    .filter((star) => starSignIndex(star) === activePalace)
    .map((star) => asString(star.name)).filter(Boolean).join('、');

  return <div className="qizheng-wheel-box flex flex-col justify-center items-center min-w-0">
    <svg viewBox="0 0 440 440" className="qizheng-svg mx-auto block h-auto w-full max-w-[440px]" role="group" aria-label="七政四余二十八宿十二宫星盘">
      <WheelRings cx={CENTER} cy={CENTER} prefix="qizheng" rings={{
        mansion: R_MANSION, outer: R_OUTER, mid: R_MIDDLE, inner: R_INNER, core: R_CORE,
      }} />
      {spacedMansions(records(chart.mansionBoundaries)).map(({ name, longitude, label }) => {
        const [x, y] = wheelPoint((R_OUTER + R_MANSION) / 2, label);
        const quadrant = QUADRANTS.find(([, names]) => names.includes(name))?.[0] ?? 'east';
        return <Fragment key={name}>
          <line {...wheelLine(longitude, R_OUTER, R_MANSION)} className="qizheng-mansion-spoke stroke-(--border-soft) stroke-[0.7]" />
          <text x={x} y={y} textAnchor="middle" dominantBaseline="central"
            className={`qizheng-mansion-text is-quad-${quadrant} fill-(--text-secondary)`}>{name}</text>
        </Fragment>;
      })}
      {SIGN_BRANCHES.map((fallbackBranch, index) => {
        const palace = palaces.find((item) => asNumber(item.signIndex) === index);
        const branch = asString(palace?.signBranch) ?? fallbackBranch;
        const name = asString(palace?.palace);
        const isMing = chart.mingGong === index;
        const isShen = chart.shenGong === index;
        const selected = activePalace === index;
        const highlighted = selected || (activeStar && starSignIndex(activeStar) === index);
        const start = index * 30;
        const [bx, by] = wheelPoint((R_OUTER + R_MIDDLE) / 2, start + 15);
        const [px, py] = wheelPoint((R_MIDDLE + R_INNER) / 2, start + 15);
        return <g key={branch} className={`qizheng-palace-sector${highlighted ? ' is-active' : ''}`}
          {...svgButton(`${branch}${name ?? '宫'}`, selected, () => onSelect(selected ? null : { palace: index }))}>
          <path d={buildWedgePath(CENTER, CENTER, R_INNER, R_OUTER, start, start + 30)} className="qizheng-palace-hit fill-transparent" />
          <line {...wheelLine(start, R_INNER, R_OUTER)} className="qizheng-spoke stroke-(--border-soft) stroke-[1]" />
          <text x={bx} y={by} textAnchor="middle" dominantBaseline="central"
            className={`qizheng-branch-text${isMing ? ' is-ming' : ''} fill-(--text-strong)`}>{branch}</text>
          {name && <text x={px} y={py} textAnchor="middle" dominantBaseline="central"
            className={`qizheng-palace-text${isMing ? ' is-ming' : isShen ? ' is-shen' : ''} fill-(--text-secondary)`}>{name}</text>}
        </g>;
      })}
      {mingDuLon !== undefined && <line {...wheelLine(mingDuLon, R_CORE, R_MANSION)} className="qizheng-mingdu-ray stroke-(--accent) stroke-[1.1] [stroke-dasharray:3_2] opacity-[0.7]" />}
      {spacedStars(stars).map(({ star, index, longitude, label }) => {
        const name = asString(star.name) ?? '星';
        const key = asString(star.key) ?? name.slice(0, 1);
        const retrograde = star.retrograde === true;
        const role = starRole(star, roles);
        const roleClass = role ? `is-${role.key}` : '';
        const [x, y] = wheelPoint(78, label);
        const [dotX, dotY] = wheelPoint(R_INNER - 3, longitude);
        const selected = index === activeStarIndex;
        const highlighted = selected || starSignIndex(star) === activePalace;
        const description = `${name}${retrograde ? ' 逆行' : ''} · ${asString(star.signBranch) ?? ''}${asString(star.palace) ?? ''} · ${starPosition(star)}`;
        return <g key={index} className={`qizheng-star-marker${highlighted ? ' is-active' : ''}`}
          {...svgButton(description, selected, () => onSelect(selected ? null : { star: index }))}>
          <title>{description}</title>
          <circle cx={dotX} cy={dotY} r={2.8} className={`qizheng-star-dot ${roleClass} fill-(--accent-strong)`} />
          <circle cx={x} cy={y} r={9} className="qizheng-star-hit fill-transparent" />
          <text x={x} y={y} textAnchor="middle" dominantBaseline="central"
            className={`qizheng-star-text ${roleClass}${retrograde ? ' is-retro' : ''} fill-(--text-primary)`}>{key}{retrograde ? '℞' : ''}</text>
        </g>;
      })}
      <text x={CENTER} y={CENTER - 12} className="qizheng-core-title fill-(--text-strong)" textAnchor="middle">{mingZhu ? `命主 ${mingZhu}` : '七政四余'}</text>
      <text x={CENTER} y={CENTER + 6} className="qizheng-core-sub fill-(--text-muted)" textAnchor="middle">{sect}</text>
      <text x={CENTER} y={CENTER + 22} className="qizheng-core-sub fill-(--text-muted)" textAnchor="middle">
        {asString(mingDu?.xiu) ? `命度 ${asString(mingDu?.xiu)}宿` : moonName}
      </text>
    </svg>
    {(activeStar || activePalace !== undefined) && (
      <p className="qizheng-selection wb-note-box text-xs" aria-live="polite">
        {activeStar
          ? `${asString(activeStar.name)} · ${starPosition(activeStar)}`
          : `${activePalaceName} · ${activePalaceStars || '空宫'}`}
      </p>
    )}
  </div>;
}

function QizhengFortune({ chart, twelvePalaces }: { chart: UnknownRecord; twelvePalaces: UnknownRecord[] }) {
  const [selection, setSelection] = useState<{ index: number; age?: number }>();

  const timeLords = asRecord(chart.timeLords);
  const birthYear = asNumber(asRecord(asRecord(chart.input)?.birth)?.year);
  const birthGanZhi = asString(asRecord(asRecord(chart.shensha)?.basis)?.yearGanZhi);
  const mingDegree = asNumber(timeLords?.mingDegree);
  const cycleYears = asNumber(timeLords?.totalCycleYears);
  const limits = asArray(timeLords?.majorLimits) as QizhengMajorLimit[];
  const boundaries = asArray(chart.mansionBoundaries) as QizhengMansionBoundary[];
  const palaces = twelvePalaces.flatMap((item) => {
    const palace = asString(item.palace), signIndex = asNumber(item.signIndex), signBranch = asString(item.signBranch);
    return palace && signIndex !== undefined && signBranch ? [{ palace, signIndex, signBranch }] : [];
  });
  if (birthYear === undefined || !birthGanZhi || mingDegree === undefined || cycleYears === undefined || cycleYears <= 0 ||
    limits.length !== 12 || boundaries.length !== 28 || palaces.length !== 12 ||
    !boundaries.every((item) => item && asString(item.mansion) && [item.longitude, item.widthDegrees].every(Number.isFinite)) ||
    !limits.every((item) => item && item.years > 0 && [item.signIndex, item.startAge, item.endAge, item.startNominalAge, item.endNominalAge].every(Number.isFinite))) return null;

  const current = asRecord(timeLords?.currentMajorLimit);
  const currentYear = asNumber(asRecord(asRecord(chart.flowing)?.time)?.flowYear);
  const currentAge = currentYear === undefined ? undefined : asNumber(timeLords?.nominalAge);
  const cycle = asNumber(timeLords?.cycleNumber) ?? 1;
  const offset = (cycle - 1) * cycleYears;
  const currentIndex = limits.findIndex((limit) => limit.signIndex === asNumber(current?.signIndex));
  const index = selection?.index ?? Math.max(0, currentIndex);
  const limit = limits[index];
  const firstAge = Math.ceil(offset + limit.startAge + 1);
  const endAge = Math.ceil(offset + limit.endAge + 1);
  const pickedAge = selection?.age;
  const age = pickedAge !== undefined && pickedAge >= firstAge && pickedAge < endAge
    ? pickedAge : (index === currentIndex ? currentAge : undefined) ?? firstAge;
  let selectedLimit: ReturnType<typeof resolveDongweiMajorLimit>;
  try {
    selectedLimit = resolveDongweiMajorLimit(limits, mingDegree, boundaries, age);
  } catch {
    return null;
  }
  const title = cycle > 1 ? `洞微大限 · 第${cycle}轮` : '洞微大限';

  function minorAt(yearAge: number) {
    const annual = qizhengAnnualMinorLimit(palaces, birthYear!, birthGanZhi!, birthYear! + yearAge - 1);
    const reference = yearAge === currentAge ? asRecord(timeLords?.currentMinorLimit) : undefined;
    const hasBirthdayBasis = asString(timeLords?.minorLimitBasis) || asNumber(reference?.completedAge) !== undefined;
    return {
      palace: asString(reference?.palace) ?? annual.palace,
      signBranch: asString(reference?.signBranch) ?? annual.signBranch,
      basis: reference && hasBirthdayBasis ? '生日小限' : '立春年支对照',
    };
  }

  const minor = minorAt(age);
  const toAge = (value: number) => Number((value + offset).toFixed(1));
  const rows = [
    { label: title, active: index, select: (value: number) => { if (value !== index) setSelection({ index: value }); },
      choices: limits.map((item, value) => ({
        value, current: value === currentIndex && currentYear !== undefined,
        top: `${item.signBranch}${item.palace}`, sub: `${toAge(item.startNominalAge)}–${toAge(item.endNominalAge)}岁`,
      })) },
    { label: '小限年份对照', active: age, select: (value: number) => setSelection({ index, age: value }),
      choices: Array.from({ length: Math.max(0, endAge - firstAge) }, (_, i) => {
        const value = firstAge + i, picked = minorAt(value);
        return { value, current: value === currentAge, top: `${birthYear + value - 1}年`, sub: `${picked.signBranch}${picked.palace}` };
      }) },
  ];
  return <section className="qizheng-fortune-card" aria-label={title}>
    {rows.map(({ label, active, select, choices }, index) => <div className="qizheng-fortune-row" key={label}>
      <div className="qizheng-fortune-row-title">{label}</div>
      <CycleStrip className="qizheng-fortune-strip" buttonClassName="qizheng-fortune-item"
        label={label} active={active} onSelect={select} layoutKey={chart} selectionKey={index === 1 ? selection : undefined}
        choices={choices.map(({ value, current, top, sub }) => ({ value, current, content: <>
          <span className="qizheng-fortune-top">{top}</span><span className="qizheng-fortune-sub">{sub}</span>
        </> }))} />
    </div>)}
    <p className="wb-note-box text-xs" aria-live="polite">
      {birthYear + age - 1}年 · 虚岁{age} · {minor.basis}{minor.signBranch}{minor.palace} · 限度{selectedLimit.limitXiu}{selectedLimit.limitXiuDegree.toFixed(1)}° · {qizhengStarName(selectedLimit.limitDuZhu) ?? selectedLimit.limitDuZhu}
    </p>
  </section>;
}

export function QizhengBoard({ method, data, result }: BoardComponentProps) {
  const [selection, setSelection] = useState<Selection>(null);
  const chart = readBoardData({ method, data, result });
  const stars = records(chart?.stars);
  const palaces = records(chart?.twelvePalaces);
  if (!chart || (!stars.length && !palaces.length)) return null;

  const enNan = asRecord(chart.enNan);
  const roles = getRoles(enNan);
  const [mingBranch, shenBranch] = [chart.mingGong, chart.shenGong].map((index) =>
    index === undefined ? undefined : asString(palaces.find((p) => p.signIndex === index)?.signBranch));
  const mingZhu = asString(chart.mingZhu);
  const mingDu = asRecord(chart.mingDu);
  const xiu = asString(mingDu?.xiu);
  const mingDegree = asNumber(mingDu?.xiuDegree)?.toFixed(2);
  const moonPhase = asRecord(chart.moonPhase);
  const moonName = asString(moonPhase?.eightPhaseName);
  const illumination = asRecord(chart.illumination);
  const crossings = records(asRecord(illumination?.sunriseSunset)?.crossings).map((row) =>
    `${row.direction === 'rise' || row.direction === '上行' ? '日出' : '日没'} ${asString(row.localDateTime)?.slice(11, 16) ?? ''}`,
  ).join(' · ');
  const shensha = asRecord(chart.shensha);
  const shenshaStars = [...records(shensha?.stars), ...records(shensha?.extendedStars)];
  const aspects = records(chart.aspects);
  const patterns = records(chart.patterns).filter((item) => asString(item.name));
  const transforms = records(asRecord(chart.tenStemTransforms)?.transforms).filter((item) => asString(item.role) && asString(item.star));
  const mingShenStars = shenshaStars.filter((item) => {
    const value = asString(item.value);
    return asString(item.name) && value && ((mingBranch && value.includes(mingBranch)) || (shenBranch && value.includes(shenBranch)));
  });
  const activeStar = selection && 'star' in selection ? selection.star : undefined;
  const activePalace = selection && 'palace' in selection ? selection.palace : undefined;
  const basis: Array<[string, string | undefined]> = [
    ...roles.map(({ label, names }): [string, string] => [`${label}星`, [...names].join('、') || '无']),
    ['立命口径', mingDu ? `${asString(mingDu.method) ?? '命度'}：${asString(mingDu.signBranch) ?? ''}宫 ${xiu ?? ''}宿${mingDegree ?? ''}°` : undefined],
    ['天文昼夜', illumination ? `${illumination.daylight === true ? '昼生' : '夜生'}${crossings ? ` · ${crossings}` : ''}` : undefined],
    ['月相节律', moonPhase ? [
      moonName,
      asNumber(moonPhase.illuminationFraction) !== undefined ? `照度 ${Math.round(Number(moonPhase.illuminationFraction) * 100)}%` : '',
      asNumber(moonPhase.approximateMoonAgeDays) !== undefined ? `月龄 ${asNumber(moonPhase.approximateMoonAgeDays)?.toFixed(1)}日` : '',
    ].filter(Boolean).join(' · ') : undefined],
  ];

  return <BoardShell ariaLabel="七政四余星盘" className="qizheng-board-shell">
    <BoardHeader title="七政四余星盘" subtitle={asString(enNan?.sectSummary)} badges={[
      { text: asString(enNan?.sect) ?? '' },
      { text: mingZhu ? `命主 ${mingZhu}` : '', tone: 'accent' },
      { text: mingBranch ? `命宫 ${mingBranch}` : '', tone: 'good' },
      { text: shenBranch ? `身宫 ${shenBranch}` : '' },
      { text: xiu ? `命度 ${xiu}宿${asNumber(mingDu?.xiuDegree)?.toFixed(1) ?? ''}°` : '', tone: 'accent' },
      { text: moonName ?? '' },
    ]} />
    <div className="qizheng-main-grid grid min-w-0 items-start gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))]">
      <QizhengWheel chart={chart} stars={stars} palaces={palaces} roles={roles} selection={selection} onSelect={setSelection} />
      <AstroTable className="qizheng-table" aria-label="星曜落宫与宿度"
        rows={stars.map((star, index) => ({ star, selected: activeStar === index, role: starRole(star, roles) }))}
        rowClassName={({ star, selected }) => selected || starSignIndex(star) === activePalace ? 'bg-ring-soft' : undefined}
        columns={[
          ['星曜', ({ star, selected }, index) => <button type="button" aria-pressed={selected} className={CHOICE}
            onClick={() => setSelection(selected ? null : { star: index })}>
            {asString(star.name) ?? '—'}{star.retrograde === true ? ' ℞' : ''}
          </button>],
          ['宫位', ({ star }) => <>{asString(star.signBranch)} · {asString(star.palace)}</>],
          ['宿度', ({ star }) => starPosition(star)], ['庙旺', ({ star }) => asString(star.dignity) ?? '平'],
          ['恩难', ({ role }) => role ? `${role.label}星` : '—'],
        ]} />
    </div>
    <QizhengFortune chart={chart} twelvePalaces={palaces} />
    {([
      ['古典格局', patterns.map((r) => ({ text: asString(r.name),
        className: r.category === 'malefic' ? 'wb-badge-warn' : 'wb-badge-good', title: strings(r.evidence).join('；') }))],
      ['十干化曜', transforms.map((r) => ({
        text: `${asString(r.role)}${asString(r.star)} · ${asString(r.signBranch) ?? ''}`,
        className: `wb-badge-${r.harmsMing ? 'warn' : r.protectsMing ? 'good' : 'neutral'}`,
        title: [asString(r.palace), asString(r.palaceStrength), `命主 ${asString(r.relToMingZhu) ?? '—'}`, `度主 ${asString(r.relToDuZhu) ?? '—'}`].filter(Boolean).join(' · '),
      }))],
      ['命身宫神煞', mingShenStars.map((r) => ({ text: `${asString(r.name)}${asString(r.value)}` }))],
    ] as const).map(([label, tags]) => !!tags.length &&
      <BadgeList key={label} role="group" aria-label={label} tags={tags} />)}
    {(enNan || mingDu) && (
      <>
        <BoardMetaGrid items={[
          ['恩用仇难', roles.filter(({ names }) => names.size).map(({ label, names }) => `${label}：${[...names].join('、')}`).join(' · ') || '无'],
          ['立命宿度', mingDu ? `${asString(mingDu.signBranch) ?? ''}宫 ${xiu ?? ''}宿${mingDegree ?? ''}°（度主 ${asString(mingDu.duZhu) ?? ''}）` : undefined],
        ]} />
        <TermChipsBar category="七政宿曜" items={['恩用仇难', '命度', '身度', '洞微大限', '罗睺', '计都', '紫炁', '月孛']} />
      </>
    )}
    <BoardDetailBar>
      {shenshaStars.length + aspects.length > 0 && (
        <BoardModalTrigger label="神煞与天星相位" title="七政神煞与天星相位明细" badge={`${shenshaStars.length + aspects.length}项`}
          renderContent={() => (
            <>
              {!!shenshaStars.length && <BoardSection title={`星盘神煞（共 ${shenshaStars.length} 项）`}>
                <BadgeList
                  tags={shenshaStars.map((r) => ({ text: `${asString(r.name)}：${asString(r.value)}` }))} />
              </BoardSection>}
              {!!aspects.length && <BoardSection title={`天星相位（共 ${aspects.length} 条）`}>
                <BadgeList tags={aspects.map((item) => {
                  const orb = asNumber(item.orb);
                  const details = [orb === undefined ? '' : `${orb.toFixed(1)}°`, asString(item.closeness)].filter(Boolean).join(' · ');
                  return { className: item.closeness === '紧密' ? 'wb-badge-accent' : undefined,
                    text: `${asString(item.star1)} ${asString(item.type)} ${asString(item.star2)}${details ? `（${details}）` : ''}` };
                })} />
              </BoardSection>}
            </>
          )} />
      )}
      <BoardModalTrigger label="昼夜月相与宿度依据" title="七政四余天文昼夜、月相与恩用仇难依据"
        facts={basis} />
      <BoardClassicsTrigger method={method} data={chart} />
    </BoardDetailBar>
  </BoardShell>;
}
