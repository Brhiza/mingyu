import { lunarNodeLabel, suyaoCalendarRules } from '../../../../systems/shared/sky-rule-labels';
import { formatZodiacDegree } from '../../../../systems/astronomy/circle-math';
import { describeDayHourJu, describeQimenLayout } from '../../../../systems/qimen/layout';
import type { ReactNode } from 'react';
import type { minglu } from '../../../../systems/minglu';
import { pillarLabels as PILLARS, pillarPositions } from '../../../../systems/bazi/pillar-labels';
import { mingGongLabels } from '../../../../systems/bazi/rule-summary';
import { partitionBaziShensha } from '../../../../systems/bazi/shensha';
import { formatAstroHouseSystem } from '../../../../systems/prompt-format';
import { tallyWuxing, WUXING } from '../../../../systems/ganzhi-foundation';
import type { ShenshaLabelMode, ShenshaSortMode } from '../../../../web/workspace/workspace-preferences';
import { BadgeList, DetailSection, KvGrid, TagList } from '../shared/BoardLayout';
import { formatShenshaLabel, getShenshaTone, sortShenshaItems } from '../shared/shensha-sort';
import { asRecord, unwrapBoardData } from '../shared/types';
import { formatDecadalAge as formatAge, formatDecadalAgeRange } from '../../../../systems/bazi/decadal-window';
import { getWuxing } from '../shared/wuxing';
import { formatYear } from './bazi-data';
import { mingluRangeNotice } from '../../../../systems/shared/birth-range-midpoint';

type MingluData = Awaited<ReturnType<typeof minglu>>['data'];
type Fact = readonly [label: string, value: string | null | undefined, display?: ReactNode];
interface Card {
  title: string;
  facts?: readonly Fact[];
  tags?: string[];
  note?: string;
  hero?: ReactNode;
  className?: string;
  content?: ReactNode;
}

interface Chapter {
  id: string;
  title: string;
  tags?: string[];
  notices?: string[];
  cards: Card[];
  body?: ReactNode;
  columns?: string;
}

const ELEMENTS = WUXING;
const FOCUS = {
  baziFocus: '八字', ziweiFocus: '紫微', astrolabeFocus: '西洋星盘', qizhengFocus: '七政四余',
  qimenFocus: '奇门终身局', vedicFocus: '印度占星', suyaoFocus: '宿曜',
  humanDesignFocus: '人类图', mayaFocus: '玛雅历', bazhaiFocus: '八宅',
} as const;
const PAIR_LABEL = { corroboration: '印证', complement: '互补', divergence: '口径差异' };
const CARD = 'min-w-0 rounded-lg border border-border bg-muted p-3 text-sm wrap-anywhere';
const GRID = 'grid gap-2 grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))]';

export function readMingluData(value: unknown): MingluData | undefined {
  const data = unwrapBoardData(value);
  const bazi = asRecord(data?.bazi);
  return asRecord(bazi?.chart) || asRecord(bazi?.unknown) ? data as unknown as MingluData : undefined;
}

function resolveBaziChart(bazi: MingluData['bazi']) {
  const unknownTime = bazi.input?.birth?.clock.kind === 'unknown'
    || (!bazi.chart && !!bazi.unknown && !bazi.unknown.source.shichen && !bazi.input?.birthRange);
  return {
    chart: bazi.chart ?? bazi.unknown?.segments[0], unknownTime,
    keys: pillarPositions.filter((key) => key !== 'hour' || !unknownTime),
  };
}

function ColoredChars({ text }: { text: string }) {
  return <span className="font-serif text-2xl font-bold">{[...text].map((char, index) =>
    <span key={index} data-wuxing={getWuxing(char)}>{char}</span>)}</span>;
}

export function MingluTags({ tags, className = '' }: { tags: readonly string[]; className?: string }) {
  return <TagList className={`flex flex-wrap gap-x-2 gap-y-1 ${className}`}
    tags={tags} tagClassName="board-chip" />;
}

