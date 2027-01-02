import { useState } from 'react';
import { cn } from '../../../../lib/utils';
import xiaoliurenTables from '../../../../systems/data/xiaoliuren.json';
import type { MethodData } from '../shared/method-types';
import { BadgeList, BoardTabs, DetailList, TagList } from '../shared/BoardLayout';
import { BoardDensityToggle, useBoardDensity } from '../shared/board-density';
import { BoardBadge as Badge, BoardHeader, BoardMetaGrid, BoardMiniCardGrid, BoardSection } from '../shared/BoardShell';
import { BoardModalTrigger, TermTrigger } from '../shared/BoardPrimitives';
import { asArray, asNumber, asRecord, asString, formatGanzhi, formatPersonalBoardTitle, joinText, recordLabels, strings, type BoardComponentProps } from '../shared/types';
import { TRIGRAM_SYMBOLS } from './HexagramSvg';
import { CharacterChart, ChineseNameChart, ChineseNamingChart } from './NamingBoards';
import { WuyunChart } from './WuyunBoard';
import { TraditionalBoardShell, typedTraditionalChart, type SingleMethodData } from './TraditionalBoardShell';

type BazhaiData = MethodData<'bazhai'>;
type BazhaiDirectionItem = {
  direction: string;
  gua?: string;
  ming?: string;
  mingLuck?: string;
  house?: string;
  houseLuck?: string;
};
type AlmanacData = MethodData<'almanac'>;
type AlmanacDayData = AlmanacData['days'][number];
type XiaoliurenData = SingleMethodData<'xiaoliuren'>;
type NumberEnergyData = MethodData<'number-energy'>;

const panel = 'grid min-w-0 content-start gap-1 rounded-lg border border-border bg-muted p-2 text-xs wrap-anywhere @max-[480px]:gap-0.5 @max-[480px]:p-1.5 @max-[480px]:text-[11px]';
const bazhaiDirections = ['东南', '南', '西南', '东', '中', '西', '东北', '北', '西北'];

function Choices({ labels, active, onSelect, label }: {
  labels: string[]; active: number; onSelect: (index: number) => void; label: string;
}) {
  return labels.length > 1 ? <BoardTabs label={label} active={active} onSelect={onSelect} options={labels.map((text, value) => ({ label: text, value }))} /> : null;
}

function mountains(house?: { sitMountain?: string; facingMountain?: string }) {
  return house ? `坐${asString(house.sitMountain) ?? ''}向${asString(house.facingMountain) ?? ''}` : undefined;
}

