import { cn } from '../../../../lib/utils';
import { describeQimenLayout, formatQimenXunHead, resolveCenterPalaceTarget } from '../../../../systems/qimen/layout';
import { activeLabels, isQimenScope } from '../../../../systems/qimen/scope';
import { getQimenStemHarm, isQimenGateHarm, QIMEN_PALACE_ELEMENTS } from '../../../../systems/qimen/palace';
import { LUOSHU_DIR_BY_EARTH } from '../../../../systems/xuankong/rules';
import { DetailList, TagList } from '../shared/BoardLayout';
import { BoardDensityToggle, useBoardDensity } from '../shared/board-density';
import { BoardHeader, BoardMetaGrid } from '../shared/BoardShell';
import { BoardModalTrigger } from '../shared/BoardPrimitives';
import { readFields, formatGanzhi, joinText, asArray, asNumber, asRecord, asString, records, strings, type BoardComponentProps, type UnknownRecord } from '../shared/types';
import { TraditionalBoardShell } from './TraditionalBoardShell';
import { LuoshuGrid, PALACE_SYMBOLS, cellRow } from './LuoshuGrid';
import { QimenLifetime } from './QimenLifetime';

const harmStyles = { 刑墓: 'text-sky-600', 击刑: 'text-purple-600', 入墓: 'text-orange-600', 门迫: 'text-destructive', '': '' };

function readQimenPalace(raw: UnknownRecord, gong: number, voids: Set<number | undefined>, horse?: number, fu?: string, shi?: string) {
  const heaven = asRecord(raw.tianPan);
  const star = asString(heaven?.star);
  const companionStar = asString(heaven?.companionStar);
  const god = asString(asRecord(raw.shenPan)?.god);
  const door = asString(asRecord(raw.renPan)?.door);
  const stem = asString(heaven?.stem) ?? '';
  const companion = asString(heaven?.companionStem) ?? '';
  return { gong, name: asString(raw.name) ?? `${gong}宫`, direction: asString(raw.direction) ?? LUOSHU_DIR_BY_EARTH[gong],
    element: asString(raw.element) ?? QIMEN_PALACE_ELEMENTS[gong], star, companionStar, god, door, stem, companion,
    earth: asString(asRecord(raw.diPan)?.stem), hidden: asString(asRecord(raw.anGan)?.stem),
    void: voids.has(gong), horse: horse === gong, fu: Boolean(fu && (star === fu || companionStar === fu)),
    shi: Boolean(shi && shi === door), gateHarm: isQimenGateHarm(door, gong),
    harm: getQimenStemHarm(stem, gong), companionHarm: getQimenStemHarm(companion, gong) };
}
type QimenPalace = ReturnType<typeof readQimenPalace>;

function QimenCell({ palace, centerLabel, simple = false }: { palace: QimenPalace; centerLabel?: string; simple?: boolean }) {
  const { gong, god, name, star, companionStar, stem, companion, earth, hidden, door, harm, companionHarm } = palace;
  const doorTone = palace.gateHarm || /^(伤门|死门|惊门)$/.test(door ?? '') ? 'text-destructive'
    : /^(休门|生门|开门)$/.test(door ?? '') ? 'text-(--success-text)' : '';
  return <>
    <div className={cellRow}><strong className={god === '值符' ? 'text-primary-strong' : undefined}>{god ?? (gong === 5 ? '中宫' : '—')}</strong>
      <span className="text-[0.64rem] text-muted-foreground">
        {[!simple && hidden && `暗${hidden}`, palace.shi && '使', palace.void && '空', palace.horse && '马'].filter(Boolean).join(' · ')}
      </span></div>
    <div className={cellRow}>
      <b className={palace.fu ? 'text-primary-strong' : undefined}>{[star, companionStar].filter(Boolean).join('/') || '—'}</b>
      <b className={`font-serif ${simple ? '' : harmStyles[harm]}`}>{stem || '—'}{companion && <small className={simple ? '' : harmStyles[companionHarm]}>/{companion}</small>}</b>
    </div>
    <div className={cellRow}><strong className={cn(doorTone, palace.shi && 'underline underline-offset-2')}>{door ?? centerLabel ?? '—'}</strong>
      <span>{earth || '—'}{!simple && (palace.gateHarm || harm) && <small className={harmStyles[palace.gateHarm ? '门迫' : harm]}> {palace.gateHarm ? '迫' : harm}</small>}</span>
    </div>
    <small className="text-muted-foreground">{PALACE_SYMBOLS[gong]}{name}{door && centerLabel && ` · ${centerLabel}`}</small>
  </>;
}