export function MingluChapterBody({ chapter }: { chapter: Chapter }) {
  return chapter.body ?? <div className={chapter.columns ?? GRID}>
    {chapter.cards.map(({ title, facts, tags, note, hero, className, content }, index) =>
      <article className={`${className ?? ''} ${CARD}`} key={index}>
        <DetailSection title={title}>
          {!!tags?.length && <MingluTags tags={tags} />}
          {hero && <div className="font-bold text-primary-strong">{hero}</div>}
          {content ?? (facts && <KvGrid className="grid gap-1"
            rowClassName="grid grid-cols-[minmax(0,auto)_1fr] gap-x-2"
            labelClassName="text-muted-foreground" valueClassName="m-0"
            facts={facts.flatMap(([label, value, display]) => value ? [{
              label: label || '提示', value: display ?? value, labelClassName: label ? undefined : 'sr-only',
              className: label ? undefined : 'grid-cols-1',
            }] : [])} />)}
          {note && <p className="m-0 text-xs/relaxed text-muted-foreground">{note}</p>}
        </DetailSection>
      </article>)}
  </div>;
}

function baziChapters(
  bazi: MingluData['bazi'],
  shenshaSortMode: ShenshaSortMode = 'tone-length',
  shenshaLabelMode: ShenshaLabelMode = 'full',
): Chapter[] {
  const { chart, keys, unknownTime } = resolveBaziChart(bazi);
  if (!chart) return [];
  const unknown = bazi.unknown;
  const dayVaries = (unknown?.possible.day.length ?? 1) > 1;
  const pillars: Card[] = keys.map((key) => {
    const candidates = unknown?.possible[key] ?? [];
    const p = chart.pillars[key];
    const shared = { title: PILLARS[key], className: `minglu-pillar-card${key === 'day' ? ' ring-1 ring-primary/40' : ''}` };
    return candidates.length > 1 ? { ...shared, facts: [['候选', candidates.join(' / ')]] } : {
      ...shared, tags: dayVaries ? [] : [p.tenGod], hero: <ColoredChars text={p.ganZhi} />,
      facts: [
        ['藏干', p.hiddenStems.map(({ stem, tenGod }) => dayVaries ? stem : `${stem}${tenGod}`).join('、')],
        ['纳音', p.naYin], ['十二长生', dayVaries ? undefined : p.lifeStage],
      ],
    };
  });
  const extra = bazi.chart?.extraPalaces ?? (unknown?.segments.length === 1 ? unknown.segments[0]?.extraPalaces : undefined);
  if (extra) {
    const items = [['胎元', extra.taiYuan], ['命宫', extra.mingGong], ['身宫', extra.shenGong], ['胎息', extra.taiXi]] as const;
    pillars.push({ title: '三垣与胎息', className: 'col-span-full', note: extra.mingGongCalibers && mingGongLabels[extra.mingGongCalibers.method], facts: items.map(([label, item]) => [label, item.ganZhi]),
      content: <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{items.map(([label, item]) =>
        <div key={label}><strong>{label}</strong> {item.tenGod}<div><ColoredChars text={item.ganZhi} /></div>{item.naYin}</div>)}</div> });
  }
  const notices = unknownTime ? ['时柱未知（已按三柱降级，不虚构时柱）']
    : unknown ? [`${bazi.input?.birthRange ? '出生范围' : '指定时辰'} · ${unknown.segments.length} 个候选时段`] : [];

  const structure: Card[] = [];
  if (keys.every((key) => (unknown?.possible[key]?.length ?? 1) === 1)) {
    const ganZhis = keys.map((key) => `${chart.pillars[key].gan}${chart.pillars[key].zhi}`);
    const hidden = keys.flatMap((key) => chart.pillars[key].hiddenStems.map(({ stem }) => stem));
    const shownCounts = tallyWuxing(ganZhis, { weightHidden: false });
    const storedCounts = tallyWuxing(hidden, { weightHidden: false });
    const weighted = tallyWuxing(ganZhis, { weightHidden: true });
    const counts = ELEMENTS.map((element) => ({
      element,
      shown: shownCounts[element],
      stored: storedCounts[element],
      weight: weighted[element],
    }));
    const max = Math.max(1, ...counts.map(({ weight }) => weight));
    structure.push({ title: '五行分布', facts: counts.map(({ element, shown, stored }) => [element, `明字 ${shown} · 藏干 ${stored}`]),
      content: <div className="grid gap-2">{counts.map(({ element, shown, stored, weight }) =>
        <div className="minglu-wx-row grid grid-cols-[4rem_1fr_auto] items-center gap-2 text-xs" key={element}>
          <span data-wuxing={element}>{element}{bazi.chart?.usefulGod.favorableWuxing.includes(element) && ' · 喜用'}</span>
          <span className="h-2 overflow-hidden rounded-full bg-border">
            <span className="block h-full bg-current" data-wuxing={element} style={{ width: `${weight / max * 100}%` }} />
          </span>
          <span>明 {shown} · 藏 {stored}</span>
        </div>)}</div> });
  }
  structure.push({ title: bazi.chart ? '格局与用神' : '格局候选', facts: bazi.chart ? [
    ['日主', `${chart.pillars.day.gan}${chart.pillars.day.stemElement}`], ['旺衰', chart.strength.status],
    ['格局', chart.patternOverview.pattern], ['用神', chart.usefulGod.useful],
    ['喜忌', [chart.usefulGod.favorableWuxing.join('、'), chart.usefulGod.unfavorableWuxing.join('、')].join(' / ')],
  ] : [
    ['日柱候选', unknown?.possible.day.join(' / ')], ['旺衰候选', unknown?.possibleStrengths.join(' / ')],
    ['普通格局候选', unknown?.possibleOrdinaryPatterns.join(' / ')],
  ] });
  if (bazi.specialPatterns?.length) structure.push({ title: '特殊格局',
    facts: bazi.specialPatterns.map(({ name, status, basis }) => [name, `${status} · ${basis}`]) });

  const approx = unknown?.approximateFortune;
  const ref = bazi.located?.timestamp;
  const cycles = approx ? approx.cycles.map(({ ganZhi }, index) => ({ ganZhi, range: `第${index + 1}步`, current: false }))
    : bazi.fortune?.cycles.map(({ ganZhi, startTimestamp, endTimestamp }) => ({
      ganZhi, current: ref !== undefined && startTimestamp <= ref && ref < endTimestamp,
      range: `${formatYear(startTimestamp)}–${formatYear(endTimestamp)}`,
    }));
  if (cycles) structure.push({
    title: approx ? '区间估算大运' : '十年大运', className: 'col-span-full',
    tags: !approx && bazi.fortune ? [`${formatAge(bazi.fortune.startAge)}起运`] : undefined,
    facts: approx ? [
      ['起运范围', formatDecadalAgeRange(approx)],
      ['顺逆', approx.direction === 'forward' ? '顺行' : '逆行'], ['大运', cycles.map(({ ganZhi }) => ganZhi).join(' → ')],
    ] : cycles.map(({ ganZhi, range }) => [ganZhi, `${range} 年`]),
    content: <>{approx && <MingluTags tags={[
      `起运范围 ${formatDecadalAgeRange(approx)}`, approx.direction === 'forward' ? '顺行' : '逆行',
    ]} />}<div className="minglu-steps ws-scroll-fade-x ws-scroll-fade-sm flex gap-2 overflow-x-auto">
      {cycles.map(({ ganZhi, current, range }, index) =>
        <div className={`minglu-dayun-chip${current ? ' is-current' : ''}`} key={index}>
          <ColoredChars text={ganZhi} /><div className="text-xs">{range}{current && ' · 当前'}</div>
        </div>)}
    </div></>,
  });

  const shensha = unknown ? partitionBaziShensha(unknown.segments.map((segment) => segment.shensha)).common : chart.shensha;
  const positions = new Map<string, Set<string>>(shensha.global.map(({ name }) => [name, new Set(['全局'])]));
  for (const { name, position } of shensha.entries) {
    if (position === 'hour' && unknownTime) continue;
    const labels = positions.get(name) ?? new Set<string>();
    labels.add(PILLARS[position]);
    positions.set(name, labels);
  }
  const cards = sortShenshaItems(
    [...positions].map(([title, labels]) => ({ title, tags: [...labels] })),
    { getLabel: ({ title }) => title, mode: shenshaSortMode },
  );
  return [
    { id: 'minglu-sec-pillars', title: unknownTime ? '三柱命盘' : '四柱命盘', notices, cards: pillars,
      columns: 'grid grid-cols-2 gap-2 sm:grid-cols-4' },
    { id: 'minglu-sec-wuxing', title: '五行格局与大运', cards: structure },
    { id: 'minglu-sec-shensha', title: '吉神凶煞', cards,
      body: <TagList className="flex flex-wrap gap-2" tagClassName="minglu-shensha-pill wb-badge"
        tags={cards.map(({ title, tags }) => ({
          text: `${formatShenshaLabel(title, shenshaLabelMode)} · ${tags.join('·')}`,
          className: getShenshaTone(title),
        }))} /> },
  ];
}

