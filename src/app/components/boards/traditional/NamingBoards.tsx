import { birthElementCheck, manualElementTarget } from '../../../../systems/naming/element-evidence';
import { useState } from 'react';
import type { MethodData } from '../shared/method-types';
import { BadgeList, BoardTabs, DetailList } from '../shared/BoardLayout';
import { BoardBadge as Badge, BoardHeader, BoardMetaGrid, BoardSection } from '../shared/BoardShell';
import { BoardModalTrigger } from '../shared/BoardPrimitives';
import { asArray, asNumber, asRecord, asString, joinText } from '../shared/types';

type NameResult = MethodData<'chinese-name'>;
type NamingResult = MethodData<'chinese-naming'>;
type NameAnalysisData = NameResult['analysis'];
type NameCharItem = NameAnalysisData['chars'][number];
type CharQueryResult = MethodData<'character-query'>;
type CharQueryEnvelope = CharQueryResult & { result?: unknown };
type CharacterCardDetail = Partial<NameCharItem> & {
  surnameReading?: string;
  definition?: string | null;
  kangxiText?: string | null;
  kangxiVolume?: string | null;
  kangxiSection?: string | null;
  char?: string;
};

const panel = 'grid min-w-0 content-start gap-1 rounded-lg border border-border bg-muted p-2 text-xs wrap-anywhere';
const nameGrids = [['tian', '天格'], ['ren', '人格'], ['di', '地格'], ['wai', '外格'], ['zong', '总格']] as const;
const strokeText = (value: unknown, type = '康熙') => asNumber(value) === undefined ? undefined : `${type}${asNumber(value)}画`;

function Choices({ labels, active, onSelect, label }: {
  labels: string[]; active: number; onSelect: (index: number) => void; label: string;
}) {
  return labels.length > 1 ? <BoardTabs label={label} active={active} onSelect={onSelect} options={labels.map((text, value) => ({ label: text, value }))} /> : null;
}

function CharacterCards({ entries }: { entries: { detail: CharacterCardDetail; glyph?: string; volume?: string }[] }) {
  return <DetailList items={entries.map(({ detail, glyph, volume }) => ({
    title: <><strong className="mr-2 font-serif text-xl" data-wuxing={asString(detail.wuxing)}>{glyph}</strong>{detail.surnameReading ? `姓读 ${detail.surnameReading}` : asString(detail.pinyin)}</>,
    description: joinText([detail.surnameReading && detail.pinyin !== detail.surnameReading ? asString(detail.pinyin) : undefined,
      asString(detail.simplified) !== glyph ? asString(detail.simplified) : undefined,
      asString(detail.traditional) !== glyph ? asString(detail.traditional) : undefined, detail.wuxing,
      strokeText(detail.kangxiStrokes), strokeText(detail.simplifiedStrokes, '简体'), detail.radical, detail.structure, volume]),
    quote: asString(detail.definition),
  }))} />;
}

function NameAnalysis({ analysis, data }: { analysis: NameAnalysisData; data: NameResult | NamingResult }) {
  const manual = data?.preference && manualElementTarget(data.preference);
  const model = birthElementCheck(data?.birthContext, analysis.chars?.filter(c => !c.isSurname).map(c => c.wuxing) ?? []);
  const sancai = analysis?.sancai;
  const ev = analysis?.sancaiEvidence;
  const grids = analysis?.grids;
  const derivations = Array.isArray(analysis?.gridDerivations) ? analysis.gridDerivations : [];
  const rawAnalysis = analysis as Record<string, unknown>;
  const tone = asRecord(rawAnalysis?.tonePattern);
  const preferred = Array.isArray(analysis?.preferredElements) ? analysis.preferredElements.filter((x): x is string => typeof x === 'string') : [];
  const matches = asArray(analysis?.elementMatches).flatMap((value) => {
    const item = asRecord(value);
    return asString(value) ?? asString(item?.char) ?? asString(item?.element) ?? [];
  });
  const relations = Array.isArray(ev?.relations) ? ev.relations : [];
  const successLuck = asString(relations[0]?.explanation) ?? asString(rawAnalysis?.successLuck);
  const foundationLuck = asString(relations[1]?.explanation) ?? asString(rawAnalysis?.foundationLuck);
  const items = nameGrids.flatMap(([key, label]) => {
    const item = grids?.[key];
    return item ? [{ key, label, item }] : [];
  });
  const notes = items.filter(({ item }) => asString(item.text));
  const positions = Array.isArray(ev?.positions) ? ev.positions : [];
  const derivation = [...positions, ...relations].map((item) => asString(item?.explanation)).filter(Boolean).join('；');
  return <>
    {sancai && <BoardSection title={joinText(['三才配置', sancai.combo, sancai.level])}>
      <p className="wb-note-box">{joinText([sancai.text, sancai.tian_ren && `天人${asString(sancai.tian_ren)}`, sancai.ren_di && `人地${asString(sancai.ren_di)}`])}</p>
      <BoardMetaGrid items={[
        ['成功运 / 基础运', joinText([successLuck, foundationLuck], ' ｜ ')],
        ['音律平仄', joinText([tone?.pattern, tone?.rhythm])],
        ['命局取证', model || undefined],
        [manual ? '用户指定五行' : '稳定五行方向', preferred.length ? `${preferred.join('、')}${matches.length ? `（命中${matches.join('、')}）` : ''}` : undefined],
      ]} />
    </BoardSection>}
    {!!items.length && <div className="grid grid-cols-2 gap-2 @[520px]:grid-cols-5">{items.map(({ key, label, item }) => <div className={panel} key={key}>
      <strong>{joinText([label, item.role])}</strong><b className="text-base" data-wuxing={asString(item.wuxing)}>{asNumber(item.num) ?? '—'} {asString(item.wuxing)}</b>
      <div><Badge tone={asString(item.level)?.includes('凶') ? 'warn' : 'good'}>{asString(item.level)}</Badge></div>
      <span>{asString(item.poem)}</span><small>{asString(item.keywords)}</small>
    </div>)}</div>}
    <CharacterCards entries={(Array.isArray(analysis?.chars) ? analysis.chars : []).map((detail) => ({ detail, glyph: asString(detail?.char) }))} />
    {!!(derivation || notes.length) && <BoardModalTrigger label="五格数理推演与详注" title="三才数理推演依据与 81 数理详注"
      badge={notes.length ? `${notes.length}格` : undefined} renderContent={() => <>
        <BoardMetaGrid items={[['三才数理推导', derivation], ['成功运（天→人）', successLuck], ['基础运（人→地）', foundationLuck]]} />
        <DetailList items={notes.map(({ key, label, item }) => ({
          title: joinText([label, `第${asNumber(item.num) ?? '—'}数`, item.role, item.level,
            derivations.find((entry) => entry?.key === key)?.expression]),
          description: asString(item.text),
        }))} />
      </>} />}
  </>;
}

