import '../shared/boards-common.css';
import { instantSkyRules } from '../../../../systems/shared/instant-sky-rules';
import './natal-east.css';
import { shortPillarLabels } from '../../../../systems/bazi/pillar-labels';
import { useState } from 'react';
import { formatBaziZiweiCandidateWindow } from '../../../../systems/bazi-ziwei-window';
import { BoardTabs, DetailSection } from '../shared/BoardLayout';
import { BoardDensityToggle } from '../shared/board-density';
import { BoardHeader, BoardMetaGrid, BoardShell } from '../shared/BoardShell';
import { candidateWindows, asArray, asRecord as rec, asString, formatPersonalBoardTitle, records, strings, type BoardComponentProps, type UnknownRecord } from '../shared/types';
import { readTypedBoardData } from '../shared/method-types';
import { BaziNatalBoard } from './BaziBoard';
import { EasternSynastry } from './EasternSynastry';
import { ZiweiNatalBoard } from './ZiweiBoard';
import { ChartPreview } from '../astro/AstrolabeSynastryBoard';
import { STACK, cardSection, details, str } from './SynastryLayout';

const PILLARS: Partial<Record<string, string>> = shortPillarLabels;
const ALL = ['year', 'month', 'day', 'hour'], CORE = ['month', 'day', 'hour'];
const THEMES = [
  ['命局总纲', ALL, ['命宫', '福德', '迁移']], ['性情与能力', CORE, ['命宫', '福德']],
  ['事业与发展', CORE, ['官禄', '命宫', '迁移', '财帛']], ['财帛与资源', CORE, ['财帛', '田宅', '官禄']],
  ['感情与关系', ['day', 'hour'], ['夫妻', '福德', '命宫']], ['家庭与六亲', ALL, ['父母', '兄弟', '子女', '田宅']],
  ['身心与健康', CORE, ['疾厄', '福德', '命宫']], ['迁移与环境', ['year', 'month', 'day'], ['迁移', '田宅', '官禄']],
  ['内在状态', CORE, ['福德', '命宫']], ['大运与流年', ALL, ['命宫', '官禄', '财帛']],
] as const;