function ziweiChapter(ziwei: NonNullable<MingluData['ziwei']>): Chapter {
  const unknown = 'unknown' in ziwei ? ziwei.unknown : undefined;
  const exact = 'natal' in ziwei ? ziwei : unknown?.candidates.length === 1 ? unknown.candidates[0].chart : undefined;
  const base = { id: 'minglu-sec-ziwei', title: '紫微十二宫' };
  if (!exact) return { ...base, cards: unknown ? [{
    title: `${unknown.candidates.length} 个候选盘`, note: '补充出生时辰可缩小候选范围。',
    facts: [['命宫候选', unknown.possible.soulBranch.join(' / ')], ['身宫候选', unknown.possible.bodyBranch.join(' / ')],
      ['五行局候选', unknown.possible.fiveElementsClass.join(' / ')]],
  }] : [] };

  const { natal, basis: { rules } } = exact;
  const origin = natal.palaces.find((p) => p.isOriginalPalace);
  const algorithm = { default: '通行全书版', zhongzhou: '中州派', beipai: '北派飞星' }[rules.algorithm];
  const school = { default: '通行四化', zhongzhou: '中州四化', zhanyan: '占验四化', quanshu: '全书四化', tianfu: '天府科四化' }[rules.mutagenSchool];
  return { ...base, tags: [...(unknown ? ['单一时段候选'] : []), algorithm, school, natal.fiveElementsClass,
    ...(origin ? [`来因宫 ${origin.name}（${origin.heavenlyStem}${origin.earthlyBranch}）`] : []),
    ...(natal.patterns ?? []).map(({ name }) => name)],
    cards: natal.palaces.map((p) => ({
      title: p.name.endsWith('宫') ? p.name : `${p.name}宫`, className: 'minglu-ziwei-card',
      tags: [`${p.heavenlyStem}${p.earthlyBranch}`, ...(p.isBodyPalace ? ['身宫'] : []), ...(p.isOriginalPalace ? ['来因'] : [])],
      facts: [
        ['主星', p.majorStars.map((s) => [s.name, s.brightness, s.mutagen && `化${s.mutagen}`].filter(Boolean).join('·')).join('、') || '无主星',
          p.majorStars.length ? <BadgeList tags={p.majorStars.map((star) => ({
            text: <>{star.name} {star.brightness} {star.mutagen && <span className="font-bold text-primary-strong"
              data-mutagen={star.mutagen}>化{star.mutagen}</span>}</>,
          }))} /> : undefined],
        ['辅曜', p.minorStars.map(({ name }) => name).join('、')],
      ],
    })),
  };
}

