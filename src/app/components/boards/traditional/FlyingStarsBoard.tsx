import { useState } from 'react';
import { castleGateStatus } from '../../../../systems/xuankong/castle-gate-status';
import { flyingStarCandidates } from './flying-star-candidates';
import { formatGenderLabel } from '../../../../systems/shared/declarative';
import { HOURLY_STAR_SCOPE, LUOSHU_DIR_BY_EARTH, LUOSHU_GRID_ORDER, starTimeliness } from '../../../../systems/xuankong/rules';
import { BoardTabs, DetailList, DetailSections } from '../shared/BoardLayout';
import { BoardHeader, BoardMetaGrid } from '../shared/BoardShell';
import { BoardModalTrigger } from '../shared/BoardPrimitives';
import { joinText, asNumber, asRecord, asString, records, strings, type BoardComponentProps, type UnknownRecord } from '../shared/types';
import { TraditionalBoardShell } from './TraditionalBoardShell';
import { LuoshuGrid, indexed, PALACE_SYMBOLS, cellRow } from './LuoshuGrid';

const flowFields = [['yearStar', '年'], ['monthStar', '月'], ['dayStar', '日'], ['hourStar', '时']] as const;
const flowStars = (palace?: UnknownRecord) => flowFields.flatMap(([key, label]) =>
  asNumber(palace?.[key]) === undefined ? [] : [`${label}${asNumber(palace?.[key])}`]).join(' · ');

