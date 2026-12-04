import type { ReactNode } from 'react';
import { cn } from '../../../../lib/utils';
import { EARTHLY_BRANCHES, HEAVENLY_STEMS, KE_MAP, type Wuxing } from '../../../../systems/ganzhi-foundation';
import { DetailList, DetailSections, PalaceGrid, TagList } from '../shared/BoardLayout';
import { BoardHeader, BoardMetaGrid, BoardMiniCardGrid } from '../shared/BoardShell';
import { BoardModalTrigger, MobileDetailSheet, useDetailSelection, TermChipsBar } from '../shared/BoardPrimitives';
import { readFields, recordLabels, formatAge, formatGanzhi, joinText, asArray, asNumber, asRecord, asString, records, strings, type BoardComponentProps, type UnknownRecord } from '../shared/types';
import { TraditionalBoardShell } from './TraditionalBoardShell';

const order = [4, 9, 2, 3, 5, 7, 8, 1, 6] as const;
const symbols = ['', '☵', '☷', '☳', '☴', '☯', '☰', '☱', '☶', '☲'];
const directions = ['', '北', '西南', '东', '东南', '中', '西北', '西', '东北', '南'];
const palaceElements: Wuxing[] = ['土', '水', '土', '木', '木', '土', '金', '金', '土', '火'];
const doorElements: Partial<Record<string, Wuxing>> = { 休门: '水', 生门: '土', 伤门: '木', 杜门: '木', 景门: '火', 死门: '土', 惊门: '金', 开门: '金' };
const punishment: Partial<Record<string, number>> = { 戊: 3, 己: 2, 庚: 8, 辛: 9, 壬: 4, 癸: 4 };
const tomb: Partial<Record<string, number>> = { 乙: 2, 丙: 6, 丁: 8, 戊: 6, 己: 4, 庚: 2, 辛: 8, 壬: 4, 癸: 4 };
const harmStyles = { 刑墓: 'text-sky-600', 击刑: 'text-purple-600', 入墓: 'text-orange-600', 门迫: 'text-destructive', '': '' };
const cellRow = 'flex min-w-0 flex-wrap items-center justify-between gap-x-1';

function stemStatus(stem: string, gong: number): keyof typeof harmStyles {
  const xing = punishment[stem] === gong;
  const mu = tomb[stem] === gong;
  return xing && mu ? '刑墓' : xing ? '击刑' : mu ? '入墓' : '';
}

function indexed<T, K extends number | string>(items: readonly T[], key: (item: T) => K | undefined) {
  return new Map(items.flatMap((item) => {
    const id = key(item);
    return id === undefined ? [] : [[id, item] as const];
  }));
}

function LuoshuGrid<T>({ palaces, initial, label, detailLabel, cell, detail }: {
  palaces: ReadonlyMap<number, T>; initial: number; label: string; detailLabel: string;
  cell: (item: T, gong: number) => { content: ReactNode; className?: string }; detail: (item: T, gong: number) => ReactNode;
}) {
  const { selected, select, open, close } = useDetailSelection<number>();
  const active = selected !== undefined && palaces.has(selected) ? selected : initial;
  const current = palaces.get(active);
  return <>
    <PalaceGrid className="qm-grid mx-auto grid w-full max-w-[560px] grid-cols-3 gap-1.5" aria-label={label}
      slots={order} slotKey={(gong) => gong} active={active} onSelect={select} describe={(gong) => {
        const item = palaces.get(gong);
        const view = item === undefined ? { content: `${gong}宫` } : cell(item, gong);
        return { disabled: item === undefined, content: view.content, className: cn(
          'qm-palace flex min-h-24 min-w-0 flex-col justify-between gap-1 rounded-lg border border-border bg-muted p-1.5 text-left text-xs wrap-anywhere sm:p-2.5',
          'enabled:cursor-pointer enabled:hover:border-primary aria-pressed:border-primary aria-pressed:bg-ring-soft aria-pressed:ring-1 aria-pressed:ring-primary',
          gong === 5 && 'bg-ring-soft/50', view.className,
        ) };
      }} />
    {current !== undefined && <MobileDetailSheet open={open} onClose={close} label={detailLabel}>
      <div className="qm-detail-card grid gap-2 rounded-xl border border-border bg-muted p-3">{detail(current, active)}</div>
    </MobileDetailSheet>}
  </>;
}