function systemChapters({ astrolabe, qizheng, qimenLifetime, vedic, suyao, humanDesign, maya }: MingluData): Chapter[] {
  const base = qimenLifetime?.baseChart;
  const ju = base && `${base.isYangDun ? '阳遁' : '阴遁'}${base.juShu}局`;
  const limit = qizheng?.timeLords?.currentMajorLimit;
  const ming = qizheng?.mingDu;
  const astroPoints = astrolabe && [...astrolabe.points.filter(({ id }) => id === 'sun' || id === 'moon'),
    ...astrolabe.angles.filter(({ id }) => id === 'asc' || id === 'mc')];
  const moon = vedic?.dashas.birthMoonNakshatra;
  const active = vedic?.dashas.active?.vimshottari;
  const person = suyao?.person1;
  const astroOptions = astrolabe?.input?.options;
  const groups: ReadonlyArray<readonly [string, string, Array<Card | null | '' | undefined>]> = [
    ['minglu-east-deep', '东方深层体系', [
      qizheng && ming && { title: '七政四余', tags: [ming.method], facts: [
        ['罗计取法', lunarNodeLabel(qizheng.input?.options?.nodeModel ?? 'true')],
        ['命宫与命度', `${ming.signBranch}宫 · ${ming.xiu}${ming.xiuDegree.toFixed(2)}°`],
        ['命主与度主', `${qizheng.mingZhu} / ${ming.duZhu}`],
        ['恩用仇难', (['en', 'yong', 'chou', 'nan'] as const).map((key, i) =>
          `${'恩用仇难'[i]} ${qizheng.enNan[`${key}Stars`].join('、')}`).join(' · ')],
        ['实测洞微大限', limit && `${limit.signBranch}宫${limit.palace} · 虚岁${qizheng.timeLords!.nominalAge}岁`],
      ] },
      qimenLifetime && base && ju && { title: '奇门终身局', tags: [ju], facts: [
        ['排局口径', `${describeDayHourJu(base)} · ${describeQimenLayout(base)}`],
        ['值符 / 值使', `${base.zhiFu} / ${base.zhiShi}`], ['奇门空亡', base.voidPalaces?.map(({ palace }) => `${palace}宫`).join('、')],
        ['年命落宫', qimenLifetime.personalMarkers.filter(({ markerType }) => markerType === 'yearStem')
          .map((m) => `${m.layer === 'tianPan' ? '天盘' : '地盘'}${m.value} · ${m.palaceName}`).join(' / ')],
        ['阶段运限', `${qimenLifetime.basis?.stagePolicy?.model === 'pillarFourLimits' ? '四柱四限 · ' : ''}${qimenLifetime.stages.length} 个阶段`],
      ] },
    ]],
    ['minglu-astro-sidereal', '星历与宿曜', [
      astrolabe && { title: '西洋星盘', tags: [`${formatAstroHouseSystem(astrolabe.basis.houseSystem)}宫位制`],
        facts: [
          ['界主星', astroOptions?.termsMode === 'ptolemaic' ? '托勒密界' : '埃及界'],
          ['福点取法', astroOptions?.lotOfFortuneMode === 'ptolemy-constant' ? '恒定昼式' : '昼夜分式'],
          ['法达星限', astrolabe.flow?.firdaria?.summaryText],
          ...(astroPoints ?? []).map((p) => [p.name, `${p.sign} ${formatZodiacDegree(p.degreeInSign, 2)}°`] as const),
        ] },
      vedic && moon && { title: '印度占星', tags: [vedic.basis.ayanamsaLabel], facts: [
        ['罗计取法', vedic.basis.nodeModel && (vedic.basis.nodeModel === 'mean' ? '平交点' : '真交点')],
        ['上升', vedic.lagna.signZh], ['月宿', `${moon.suyaoZh}（${moon.sanskrit}）第 ${moon.pada} 足`],
        ['D9 九分盘上升', vedic.lagna.d9SignZh], ['灵魂星', vedic.atmakaraka.zhName],
        ['达莎大运', active ? `${active.maha} / ${active.antar}` : vedic.dashas.vimshottariTimeline.map(({ lordZh }) => lordZh).join(' → ')],
      ] },
      person && { title: '宿曜二十七宿', tags: [person.clockProvided ? '实测精算' : '日期推算'], facts: [
        ['历表口径', suyaoCalendarRules(person.lunarDate?.leapMonthPolicy, person.dutyMansion?.oxMergeRule, suyao?.timing?.year?.oxMergeRule)],
        ['农历宿', person.lunarMansion.fullName],
        ['天文真宿', `${person.siderealMansion.fullName}${person.clockProvided ? '' : '（正午示例）'}`],
      ] },
    ]],
    ['minglu-modern', '现代能量体系', [
      humanDesign && { title: '人类图', facts: [
        ['南北交点', humanDesign.basis?.nodeModel && (humanDesign.basis.nodeModel === 'mean' ? '平交点' : '真交点')],
        ['能量类型', humanDesign.type.nameZh], ['策略', humanDesign.type.strategyZh], ['内在权威', humanDesign.authority.nameZh],
        ['人生角色', humanDesign.profile.code], ['定义', humanDesign.definition.nameZh], ['通道', `${humanDesign.definedChannels.length} 条`],
      ] },
      maya && { title: '玛雅历', facts: [
        ['闰日依据', maya.hunabKuNote ?? undefined],
        ['卓尔金 Kin', `${maya.natalKinCandidates ? '午前候选 ' : ''}Kin ${maya.kin} · ${maya.fullName}`], ['银河音调', maya.tone.nameZh],
        ['波符', `${maya.wavespell.nameZh} · 第 ${maya.wavespell.day} 天`],
      ] },
    ]],
  ];
  return groups.map(([id, title, cards]) => ({ id, title, cards: cards.filter((card): card is Card => Boolean(card)) }));
}