function BazhaiChart({ data, personName }: { data: BazhaiData; personName?: string }) {
  const [selected, setSelected] = useState(0);
  const comparisons = Array.isArray(data?.comparisons) ? data.comparisons : [];
  const houses = Array.isArray(data?.houses) ? data.houses : [];
  const persons = Array.isArray(data?.persons) ? data.persons : [];
  const mingPalaces = Array.isArray(data?.mingPalaces) ? data.mingPalaces : [];
  const candidates = comparisons.length ? comparisons : mingPalaces;
  const active = candidates[selected] ? selected : 0;
  const comparison = comparisons[active];
  const mingPalace = comparison ? mingPalaces.find((item) => item.year === comparison.year) : mingPalaces[active];
  const person = persons.find((item) => item.year === (comparison ?? mingPalace)?.year) ?? persons[0];
  const house = comparison ? houses.find((item) => item.sitMountain === comparison.sitMountain) : houses[0];
  if (!comparison && !mingPalace && !person && !house) return null;
  const ming = asString(comparison?.mingGua) ?? asString(mingPalace?.gua) ?? asString(person?.gua) ?? '';
  const group = asString(comparison?.mingGroup) ?? asString(person?.group);
  const home = asString(comparison?.houseGua) ?? asString(house?.houseGua) ?? '';
  const homeGroup = asString(comparison?.houseGroup);
  const match = asString(comparison?.match);
  const year = asNumber((comparison ?? mingPalace ?? person)?.year);
  const directions: BazhaiDirectionItem[] = comparison && Array.isArray(comparison.directions)
    ? comparison.directions
    : (Array.isArray(mingPalace?.palaces) ? mingPalace.palaces : []).map((item) => ({
        direction: item.direction,
        gua: item.gua,
        ming: item.label,
        mingLuck: item.luck,
      }));
  const stars = Array.isArray(mingPalace?.starPalaces) ? mingPalace.starPalaces : [];
  const measurement = data?.measurement;
  const degree = asNumber(measurement?.correctedDegree);
  const warnings = strings(measurement?.warnings);
  const gender = person && 'gender' in person ? person.gender : undefined;
  return <>
    <BoardHeader title={formatPersonalBoardTitle('八宅命卦与八方吉凶盘', personName, '八宅命卦')}
      subtitle={joinText([year === undefined ? undefined : `${year}年`, gender === 'female' ? '女命' : gender === 'male' ? '男命' : undefined, mountains(house)])}
      badges={[{ text: ming ? `命卦 ${ming}${group ? `（${group}）` : ''}` : '', tone: 'accent' },
        { text: home ? `宅卦 ${home}${homeGroup ? `（${homeGroup}）` : ''}` : '' }, { text: match ?? '', tone: match === '同组' ? 'good' : 'warn' }]} />
    <Choices label={comparisons.length ? '八宅坐向候选' : '八宅命卦候选'} active={active} onSelect={setSelected} labels={candidates.map((item) => {
      const candidateYear = asNumber(item?.year);
      const mountain = 'sitMountain' in item ? asString(item.sitMountain) : undefined;
      const gua = 'gua' in item ? asString(item.gua) : undefined;
      return joinText([candidateYear === undefined ? '指定命卦' : `${candidateYear}年`, mountain ? `坐${mountain}` : gua]);
    })} />
    {!!directions.length && <div className="bz-eight-grid grid grid-cols-3 gap-1.5">{bazhaiDirections.map((direction) => {
      if (direction === '中') return <div key={direction} className={cn(panel, 'place-content-center bg-ring-soft text-center')}>
        <strong>命 {TRIGRAM_SYMBOLS.get(ming)}{ming || '—'}</strong>
        {home && <span>宅 {TRIGRAM_SYMBOLS.get(home)}{home}</span>}{match && <Badge tone={match === '同组' ? 'good' : 'warn'}>{match}</Badge>}
      </div>;
      const slot = directions.find((item) => item.direction === direction);
      const star = stars.find((item) => item.direction === direction);
      const gua = asString(slot?.gua) ?? '';
      const name = asString(star?.star);
      const pairTags = [
        ['命', 'ming', slot?.ming, slot?.mingLuck],
        ['宅', 'house', slot?.house, slot?.houseLuck],
      ] as const;
      return <div key={direction} className={cn(panel, slot?.mingLuck === '吉' && 'border-green-600/40', slot?.mingLuck === '凶' && 'border-destructive/40')}>
        <strong>{direction} · {TRIGRAM_SYMBOLS.get(gua)}{gua}</strong>
        {name && <TermTrigger label={name} query={name} fallback={{ category: '风水' }} />}
        {pairTags.map(([label, key, value, luck]) =>
          asString(value) && <div key={key}><Badge tone={luck === '吉' ? 'good' : 'warn'}>{label} {asString(value)}·{asString(luck)}</Badge></div>)}
        <small>{asString(star?.relation)}</small>
      </div>;
    })}</div>}
    {(degree !== undefined || !!warnings.length) && <BoardModalTrigger label="罗盘度数与校验" title="八宅坐向测量度数与压线校验"
      badge={warnings.length ? `${warnings.length}项` : undefined} facts={[
        ['坐山向首', mountains(house)], ['测量度数', degree === undefined ? undefined : `${degree}°（${asString(measurement?.stability) ?? ''}）`],
        ['命卦所属', ming ? joinText([`${ming}卦`, group]) : undefined], ['宅命关系', match], ['压线/罗盘提示', warnings.join('；')],
      ]} />}
  </>;
}

function Activities({ title, items, tone }: { title: string; items: string[]; tone: 'good' | 'warn' }) {
  return items.length ? <BoardSection title={title}><TagList className="wb-chip-wrap"
    tagClassName={`wb-badge wb-badge-${tone}`} tags={items} /></BoardSection> : null;
}