function readQimenPalace(raw: UnknownRecord, gong: number, voids: Set<number | undefined>, horse?: number, fu?: string, shi?: string) {
  const heaven = asRecord(raw.tianPan);
  const star = asString(heaven?.star);
  const companionStar = asString(heaven?.companionStar);
  const god = asString(asRecord(raw.shenPan)?.god);
  const door = asString(asRecord(raw.renPan)?.door);
  const doorElement = door ? doorElements[door] : undefined;
  const stem = asString(heaven?.stem) ?? '';
  const companion = asString(heaven?.companionStem) ?? '';
  return { gong, name: asString(raw.name) ?? `${gong}宫`, direction: asString(raw.direction) ?? directions[gong],
    element: asString(raw.element) ?? palaceElements[gong], star, companionStar, god, door, stem, companion,
    earth: asString(asRecord(raw.diPan)?.stem), hidden: asString(asRecord(raw.anGan)?.stem),
    void: voids.has(gong), horse: horse === gong, fu: Boolean(fu && (star === fu || companionStar === fu || god === '值符')),
    shi: Boolean(shi && shi === door), gateHarm: Boolean(doorElement && KE_MAP[doorElement] === palaceElements[gong]),
    harm: stemStatus(stem, gong), companionHarm: stemStatus(companion, gong) };
}
type QimenPalace = ReturnType<typeof readQimenPalace>;

function QimenCell({ palace }: { palace: QimenPalace }) {
  const { gong, god, name, star, companionStar, stem, companion, earth, hidden, door, harm, companionHarm } = palace;
  const doorTone = palace.gateHarm || /^(伤门|死门|惊门)$/.test(door ?? '') ? 'text-destructive'
    : /^(休门|生门|开门)$/.test(door ?? '') ? 'text-(--success-text)' : '';
  return <>
    <div className={cellRow}><strong className={palace.fu ? 'text-primary-strong' : undefined}>{god ?? (gong === 5 ? '中宫' : '—')}</strong>
      <span className="text-[0.64rem] text-muted-foreground">
        {[hidden && `暗${hidden}`, palace.shi && '使', palace.void && '空', palace.horse && '马'].filter(Boolean).join(' · ')}
      </span></div>
    <div className={cellRow}>
      <b>{[star, companionStar].filter(Boolean).join('/') || '—'}</b>
      <b className={`font-serif ${harmStyles[harm]}`}>{stem || '—'}{companion && <small className={harmStyles[companionHarm]}>/{companion}</small>}</b>
    </div>
    <div className={cellRow}><strong className={cn(doorTone, palace.shi && 'underline underline-offset-2')}>{door ?? (gong === 5 ? '寄坤二' : '—')}</strong>
      <span>{earth || '—'}{(palace.gateHarm || harm) && <small className={harmStyles[palace.gateHarm ? '门迫' : harm]}> {palace.gateHarm ? '迫' : harm}</small>}</span>
    </div>
    <small className="text-muted-foreground">{symbols[gong]}{name}</small>
  </>;
}

function xunHead(hour?: string) {
  const stem = HEAVENLY_STEMS.findIndex((value) => value === hour?.[0]);
  const branch = EARTHLY_BRANCHES.findIndex((value) => value === hour?.[1]);
  if (stem < 0 || branch < 0) return undefined;
  const head = (branch - stem + 12) % 12;
  const hiding = new Map([[0, '戊'], [10, '己'], [8, '庚'], [6, '辛'], [4, '壬'], [2, '癸']]);
  return `甲${EARTHLY_BRANCHES[head]}${hiding.get(head) ?? ''}`;
}