function corroborationChapter(data: MingluData): Chapter {
  const cross = data.crossSynthesis;
  const balance = cross?.baziZiweiCorroboration?.crossSystemBalance;
  const cards: Card[] = (cross?.dimensions ?? []).map((dimension) => ({ title: dimension.label,
    facts: (Object.keys(FOCUS) as Array<keyof typeof FOCUS>).map((key) => [FOCUS[key], dimension[key] ?? undefined]),
  }));
  if (balance) cards.push({ title: '八字×紫微互证', note: cross?.baziZiweiCorroboration?.summary,
    facts: [...balance.resonances, ...balance.complements, ...balance.tensions]
      .map(({ topic, baziSignal, ziweiSignal, condition }) => [topic, [baziSignal, ziweiSignal, condition].join(' ｜ ')]) });
  cards.push(...(cross?.pairedCorroborations ?? []).map((pair): Card => ({
    title: pair.title, note: pair.boundary,
    facts: pair.items.map(({ kind, topic, signals, condition }) => [`${PAIR_LABEL[kind]} · ${topic}`, [...signals, condition].join(' ｜ ')]),
  })));
  for (const palace of data.bazhai?.mingPalaces ?? []) cards.push({ title: `八宅 · ${palace.gua}卦四吉方`,
    facts: palace.palaces.filter(({ label }) => ['生气', '天医', '延年', '伏位'].includes(label)).map(({ label, direction }) => [label, direction]) });
  if (cross?.directionConflicts.length) cards.push({ title: '方位权衡', facts: cross.directionConflicts.map((value) => ['', value]) });
  const omitted = (data.omitted ?? []).map(({ system, reason }) => `${system} · ${reason}`);
  return { id: 'minglu-corroboration', title: '跨体系互证与方位', cards,
    notices: omitted.length ? [`未计算项目与原因\n${omitted.join('\n')}`] : [] };
}

