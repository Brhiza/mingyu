import { useState } from 'react';
import { cn } from '../../../../lib/utils';
import xiaoliurenTables from '../../../../systems/data/xiaoliuren.json';
import type { MethodData } from '../shared/method-types';
import { BadgeList, BoardTabs, DetailList, TagList } from '../shared/BoardLayout';
import { BoardDensityToggle, useBoardDensity } from '../shared/board-density';
import { BoardBadge as Badge, BoardHeader, BoardMetaGrid, BoardMiniCardGrid, BoardSection } from '../shared/BoardShell';
import { BoardModalTrigger, TermChipsBar, TermTrigger } from '../shared/BoardPrimitives';
import { asArray, asNumber, asRecord, asString, formatGanzhi, formatPersonalBoardTitle, joinText, recordLabels, strings, type BoardComponentProps } from '../shared/types';
import { TRIGRAM_SYMBOLS } from './HexagramSvg';
import { CharacterChart, ChineseNameChart, ChineseNamingChart } from './NamingBoards';
import { TraditionalBoardShell, typedTraditionalChart } from './TraditionalBoardShell';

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
type XiaoliurenData = MethodData<'xiaoliuren'>;
type WuyunData = MethodData<'wuyun-liuqi'>;
type NumberEnergyData = MethodData<'number-energy'>;

const panel = 'grid min-w-0 content-start gap-1 rounded-lg border border-border bg-muted p-2 text-xs wrap-anywhere max-[679px]:gap-0.5 max-[679px]:p-1.5 max-[679px]:text-[11px]';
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
  const dirPairs = [
    ['喜神方', directions?.joy],
    ['财神方', directions?.wealth],
    ['福神方', directions?.mascot],
    ['阳贵方', directions?.yangGui],
    ['阴贵方', directions?.yinGui],
  ] as const;
  return <div className="al-day-host grid gap-3 max-[679px]:gap-2">
    <BoardMetaGrid items={[
      ['公历 / 农历', joinText([day?.date, day?.weekday, day?.lunarDate])],
      ['干支 / 纳音', joinText([gz?.year, gz?.month, gz?.day, trad?.nayin, kong && `空${kong}`])],
      ['建除 / 黄黑道', joinText([day?.dayOfficer, day?.twelveStar])], ['星宿 / 九星', joinText([day?.twentyEightStar, day?.nineStar])],
      ['冲煞 / 胎神', joinText([trad?.zodiac, day?.clash, trad?.fetusGod])], ['择日筛查', asString(day?.screening?.status)],
    ]} />
    {!simple && <BadgeList tags={dirPairs.flatMap(([label, val]) => asString(val) ? [{ text: `${label} ${asString(val)}` }] : [])} />}
    <div className="grid gap-2 md:grid-cols-2">
      <Activities title={`宜（${recommends.length}）`} items={recommends.slice(0, simple ? 6 : 12)} tone="good" />
      <Activities title={`忌（${avoids.length}）`} items={avoids.slice(0, simple ? 6 : 12)} tone="warn" />
    </div>
    {!simple && <BoardMiniCardGrid title={`十三时段吉凶（${hours.length}）`} items={hours} describe={(hour) => ({
      title: asString(hour?.name) ?? '时辰', tone: /忌|冲|限/u.test(asString(hour?.screening?.status) ?? '') ? 'warn' : undefined,
      badge: <span className="al-hour-gz">{asString(hour?.ganzhi)}</span>, range: joinText([hour?.range, hour?.twelveStar]),
      note: strings(hour?.recommends).length ? `宜：${strings(hour.recommends).slice(0, 3).join('、')}` : undefined,
    })} />}
    {(taboo || recommends.length > 12 || avoids.length > 12) && <BoardModalTrigger label="彭祖百忌与完整宜忌"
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
  const active = days[selected] ? selected : 0;
  return <>
    <BoardHeader title="黄历择日看板" subtitle={joinText([input?.startDate, input?.endDate], ' ~ ')}
      action={<BoardDensityToggle />} badges={[
      { text: asString(data?.topicLabel) ?? '', tone: 'accent' }, { text: preferred ? `优选 ${preferred} 日` : '', tone: 'good' }, { text: `共 ${days.length} 日` },
    ]} />
    {ranked.length > 1 && <BoardSection title="择日优选总览排行">
      <BoardMiniCardGrid items={ranked.slice(0, 6)} describe={(day) => {
        const tier = asString(day?.tier);
        const tone = tier === '优选' ? 'good' : tier === '慎用' ? 'warn' : undefined;
        const times = recordLabels(day?.bestHours, 'name').slice(0, 3).join('、');
        return { title: joinText([day?.date, day?.weekday], ' '), tone, badge: <Badge tone={tone}>{tier} {asNumber(day?.rankScore)}分</Badge>,
          range: joinText([day?.lunarDate, day?.dayOfficer, day?.huangdao && '黄道']), note: times ? `吉时：${times}` : undefined };
      }} />
    </BoardSection>}
    <Choices label="黄历日期" active={active} onSelect={setSelected} labels={days.map((day, index) =>
      joinText([asString(day?.date) ?? `第${index + 1}日`, day?.ganzhi?.day], ' '))} />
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
  const primary = data?.primary;
  const sequence = data?.sequence;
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
    count: asNumber(calc?.[countKey]),
    name: asString(sequence?.[key]?.name),
    detail: details?.[key],
  }));
  const steps = history.every((item) => item.name)
    ? history.map((item) => `${item.label}落「${item.name}」(${item.count ?? '—'}步)`).join(' → ')
    : undefined;
  const rule = joinText([calc?.dayBoundary, calc?.leapMonthRule]);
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
      facts={[['三传起课步数', steps], ['换日与闰月口径', rule]]} />}
  </>;
}