function QimenChart({ data, lifetime }: { data: UnknownRecord; lifetime?: UnknownRecord }) {
  const [time, ganzhi, horse] = readFields(data, asRecord, 'timeInfo', 'ganzhi', 'horseStar');
  const fu = asString(data.zhiFu);
  const shi = asString(data.zhiShi);
  const voidBranches = strings(data.voidBranches);
  const voids = new Set(records(data.voidPalaces).map(({ palace }) => asNumber(palace)));
  const palaces = new Map(records(data.jiuGongGe).flatMap((raw) => {
    const gong = asNumber(raw.gong);
    return gong ? [[gong, readQimenPalace(raw, gong, voids, asNumber(horse?.palace), fu, shi)] as const] : [];
  }));
  if (!palaces.size) return null;
  const initial = [...palaces.values()].find(({ fu: isFu }) => isFu)?.gong ?? palaces.keys().next().value ?? 5;
  const xun = asString(time?.xunShou) ?? asString(data.xunShou) ?? xunHead(asString(ganzhi?.hour));
  const ju = asString(time?.juMethod) ?? asString(data.juMethod);
  const methods = new Map([['feipan', '飞盘'], ['zhuanpan', '转盘'], ['zhirun', '置闰'], ['maoshan', '茅山'], ['chaibu', '拆补']]);
  const [classic, patterns, combos] = readFields(data, records, 'classicPatterns', 'patternDetails', 'patternCombos');
  const special = asString(asRecord(data.specialConditions)?.description);
  const patternCount = patterns.length + classic.length + combos.length;
  const directionData = asRecord(data.directions);
  const good = records(directionData?.goodDirections);
  const bad = records(directionData?.avoidDirections);
  const relations = records(data.stemRelations);
  const insights = records(data.palaceInsights);
  const timing = asRecord(data.yingQi);
  const season = asRecord(data.seasonality);
  const directionalText = (item: UnknownRecord) => joinText([item.name, item.direction, item.use]);
  return <>
    <BoardHeader title={`${data.isYangDun === true ? '阳遁' : '阴遁'}${asNumber(data.juShu) ?? ''}局 · 奇门九宫`}
      subtitle={[asString(time?.solarTerm), asString(time?.epoch), time?.fuTou && `符头${asString(time.fuTou)}`,
        xun && `旬首${xun}`, methods.get(asString(data.method) ?? ''), methods.get(ju ?? ''),
        formatGanzhi(ganzhi)].filter(Boolean).join(' · ')}
      badges={[{ text: fu ? `值符 ${fu}` : '', tone: 'accent' }, { text: shi ? `值使 ${shi}` : '', tone: 'good' },
        { text: voidBranches.length ? `空亡 ${voidBranches.join('')}` : '', tone: 'warn' }, { text: asString(horse?.name) ? `马星 ${asString(horse?.name)}` : '' }]} />
    <LuoshuGrid palaces={palaces} initial={initial} label="奇门遁甲洛书九宫格" detailLabel="奇门宫位详情"
      cell={(palace) => ({ className: cn(palace.void && 'border-dashed', palace.horse && 'border-primary/50'), content: <QimenCell palace={palace} /> })}
      detail={(palace, gong) => {
        const goodDir = good.find((item) => asNumber(item.gong) === gong);
        const badDir = bad.find((item) => asNumber(item.gong) === gong);
        const terms = [palace.god, palace.star, palace.companionStar, palace.door, palace.fu && '值符', palace.shi && '值使',
          palace.void && '空亡', palace.horse && '驿马', palace.gateHarm && '门迫', palace.harm].filter((value): value is string => Boolean(value) && value !== '—');
        return <>
          <strong>{symbols[gong]} {palace.name}（{palace.direction || '中央'} · 五行{palace.element || '土'}）</strong>
          <BoardMetaGrid items={[
            ['八神', palace.god ?? (gong === 5 ? '中五寄坤二' : '—')], ['九星', [palace.star, palace.companionStar].filter(Boolean).join('/') || '—'],
            ['八门', palace.door ?? '—'], ['天盘干', [palace.stem, palace.companion].filter(Boolean).join('/') || '—'],
            ['地盘干', palace.earth ?? '—'], ['暗干', palace.hidden],
            ['十干克应', relations.filter((item) => asNumber(item.gong) === gong).map((item) =>
              `${asString(item.heavenStem) ?? ''}+${asString(item.earthStem) ?? ''}：${asString(item.pattern) ?? asString(item.relation) ?? ''}`).join('；')],
            ['方位参考', goodDir ? `宜行（${asString(goodDir.use) ?? ''}：${strings(goodDir.reasons).join('、')}）`
              : badDir ? `宜避（${strings(badDir.reasons).join('、')}）` : undefined],
          ]} />
          <TermChipsBar items={terms} category="奇门" />
          <DetailList items={[
            ...classic.filter((item) => asArray(item.palaces).some((value) => asNumber(value) === gong)).map(patternDetail),
            ...insights.filter((item) => asNumber(item.gong) === gong && asString(item.summary)).map((item) => ({
              title: asString(item.level) ?? '关注', description: asString(item.summary),
              tone: item.level === '有利' ? 'good' as const : item.level === '风险' ? 'bad' as const : undefined,
            })),
          ]} />
        </>;
      }} />
    <TagList className="wb-chip-wrap justify-center" tagClassName="text-xs"
      tags={[{ text: '吉门：开/休/生', className: 'text-(--success-text)' }, { text: '凶门：伤/死/惊', className: 'text-destructive' },
        ...(['击刑', '入墓', '刑墓', '门迫'] as const).map((text) => ({ text, className: harmStyles[text] }))]} />
    <BoardMetaGrid items={[
      ['应期参考', asString(timing?.summary) ?? asString(timing?.description) ?? strings(timing?.candidates).join('、')],
      ['月令节气', [season?.currentJieQi, season?.seasonalElement, season?.seasonRelationDescription, season?.lunarPhase, season?.dayOfficer]
        .map(asString).filter(Boolean).join(' · ')],
      ['吉利方位', [...strings(directionData?.auspicious), ...good.map(directionalText)].filter(Boolean).join('、')],
      ['忌避方位', [...strings(directionData?.inauspicious), ...bad.map(directionalText),
        ...asArray(directionData?.badDirections).map((item) => asString(item) ?? directionalText(asRecord(item) ?? {}))].filter(Boolean).join('、')],
    ]} />
    {!!(patternCount || special) && <BoardModalTrigger label="局象与十干格局" title="奇门局象与十干克应格局"
      badge={patternCount ? `${patternCount}项` : undefined} renderContent={() => <>
        {special && <p className="wb-note-box">{special}</p>}
        <DetailList items={[...patterns, ...classic].map(patternDetail)} />
        <BoardMetaGrid items={[[ '星门神仪组合', combos.map((item) => asString(item.name) ?? asString(item.summary)).filter(Boolean).join('；') ]]} />
      </>} />}
    {lifetime && <QimenLifetime data={lifetime} />}
  </>;
}

