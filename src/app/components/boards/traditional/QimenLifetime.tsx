import { DetailList, DetailSections } from '../shared/BoardLayout';
import { BoardMetaGrid, BoardMiniCardGrid, BoardSection } from '../shared/BoardShell';
import { BoardModalTrigger } from '../shared/BoardPrimitives';
import { lifetimeScanBoundary } from '../../../../systems/qimen/scope';
import { readFields, recordLabels, formatAge, joinText, asArray, asNumber, asRecord, asString, records, strings, type UnknownRecord } from '../shared/types';

const lifetimeLayers = new Map([['tianPan', '天盘干'], ['diPan', '地盘干'], ['renPan', '人盘门'], ['baseGong', '本命落宫'], ['anGan', '暗干'], ['zhiFu', '值符'], ['zhiShi', '值使']]);
const lifetimeTopics = new Map([['career', '事业官禄'], ['wealth', '资产财帛'], ['marriage', '婚恋配偶'], ['health', '身体疾厄'],
  ['academic', '学业进修'], ['relocation', '居所差旅'], ['family', '原生家庭'], ['children', '晚辈后嗣'], ['partnership', '合伙合作']]);
const lifetimeStageModels = new Map([['pillarFourLimits', '四柱分限'], ['palaceWalk', '九宫巡行'], ['fushiAlternating', '符使交替'], ['decadalGanzhi', '十年干支大运']]);
const lifetimeAnchorLabels = new Map([['birthInstant', '出生时刻起限'], ['solarTermBoundary', '节气交节分限'], ['lunarNewYear', '正月初一起限']]);
const lifetimeAgeLabels = new Map([['fullYears', '周岁实龄'], ['nominalAge', '传统虚岁']]);

function stageSpan(record: UnknownRecord) {
  const start = asString(record.startDateTime), end = asString(record.endDateTimeExclusive);
  return start && end ? `[${start.replace('T', ' ')}, ${end.replace('T', ' ')})` : '';
}

function dynamicItem(fact: UnknownRecord, full: boolean) {
  const interval = asRecord(fact.interval);
  const dates = records(fact.dates);
  const indices = (record: UnknownRecord) => asArray(record.stageIndices).join('、') || '无';
  const hits = (full ? dates : dates.slice(0, 4)).map(d =>
    `${asString(d.date) ?? ''}(${asString(d.ganzhi) ?? ''}${full ? `·阶段${indices(d)}` : ''})`).join('、');
  return {
    title: joinText([fact.label, fact.flowYear && `${fact.flowYear}年`, fact.palace !== undefined && `${fact.palace}宫`], ' · '),
    description: [interval ? stageSpan(interval) : asString(fact.dateTime), `阶段 ${indices(fact)}`,
      ...strings(fact.details), ...strings(fact.supports), ...strings(fact.constraints),
      hits ? `命中${dates.length}日：${hits}${!full && dates.length > 4 ? '…' : ''}` : ''].filter(Boolean).join('；'),
  };
}