function WuyunChart({ data }: { data: WuyunData }) {
  const [density] = useBoardDensity();
  const simple = density === 'simple';
  const chart = (data?.chart ?? data) as WuyunData['chart'];
  const annual = chart?.annualMovement;
  const sky = chart?.sitian;
  const earth = chart?.zaiquan;
  if (!annual && !sky && !earth) return null;
  const rawInput = asRecord((chart as unknown as Record<string, unknown>)?.input);
  const year = asNumber(data?.input?.year ?? rawInput?.year);
  const yearGanZhi = asString(data?.input?.yearGanZhi ?? rawInput?.yearGanZhi);
  const relation = chart?.annualRelation;
  const classification = chart?.annualClassification;
  const conformities = chart?.annualConformities;
  const names = strings(conformities?.names);
  const facts = (Array.isArray(conformities?.facts) ? conformities.facts : []).filter((item) => item?.matched === true);
  const path = chart?.pathomechanism;
  const source = asString(path?.classicalReference?.source);
  const movementSteps = Array.isArray(chart?.movementSteps) ? chart.movementSteps : [];
  const qiSteps = Array.isArray(chart?.qiSteps) ? chart.qiSteps : [];
  const activeMovements = simple
    ? (movementSteps.filter((step) => Boolean(asString(step?.guestRole))).length
      ? movementSteps.filter((step) => Boolean(asString(step?.guestRole)))
      : movementSteps.slice(0, 2))
    : movementSteps;
  const activeQi = simple
    ? (qiSteps.filter((step) => Boolean(asString(step?.guestRole))).length
      ? qiSteps.filter((step) => Boolean(asString(step?.guestRole)))
      : qiSteps.slice(0, 2))
    : qiSteps;
  return <>
    <BoardHeader title="五运六气岁运与主客步数盘" subtitle={joinText([year === undefined ? undefined : `${year}年`, yearGanZhi])}
      action={<BoardDensityToggle />}
      badges={[{ text: annual ? `岁运：${joinText([annual.name, annual.strength], '')}（${asString(annual.toneName) ?? ''}）` : '', tone: 'accent' },
        { text: sky ? `司天：${asString(sky.name) ?? ''}` : '', tone: 'good' }, { text: earth ? `在泉：${asString(earth.name) ?? ''}` : '' },
        ...names.map((text) => ({ text, tone: 'warn' as const }))]} />
    <BoardMetaGrid items={[
      ['岁运（大运）', joinText([annual?.name, annual?.strength, annual?.toneName, annual?.basis])],
      ['司天 / 在泉', `${asString(sky?.name) ?? '—'}司天 · ${asString(earth?.name) ?? '—'}在泉`],
      ...(!simple ? [
        ['气运相临关系', joinText([relation?.kind, relation?.basis])] as const,
        ['正对化与南北政', joinText([classification?.sitianTransformation, classification?.governance])] as const,
      ] : []),
      ['运气同化格局', names.join('、') || '普通岁纪（无同化格）'],
    ]} />
    {!simple && <TermChipsBar items={['五运六气司天在泉', '五行生克', '旺相休囚死']} category="通论" />}
    {!!activeMovements.length && <BoardSection title={`五运五步主客运（共 ${movementSteps.length} 步）`}>
      <BoardMiniCardGrid items={activeMovements} describe={(step) => {
        const host = step?.hostMovement;
        const guest = step?.guestMovement;
        const kind = asString(step?.hostGuestRelation?.kind);
        const role = asString(step?.guestRole);
        const dates = step?.gregorianStart && step?.gregorianEnd ? joinText([step.gregorianStart, step.gregorianEnd], ' ~ ') : asString(step?.periodRule);
        const name = (item?: typeof host) => joinText([item?.toneName, item?.element], '');
        return { title: `${asString(step?.label) ?? '运步'}${role ? `（${role}）` : ''}`, tone: role ? 'good' : undefined,
          badge: kind && <Badge tone={kind.includes('克') ? 'warn' : 'good'}>{kind}</Badge>,
          range: `主运：${name(host) || '—'} ｜ 客运：${name(guest) || '—'}`, note: dates };
      }} />
    </BoardSection>}
    {!!activeQi.length && <BoardSection title={`六气六步主客气（共 ${qiSteps.length} 步）`}>
      <BoardMiniCardGrid items={activeQi} describe={(step) => {
        const host = step?.hostQi;
        const guest = step?.guestQi;
        const kind = asString(step?.hostGuestRelation?.kind);
        const role = asString(step?.guestRole);
        const dates = step?.gregorianStart && step?.gregorianEnd ? joinText([step.gregorianStart, step.gregorianEnd], ' ~ ') : undefined;
        return { title: `${asString(step?.label) ?? '气步'}${role ? `（${role}）` : ''}`, tone: role ? 'good' : undefined,
          badge: kind && <Badge tone={kind.includes('克') ? 'warn' : 'good'}>{kind}</Badge>,
          range: `主气：${asString(host?.name) || '—'} ｜ 客气：${asString(guest?.name) || '—'}`, note: joinText([strings(step?.solarTerms).join(' · '), dates]) };
      }} />
    </BoardSection>}
    {!!(facts.length || path) && <BoardModalTrigger label="同化依据与病机文献" title="五运六气同化依据与病机治则文献参考"
      badge={facts.length ? `${facts.length}项` : undefined} renderContent={() => <>
        <DetailList items={facts.map((item) => ({ title: joinText(['运气同化', item.name]), tone: 'good', description: asString(item.rule), quote: asString(item.basis) }))} />
        {path && <BoardMetaGrid items={[
          ['病机与治则文献参考', joinText([path.movementRegime, path.pingQiType, path.affectedZangFu, path.summary])],
          ['候象', asString(path.climaticPathology)], ['治则', asString(path.treatmentGuideline)], ['典据', source],
        ]} />}
      </>} />}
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
        odd !== undefined && even !== undefined && `阳奇${odd} · 阴偶${even}`, repeats && `伏位重号：${repeats}`])],
      ['81数理（主数）', numerology(primary, primaryIndex)], ['81数理（总和数）', numerology(sum, sumIndex)],
      ['主导八星磁场', dominant || '各星分布均衡'],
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
    {!pairs.length && !!segments.length && <BoardSection title={`磁场分段（共 ${segments.length} 段）`}>
      <BoardMiniCardGrid items={segments} describe={(item) => ({
        title: joinText([item?.span, item?.name, item?.nature]), tone: energyTone(item?.nature),
        badge: <Badge tone={energyTone(item?.nature)}>{asString(item?.nature) ?? '磁场'}</Badge>, compact: true,
        note: item?.pairCount ? `共 ${item.pairCount} 组` : undefined,
      })} />
    </BoardSection>}
    {!!(primaryText || sumText || modifiers.length) && <BoardModalTrigger label="数理详注与调节依据" title="81数理详注与 0/5 夹杂显隐调节依据"
      badge={modifiers.length ? `${modifiers.length}处` : undefined} renderContent={() => <>
        <BoardMetaGrid items={[[`主数${primaryIndex ?? ''}详注`, primaryText], [`总和数${sumIndex ?? ''}详注`, sumText]]} />
        <DetailList items={modifiers.map((item) => ({
          title: joinText([`数字 ${asNumber(item?.digit) ?? ''}`, `第${asNumber(item?.position) ?? ''}位`, item?.placement, item?.effect]), description: asString(item?.meaning),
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