function patternDetail(item: UnknownRecord) {
  return { title: asString(item.name) ?? asString(item.tag) ?? '格局', description: asString(item.summary),
    tone: item.type === 'good' ? 'good' as const : item.type === 'bad' ? 'bad' as const : undefined };
}

const flowFields = [['yearStar', '年'], ['monthStar', '月'], ['dayStar', '日'], ['hourStar', '时']] as const;
const flowStars = (palace?: UnknownRecord) => flowFields.flatMap(([key, label]) =>
  asNumber(palace?.[key]) === undefined ? [] : [`${label}${asNumber(palace?.[key])}`]).join(' · ');

function starTime(star?: number, yun?: number) {
  if (!star || !yun) return '';
  if (star === yun) return '旺';
  if (star === yun % 9 + 1 || star === (yun + 1) % 9 + 1) return '生';
  return star === 5 ? '煞' : star === 2 ? '病' : '退';
}

function FlyingStarsChart({ data, residential = false }: { data: UnknownRecord; residential?: boolean }) {
  const xuankong = residential ? asRecord(data.xuankong) : data;
  const bazhai = asRecord(data.bazhai);
  const agreements = records(data.agreements);
  const advice = strings(data.advice);
  const chart = records(xuankong?.charts)[0];
  const person = records(bazhai?.persons)[0];
  const house = records(bazhai?.houses)[0];
  const comparison = records(bazhai?.comparisons)[0];
  const byEarth = indexed(records(chart?.palaces), (item) => asNumber(item.earth));
  const byDirection = indexed(records(comparison?.directions), (item) => asString(item.direction));
  const byStar = indexed(records(records(bazhai?.mingPalaces)[0]?.starPalaces), (item) => asString(item.direction));
  if (!byEarth.size && !(residential && (comparison || person))) return null;
  const palaces = new Map(order.flatMap((earth) => {
    const xp = byEarth.get(earth);
    const bz = byDirection.get(directions[earth]);
    const star = byStar.get(directions[earth]);
    return xp || bz || (residential && earth === 5) ? [[earth, { xp, bz, star }] as const] : [];
  }));
  const period = asRecord(chart?.period);
  const yun = asNumber(period?.yun);
  const sit = asString(chart?.sitMountain) ?? asString(house?.sitMountain);
  const facing = asString(chart?.facingMountain) ?? asString(house?.facingMountain);
  const formation = asString(chart?.formation);
  const mode = asString(chart?.mode);
  const arrival = asRecord(chart?.arrival);
  const combinations = records(chart?.combinations);
  const candidates = records(asRecord(chart?.castleGate)?.candidates);
  const ming = asString(comparison?.mingGua) ?? asString(person?.gua);
  const home = asString(comparison?.houseGua) ?? asString(house?.houseGua);
  const match = asString(comparison?.match);
  const label = residential ? '阳宅风水合参九宫格' : '玄空飞星九宫格';
  const modalLabel = residential ? '城门诀与合参依据' : '城门诀与挨星格局';
  const relevant = (xp?: UnknownRecord) => combinations.filter((item) => strings(item.palaces).includes(asString(xp?.key) ?? ''));
  const comboItems = (items: UnknownRecord[]) => items.map((item) => ({ title: asString(item.name) ?? '挨星格局',
    description: asString(item.note), tone: item.kind === 'auspicious' ? 'good' as const : 'bad' as const }));
  return <>
    <BoardHeader title={residential ? '阳宅风水 · 八宅玄空合参九宫盘' : `玄空飞星盘 · ${sit ? `${sit}山${facing ?? ''}向` : '九宫飞星'}`}
      subtitle={[residential && sit && facing && `坐${sit}向${facing}`,
        period && `${asString(period.yuan) ?? ''}${yun ?? ''}运（${asNumber(period.startYear) ?? ''}-${asNumber(period.endYear) ?? ''}）`,
        asString(xuankong?.periodBoundary), residential && asNumber(person?.year) && `宅主 ${asNumber(person?.year)}年${person?.gender === 'female' ? '女' : person?.gender === 'male' ? '男' : ''}`]
        .filter(Boolean).join(' · ')}
      badges={[{ text: formation ?? '', tone: 'accent' }, { text: mode ?? '' },
        { text: chart?.replacementApplied === true ? '已用替卦' : '', tone: 'warn' },
        { text: ming ? `命卦 ${ming}·${asString(comparison?.mingGroup) ?? asString(person?.group) ?? ''}` : '', tone: 'accent' },
        { text: home ? `宅卦 ${home}·${asString(comparison?.houseGroup) ?? ''}` : '' }, { text: match ?? '', tone: match === '同组' ? 'good' : 'warn' }]} />
    {residential && !!(advice.length || agreements.length) && <p className="wb-note-box">{advice.length ? advice.join(' ')
      : agreements.map((item) => [asString(item.title), asString(item.detail)].filter(Boolean).join('：')).join(' ')}</p>}
    <LuoshuGrid palaces={palaces} initial={palaces.has(5) ? 5 : palaces.keys().next().value ?? 5} label={label}
      detailLabel={residential ? '宫位八宅玄空合参详情' : '玄空宫位详情'}
      cell={({ xp, bz, star }, earth) => {
        const combo = relevant(xp)[0];
        return { className: bz?.mingLuck === '吉' ? 'border-green-600/40' : bz?.mingLuck === '凶' ? 'border-destructive/40' : undefined,
          content: <>
            <strong>{symbols[earth]} {directions[earth]}·{asString(bz?.gua) ?? asString(xp?.name) ?? ''}{earth}</strong>
            {xp && <><span className={cellRow}>{(['mountain', 'water'] as const).map((field, index) => {
              const value = asNumber(xp[field]);
              return <b key={field} className={index ? 'text-primary-strong' : 'text-(--success-text)'}>
                {index ? '向' : '山'}{value ?? '—'}<sup>{starTime(value, yun)}</sup></b>;
            })}</span><span>运{asNumber(xp.period) ?? earth} <small>{flowStars(xp)}</small></span></>}
            {earth === 5 && residential && <strong>命{ming ?? '—'} · 宅{home ?? '—'}</strong>}
            {bz && <small>命{asString(bz.ming)}{asString(bz.mingLuck)} · 宅{asString(bz.house)}{asString(bz.houseLuck)}</small>}
            {(star || combo) && <small className="text-muted-foreground">{asString(star?.relation) ?? asString(combo?.name)}</small>}
          </> };
      }}
      detail={({ xp, bz, star }, earth) => <>
        <strong>{symbols[earth]} {directions[earth]} · 地盘{earth}</strong>
        <BoardMetaGrid items={[
          ['宅命合参', earth === 5 && residential ? [ming && `命卦${ming}`, home && `宅卦${home}`, match].filter(Boolean).join(' · ') : undefined],
          ['八宅命卦游年', bz && `${asString(bz.ming) ?? '—'}（${asString(bz.mingLuck) ?? '—'}）`],
          ['八宅宅卦游年', bz && `${asString(bz.house) ?? '—'}（${asString(bz.houseLuck) ?? '—'}）`],
          ['星宫生克', [asString(star?.star), asString(star?.relation)].filter(Boolean).join(' · ')],
          ['山星（丁星）', xp && `${asNumber(xp.mountain) ?? '—'} ${starTime(asNumber(xp.mountain), yun)}`],
          ['向星（财星）', xp && `${asNumber(xp.water) ?? '—'} ${starTime(asNumber(xp.water), yun)}`],
          ['运星', xp && String(asNumber(xp.period) ?? earth)], ['流转飞星', flowStars(xp)],
        ]} />
        <TermChipsBar items={[asString(bz?.ming), asString(bz?.house), asString(star?.star)].filter((term) => term !== undefined)} category="风水" />
        <DetailList items={comboItems(relevant(xp))} />
      </>} />
    <BoardMetaGrid items={[
      [residential ? '玄空宅局' : '宅局与替卦', [formation, mode, !residential && (chart?.replacementApplied ? '已用替卦' : '下卦顺逆')].filter(Boolean).join(' · ')],
      ['到山到向', arrival && `山星${arrival.shanToMountain ? '到山' : '未到山'} · 向星${arrival.xiangToFacing ? '到向' : '未到向'}`],
    ]} />
    {!!(candidates.length || combinations.length || agreements.length) && <BoardModalTrigger label={modalLabel}
      badge={`${candidates.length + combinations.length + agreements.length}项`}
      renderContent={() => <DetailSections groups={[
        ['八宅玄空同参要点', agreements.map((item) => ({
          title: asString(item.title) ?? asString(item.direction),
          description: asString(item.detail) ?? asString(item.summary),
        }))],
        ['城门诀推演', candidates.map((item) => ({
          title: joinText([item.role, item.mountain, item.gongName]),
          description: `运星${asNumber(item.yunStar) ?? ''}${asString(item.flyDirection) ?? ''} → 到星${asNumber(item.arrivalStar) ?? ''} · ${asString(item.status) ?? ''}`,
        }))],
        ['全盘挨星格局', comboItems(combinations)],
      ]} />} />}
  </>;
}