export function QimenLifetime({ data, simple = false }: { data: UnknownRecord; simple?: boolean }) {
  const basis = asRecord(data.basis);
  const luck = asRecord(basis?.decadalLuck);
  const stagePolicy = asRecord(basis?.stagePolicy);
  const birthRange = asRecord(data.birthRange);
  const age = asRecord(luck?.startAge);
  const [markers, topics, stages, dynamicFacts] = readFields(data, records, 'personalMarkers', 'topicCandidates', 'stages', 'dynamicFacts');
  const scanBoundary = lifetimeScanBoundary(asNumber(asRecord(dynamicFacts[0]?.interval)?.startTimestamp), asNumber(basis?.birthTimestamp));
  const start = asString(luck?.startDateTime);
  const rule = [asString(luck?.rule), asString(luck?.mapping)].filter(Boolean).join(' · ');
  const direction = asString(luck?.direction);
  const policyText = stagePolicy ? [
    lifetimeStageModels.get(asString(stagePolicy.model) ?? '') ?? asString(stagePolicy.model),
    stagePolicy.model === 'decadalGanzhi' ? '交节起运' : lifetimeAnchorLabels.get(asString(stagePolicy.anchorRule) ?? 'birthInstant'),
    lifetimeAgeLabels.get(asString(stagePolicy.ageSystem) ?? 'fullYears'),
    asNumber(stagePolicy.yearsPerStage) ? `每阶${asNumber(stagePolicy.yearsPerStage)}年` : undefined,
  ].filter(Boolean).join(' · ') : undefined;
  const formatPalaceNumbers = (nums: unknown) =>
    asArray(nums).filter((n): n is number => typeof n === 'number').map((n) => `${n}宫`).join('·');
  return <>
    {!simple && <BoardMetaGrid items={[
      ['分运口径', policyText],
      ['终身大限顺逆', direction === 'forward' ? '顺行大运' : direction === 'backward' ? '逆行大运' : direction],
      ['起运岁数 / 时间', [age && formatAge({
        years: asNumber(age.years), months: asNumber(age.months), days: asNumber(age.days),
      }),
        start?.replace('T', ' ')].filter(Boolean).join(' · ')],
      ...(birthRange ? [[
        '出生区间候选',
        `第 ${(asNumber(birthRange.index) ?? 0) + 1} / ${asNumber(birthRange.totalSamples) ?? '?'} 秒`,
      ] as [string, string]] : []),
    ]} />}
    <BoardMiniCardGrid title={`终身局大限阶段（共 ${stages.length} 阶）`} items={stages} describe={(stage) => {
      const ageStart = asNumber(stage.ageStart);
      const ageEnd = asNumber(stage.ageEnd);
      const gz = asString(stage.ganzhi);
      const dateSpan = stageSpan(stage);
      const associated = strings(stage.associatedMarkers);
      const supports = strings(stage.supportFacts);
      const constraints = strings(stage.constraintFacts);
      const extraBits = [
        dateSpan,
        associated.length ? `引动：${associated.slice(0, 2).join('、')}` : '',
        supports.length ? `助缘：${supports[0]}` : '',
        constraints.length ? `限制：${constraints[0]}` : '',
      ].filter(Boolean).join(' · ');
      return {
        title: (asString(stage.title) ?? `第${(asNumber(stage.stageIndex) ?? 0) + 1}阶`) +
          (gz ? `（${gz}）` : '') +
          (ageStart !== undefined && ageEnd !== undefined ? `（${ageStart}–${ageEnd}岁）` : ''),
        badge: <small>{recordLabels(stage.dominantPalaces, 'name').join('·')}</small>,
        range: asString(stage.stageTheme),
        note: extraBits || undefined,
      };
    }} />
    {!!dynamicFacts.length && <BoardSection title={`动态周期感应（共 ${dynamicFacts.length} 条）`}>
      {scanBoundary && <p className="wb-note-box">{scanBoundary}</p>}
      <DetailList items={dynamicFacts.slice(0, simple ? 6 : 16).map(fact => dynamicItem(fact, false))} />
      <BoardModalTrigger label="查看全部动态事实与逐日命中" title="动态时间事实（区间含起点、不含终点）"
        renderContent={() => <DetailList items={dynamicFacts.map(fact => dynamicItem(fact, true))} />} />
    </BoardSection>}
    {!!(rule || markers.length || topics.length) && <BoardModalTrigger label="个人标记、阶段依据与用神落宫" title="终身局个人标记、用神落宫与行限口径"
      renderContent={() => <>
        {rule && <p className="wb-note-box">行限口径：{rule}</p>}
        <DetailSections groups={[
          ['终身局个人标记', markers.map((item) => ({
            title: joinText([item.value, item.palaceName, lifetimeLayers.get(asString(item.layer) ?? '') ?? item.layer]),
            description: asString(item.traditionalSignificance),
          }))],
          ['事项用神落宫', topics.map((item) => {
            const primary = formatPalaceNumbers(item.primaryPalaces);
            const secondary = formatPalaceNumbers(item.secondaryPalaces);
            const alts = records(item.alternatives).map((alt) =>
              `${alt.rule === 'male' ? '男命' : alt.rule === 'female' ? '女命' : asString(alt.rule) ?? ''}：主[${formatPalaceNumbers(alt.primaryPalaces) || '无'}]`
            ).join('；');
            const palacesDesc = [
              primary && `主宫 ${primary}`,
              secondary && `副宫 ${secondary}`,
              alts && `备选(${alts})`,
              asString(item.basis),
              ...strings(item.patternSummary),
            ].filter(Boolean).join(' · ');
            return {
              title: asString(item.topicName) ?? asString(item.label) ?? lifetimeTopics.get(asString(item.topic) ?? '') ?? asString(item.topic),
              description: palacesDesc,
            };
          })],
          ['阶段详注（支撑 / 限制）', stages.map((stage) => ({
            title: `阶段 ${asNumber(stage.stageIndex)} · ${asString(stage.title)}`,
            description: [
              stageSpan(stage),
              strings(stage.associatedMarkers).length ? `标记：${strings(stage.associatedMarkers).join('、')}` : '',
              strings(stage.supportFacts).length ? `助：${strings(stage.supportFacts).join('；')}` : '',
              strings(stage.constraintFacts).length ? `限：${strings(stage.constraintFacts).join('；')}` : '',
            ].filter(Boolean).join(' ｜ ') || '无额外引动说明',
          }))],
        ]} />
      </>} />}
  </>;
}