function glossaryChapter(data: MingluData): Chapter {
  const glossary = data.matchedGlossary ?? [];
  const groups = new Map<string, typeof glossary>();
  for (const item of glossary) {
    const group = groups.get(item.category);
    if (group) group.push(item);
    else groups.set(item.category, [item]);
  }
  return { id: 'minglu-sec-glossary', title: '术语释义',
    cards: glossary.map(({ term, shortDesc, category }) => ({ title: term, tags: [category], note: shortDesc })),
    body: <div className="grid gap-2">{[...groups].map(([category, items], index) =>
      <details className={`minglu-glossary-group ${CARD}`} key={category} open={index === 0}>
        <summary className="cursor-pointer font-bold">{category} <span className="board-chip">{items.length} 条</span></summary>
        <div className="mt-2 grid gap-2">{items.map(({ term, shortDesc }) =>
          <DetailSection title={term} key={term}><p className="m-0 text-content-secondary">{shortDesc}</p></DetailSection>)}</div>
      </details>)}</div> };
}

export function buildMingluChapters(
  data: MingluData,
  shenshaSortMode: ShenshaSortMode = 'tone-length',
  shenshaLabelMode: ShenshaLabelMode = 'full',
): Chapter[] {
  const chapters = [
    ...baziChapters(data.bazi, shenshaSortMode, shenshaLabelMode), ...(data.ziwei ? [ziweiChapter(data.ziwei)] : []),
    ...systemChapters(data), corroborationChapter(data), glossaryChapter(data),
  ].filter(({ cards, notices }) => cards.length || notices?.length);
  const notice = data.input && mingluRangeNotice(data.input);
  if (notice && chapters[0]) chapters[0].notices = [notice, ...(chapters[0].notices ?? [])];
  return chapters;
}

export function buildMingluBadges(data: MingluData, totalChapters: number): string[] {
  const { chart, unknownTime } = resolveBaziChart(data.bazi);
  const badges = unknownTime ? ['三柱降级'] : data.bazi.chart && chart ? [
    `日主 ${chart.pillars.day.gan}${chart.pillars.day.stemElement}`, chart.strength.status,
    chart.patternOverview.pattern, `用神${chart.usefulGod.useful}`,
  ] : [];
  if (data.ziwei && 'natal' in data.ziwei) badges.push(data.ziwei.natal.fiveElementsClass);
  const count = data.sections?.length ?? totalChapters;
  if (count > 0) badges.push(`${count} 项体系`);
  return badges;
}

export function buildMingluMarkdown(chapters: readonly Chapter[]): string {
  const parts = ['# 命录'];
  for (const { title, tags, notices, cards } of chapters) {
    parts.push(`## ${title}`);
    if (tags?.length) parts.push(tags.join(' · '));
    parts.push(...(notices ?? []).map((notice) => notice.split('\n').map((line) => `> ${line}`).join('\n')));
    for (const card of cards) {
      const facts = (card.facts ?? []).flatMap(([label, value]) => value ? [`- ${label ? `**${label}**：` : ''}${value}`] : []);
      parts.push([`### ${card.title}`, card.tags?.join(' · '), ...facts, card.note].filter(Boolean).join('\n'));
    }
  }
  return parts.join('\n\n');
}