function AlmanacDay({ day, simple = false }: { day: AlmanacDayData; simple?: boolean }) {
  const gz = day?.ganzhi;
  const trad = day?.traditionalFacts;
  const pengzu = trad?.pengzu;
  const directions = trad?.dailyDirections;
  const kong = strings(trad?.kongWang).join('');
  const recommends = strings(day?.recommends);
  const avoids = strings(day?.avoids);
  const hours = Array.isArray(day?.hours) ? day.hours : [];
  const taboo = joinText([pengzu?.stem, pengzu?.branch], '；');
  const screeningReasons = asArray(day?.screening?.reasons).flatMap(reason => {
    const item = asRecord(reason);
    const text = asString(item?.text) ?? asString(reason);
    return text ? [joinText([item?.strength, text], ' · ')] : [];
  });
  const boundary = day?.jieBoundary;
  const moonPhase = asRecord(day?.moonPhase);
  const moonText = moonPhase
    ? `${asString(moonPhase.eightPhaseName) ?? ''}（${moonPhase.waxing ? '盈' : '亏'} · 照明${Math.round((asNumber(moonPhase.illuminationFraction) ?? 0) * 100)}%）`
    : undefined;
  const dayBazi = asRecord(day?.baziMatch);
  const dayBaziText = asString(dayBazi?.summary);
  const dirPairs = [
    ['喜神方', directions?.joy],
    ['财神方', directions?.wealth],
    ['福神方', directions?.mascot],
    ['阳贵方', directions?.yangGui],
    ['阴贵方', directions?.yinGui],
  ] as const;
  return <div className="al-day-host grid gap-3 @max-[480px]:gap-2">
    <BoardMetaGrid items={[
      ['公历 / 农历', joinText([day?.date, day?.weekday, day?.lunarDate])],
      ...(day?.mainlandHoliday ? [[day.mainlandHoliday.region, `${day.mainlandHoliday.name} · ${day.mainlandHoliday.status}（地方和机构另核）`] as [string, string]] : []),
      ...(day?.lunarDateWarning ? [['历法核对', day.lunarDateWarning] as [string, string]] : []),
      ...(boundary ? [['交节时刻', `${boundary.name}于北京时间${boundary.time}交节，之前${boundary.before.year}年${boundary.before.month}月，之后${boundary.after.year}年${boundary.after.month}月。日表按正午取值。`] as [string, string]] : []),
      ['干支 / 纳音', joinText([gz?.year, gz?.month, gz?.day, trad?.nayin, kong && `空${kong}`])],
      ['建除 / 黄黑道', joinText([day?.dayOfficer, day?.twelveStar])], ['星宿 / 九星', joinText([day?.twentyEightStar, day?.nineStar])],
      ['冲煞 / 胎神', joinText([trad?.zodiac, day?.clash, trad?.fetusGod])], ['择日筛查', asString(day?.screening?.status)],
      ...(moonText ? [['正午月相', moonText] as [string, string]] : []),
      ...(dayBaziText ? [['八字喜忌', dayBaziText] as [string, string]] : []),
    ]} />
    {screeningReasons.length > 0 && <BoardSection title="初筛依据与限制">
      <DetailList items={screeningReasons.map((description) => ({ description }))} />
    </BoardSection>}
    {!simple && <BadgeList tags={dirPairs.flatMap(([label, val]) => asString(val) ? [{ text: `${label} ${asString(val)}` }] : [])} />}
    <div className="grid gap-2 @[480px]:grid-cols-2">
      <Activities title={`宜（${recommends.length}）`} items={recommends.slice(0, simple ? 6 : 12)} tone="good" />
      <Activities title={`忌（${avoids.length}）`} items={avoids.slice(0, simple ? 6 : 12)} tone="warn" />
    </div>
    {!simple && <BoardMiniCardGrid title={`十三时段吉凶（${hours.length}）`} items={hours} describe={(hour) => {
      const hourBazi = asRecord(hour?.baziMatch);
      const hourBaziSummary = asString(hourBazi?.summary);
      const rec = strings(hour?.recommends).length ? `宜：${strings(hour.recommends).slice(0, 3).join('、')}` : '';
      return {
        title: asString(hour?.name) ?? '时辰', tone: /忌|冲|限/u.test(asString(hour?.screening?.status) ?? '') ? 'warn' : undefined,
        badge: <span className="al-hour-gz">{asString(hour?.ganzhi)}</span>, range: joinText([hour?.range, hour?.twelveStar]),
        note: [hour.effectiveDayGanZhi && hour.effectiveDayGanZhi !== gz?.day ? `按次日${hour.effectiveDayGanZhi}核时` : '',
          hour?.screening?.status, ...recordLabels(hour?.screening?.reasons, 'text'), rec, hourBaziSummary].filter(Boolean).join(' · ') || undefined,
      };
    }} />}
    {(taboo || recommends.length > (simple ? 6 : 12) || avoids.length > (simple ? 6 : 12)) && <BoardModalTrigger label="彭祖百忌与完整宜忌"
      title={`${asString(day?.date) ?? '当日'} 彭祖百忌与完整宜忌明细`} badge={`${recommends.length + avoids.length}项`} renderContent={() => <>
        {taboo && <p className="wb-note-box">彭祖百忌：{taboo}</p>}
        <Activities title={`当日全部宜事（${recommends.length}）`} items={recommends} tone="good" />
        <Activities title={`当日全部忌事（${avoids.length}）`} items={avoids} tone="warn" />
      </>} />}
  </div>;
}

