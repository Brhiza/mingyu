import { useState } from 'react';
import { cn } from '../../../../lib/utils';
import { BadgeList, BoardTabs, DetailList, TagList } from '../shared/BoardLayout';
import { BoardBadge as Badge, BoardHeader, BoardMetaGrid, BoardMiniCardGrid, BoardSection } from '../shared/BoardShell';
import { BoardModalTrigger, TermChipsBar, TermTrigger } from '../shared/BoardPrimitives';
import { readFields, recordLabels, formatGanzhi, joinText, asArray, asNumber, asRecord, asString, strings, records, type BoardComponentProps, type UnknownRecord } from '../shared/types';
import { TRIGRAM_SYMBOLS } from './HexagramSvg';
import { TraditionalBoardShell } from './TraditionalBoardShell';

const panel = 'grid min-w-0 content-start gap-1 rounded-lg border border-border bg-muted p-2 text-xs wrap-anywhere';
const bazhaiDirections = ['东南', '南', '西南', '东', '中', '西', '东北', '北', '西北'];

function Choices({ labels, active, onSelect, label }: {
  labels: string[]; active: number; onSelect: (index: number) => void; label: string;
}) {
  return labels.length > 1 ? <BoardTabs label={label} active={active} onSelect={onSelect} options={labels.map((text, value) => ({ label: text, value }))} /> : null;
}

function mountains(house?: UnknownRecord) {
  return house ? `坐${asString(house.sitMountain) ?? ''}向${asString(house.facingMountain) ?? ''}` : undefined;
}