function QimenChart({ data, lifetime, personName }: { data: UnknownRecord; lifetime?: UnknownRecord; personName?: string }) {
  const [density] = useBoardDensity();
  const simple = density === 'simple';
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
  const scope = isQimenScope(data.scope) ? data.scope : 'hour';
  const xun = formatQimenXunHead(asString(ganzhi?.[scope])) ?? asString(time?.xunShou) ?? asString(data.xunShou);
  const ju = asString(time?.juMethod) ?? asString(data.juMethod);
  const panMethod = asString(data.panMethod) ?? asString(data.method);
  const centerRule = data.centerPalace === 'yang-gen8-yin-kun2' ? data.centerPalace : undefined;
  const centerLabel = panMethod === 'feipan'
    ? data.feipanMode === 'all-fly' ? '九宫全飞' : '九星飞布'
    : resolveCenterPalaceTarget(data.isYangDun === true, centerRule) === 8 ? '寄艮八' : '寄坤二';
  const allFly = panMethod === 'feipan' && data.feipanMode === 'all-fly';
  const layoutLabel = describeQimenLayout({
    isYangDun: data.isYangDun === true, method: panMethod === 'feipan' ? 'feipan' : 'zhuanpan',
    centerPalace: centerRule, feipanMode: allFly ? 'all-fly' : undefined,
  });
  const methods = new Map([['zhirun', '置闰'], ['maoshan', '茅山'], ['chaibu', '拆补']]);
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
  const dunTitle = `${data.isYangDun === true ? '阳遁' : '阴遁'}${asNumber(data.juShu) ?? ''}局 · 奇门九宫`;
  const title = lifetime && personName?.trim() ? `${personName.trim()} 的奇门终身局 · ${dunTitle}` : dunTitle;
  return <>
    <BoardHeader title={title} action={<BoardDensityToggle />}
      subtitle={[asString(time?.solarTerm), asString(time?.epoch), time?.fuTou && `符头${asString(time.fuTou)}`,
        xun && `${activeLabels[scope]}旬首${xun}`, layoutLabel, scope === 'year' || scope === 'month' ? '三元阴遁' : methods.get(ju ?? ''),
        formatGanzhi(ganzhi)].filter(Boolean).join(' · ')}
      badges={[{ text: fu ? `值符 ${fu}` : '', tone: 'accent' }, { text: shi ? `值使 ${shi}` : '', tone: 'good' },
        { text: voidBranches.length ? `空亡 ${voidBranches.join('')}` : '', tone: 'warn' }, { text: asString(horse?.name) ? `马星 ${asString(horse?.name)}` : '' }]} />
    <LuoshuGrid palaces={palaces} initial={initial} label="奇门遁甲洛书九宫格" detailLabel="奇门宫位详情"
      cell={(palace, gong) => ({ className: cn(palace.void && 'border-dashed', palace.horse && 'border-primary/50'),
        content: <QimenCell palace={palace} centerLabel={gong === 5 ? centerLabel : undefined} simple={simple} /> })}
      detail={(palace, gong) => {
        const goodDir = good.find((item) => asNumber(item.gong) === gong);
        const badDir = bad.find((item) => asNumber(item.gong) === gong);
        return <>
          <strong>{PALACE_SYMBOLS[gong]} {palace.name}（{palace.direction || '中央'} · 五行{palace.element || '土'}）</strong>
          <BoardMetaGrid items={[
            ['中五', gong === 5 ? centerLabel : undefined],
            [allFly ? '九神' : '八神', palace.god ?? '—'], ['九星', [palace.star, palace.companionStar].filter(Boolean).join('/') || '—'],
            [allFly ? '九门' : '八门', palace.door ?? '—'], ['天盘干', [palace.stem, palace.companion].filter(Boolean).join('/') || '—'],
            ['地盘干', palace.earth ?? '—'], ['暗干', palace.hidden],
            ['十干克应', relations.filter((item) => asNumber(item.gong) === gong).map((item) =>
              `${asString(item.heavenStem) ?? ''}+${asString(item.earthStem) ?? ''}：${asString(item.pattern) ?? asString(item.relation) ?? ''}`).join('；')],
            ['方位参考', goodDir ? `宜行（${asString(goodDir.use) ?? ''}：${strings(goodDir.reasons).join('、')}）`
              : badDir ? `宜避（${strings(badDir.reasons).join('、')}）` : undefined],
          ]} />
          <DetailList items={[
            ...classic.filter((item) => asArray(item.palaces).some((value) => asNumber(value) === gong)).map(patternDetail),
            ...insights.filter((item) => asNumber(item.gong) === gong && asString(item.summary)).map((item) => ({
              title: asString(item.level) ?? '关注', description: asString(item.summary),
              tone: item.level === '有利' ? 'good' as const : item.level === '风险' ? 'bad' as const : undefined,
            })),
          ]} />
        </>;
      }} />
    {!simple && <TagList className="wb-chip-wrap justify-center" tagClassName="text-xs"
      tags={[{ text: '吉门：开/休/生', className: 'text-(--success-text)' }, { text: '凶门：伤/死/惊', className: 'text-destructive' },
        ...(['击刑', '入墓', '刑墓', '门迫'] as const).map((text) => ({ text, className: harmStyles[text] }))]} />}
    <BoardMetaGrid items={[
      ...(!simple ? [
        ['应期参考', asString(timing?.summary) ?? asString(timing?.description) ?? strings(timing?.candidates).join('、')] as const,
        ['月令节气', [season?.currentJieQi, season?.seasonalElement, season?.seasonRelationDescription, season?.dayOfficer]
          .map(asString).filter(Boolean).join(' · ')] as const,
        ['起局月相', asString(season?.moonPhaseText)] as const,
      ] : []),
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
    {lifetime && <QimenLifetime data={lifetime} simple={simple} />}
  </>;
}

function patternDetail(item: UnknownRecord) {
  return { title: asString(item.name) ?? asString(item.tag) ?? '格局', description: asString(item.summary),
    tone: item.type === 'good' ? 'good' as const : item.type === 'bad' ? 'bad' as const : undefined };
}

const charts = {
  qimen: { Chart: QimenChart, label: '奇门遁甲九宫盘' },
  'qimen-lifetime': { Chart: ({ data, personName }: { data: UnknownRecord; personName?: string }) => <QimenChart data={asRecord(data.baseChart) ?? data} lifetime={data} personName={personName} />, label: '奇门终身局九宫与运限盘' },
};

export function QimenBoard({ method, data, personName }: BoardComponentProps) {
  return <TraditionalBoardShell method={method} data={data} personName={personName} charts={charts} />;
}