export function ChineseNameChart({ data }: { data: NameResult }) {
  return <NameChartCore data={data} analysis={data?.analysis} />;
}

export function ChineseNamingChart({ data }: { data: NamingResult }) {
  const [selected, setSelected] = useState(0);
  const candidates = Array.isArray(data?.candidates) ? data.candidates : [];
  const active = candidates[selected] ? selected : 0;
  if (!candidates.length) return null;
  const surname = asString(data?.input?.surname) ?? '';
  const analysis = candidates[active]?.analysis;
  const warnings = data.relations?.phoneticWarnings?.[active];
  return <>
    <BoardHeader title="智能起名候选评估"
      subtitle={`${surname ? '姓氏 ' + surname + ' · ' : ''}${data.selectionScope}`}
      badges={candidates.slice(0, 3).map((item) => ({ text: asString(item?.fullName) ?? '', tone: 'accent' as const }))} />
    <Choices label="起名候选" active={active} onSelect={setSelected}
      labels={candidates.map((item, index) => asString(item?.fullName) ?? `方案${index + 1}`)} />
    {!!warnings?.length && <BoardMetaGrid items={[['音义提醒（按首读）', warnings.join('、')]]} />}
    {analysis && <NameAnalysis key={active} analysis={analysis} data={data} />}
  </>;
}

function NameChartCore({ analysis, data }: { analysis?: NameAnalysisData; data: NameResult }) {
  if (!analysis) return null;
  const name = joinText([analysis.surname, analysis.given], '') || '姓名';
  const sancai = analysis.sancai;
  const level = asString(sancai?.level);
  return <>
    <BoardHeader title={`姓名五格解析 · ${name}`}
      badges={[
        { text: asString(sancai?.combo) ? `三才 ${asString(sancai?.combo)}` : '', tone: 'accent' },
        { text: level ?? '', tone: level?.includes('吉') ? 'good' : 'warn' },
      ]} />
    <NameAnalysis analysis={analysis} data={data} />
  </>;
}

export function CharacterChart({ data }: { data: CharQueryEnvelope }) {
  const result = asRecord(data?.result) ?? (asRecord(data) ?? {});
  const rawItems = Array.isArray(result.characters) ? result.characters : Array.isArray(result.items) ? result.items : [];
  const entries = rawItems.flatMap((item) => {
    const rec = asRecord(item);
    if (!rec) return [];
    const detail = (asRecord(rec.detail) ?? (rec.detail === null ? { definition: '字典暂未收录这个字。' } : rec)) as CharacterCardDetail;
    const glyph = asString(rec.char) ?? asString(detail.char);
    const volume = joinText([detail.kangxiVolume, detail.kangxiSection], ' ');
    return [{ detail, glyph, volume }];
  });
  if (!entries.length) return Array.isArray(result.items) ? <BoardHeader title="汉字查询" subtitle="当前页无匹配汉字" /> : null;
  const sources = entries.filter(({ detail }) => asString(detail.kangxiText));
  const total = asNumber(result.totalKangxiStrokes);
  const name = asString(result.text);
  return <>
    <BoardHeader title={name ? `汉字解析 · ${name}` : '汉字解析'} subtitle={Array.isArray(result.items)
      ? `共 ${asNumber(result.total) ?? entries.length} 字 · 当前页 ${entries.length} 字`
      : `共 ${entries.length} 字${result.totalKangxiStrokes === null ? ' · 缺字不合计笔画' : ''}`}
      badges={[{ text: total === undefined ? '' : `康熙总笔画 ${total}`, tone: 'accent' }]} />
    <CharacterCards entries={entries} />
    {!!sources.length && <BoardModalTrigger label="康熙字典原文" title={`康熙字典原典释义（${sources.map(({ glyph }) => glyph).join('')}）`}
      badge={`${sources.length}字`} renderContent={() => <DetailList items={sources.map(({ detail, glyph, volume }) =>
        ({ title: joinText([`「${glyph ?? ''}」`, volume]), description: asString(detail.kangxiText) }))} />} />}
  </>;
}