function AlmanacChart({ data }: { data: AlmanacData }) {
  const [density] = useBoardDensity();
  const simple = density === 'simple';
  const [selected, setSelected] = useState(0);
  const days = Array.isArray(data?.days) ? data.days : [];
  if (!days.length) return null;
  const input = data?.input;
  const recommendations = data?.recommendations;
  const preferred = Array.isArray(recommendations?.preferredDays) ? recommendations.preferredDays.length : 0;
  const ranked = Array.isArray(recommendations?.ranked) ? recommendations.ranked : [];
  const participants = Array.isArray(data?.participants) ? data.participants : [];
  const pageInfo = asRecord(data?.page);
  const pageBadge = pageInfo
    ? `本页 ${Number(pageInfo.offset ?? 0) + 1}–${Number(pageInfo.offset ?? 0) + days.length} / 共 ${Number(pageInfo.total ?? days.length)} 日`
    : `共 ${days.length} 日`;
  const active = days[selected] ? selected : 0;
  const activePick = ranked.find(p => p.date === days[active]?.date);
  const available = (pick: typeof activePick) => {
    if (!pick) return;
    const hours = recordLabels(pick.bestHours, 'name');
    if (!hours.length) return asString(pick.bestHoursReason) ?? '无合规吉时';
    const label = pick.tier === '慎用' ? '仅时层通过，日级慎用' : '时层候选';
    return `${label} · ${hours.join('、')}`;
  };
  return <>
    <BoardHeader title="黄历择日看板" subtitle={joinText([input?.startDate, input?.endDate], ' ~ ')}
      action={<BoardDensityToggle />} badges={[
      { text: asString(data?.topicLabel) ?? '', tone: 'accent' }, { text: preferred ? `优选 ${preferred} 日` : '', tone: 'good' }, { text: pageBadge },
    ]} />
    {participants.length > 0 && <BadgeList tags={participants.map((p, idx) => {
      const useful = asRecord((p as { baziUsefulGod?: unknown }).baziUsefulGod);
      const fav = useful ? strings(useful.favorable).join('') : '';
      const master = useful ? asString(useful.dayMaster) : '';
      const label = asString((p as { name?: unknown }).name) ?? `参与人${idx + 1}`;
      if (Array.isArray(days[active]?.participation?.excludedIds) && days[active]!.participation!.excludedIds.includes(idx + 1)) return { text: `${label}（当日未纳入比对）` };
      return { text: fav ? `${label}（日主${master ?? ''} · 喜${fav}）` : label };
    })} />}
    {ranked.length > 1 && <BoardSection title={`择日总览 · 前${Math.min(6, ranked.length)}日`}>
      <BoardMiniCardGrid items={ranked.slice(0, 6)} describe={(day) => {
        const tier = asString(day?.tier);
        const tone = tier === '优选' ? 'good' : tier === '慎用' ? 'warn' : undefined;
        return { title: joinText([day?.date, day?.weekday], ' '), tone, badge: <Badge tone={tone}>{tier} {asNumber(day?.rankScore)}分</Badge>,
          range: joinText([day?.lunarDate, day?.dayOfficer, day?.huangdao && '黄道']), note: available(day) };
      }} />
    </BoardSection>}
    <Choices label="黄历日期" active={active} onSelect={setSelected} labels={days.map((day, index) =>
      joinText([asString(day?.date) ?? `第${index + 1}日`, day?.ganzhi?.day], ' '))} />
    {activePick && <p className="wb-note-box">{activePick.tier} · {available(activePick)}</p>}
    <AlmanacDay key={active} day={days[active]} simple={simple} />
  </>;
}