function BazhaiChart({ data }: { data: UnknownRecord }) {
  const [selected, setSelected] = useState(0);
  const comparisons = records(data.comparisons);
  const houses = records(data.houses);
  const person = records(data.persons)[0];
  const active = comparisons[selected] ? selected : 0;
  const comparison = comparisons[active];
  const house = houses[active] ?? houses[0];
  if (!comparison && !person && !house) return null;
  const ming = asString(comparison?.mingGua) ?? asString(person?.gua) ?? '';
  const group = asString(comparison?.mingGroup) ?? asString(person?.group);
  const home = asString(comparison?.houseGua) ?? asString(house?.houseGua) ?? '';
  const homeGroup = asString(comparison?.houseGroup);
  const match = asString(comparison?.match);
  const year = asNumber(person?.year);
  const directions = records(comparison?.directions);
  const stars = records(records(data.mingPalaces)[0]?.starPalaces);
  const measurement = asRecord(data.measurement);
  const degree = asNumber(measurement?.correctedDegree);
  const warnings = strings(measurement?.warnings);
  return <>
    <BoardHeader title="八宅命卦与八方吉凶盘"
      subtitle={joinText([year === undefined ? undefined : `${year}年`, person?.gender === 'female' ? '女命' : person?.gender === 'male' ? '男命' : undefined, mountains(house)])}
      badges={[{ text: ming ? `命卦 ${ming}${group ? `（${group}）` : ''}` : '', tone: 'accent' },
        { text: home ? `宅卦 ${home}${homeGroup ? `（${homeGroup}）` : ''}` : '' }, { text: match ?? '', tone: match === '同组' ? 'good' : 'warn' }]} />
    <Choices label="八宅坐向候选" active={active} onSelect={setSelected} labels={comparisons.map((item, index) =>
      houses[index] ? `${mountains(houses[index])}（${asString(item.houseGua) ?? ''}宅）` : `候选 ${index + 1}`)} />
    {!!directions.length && <div className="bz-eight-grid grid grid-cols-3 gap-1.5">{bazhaiDirections.map((direction) => {
      if (direction === '中') return <div key={direction} className={cn(panel, 'place-content-center bg-ring-soft text-center')}>
        <strong>命 {TRIGRAM_SYMBOLS.get(ming)}{ming || '—'}</strong>
        <span>宅 {TRIGRAM_SYMBOLS.get(home)}{home || '—'}</span>{match && <Badge tone={match === '同组' ? 'good' : 'warn'}>{match}</Badge>}
      </div>;
      const slot = directions.find((item) => item.direction === direction);
      const star = stars.find((item) => item.direction === direction);
      const gua = asString(slot?.gua) ?? '';
      const name = asString(star?.star);
      return <div key={direction} className={cn(panel, slot?.mingLuck === '吉' && 'border-green-600/40', slot?.mingLuck === '凶' && 'border-destructive/40')}>
        <strong>{direction} · {TRIGRAM_SYMBOLS.get(gua)}{gua}</strong>
        {name && <TermTrigger label={name} query={name} fallback={{ category: '风水' }} />}
        {([['命', 'ming', 'mingLuck'], ['宅', 'house', 'houseLuck']] as const).map(([label, key, luck]) =>
          asString(slot?.[key]) && <div key={key}><Badge tone={slot?.[luck] === '吉' ? 'good' : 'warn'}>{label} {asString(slot?.[key])}·{asString(slot?.[luck])}</Badge></div>)}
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

function AlmanacDay({ day }: { day: UnknownRecord }) {
  const gz = asRecord(day.ganzhi);
  const trad = asRecord(day.traditionalFacts);
  const pengzu = asRecord(trad?.pengzu);
  const directions = asRecord(trad?.dailyDirections);
  const kong = strings(trad?.kongWang).join('');
  const recommends = strings(day.recommends);
  const avoids = strings(day.avoids);
  const hours = records(day.hours);
  const taboo = joinText([pengzu?.stem, pengzu?.branch], '；');
  return <div className="al-day-host grid gap-3">
    <BoardMetaGrid items={[
      ['公历 / 农历', joinText([day.date, day.weekday, day.lunarDate])],
      ['干支 / 纳音', joinText([gz?.year, gz?.month, gz?.day, trad?.nayin, kong && `空${kong}`])],
      ['建除 / 黄黑道', joinText([day.dayOfficer, day.twelveStar])], ['星宿 / 九星', joinText([day.twentyEightStar, day.nineStar])],
      ['冲煞 / 胎神', joinText([trad?.zodiac, day.clash, trad?.fetusGod])], ['择日筛查', asString(asRecord(day.screening)?.status)],
    ]} />
    <BadgeList tags={
      ([['喜神方', 'joy'], ['财神方', 'wealth'], ['福神方', 'mascot'], ['阳贵方', 'yangGui'], ['阴贵方', 'yinGui']] as const)
        .flatMap(([label, key]) => asString(directions?.[key]) ? [{ text: `${label} ${asString(directions?.[key])}` }] : [])} />
    <div className="grid gap-2 md:grid-cols-2">
      <Activities title={`宜（${recommends.length}）`} items={recommends.slice(0, 12)} tone="good" />
      <Activities title={`忌（${avoids.length}）`} items={avoids.slice(0, 12)} tone="warn" />
    </div>
    <BoardMiniCardGrid title={`十三时段吉凶（${hours.length}）`} items={hours} describe={(hour) => ({
      title: asString(hour.name) ?? '时辰', tone: /忌|冲|限/u.test(asString(asRecord(hour.screening)?.status) ?? '') ? 'warn' : undefined,
      badge: <span className="al-hour-gz">{asString(hour.ganzhi)}</span>, range: joinText([hour.range, hour.twelveStar]),
      note: strings(hour.recommends).length ? `宜：${strings(hour.recommends).slice(0, 3).join('、')}` : undefined,
    })} />
    {(taboo || recommends.length > 12 || avoids.length > 12) && <BoardModalTrigger label="彭祖百忌与完整宜忌"
      title={`${asString(day.date) ?? '当日'} 彭祖百忌与完整宜忌明细`} badge={`${recommends.length + avoids.length}项`} renderContent={() => <>
        {taboo && <p className="wb-note-box">彭祖百忌：{taboo}</p>}
        <Activities title={`当日全部宜事（${recommends.length}）`} items={recommends} tone="good" />
        <Activities title={`当日全部忌事（${avoids.length}）`} items={avoids} tone="warn" />
      </>} />}
  </div>;
}

function AlmanacChart({ data }: { data: UnknownRecord }) {
  const [selected, setSelected] = useState(0);
  const days = records(data.days);
  if (!days.length) return null;
  const input = asRecord(data.input);
  const recommendations = asRecord(data.recommendations);
  const preferred = records(recommendations?.preferredDays).length;
  const ranked = records(recommendations?.ranked);
  const active = days[selected] ? selected : 0;
  return <>
    <BoardHeader title="黄历择日看板" subtitle={joinText([input?.startDate, input?.endDate], ' ~ ')} badges={[
      { text: asString(data.topicLabel) ?? '', tone: 'accent' }, { text: preferred ? `优选 ${preferred} 日` : '', tone: 'good' }, { text: `共 ${days.length} 日` },
    ]} />
    {ranked.length > 1 && <BoardSection title="择日优选总览排行">
      <BoardMiniCardGrid items={ranked.slice(0, 6)} describe={(day) => {
        const tier = asString(day.tier);
        const tone = tier === '优选' ? 'good' : tier === '慎用' ? 'warn' : undefined;
        const times = recordLabels(day.bestHours, 'name').slice(0, 3).join('、');
        return { title: joinText([day.date, day.weekday], ' '), tone, badge: <Badge tone={tone}>{tier} {asNumber(day.rankScore)}分</Badge>,
          range: joinText([day.lunarDate, day.dayOfficer, day.huangdao && '黄道']), note: times ? `吉时：${times}` : undefined };
      }} />
    </BoardSection>}
    <Choices label="黄历日期" active={active} onSelect={setSelected} labels={days.map((day, index) =>
      joinText([asString(day.date) ?? `第${index + 1}日`, asRecord(day.ganzhi)?.day], ' '))} />
    <AlmanacDay key={active} day={days[active]} />
  </>;
}

const palm = [
  ['留连', '食指尖', '玄武/螣蛇', '土', '西南'], ['速喜', '中指尖', '朱雀', '火', '正南'], ['赤口', '无名指尖', '白虎', '金', '正西'],
  ['大安', '食指根', '青龙', '木', '正东'], ['空亡', '中指根', '勾陈', '土', '中央'], ['小吉', '无名指根', '六合', '水', '正北'],
] as const;
const stages = [['month', '月'], ['day', '日'], ['hour', '时']] as const;
const favorable = (name: string) => ['大安', '速喜', '小吉'].includes(name);
function XiaoliurenChart({ data }: { data: UnknownRecord }) {
  const primary = asRecord(data.primary);
  const sequence = asRecord(data.sequence);
  if (!primary && !sequence) return null;
  const name = asString(primary?.name) ?? '';
  const verse = asString(primary?.verse);
  const evidence = asRecord(data.evidenceAnalysis);
  const details = asRecord(evidence?.palaceDetails);
  const analysis = asRecord(evidence?.sanGongAnalysis) ?? asRecord(data.sanGongAnalysis);
  const calc = asRecord(data.calculation);
  const gz = asRecord(data.ganzhi);
  const month = asNumber(data.lunarMonth);
  const day = asNumber(data.lunarDay);
  const history = stages.map(([key, label]) => ({ key, label, name: asString(asRecord(sequence?.[key])?.name), detail: asRecord(details?.[key]) }));
  const steps = history.every((item) => item.name) ? history.map((item) =>
    `${item.label}落「${item.name}」(${asNumber(calc?.[`${item.key}Count`]) ?? '—'}步)`).join(' → ') : undefined;
  const rule = joinText([calc?.dayBoundary, calc?.leapMonthRule]);
  const palaceOrder = records(data.palaceOrder);
  const detailByName = new Map(history.map(({ detail }) => [asString(detail?.name), detail]));
  const hour = history[2].detail;
  return <>
    <BoardHeader title="小六壬掌诀六宫盘" subtitle={joinText([month !== undefined && day !== undefined && `农历${data.isLeapMonth ? '闰' : ''}${month}月${day}日`,
      data.hourLabel, formatGanzhi(gz)])} badges={[
      { text: name ? `占得：${name}` : '', tone: favorable(name) ? 'good' : 'warn' },
      { text: asString(data.ruleLabel) ?? '通行掌诀', tone: 'accent' }, { text: asString(data.methodLabel) ?? '时间起课' },
    ]} />
    <BoardMetaGrid items={[
      ['主宫神兽与方位', joinText([name, palm.find(([key]) => key === name)?.[1], hour?.deity, hour?.element, hour?.direction,
        hour && asArray(hour.numbers).length && `数${asArray(hour.numbers).join('/')}`])],
      ['三宫递推生克', joinText([analysis?.monthToDay, analysis?.dayToHour, analysis?.tiYongRelation], '；') || asString(analysis?.combinationSummary)],
    ]} />
    {verse && <p className="wb-note-box"><strong>【{name}宫诗诀】</strong>{verse}</p>}
    <BoardSection title="左手三指六宫掌诀定位（顺时针起大安）"><div className="xlr-palm-grid grid grid-cols-3 gap-1.5">
      {palm.map(([key, finger, deity, element, dir]) => {
        const detail = detailByName.get(key);
        const step = history.filter((item) => item.name === key || (item.key === 'hour' && key === name))
          .map(({ label }) => label === '时' ? '时·主' : label).join(' / ');
        const good = favorable(key);
        return <div key={key} className={cn(panel, key === name && (good ? 'border-green-600/50 bg-ring-soft' : 'border-destructive/50 bg-ring-soft'))}>
          <div className="flex flex-wrap items-center gap-1"><TermTrigger label={key} query={key} fallback={{ category: '通论' }} /><small>{finger}</small></div>
          <div><Badge tone={step && key !== name ? 'accent' : good ? 'good' : 'warn'}>{step || (good ? '吉宫' : '凶宫')}</Badge></div>
          <small>{detail ? joinText([detail.deity, joinText([detail.element, detail.yinYang], ''), detail.direction,
            asArray(detail.numbers).length && `数${asArray(detail.numbers).join('/')}`]) : joinText([deity, element, dir])}</small>
          <small>{asString(palaceOrder.find((item) => item.name === key)?.verse) ?? (key === name ? verse : undefined)}</small>
        </div>;
      })}
    </div></BoardSection>
    {(steps || rule) && <BoardModalTrigger label="起课步数与历法口径" title="小六壬起课步数推导与换日闰月口径"
      facts={[[ '三传起课步数', steps ], [ '换日与闰月口径', rule ]]} />}
  </>;
}

function WuyunChart({ data }: { data: UnknownRecord }) {
  const chart = asRecord(data.chart) ?? data;
  const [annual, sky, earth] = readFields(chart, asRecord, 'annualMovement', 'sitian', 'zaiquan');
  if (!annual && !sky && !earth) return null;
  const input = asRecord(chart.input) ?? asRecord(data.input);
  const year = asNumber(input?.year);
  const [relation, classification, conformities] = readFields(chart, asRecord, 'annualRelation', 'annualClassification', 'annualConformities');
  const names = strings(conformities?.names);
  const facts = records(conformities?.facts).filter((item) => item.matched === true);
  const path = asRecord(chart.pathomechanism);
  const source = asString(asRecord(path?.classicalReference)?.source);
  return <>
    <BoardHeader title="五运六气岁运与主客步数盘" subtitle={joinText([year === undefined ? undefined : `${year}年`, input?.yearGanZhi])}
      badges={[{ text: annual ? `岁运：${joinText([annual.name, annual.strength], '')}（${asString(annual.toneName) ?? ''}）` : '', tone: 'accent' },
        { text: sky ? `司天：${asString(sky.name) ?? ''}` : '', tone: 'good' }, { text: earth ? `在泉：${asString(earth.name) ?? ''}` : '' },
        ...names.map((text) => ({ text, tone: 'warn' as const }))]} />
    <BoardMetaGrid items={[
      ['岁运（大运）', joinText([annual?.name, annual?.strength, annual?.toneName, annual?.basis])],
      ['司天 / 在泉', `${asString(sky?.name) ?? '—'}司天 · ${asString(earth?.name) ?? '—'}在泉`],
      ['气运相临关系', joinText([relation?.kind, relation?.basis])],
      ['正对化与南北政', joinText([classification?.sitianTransformation, classification?.governance])],
      ['运气同化格局', names.join('、') || '普通岁纪（无同化格）'],
    ]} />
    <TermChipsBar items={['五运六气司天在泉', '五行生克', '旺相休囚死']} category="通论" />
    {([['movementSteps', '五运五步主客运', 'Movement', '运'], ['qiSteps', '六气六步主客气', 'Qi', '气']] as const).map(([key, label, field, unit]) => {
      const steps = records(chart[key]);
      return steps.length ? <BoardSection key={key} title={`${label}（共 ${steps.length} 步）`}>
        <BoardMiniCardGrid items={steps} describe={(step) => {
          const host = asRecord(step[`host${field}`]);
          const guest = asRecord(step[`guest${field}`]);
          const kind = asString(asRecord(step.hostGuestRelation)?.kind);
          const role = asString(step.guestRole);
          const dates = step.gregorianStart && step.gregorianEnd ? joinText([step.gregorianStart, step.gregorianEnd], ' ~ ') : asString(step.periodRule);
          const name = (item?: UnknownRecord) => field === 'Qi' ? asString(item?.name) : joinText([item?.toneName, item?.element], '');
          return { title: `${asString(step.label) ?? `${unit}步`}${role ? `（${role}）` : ''}`, tone: role ? 'good' : undefined,
            badge: kind && <Badge tone={kind.includes('克') ? 'warn' : 'good'}>{kind}</Badge>,
            range: `主${unit}：${name(host) || '—'} ｜ 客${unit}：${name(guest) || '—'}`, note: joinText([strings(step.solarTerms).join(' · '), dates]) };
        }} />
      </BoardSection> : null;
    })}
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

const nameGrids = [['tian', '天格'], ['ren', '人格'], ['di', '地格'], ['wai', '外格'], ['zong', '总格']] as const;
const strokeText = (value: unknown, type = '康熙') => asNumber(value) === undefined ? undefined : `${type}${asNumber(value)}画`;
function CharacterCards({ entries }: { entries: { detail: UnknownRecord; glyph?: string; volume?: string }[] }) {
  return <DetailList items={entries.map(({ detail, glyph, volume }) => ({
    title: <><strong className="mr-2 font-serif text-xl" data-wuxing={asString(detail.wuxing)}>{glyph}</strong>{asString(detail.pinyin)}</>,
    description: joinText([asString(detail.traditional) !== glyph ? asString(detail.traditional) : undefined, detail.wuxing,
      strokeText(detail.kangxiStrokes), strokeText(detail.simplifiedStrokes, '简体'), detail.radical, detail.structure, volume]),
    quote: asString(detail.definition),
  }))} />;
}

function NameAnalysis({ analysis }: { analysis: UnknownRecord }) {
  const [sancai, ev, grids] = readFields(analysis, asRecord, 'sancai', 'sancaiEvidence', 'grids');
  const derivations = records(analysis.gridDerivations);
  const tone = asRecord(analysis.tonePattern);
  const preferred = strings(analysis.preferredElements);
  const matches = records(analysis.elementMatches).map((item) => asString(item.char) ?? asString(item.element)).filter(Boolean);
  const items = nameGrids.flatMap(([key, label]) => {
    const item = asRecord(grids?.[key]);
    return item ? [{ key, label, item }] : [];
  });
  const notes = items.filter(({ item }) => asString(item.text));
  const derivation = [...records(ev?.positions), ...records(ev?.relations)].map((item) => asString(item.explanation)).filter(Boolean).join('；');
  return <>
    {sancai && <BoardSection title={joinText(['三才配置', sancai.combo, sancai.level])}>
      <p className="wb-note-box">{joinText([sancai.text, sancai.tian_ren && `天人${asString(sancai.tian_ren)}`, sancai.ren_di && `人地${asString(sancai.ren_di)}`])}</p>
      <BoardMetaGrid items={[
        ['成功运 / 基础运', joinText([analysis.successLuck, analysis.foundationLuck], ' ｜ ')],
        ['音律平仄', joinText([tone?.pattern, tone?.rhythm])],
        ['喜用五行补益', preferred.length ? `喜${preferred.join('、')}${matches.length ? `（命中${matches.join('、')}）` : ''}` : undefined],
      ]} />
    </BoardSection>}
    {!!items.length && <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">{items.map(({ key, label, item }) => <div className={panel} key={key}>
      <strong>{joinText([label, item.role])}</strong><b className="text-base" data-wuxing={asString(item.wuxing)}>{asNumber(item.num) ?? '—'} {asString(item.wuxing)}</b>
      <div><Badge tone={asString(item.level)?.includes('凶') ? 'warn' : 'good'}>{asString(item.level)}</Badge></div>
      <span>{asString(item.poem)}</span><small>{asString(item.keywords)}</small>
    </div>)}</div>}
    <CharacterCards entries={records(analysis.chars).map((detail) => ({ detail, glyph: asString(detail.char) }))} />
    {!!(derivation || notes.length) && <BoardModalTrigger label="五格数理推演与详注" title="三才数理推演依据与 81 数理详注"
      badge={notes.length ? `${notes.length}格` : undefined} renderContent={() => <>
        <BoardMetaGrid items={[[ '三才数理推导', derivation ], ['成功运（天→人）', asString(analysis.successLuck)], ['基础运（人→地）', asString(analysis.foundationLuck)]]} />
        <DetailList items={notes.map(({ key, label, item }) => ({ title: joinText([label, `第${asNumber(item.num) ?? '—'}数`, item.role, item.level,
          derivations.find((entry) => entry.key === key)?.expression]), description: asString(item.text) }))} />
      </>} />}
  </>;
}

function NameChart({ data, naming = false }: { data: UnknownRecord; naming?: boolean }) {
  const [selected, setSelected] = useState(0);
  const candidates = records(data.candidates);
  const active = candidates[selected] ? selected : 0;
  const analysis = asRecord(naming ? candidates[active]?.analysis : data.analysis);
  if (naming ? !candidates.length : !analysis) return null;
  const input = asRecord(data.input);
  const name = joinText([analysis?.surname, analysis?.given], '') || '姓名';
  const sancai = asRecord(analysis?.sancai);
  const level = asString(sancai?.level);
  return <>
    <BoardHeader title={naming ? '智能起名候选评估' : `姓名五格解析 · ${name}`}
      subtitle={naming && input ? `姓氏 ${asString(input.surname) ?? ''} · 共 ${candidates.length} 组方案` : undefined}
      badges={naming ? candidates.slice(0, 3).map((item) => ({ text: asString(item.fullName) ?? '', tone: 'accent' })) : [
        { text: asString(sancai?.combo) ? `三才 ${asString(sancai?.combo)}` : '', tone: 'accent' }, { text: level ?? '', tone: level?.includes('吉') ? 'good' : 'warn' },
      ]} />
    {naming && <Choices label="起名候选" active={active} onSelect={setSelected}
      labels={candidates.map((item, index) => asString(item.fullName) ?? `方案${index + 1}`)} />}
    {analysis && <NameAnalysis key={active} analysis={analysis} />}
  </>;
}

function CharacterChart({ data }: { data: UnknownRecord }) {
  const result = asRecord(data.result) ?? data;
  const entries = records(result.characters).map((item) => {
    const detail = asRecord(item.detail) ?? item;
    return { detail, glyph: asString(detail.char) ?? asString(item.char), volume: joinText([detail.kangxiVolume, detail.kangxiSection], ' ') };
  });
  if (!entries.length) return null;
  const sources = entries.filter(({ detail }) => asString(detail.kangxiText));
  const total = asNumber(result.totalKangxiStrokes);
  const name = asString(result.text);
  return <><BoardHeader title={name ? `汉字解析 · ${name}` : '汉字解析'} subtitle={`共 ${entries.length} 字`}
    badges={[{ text: total === undefined ? '' : `康熙总笔画 ${total}`, tone: 'accent' }]} />
    <CharacterCards entries={entries} />
    {!!sources.length && <BoardModalTrigger label="康熙字典原文" title={`康熙字典原典释义（${sources.map(({ glyph }) => glyph).join('')}）`}
      badge={`${sources.length}字`} renderContent={() => <DetailList items={sources.map(({ detail, glyph, volume }) =>
        ({ title: joinText([`「${glyph ?? ''}」`, volume]), description: asString(detail.kangxiText) }))} />} />}</>;
}

const purposes = new Map([['phone', '手机号码'], ['plate', '车牌号码'], ['general', '数字字母编号']]);
const energyTone = (nature: unknown) => nature === '助益' ? 'good' : nature === '考验' ? 'warn' : undefined;
function NumberEnergyChart({ data }: { data: UnknownRecord }) {
  const normalized = asString(data.normalized) ?? '';
  const primary = asRecord(data.primaryNumerology);
  const sum = asRecord(data.sumNumerology);
  if (!normalized && !primary) return null;
  const primaryIndex = asNumber(data.primaryIndex);
  const sumIndex = asNumber(data.sumIndex);
  const dominant = strings(data.dominantFields).join('、');
  const stats = asRecord(data.magneticSummary);
  const [distribution, pairs, segments, modifiers] = readFields(data, records, 'magneticDistribution', 'energyPairs', 'magneticSegments', 'modifiers');
  const level = asString(primary?.level);
  const odd = asNumber(data.oddCount);
  const even = asNumber(data.evenCount);
  const repeats = records(data.repeatedGroups).map((item) => asString(item.digits) ?? asString(item.value)).filter(Boolean).join('、');
  const numerology = (item: UnknownRecord | undefined, index?: number) => item && joinText([`第 ${index ?? '—'} 数`, item.poem, item.level, item.keywords]);
  const primaryText = asString(primary?.text);
  const sumText = sumIndex !== primaryIndex ? asString(sum?.text) : undefined;
  return <>
    <BoardHeader title={`数字能量八星磁场盘 · ${normalized}`} subtitle={asString(data.energySequence)} badges={[
      { text: purposes.get(asString(asRecord(data.input)?.purpose) ?? 'general') ?? '数字能量' },
      { text: primary && primaryIndex !== undefined ? `主数 ${primaryIndex}（${level ?? ''}）` : '', tone: level?.includes('吉') ? 'good' : 'warn' },
      { text: dominant ? `主导磁场：${dominant}` : '', tone: 'accent' }, { text: odd !== undefined && even !== undefined ? `奇${odd} 偶${even}` : '' },
    ]} />
    <BoardMetaGrid items={[
      ['归一号码', normalized], ['展开数字序列', asString(data.energySequence)],
      ['数位统计', joinText([asNumber(data.digitSum) === undefined ? undefined : `数字和 ${asNumber(data.digitSum)}`,
        odd !== undefined && even !== undefined && `阳奇${odd} · 阴偶${even}`, repeats && `伏位重号：${repeats}`])],
      ['81数理（主数）', numerology(primary, primaryIndex)], ['81数理（总和数）', numerology(sum, sumIndex)],
      ['主导八星磁场', dominant || '各星分布均衡'],
      ['八星性质分布', stats && `共 ${asNumber(stats.pairCount) ?? 0} 组（助益 ${asNumber(stats.supportiveCount) ?? 0} · 守成 ${asNumber(stats.steadyCount) ?? 0} · 考验 ${asNumber(stats.challengingCount) ?? 0}）`],
    ]} />
    <BadgeList tags={distribution.map((item) => ({ text: `${asString(item.name) ?? ''} ×${asNumber(item.count) ?? 0}（${asString(item.nature) ?? ''}）`,
      className: `wb-badge-${energyTone(item.nature) ?? 'neutral'}` }))} />
    {!!(pairs.length || segments.length) && <BoardSection title={pairs.length ? `逐段八星磁场解析（共 ${pairs.length} 组）` : `磁场分段（共 ${segments.length} 段）`}>
      <BoardMiniCardGrid items={pairs.length ? pairs : segments} describe={(item) => ({
        title: joinText([item.span ?? item.pair, item.name, !pairs.length && item.nature]), tone: energyTone(item.nature),
        badge: <Badge tone={energyTone(item.nature)}>{asString(item.nature) ?? '磁场'}</Badge>, compact: !pairs.length,
        range: asString(asRecord(item.trigramEvidence)?.explanation), note: asString(item.meaning),
      })} />
    </BoardSection>}
    {!!(primaryText || sumText || modifiers.length) && <BoardModalTrigger label="数理详注与调节依据" title="81数理详注与 0/5 夹杂显隐调节依据"
      badge={modifiers.length ? `${modifiers.length}处` : undefined} renderContent={() => <>
        <BoardMetaGrid items={[[`主数${primaryIndex ?? ''}详注`, primaryText], [`总和数${sumIndex ?? ''}详注`, sumText]]} />
        <DetailList items={modifiers.map((item) => ({
          title: joinText([`数字 ${asNumber(item.digit) ?? ''}`, `第${asNumber(item.position) ?? ''}位`, item.placement, item.effect]), description: asString(item.meaning),
        }))} />
      </>} />}
  </>;
}

const label = '传统术数可视化盘面';
const charts = {
  bazhai: { Chart: BazhaiChart, label }, almanac: { Chart: AlmanacChart, label },
  'chinese-name': { Chart: NameChart, label }, 'character-query': { Chart: CharacterChart, label },
  xiaoliuren: { Chart: XiaoliurenChart, label }, 'wuyun-liuqi': { Chart: WuyunChart, label }, 'number-energy': { Chart: NumberEnergyChart, label },
  'chinese-naming': { Chart: ({ data }: { data: UnknownRecord }) => <NameChart data={data} naming />, label },
};
export function TraditionBoard({ method, data }: BoardComponentProps) {
  return <TraditionalBoardShell method={method} data={data} charts={charts} />;
}