const lifetimeLayers = new Map([['tianPan', '天盘干'], ['diPan', '地盘干'], ['renPan', '人盘门'], ['baseGong', '本命落宫'], ['anGan', '暗干'], ['zhiFu', '值符'], ['zhiShi', '值使']]);
const lifetimeTopics = new Map([['career', '事业官禄'], ['wealth', '资产财帛'], ['marriage', '婚恋配偶'], ['health', '身体疾厄'],
  ['academic', '学业进修'], ['relocation', '居所差旅'], ['family', '原生家庭'], ['children', '晚辈后嗣'], ['partnership', '合伙合作']]);

function QimenLifetime({ data }: { data: UnknownRecord }) {
  const luck = asRecord(asRecord(data.basis)?.decadalLuck);
  const age = asRecord(luck?.startAge);
  const [markers, topics, stages] = readFields(data, records, 'personalMarkers', 'topicCandidates', 'stages');
  const start = asString(luck?.startDateTime);
  const rule = [asString(luck?.rule), asString(luck?.mapping)].filter(Boolean).join(' · ');
  const direction = asString(luck?.direction);
  return <>
    <BoardMetaGrid items={[
      ['终身大限顺逆', direction === 'forward' ? '顺行大运' : direction === 'backward' ? '逆行大运' : direction],
      ['起运岁数 / 时间', [age && formatAge({
        years: asNumber(age.years), months: asNumber(age.months), days: asNumber(age.days),
      }),
        start?.replace(/^(.{10})T(.{5}).*$/, '$1 $2')].filter(Boolean).join(' · ')],
    ]} />
    <BoardMiniCardGrid title={`终身局大限阶段（共 ${stages.length} 阶）`} items={stages} describe={(stage) => {
      const ageStart = asNumber(stage.ageStart);
      const ageEnd = asNumber(stage.ageEnd);
      return { title: (asString(stage.title) ?? `第${(asNumber(stage.stageIndex) ?? 0) + 1}阶`) +
        (ageStart !== undefined && ageEnd !== undefined ? `（${ageStart}–${ageEnd}岁）` : ''),
        badge: <small>{recordLabels(stage.dominantPalaces, 'name').join('·')}</small>,
        range: asString(stage.stageTheme), note: [asString(stage.calendarStart), asString(stage.calendarEnd)].filter(Boolean).join(' ~ ') };
    }} />
    {!!(rule || markers.length || topics.length) && <BoardModalTrigger label="个人标记与用神落宫" title="终身局个人标记、用神落宫与行限口径"
      renderContent={() => <>
        {rule && <p className="wb-note-box">行限口径：{rule}</p>}
        <DetailSections groups={[
          ['终身局个人标记', markers.map((item) => ({
            title: joinText([item.value, item.palaceName, lifetimeLayers.get(asString(item.layer) ?? '') ?? item.layer]),
            description: asString(item.traditionalSignificance),
          }))],
          ['事项用神落宫', topics.map((item) => ({
            title: asString(item.topicName) ?? asString(item.label) ?? lifetimeTopics.get(asString(item.topic) ?? '') ?? asString(item.topic),
            description: joinText([
              asArray(item.palaces).flatMap((palace) => asString(asRecord(palace)?.name) ?? asString(palace) ?? []).join('·'),
              item.basis,
            ], '：'),
          }))],
        ]} />
      </>} />}
  </>;
}

const charts = {
  qimen: { Chart: QimenChart, label: '奇门遁甲九宫盘' },
  'qimen-lifetime': { Chart: ({ data }: { data: UnknownRecord }) => <QimenChart data={asRecord(data.baseChart) ?? data} lifetime={data} />, label: '奇门终身局九宫与运限盘' },
  xuankong: { Chart: FlyingStarsChart, label: '玄空飞星盘' },
  residential: { Chart: ({ data }: { data: UnknownRecord }) => <FlyingStarsChart data={data} residential />, label: '阳宅风水八宅玄空合参九宫盘' },
};

export function QimenBoard({ method, data }: BoardComponentProps) {
  return <TraditionalBoardShell method={method} data={data} charts={charts} />;
}