const palm = [
  ['留连', '食指尖'], ['速喜', '中指尖'], ['赤口', '无名指尖'],
  ['大安', '食指根'], ['空亡', '中指根'], ['小吉', '无名指根'],
] as const;
const stages = [
  ['month', '月', 'monthCount'],
  ['day', '日', 'dayCount'],
  ['hour', '时', 'hourCount'],
] as const;
const { palaceMeta, palaceValence } = xiaoliurenTables;
const palaceTone = (valence?: string) => valence === '吉' ? 'good' : valence === '凶阻' ? 'warn' : 'neutral';

function XiaoliurenChart({ data }: { data: XiaoliurenData }) {
  if (!data || 'kind' in data) return null;
  const primary = data.primary;
  const sequence = data.sequence;
  if (!primary && !sequence) return null;
  const name = asString(primary?.name) ?? '';
  const verse = asString(primary?.verse);
  const evidence = data?.evidenceAnalysis;
  const details = evidence?.palaceDetails;
  const legacySanGong = 'sanGongAnalysis' in data ? asRecord(data.sanGongAnalysis) : undefined;
  const analysis = evidence?.sanGongAnalysis ?? legacySanGong;
  const calc = data?.calculation;
  const gz = data?.ganzhi;
  const month = asNumber(data?.lunarMonth);
  const day = asNumber(data?.lunarDay);
  const history = stages.map(([key, label, countKey]) => ({
    key,
    label,
    // 超出安全整数范围的累计值是十进制字符串，不能转回浮点数。
    count: asNumber(calc?.[countKey]) ?? asString(calc?.[countKey]),
    name: asString(sequence?.[key]?.name),
    detail: details?.[key],
  }));
  const steps = history.every((item) => item.name)
    ? history.map((item) => `${item.label}落「${item.name}」(${item.count ?? '—'}步)`).join(' → ')
    : undefined;
  const numbers = data.numbers?.join('、');
  const rule = joinText([calc?.dayBoundary, numbers ? '三数独立取宫，历日仅作背景' : calc?.leapMonthRule]);
  const palaceOrder = Array.isArray(data?.palaceOrder) ? data.palaceOrder : [];
  const primaryPosition = palm.find(([key]) => key === name);
  const hour = history[2].detail ?? (primaryPosition && palaceMeta[primaryPosition[0]]);
  return <>
    <BoardHeader title="小六壬掌诀六宫盘" subtitle={joinText([month !== undefined && day !== undefined && `农历${data?.isLeapMonth ? '闰' : ''}${month}月${day}日`,
      data?.hourLabel, formatGanzhi(gz)])} badges={[
      { text: name ? `占得：${name}` : '', tone: palaceTone(primaryPosition && palaceValence[primaryPosition[0]]) },
      { text: asString(data?.ruleLabel) ?? '通行掌诀', tone: 'accent' }, { text: asString(data?.methodLabel) ?? '时间起课' },
    ]} />
    <BoardMetaGrid items={[
      ['主宫神兽与方位', joinText([name, palm.find(([key]) => key === name)?.[1], hour?.deity, hour?.element, hour?.direction,
        hour && asArray(hour.numbers).length && `数${asArray(hour.numbers).join('/')}`])],
      ['三宫递推生克', joinText([asString(analysis?.monthToDay), asString(analysis?.dayToHour), asString(analysis?.tiYongRelation)], '；') || asString(analysis?.combinationSummary)],
    ]} />
    {verse && <p className="wb-note-box"><strong>【{name}宫诗诀】</strong>{verse}</p>}
    <BoardSection title="左手三指六宫掌诀定位（顺时针起大安）"><div className="xlr-palm-grid grid grid-cols-3 gap-1.5">
      {palm.map(([key, finger]) => {
        const { deity, element, direction, nature, yinYang, numbers } = palaceMeta[key];
        const valence = palaceValence[key];
        const step = history.filter((item) => item.name === key || (item.key === 'hour' && key === name))
          .map(({ label }) => label === '时' ? '时·主' : label).join(' / ');
        return <div key={key} className={cn(panel, key === name && 'bg-ring-soft',
          key === name && (valence === '吉' ? 'border-green-600/50' : valence === '凶阻' ? 'border-destructive/50' : 'border-primary/50'))}>
          <div className="flex flex-wrap items-center gap-1"><TermTrigger label={key} query={key} fallback={{ category: '通论' }} /><small>{finger}</small></div>
          <div><Badge tone={palaceTone(valence)}>{joinText([step, valence])}</Badge></div>
          <small>{joinText([deity, element, direction.replaceAll('/', '／'), nature.split(' · ')[0]])}</small>
          {step && <small>{yinYang} · 数{numbers.join('/')}</small>}
          <small>{asString(palaceOrder.find((item) => item?.name === key)?.verse) ?? (key === name ? verse : undefined)}</small>
        </div>;
      })}
    </div></BoardSection>
    {(steps || rule) && <BoardModalTrigger label="起课步数与历法口径" title="小六壬起课步数推导与换日闰月口径"
      facts={[['起课报数', numbers], ['三传起课步数', steps], ['换日与闰月口径', rule]]} />}
  </>;
}