export function BaziZiweiBoard({ method, data, result, personName }: BoardComponentProps) {
  const raw = readTypedBoardData<'bazi-ziwei'>({ data, result });
  const [preview, setPreview] = useState<{ data: typeof raw; index: number }>();
  if (!raw) return null;
  const charts = raw.charts;
  const aligned = raw.alignment?.kind === 'candidates' ? raw.alignment.candidates : [];
  const chosen = raw.input?.prompt?.candidateIndex;
  const index = preview?.data === raw ? preview.index : chosen ?? 0;
  const active = aligned[index];
  const span = active ? formatBaziZiweiCandidateWindow(active) : '';
  const windows = candidateWindows(aligned);
  const corroboration = !active || chosen === index ? raw.corroboration : undefined;
  const balance = corroboration?.crossSystemBalance;
  const sha = corroboration?.shaYao;
  const gui = corroboration?.guiRen;
  const judgments = [asString(sha?.judgment), asString(gui?.judgment)];
  const points = strings(corroboration?.corroborationPoints).filter((item) => !judgments.includes(item));
  const rawRecord = raw as unknown as UnknownRecord;
  const themes = records(rawRecord.themes);
  const comparisons: Array<{ label: string; pillars: readonly string[]; palaces: readonly string[] }> = themes.length
    ? themes.map((item) => ({ label: str(item.label, '主题'), pillars: strings(item.pillars), palaces: strings(item.palaces) }))
    : THEMES.map(([label, pillars, palaces]) => ({ label, pillars, palaces }));
  const signals = (['resonances', 'tensions'] as const).flatMap((key) => records(balance?.[key]).map((item) => ({
    tone: key === 'resonances' ? 'good' as const : 'bad' as const,
    title: `${key === 'resonances' ? '同向' : '张力'} · ${str(item.topic)}`,
    description: `八字：${str(item.baziSignal, '—')} ｜ 紫微：${str(item.ziweiSignal, '—')}`, quote: asString(item.condition),
  })));
  const hasTopSummary = Boolean(corroboration || themes.length > 0);
  return <div className={STACK}>
    {active && <div className="grid min-w-0 gap-2">
      {aligned.length > 1 && <BoardTabs tabList label="合参交集时段切换" className="bazi-candidate-tabs max-w-full"
        options={windows.map((item, value) => ({ value, label: `${value} · ${item.label}` }))}
        active={index} onSelect={next => setPreview({ data: raw, index: next })} />}
      <p className="text-xs leading-relaxed text-content-secondary">
        合参候选 {index} · {span} · 八字候选 {active.baziIndex}、紫微候选 {active.ziweiIndex}。
        {chosen === undefined ? '提示词比较全部时段，这里仅预览一组。'
          : chosen === index ? '当前提示词采用此交集，具体出生时刻未定。' : `仅切换预览，原盘提示词仍采用合参候选 ${chosen}。`}
      </p>
    </div>}
    {hasTopSummary && <BoardShell ariaLabel="八字与紫微斗数合参互证摘要">
      <BoardHeader title={formatPersonalBoardTitle('八字 · 紫微斗数双盘合参互证', personName, '八字紫微合参')} subtitle={asString(corroboration?.summary)}
        action={<BoardDensityToggle />} badges={[
        { text: '星平合参', tone: 'accent' },
        { text: sha ? sha.isHarmonized ? '煞刃相济' : '刚柔观察' : '', tone: sha?.isHarmonized ? 'good' : 'neutral' },
        { text: gui ? gui.isDoubleBlessed ? '贵星并见' : '贵人观察' : '', tone: gui?.isDoubleBlessed ? 'good' : 'neutral' },
      ]} />
      <BoardMetaGrid items={[['煞曜与羊刃互证', judgments[0]], ['贵人与吉辅互证', judgments[1]]]} />
      {details('十维主题对照与互证要点', '八字紫微十维生命主题与互证要点', `${comparisons.length}维`, <>
        {!!points.length && <p className="wb-note-box">跨体系互证要点：{points.join('；')}</p>}
        <DetailSection title={`同向共振与制衡张力（${signals.length} 项）`} items={signals} />
        {cardSection(`十维生命主题对照（${comparisons.length} 维）`, comparisons, (t) => ({
          title: t.label, compact: true,
          range: `八字：${t.pillars.map((key) => PILLARS[key] ?? key).join('/') || '全盘'} ｜ 紫微：${t.palaces.join('·') || '—'}`,
        }))}
      </>)}
    </BoardShell>}
    <BaziNatalBoard aligned={active && { index: active.baziIndex, span }} method={method} data={charts?.bazi ?? raw} result={result} personLabel={personName} showDensityToggle={!hasTopSummary} />
    <ZiweiNatalBoard aligned={active && { index: active.ziweiIndex, span }} method="ziwei" data={charts?.ziwei ?? raw} result={result} personLabel={personName} showClassics={false} showDensityToggle={false} />
  </div>;
}

export function BaziSynastryBoard(props: BoardComponentProps) {
  return <EasternSynastry {...props} natalBoard={BaziNatalBoard} />;
}

export function InstantBoard({ data, result }: BoardComponentProps) {
  const raw = readTypedBoardData<'instant'>({ data, result });
  if (!raw) return null;
  const { bazi, ziwei, astrolabe, qizheng } = raw;
  const basis = rec(raw.basis);
  const chart = rec(bazi);
  if (!bazi && !ziwei && !astrolabe && !qizheng) return null;
  const payload = chart && basis ? { ...chart, input: { rules: raw.input?.baziRules }, basis: {
    ...basis, precision: 'instant', utcTimestamp: Date.parse(str(basis.utcDateTime)),
    calculationClock: chart.calculationClock, trueSolar: chart.trueSolar, timeStandard: raw.input?.timeStandard,
  } } : bazi;
  return <div className={STACK}>
    {!!bazi && <BaziNatalBoard method="bazi" data={payload} result={undefined} showClassics={false} showDensityToggle />}
    {!!ziwei && <ZiweiNatalBoard method="ziwei" data={ziwei} result={undefined} showClassics={false} showDensityToggle={!bazi} />}
    {(astrolabe || qizheng) && <p className="text-xs leading-relaxed text-content-secondary">{instantSkyRules(raw)}</p>}
    {!!astrolabe && <ChartPreview method="astrolabe" data={astrolabe} showDensityToggle={!bazi && !ziwei} />}
    {!!qizheng && <ChartPreview method="qizheng" data={qizheng} showDensityToggle={!bazi && !ziwei && !astrolabe} />}
  </div>;
}
