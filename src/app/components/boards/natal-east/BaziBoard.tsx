import '../shared/boards-common.css';
import './natal-east.css';
import { useMemo, useState } from 'react';
import { SolarDay } from 'tyme4ts';
import { getBranchIndex, ZODIACS } from '../../../../systems/ganzhi-foundation';
import { BoardTabs } from '../shared/BoardLayout';
import { BoardDensityToggle, useBoardDensity } from '../shared/board-density';
import { BoardHeader, BoardShell } from '../shared/BoardShell';
import { asRecord, candidateWindows, formatCandidateClock, formatPersonalBoardTitle, type BoardComponentProps } from '../shared/types';
import {
  extractBaziPayload, extractBaziUnknownBundle, formatApproxAgeText, segmentToChartPayload,
  type BaziChartPayload, type BaziShellOptions, type BaziUnknownBundle,
} from './bazi-data';
import { BaziDetailModals, formatBaziTimeStandard } from './BaziDetailModals';
import { BaziFortuneFlow, useBaziFortune } from './BaziFortuneFlow';
import { BaziNatalDetails } from './BaziNatalDetails';
import { BaziPillarsTable } from './BaziPillarsTable';
import { BaziRelationsDiagram } from './BaziRelationsDiagram';

function getLunarMeta(clock?: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]|$)/.exec(clock ?? '');
  if (!match) return [];
  const [year, month, day] = match.slice(1).map(Number);
  try {
    // 钟表日期仅作历表对照。年支和节令由引擎按所选年界及交节方式给出。
    const solar = SolarDay.fromYmd(year, month, day);
    return [`历表 · ${solar.getLunarDay()}`, `${solar.getConstellation().getName()}座`];
  } catch {
    return [];
  }
}

function BaziChart({ payload, options, personLabel, method, showClassics, showDensityToggle = true }: {
  payload: BaziChartPayload; options?: BaziShellOptions; personLabel?: string; method: string; showClassics: boolean; showDensityToggle?: boolean;
}) {
  const [density] = useBoardDensity();
  const simple = density === 'simple';
  const flow = useBaziFortune(payload);
  const { chart, fortune } = payload;
  const approximate = options?.approximateFortune;
  const hideHour = options?.hideHourColumn === true;
  const clock = chart.basis?.localDateTime;
  const subtitle = options?.subtitleOverride ?? clock?.replace('T', ' ');
  const title = formatPersonalBoardTitle(hideHour ? '八字三柱盘' : '八字四柱盘', personLabel, hideHour ? '八字（三柱）' : '八字');
  const gender = payload.input?.gender ?? chart.input?.gender;
  const lunarMeta = useMemo(() => getLunarMeta(clock), [clock]);
  const zodiac = ZODIACS[getBranchIndex(chart.pillars.year.zhi)];
  const term = chart.climate?.currentJieqi;
  const commander = chart.strength?.month?.commanderStem;
  const startAge = approximate
    ? `参考起运 ${formatApproxAgeText(approximate.minStartAge)}～${formatApproxAgeText(approximate.maxStartAge)}（估算）`
    : fortune?.startAge && `${formatApproxAgeText(fortune.startAge)}起运`;
  const firstCycle = approximate ? undefined : fortune?.cycles?.[0]?.startTimestamp;
  const cycleDate = firstCycle === undefined ? undefined : formatCandidateClock(firstCycle, 8, undefined, true).split(' ')[0];

  return <BoardShell className="bazi-board-shell" ariaLabel={hideHour ? '八字三柱命盘（未知时辰）' : '八字四柱命盘'}>
    <BoardHeader title={title} subtitle={subtitle} action={showDensityToggle ? <BoardDensityToggle /> : undefined} badges={[
      ...(options?.degradedChips ?? []).map((text) => ({ text, tone: 'accent' as const })),
      { text: formatBaziTimeStandard(chart.basis?.timeStandard) ?? '' },
      { text: fortune?.direction ? fortune.direction === 'forward' ? '顺排大运' : '逆排大运' : '' },
      { text: startAge ?? '', tone: 'accent' }, { text: cycleDate ? `交运 ${cycleDate}` : '' },
    ]} />
    <BaziPillarsTable flow={flow} hideHour={hideHour} simple={simple} tags={[
      gender === 'male' ? '乾造 · 男命' : gender === 'female' ? '坤造 · 女命' : '', ...lunarMeta,
      zodiac && `年支生肖 · ${zodiac}`,
      term && `排盘节令 · ${term}`,
      commander && `人元司令 · ${commander}`,
    ].filter((text): text is string => Boolean(text))} />
    <BaziFortuneFlow flow={flow} approximate={approximate} simple={simple} />
    <BaziRelationsDiagram flow={flow} hideHour={hideHour} simple={simple} />
    <BaziNatalDetails chart={chart} hideHour={hideHour} simple={simple} />
    {!hideHour && <BaziDetailModals payload={payload} method={method} showClassics={showClassics} />}
  </BoardShell>;
}