const purposes = new Map([['phone', '手机号码'], ['plate', '车牌号码'], ['general', '数字字母编号']]);
const energyTone = (nature: unknown) => nature === '助益' ? 'good' : nature === '考验' ? 'warn' : undefined;

function NumberEnergyChart({ data }: { data: NumberEnergyData }) {
  const normalized = asString(data?.normalized) ?? '';
  const primary = data?.primaryNumerology;
  const sum = data?.sumNumerology;
  if (!normalized && !primary) return null;
  const primaryIndex = asNumber(data?.primaryIndex);
  const sumIndex = asNumber(data?.sumIndex);
  const dominant = strings(data?.dominantFields).join('、');
  const stats = data?.magneticSummary;
  const distribution = Array.isArray(data?.magneticDistribution) ? data.magneticDistribution : [];
  const pairs = Array.isArray(data?.energyPairs) ? data.energyPairs : [];
  const segments = Array.isArray(data?.magneticSegments) ? data.magneticSegments : [];
  const modifiers = Array.isArray(data?.modifiers) ? data.modifiers : [];
  const level = asString(primary?.level);
  const odd = asNumber(data?.oddCount);
  const even = asNumber(data?.evenCount);
  const repeats = (Array.isArray(data?.repeatedGroups) ? data.repeatedGroups : [])
    .map((item) => typeof item === 'string' ? item : asString(asRecord(item)?.digits) ?? asString(asRecord(item)?.value))
    .filter(Boolean)
    .join('、');
  const numerology = (item: typeof primary | undefined, index?: number) => item && joinText([`第 ${index ?? '—'} 数`, item.poem, item.level, item.keywords]);
  const primaryText = asString(primary?.text);
  const sumText = sumIndex !== primaryIndex ? asString(sum?.text) : undefined;
  return <>
    <BoardHeader title={`数字能量八星磁场盘 · ${normalized}`} subtitle={asString(data?.energySequence)}
      badges={[
      { text: purposes.get(asString(data?.input?.purpose) ?? 'general') ?? '数字能量' },
      { text: primary && primaryIndex !== undefined ? `主数 ${primaryIndex}（${level ?? ''}）` : '', tone: level?.includes('吉') ? 'good' : 'warn' },
      { text: dominant ? `主导磁场：${dominant}` : '', tone: 'accent' }, { text: odd !== undefined && even !== undefined ? `奇${odd} 偶${even}` : '' },
    ]} />
    <BoardMetaGrid items={[
      ['归一号码', normalized], ['展开数字序列', asString(data?.energySequence)],
      ['数位统计', joinText([asNumber(data?.digitSum) === undefined ? undefined : `数字和 ${asNumber(data?.digitSum)}`,
        odd !== undefined && even !== undefined && `阳奇${odd} · 阴偶${even}`, repeats && `连续重复：${repeats}`])],
      ['80数理（主数）', numerology(primary, primaryIndex)], ['80数理（总和数）', numerology(sum, sumIndex)],
      ['主导八星磁场', dominant || (pairs.length ? '无重复主导星' : '有效卦数不足，未形成八星配对')],
      ['末组与位置加权', pairs.length && data.magneticChain
        ? `${data.magneticChain.tailVerdict} · ${data.magneticChain.positionWeightedScore}/100` : undefined],
      ['八星性质分布', stats && `共 ${asNumber(stats.pairCount) ?? 0} 组（助益 ${asNumber(stats.supportiveCount) ?? 0} · 守成 ${asNumber(stats.steadyCount) ?? 0} · 考验 ${asNumber(stats.challengingCount) ?? 0}）`],
    ]} />
    <BadgeList tags={distribution.map((item) => ({ text: `${asString(item?.name) ?? ''} ×${asNumber(item?.count) ?? 0}（${asString(item?.nature) ?? ''}）`,
      className: `wb-badge-${energyTone(item?.nature) ?? 'neutral'}` }))} />
    {!!pairs.length && <BoardSection title={`逐段八星磁场解析（共 ${pairs.length} 组）`}>
      <BoardMiniCardGrid items={pairs} describe={(item) => ({
        title: joinText([item?.span, item?.name]), tone: energyTone(item?.nature),
        badge: <Badge tone={energyTone(item?.nature)}>{asString(item?.nature) ?? '磁场'}</Badge>,
        range: asString(item?.trigramEvidence?.explanation), note: asString(item?.meaning),
      })} />
    </BoardSection>}
    {segments.some(segment => segment.pairCount > 1) && <BoardSection title={`磁场分段（共 ${segments.length} 段）`}>
      <BoardMiniCardGrid items={segments} describe={(item) => ({
        title: joinText([item?.span, item?.name, item?.nature]), tone: energyTone(item?.nature),
        badge: <Badge tone={energyTone(item?.nature)}>{asString(item?.nature) ?? '磁场'}</Badge>, compact: true,
        note: item?.pairCount ? `共 ${item.pairCount} 组` : undefined,
      })} />
    </BoardSection>}
    {!!(primaryText || sumText || modifiers.length) && <BoardModalTrigger label="数理详注与调节依据" title="80数理详注与 0/5 夹杂显隐调节依据"
      badge={modifiers.length ? `${modifiers.length}处` : undefined} renderContent={() => <>
        <BoardMetaGrid items={[[`主数${primaryIndex ?? ''}详注`, primaryText], [`总和数${sumIndex ?? ''}详注`, sumText]]} />
        <DetailList items={modifiers.map((item) => ({
          title: joinText([`数字 ${asNumber(item?.digit) ?? ''}`, asNumber(item?.position) !== undefined ? `序列第${asNumber(item.position)! + 1}位` : '', item?.placement, item?.effect]), description: asString(item?.meaning),
        }))} />
      </>} />}
  </>;
}

const label = '传统术数可视化盘面';
const charts = {
  bazhai: typedTraditionalChart<'bazhai'>(label, BazhaiChart),
  almanac: typedTraditionalChart<'almanac'>(label, AlmanacChart),
  'chinese-name': typedTraditionalChart<'chinese-name'>(label, ChineseNameChart),
  'character-query': typedTraditionalChart<'character-query'>(label, CharacterChart),
  xiaoliuren: typedTraditionalChart<'xiaoliuren'>(label, XiaoliurenChart),
  'wuyun-liuqi': typedTraditionalChart<'wuyun-liuqi'>(label, WuyunChart),
  'number-energy': typedTraditionalChart<'number-energy'>(label, NumberEnergyChart),
  'chinese-naming': typedTraditionalChart<'chinese-naming'>(label, ChineseNamingChart),
};
export function TraditionBoard({ method, data, personName }: BoardComponentProps) {
  return <TraditionalBoardShell method={method} data={data} personName={personName} charts={charts} />;
}