function FlyingStarsChart({ data, residential = false }: { data: UnknownRecord; residential?: boolean }) {
  const xuankong = residential ? asRecord(data.xuankong) : data;
  const [selected, setSelected] = useState(0);
  const choices = flyingStarCandidates(data, residential);
  const active = choices[selected] ? selected : 0;
  const { chart, person, house, comparison, mingPalace, housePalace } = choices[active] ?? {};
  const agreements = records(data.agreements);
  const advice = strings(data.advice);
  const byEarth = indexed(records(chart?.palaces), (item) => asNumber(item.earth));
  const byDirection = indexed(records(comparison?.directions), (item) => asString(item.direction));
  const byStar = indexed(records(mingPalace?.starPalaces ?? housePalace?.starPalaces), (item) => asString(item.direction));
  if (!byEarth.size && !byStar.size && !(residential && (comparison || person || house))) return null;
  const palaces = new Map(LUOSHU_GRID_ORDER.flatMap((earth) => {
    const dir = LUOSHU_DIR_BY_EARTH[earth];
    const xp = byEarth.get(earth);
    const bz = byDirection.get(dir);
    const star = byStar.get(dir);
    return xp || bz || star || (residential && earth === 5) ? [[earth, { xp, bz, star }] as const] : [];
  }));
  const period = asRecord(chart?.period);
  const yun = asNumber(period?.yun);
  const evalYun = asNumber(chart?.evaluationYun) ?? yun;
  const starTag = (star?: number) => (star && evalYun ? starTimeliness(star, evalYun) : '');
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
        asString(xuankong?.periodBoundary), residential && asNumber(person?.year) && `命卦年 ${asNumber(person?.year)}年${formatGenderLabel(asString(person?.gender))}`]
        .filter(Boolean).join(' · ')}
      badges={[{ text: formation ?? '', tone: 'accent' }, { text: mode ?? '' },
        { text: chart?.replacementApplied === true ? '已用替卦' : '', tone: 'warn' },
        { text: ming ? `命卦 ${ming}·${asString(comparison?.mingGroup) ?? asString(person?.group) ?? ''}` : '', tone: 'accent' },
        { text: home ? `宅卦 ${home}·${asString(comparison?.houseGroup) ?? ''}` : '' }, { text: match ?? '', tone: match === '同组' ? 'good' : 'warn' }]} />
    {choices.length > 1 && <BoardTabs label={residential ? '住宅合参候选' : '玄空飞星候选'} active={active} onSelect={setSelected}
      options={choices.map(({ label }, value) => ({ label: `候选${value + 1} · ${label}`, value }))} />}
    {!!asRecord(xuankong?.flow)?.hour && <p className="wb-note-box">{HOURLY_STAR_SCOPE}</p>}
    {residential && !!(advice.length || agreements.length) && <p className="wb-note-box">{advice.length ? advice.join(' ')
      : agreements.map((item) => [asString(item.title), asString(item.detail)].filter(Boolean).join('：')).join(' ')}</p>}
    <LuoshuGrid palaces={palaces} initial={palaces.has(5) ? 5 : palaces.keys().next().value ?? 5} label={label}
      detailLabel={residential ? '宫位八宅玄空合参详情' : '玄空宫位详情'}
      cell={({ xp, bz, star }, earth) => {
        const combo = relevant(xp)[0];
        return { className: bz?.mingLuck === '吉' ? 'border-green-600/40' : bz?.mingLuck === '凶' ? 'border-destructive/40' : undefined,
          content: <>
            <strong>{PALACE_SYMBOLS[earth]} {LUOSHU_DIR_BY_EARTH[earth]}·{asString(bz?.gua) ?? asString(xp?.name) ?? ''}{earth}</strong>
            {xp && <><span className={cellRow}>{(['mountain', 'water'] as const).map((field, index) => {
              const value = asNumber(xp[field]);
              return <b key={field} className={index ? 'text-primary-strong' : 'text-(--success-text)'}>
                {index ? '向' : '山'}{value ?? '—'}<sup>{starTag(value)}</sup></b>;
            })}</span><span>运{asNumber(xp.period) ?? earth}{flowStars(xp) && <> <small>{flowStars(xp)}</small></>}</span></>}
            {earth === 5 && residential && <strong>命{ming ?? '—'} · 宅{home ?? '—'}</strong>}
            {bz && <small>命{asString(bz.ming)}{asString(bz.mingLuck)} · 宅{asString(bz.house)}{asString(bz.houseLuck)}</small>}
            {!bz && star && <small>{mingPalace ? '命' : '宅'}{asString(star.label)}</small>}
            {(star || combo) && <small className="text-muted-foreground">{asString(star?.relation) ?? asString(combo?.name)}</small>}
          </> };
      }}
      detail={({ xp, bz, star }, earth) => <>
        <strong>{PALACE_SYMBOLS[earth]} {LUOSHU_DIR_BY_EARTH[earth]} · 地盘{earth}</strong>
        <BoardMetaGrid items={[
          ['宅命合参', earth === 5 && residential ? [ming && `命卦${ming}`, home && `宅卦${home}`, match].filter(Boolean).join(' · ') : undefined],
          ['八宅命卦游年', bz && `${asString(bz.ming) ?? '—'}（${asString(bz.mingLuck) ?? '—'}）`],
          ['八宅宅卦游年', bz && `${asString(bz.house) ?? '—'}（${asString(bz.houseLuck) ?? '—'}）`],
          [mingPalace ? '命卦游年' : '宅卦游年', !bz ? asString(star?.label) : undefined],
          ['星宫生克', [asString(star?.star), asString(star?.relation)].filter(Boolean).join(' · ')],
          ['山星（丁星）', xp && `${asNumber(xp.mountain) ?? '—'} ${starTag(asNumber(xp.mountain))}`],
          ['向星（财星）', xp && `${asNumber(xp.water) ?? '—'} ${starTag(asNumber(xp.water))}`],
          ['运星', xp && String(asNumber(xp.period) ?? earth)], ['流转飞星', flowStars(xp)],
        ]} />
        <DetailList items={comboItems(relevant(xp))} />
      </>} />
    {!!(candidates.length || combinations.length || agreements.length) && <BoardModalTrigger label={modalLabel}
      badge={`${candidates.length + combinations.length + agreements.length}项`}
      renderContent={() => <DetailSections groups={[
        ['八宅玄空同参要点', agreements.map((item) => ({
          title: asString(item.title) ?? asString(item.direction),
          description: asString(item.detail) ?? asString(item.summary),
        }))],
        ['城门诀推演', candidates.map((item) => ({
          title: joinText([item.role, item.mountain, item.gongName]),
          description: joinText([`运星${asNumber(item.yunStar) ?? ''}${asString(item.flyDirection) ?? ''} → 到星${asNumber(item.arrivalStar) ?? ''} · 原局${asString(item.status) ?? ''}`,
            yun && evalYun && castleGateStatus(asString(item.classification) ?? '', asNumber(asRecord(item.evidence)?.waterStar), yun, evalYun).label]),
        }))],
        ['全盘挨星格局', comboItems(combinations)],
      ]} />} />}
  </>;
}

const charts = {
  xuankong: { Chart: FlyingStarsChart, label: '玄空飞星盘' },
  residential: { Chart: ({ data }: { data: UnknownRecord }) => <FlyingStarsChart data={data} residential />, label: '阳宅风水八宅玄空合参九宫盘' },
};

export function FlyingStarsBoard({ method, data }: BoardComponentProps) {
  return <TraditionalBoardShell method={method} data={data} charts={charts} />;
}