function BaziCandidates({ bundle, personLabel, method, showClassics, showDensityToggle = true, aligned }: {
  bundle: BaziUnknownBundle; personLabel?: string; method: string; showClassics: boolean; showDensityToggle?: boolean; aligned?: { index: number; span: string };
}) {
  const { unknown, input } = bundle;
  const { segments } = unknown;
  const isUnknownDay = !unknown.source?.shichen && !input?.birthRange && segments.length > 1;
  const [selection, setSelection] = useState(isUnknownDay ? -1 : 0);
  const index = aligned && segments[aligned.index] ? aligned.index : (segments[selection] ? selection : isUnknownDay ? -1 : 0);
  const threePillars = index < 0;
  const segment = segments[threePillars ? 0 : index];
  const windows = useMemo(() => candidateWindows(segments), [segments]);
  const selectedWindow = windows[threePillars ? 0 : index];
  const payload = useMemo(() => segmentToChartPayload(segment, bundle, threePillars), [segment, bundle, threePillars]);
  const qualifier = unknown.source?.shichen ? '时辰跨界候选' : '出生范围候选';
  const degraded = aligned ? `八字候选 ${index} · 以交集时段为准` : threePillars ? '未知时辰 · 三柱排盘' : unknown.source?.shichen || input?.birthRange
    ? segments.length === 1 ? unknown.source?.shichen ? '指定时辰降级盘' : '出生范围降级盘' : `${qualifier} ${index + 1}/${segments.length}`
    : `候选时辰 ${selectedWindow.label} ${segment.pillars.hour.ganZhi}时`;
  const boundaryLabels = { year: '年柱跨交界', month: '月柱跨节气', day: '日柱跨换日' };
  const boundaries = Object.entries(boundaryLabels).flatMap(([key, label]) => {
    const values = unknown.possible?.[key] ?? [];
    return values.length > 1 ? [`${label}（${values.join('/')}）`] : [];
  });
  const entries = [
    ...(isUnknownDay ? [{ index: -1, label: '三柱（未知时辰）' }] : []),
    ...segments.map((item, i) => ({
      index: i, label: `${windows[i].label} ${item.pillars.hour.ganZhi}时`,
    })),
  ];
  const chart = <BaziChart key={index} method={method} payload={payload} personLabel={personLabel} showClassics={showClassics}
    showDensityToggle={showDensityToggle}
    options={{
      hideHourColumn: threePillars,
      degradedChips: [degraded, ...(threePillars && boundaries.length ? [`${boundaries.join('、')}（仅示首段）`] : [])],
      approximateFortune: unknown.approximateFortune,
      subtitleOverride: threePillars ? `${unknown.source?.solarDate ?? ''}（时辰未知，切换候选查看旺衰、喜忌与神煞）` : aligned?.span ?? selectedWindow.span,
    }} />;

  if (aligned || entries.length === 1) return chart;
  return <div className="bazi-unknown-board-wrap grid min-w-0 gap-3">
    <BoardTabs tabList className="bazi-candidate-tabs max-w-full" label="八字候选时段切换" active={index} onSelect={setSelection}
      options={entries.map(({ index: value, label }) => ({ value, label }))} />
    {chart}
  </div>;
}

export function BaziNatalBoard({ method, data, result, personLabel, showClassics = true, showDensityToggle = true, aligned }: BoardComponentProps & {
  personLabel?: string; showClassics?: boolean; showDensityToggle?: boolean; aligned?: { index: number; span: string };
}) {
  const payload = useMemo(() => extractBaziPayload(data) ?? extractBaziPayload(result), [data, result]);
  const candidates = useMemo(() => {
    if (payload) return undefined;
    const bundle = extractBaziUnknownBundle(data) ?? extractBaziUnknownBundle(result);
    const clock = asRecord(result)?.currentTime;
    return bundle && typeof clock === 'string' ? { ...bundle, sampleTime: clock } : bundle;
  }, [data, result, payload]);
  if (payload) {
    const identity = [payload.chart.basis?.utcTimestamp, payload.chart.basis?.localDateTime,
      ...Object.values(payload.chart.pillars).map((pillar) => pillar.ganZhi), payload.located?.timestamp].join('/');
    return <BaziChart key={identity} method={method} payload={payload} personLabel={personLabel}
      showClassics={showClassics} showDensityToggle={showDensityToggle} />;
  }
  return candidates ? <BaziCandidates aligned={aligned} bundle={candidates} personLabel={personLabel} method={method}
    showClassics={showClassics} showDensityToggle={showDensityToggle} /> : null;
}

export function BaziBoard({ method, data, result, personName, showDensityToggle = true }: BoardComponentProps & { showDensityToggle?: boolean }) {
  return <BaziNatalBoard method={method} data={data} result={result} personLabel={personName} showDensityToggle={showDensityToggle} />;
}
