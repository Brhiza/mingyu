import { currentSignStory } from '../../../../systems/ssgw-story';
import type { ReactNode } from 'react';
import { BoardHeader, BoardMetaGrid, BoardShell } from '../shared/BoardShell';
import type { MethodData } from '../shared/method-types';
import { asArray, asNumber, asRecord, asString, formatGanzhi, joinText, strings } from '../shared/types';
import { DeckArtwork } from './card-art';
import { CardMetaDetails, formatCardDrawMethodLabel } from './card-spread';

type SsgwData = MethodData<'ssgw'>;
type ZhugeData = MethodData<'zhuge'>;
type ShengbeiData = MethodData<'sanshan-shengbei'>;

function SlipPaper({ brand, title, subtitle, seal, muted, children, footer }: {
  brand: string; title: string; subtitle?: string; seal?: string; muted?: boolean; children: ReactNode; footer?: string;
}) {
  return <article className="ssgw-slip-paper @container grid gap-3 rounded-xl border-4 border-double border-border-contrast bg-linear-to-br from-ring-soft to-muted p-3 font-serif @[480px]:p-5">
    <header className="flex items-start justify-between gap-2">
      <BoardHeader title={brand} subtitle={subtitle} />
      {seal && <strong className={`shrink-0 rotate-[-5deg] rounded border-4 border-double p-1 text-sm ${muted ? 'text-muted-foreground' : 'text-primary-strong'}`}>{seal}</strong>}
    </header>
    <h4 className="text-center text-lg font-bold text-primary-strong">{title}</h4>
    {children}{footer && <footer className="border-t border-border pt-2 text-center text-xs text-muted-foreground">{footer}</footer>}
  </article>;
}

function Poem({ text, vertical }: { text?: string; vertical?: boolean }) {
  const clauses = text?.split(/[\n，。！？；]+/u).map((line) => line.trim()).filter(Boolean) ?? [];
  const columns = vertical && clauses.length === 4;
  const lines = columns ? clauses : text?.split('\n').map((line) => line.trim()).filter(Boolean);
  if (!lines?.length) return null;
  return <div className={`cb-sign-poem flex justify-center gap-3 text-center font-serif text-lg/relaxed ${columns ? 'flex-row-reverse' : 'flex-col'}`}
    aria-label="签诗">{lines.map((line, index) => <p key={index} className={columns ? '[writing-mode:vertical-rl] tracking-widest' : undefined}>{line}</p>)}</div>;
}

function colophon(data: { ganzhi?: { year?: unknown; month?: unknown; day?: unknown; hour?: unknown } | null }, ...parts: Array<string | undefined>) {
  return joinText([formatGanzhi(data.ganzhi ?? undefined, ' · '), ...parts]);
}

function SsgwBoard({ data }: { data: SsgwData }) {
  const title = asString(data?.title);
  const poem = asString(data?.poem);
  const story = asString(data?.story);
  if (!title && !poem) return null;
  const details = asRecord(data.details) ?? {};
  const text = (key: string) => asString(details[key]);
  const num = asNumber(data.number);
  const match = title?.match(/^(第[^·\s]+签)\s*·\s*(.+?)(?:[（(]([^）)]+)[）)])?$/u);
  const lot = match?.[1] ?? (num === undefined ? '灵签' : `第${num}签`);
  const poeticTitle = (match?.[2] ?? title ?? '').replace(/[，,]/gu, ' · ');
  const luck = text('吉凶') ?? match?.[3];
  const draw = formatCardDrawMethodLabel(asString(data.draw?.method), 'ssgw');
  const core = text('此签核心') ?? text('核心寓意');
  const [overview, ...verses] = (text('解签总论') ?? text('解曰') ?? '').split(/\s+-\s+/u);
  return <BoardShell ariaLabel="牌阵与灵签卡片" className="wb-align-triggers">
    <SlipPaper brand="三山国王灵签" title={[lot, poeticTitle].filter(Boolean).join(' · ')} seal={luck} muted={/下签|凶/u.test(luck ?? '')}
      footer={colophon(data, draw)}>
      <Poem text={poem} vertical />
    </SlipPaper>
    {core && <p className="wb-note-box"><strong>签眼：</strong>{core}</p>}
    <BoardMetaGrid items={[
      ['事业', text('事业')], ['财运', text('财运') ?? text('求财')],
      ['感情', [...new Set([text('感情'), text('婚姻')])].filter(Boolean).join(' ')],
      ['学业', text('学业')], ['健康', text('健康')], ['宜', text('行动建议')], ['忌', text('风险提醒')],
    ]} />
    <CardMetaDetails label="签谱解说与典故" title={`${lot} · ${poeticTitle}`} items={[
      ['解签总论', overview], ['逐句释义', verses.join('\n')], ['圣意诗诀', text('诗意') ?? text('圣意')],
      ['仙机指迷', text('仙机')], ['签语提醒', text('提醒')], ['典故参考', story && num !== undefined ? currentSignStory(story, num) : text('故事')],
    ]} />
  </BoardShell>;
}

function ZhugeBoard({ data }: { data: ZhugeData }) {
  const raw = asRecord(data) ?? {};
  const draws = 'draws' in data && Array.isArray(data.draws) ? data.draws : [];
  const symbol = 'symbol' in data ? asString(data.symbol) : undefined;
  const coins = Boolean(draws.length || symbol);
  const sign = 'sign' in data ? data.sign : undefined;
  const interpretation = data?.interpretation;
  const name = 'name' in data ? asString(data.name) : undefined;
  const poem = asString(coins && 'poem' in data ? data.poem : sign?.poem);
  if (coins ? !name && !poem : !sign) return null;
  const chars = 'chars' in data ? asArray(data.chars).map(asString) : [];
  const strokes = 'strokes' in data ? asArray(data.strokes).map(asNumber) : [];
  const digits = 'digits' in data ? asArray(data.digits).map(asNumber) : [];
  const numbers = 'numbers' in data ? asArray(data.numbers).map(asNumber).filter((number) => number !== undefined) : [];
  const inputs = chars.length ? chars.flatMap((char, index) =>
    char ? [{ glyph: char, detail: `${strokes[index] ?? '?'}画 → ${digits[index] ?? '?'}` }] : [])
    : numbers.length === 3 ? numbers.map((number, index) => ({ glyph: number, detail: `个位 → ${digits[index] ?? number % 10}` })) : [];
  const text = 'text' in data ? asString(data.text) : undefined;
  const sum = asNumber(raw.rawNumber);
  const quote = asString(interpretation?.quote);
  const core = coins ? quote : asString(sign?.summary);
  const sourceSummary = 'sourceSummary' in data ? asString(data.sourceSummary) : undefined;
  const grade = 'grade' in data ? asString(data.grade) : undefined;
  return <BoardShell ariaLabel="牌阵与灵签卡片" className="wb-align-triggers">
    <SlipPaper brand="诸葛神数" title={`第${asNumber(data.number) ?? ''}${coins ? '卦' : '签'}${coins && name ? ` · ${name}` : ''}`}
      seal={coins ? grade ?? '三十二课' : '神数灵签'}
      subtitle={coins ? symbol : [text ? `测字「${text}」` : numbers.length === 3 ? `报数「${numbers.join(' · ')}」` : '',
        sum !== undefined && `合数 ${String(sum).padStart(3, '0')}`, sourceSummary].filter(Boolean).join(' · ')}>
      {coins ? <div className="flex flex-wrap justify-center gap-2">
        {draws.map((draw, index) => {
          const mark = asString(draw?.symbol);
          const yang = draw?.polarity === '阳' || mark === '●';
          const label = yang ? '阳（正面）' : '阴（反面）';
          return <DeckArtwork key={index} localSrc={`/divination-assets/ritual/coin-${yang ? 'heads' : 'tails'}.webp`}
            className="size-10 object-contain" alt={label} fallback={<span role="img" aria-label={label}>{mark ?? (yang ? '●' : '○')}</span>} />;
        })}
      </div> : !!inputs.length && <div className="mx-auto flex flex-wrap justify-center gap-2">{inputs.map(({ glyph, detail }, index) =>
        <div key={index} className="grid rounded-md border border-border bg-popover p-2 text-center"><strong>{glyph}</strong><small>{detail}</small></div>)}</div>}
      <Poem text={poem} />
    </SlipPaper>
    {core && <p className="wb-note-box"><strong>{coins ? '卦辞' : '签意'}：</strong>{core}</p>}
    <CardMetaDetails label="象意详析与应验条件" title="诸葛神数象意详析与应验条件" items={[
      ['典籍点睛', coins ? undefined : quote], ['象意取喻', asString(interpretation?.imageMeaning)],
      [coins ? '象意解读' : '解曰', asString(interpretation?.interpretation)], ['应验条件', asString(interpretation?.condition)],
    ]} />
  </BoardShell>;
}

const cupFaces = { sacred: ['yang', 'yin'], laugh: ['yang', 'yang'], yin: ['yin', 'yin'] } as const;
const signed = (number: number) => number >= 0 ? `+${number}` : String(number);

function ShengbeiBoard({ data }: { data: ShengbeiData }) {
  const slots = Array.isArray(data?.slots) ? data.slots : [];
  const base = data?.base;
  const target = data?.target;
  const patrol = data?.patrol?.final;
  if (slots.length !== 4 || !base || !target || !patrol) return null;
  const evolution = data.evolution;
  const climate = data.climate;
  const timing = data.timingClues;
  const tripod = target.tripod;
  const traces = Array.isArray(evolution?.recastTraces) ? evolution.recastTraces : [];
  const unsettled = traces.some(t => t.status === 'pending' || t.status === 'suspended');
  const baseJu = asNumber(base.juNumber) ?? 0;
  const targetJu = asNumber(target.juNumber) ?? baseJu;
  const baseBalance = asNumber(base.balance) ?? 0;
  const targetBalance = asNumber(target.balance) ?? 0;
  const draw = data.draw?.method;
  const formations = Array.isArray(data.formations) ? data.formations : [];
  return <BoardShell ariaLabel="牌阵与灵签卡片" className="wb-align-triggers">
    <SlipPaper brand="三山圣筶" title={baseJu === targetJu ? `第 ${baseJu} / 81 局` : `第 ${baseJu} 局 → 第 ${targetJu} 局`}
      subtitle={joinText([asString(evolution?.mode), unsettled && '活眼未落，之局与营盘暂列'])} seal={asString(patrol.name)} muted={patrol.id === 'anmiao'}
      footer={colophon(data, draw === 'manual' ? '录入真筶' : draw === 'interactive' ? '亲掷四筶' : '随机起局',
        asString(timing?.window) ?? asString(data.solarTerm?.currentJie))}>
      <div className="sssb-board-slots grid grid-cols-2 gap-2 @[500px]:grid-cols-4">{slots.map((slot, index) => {
        const kind = slot?.kind === 'laugh' || slot?.kind === 'yin' ? slot.kind : 'sacred';
        const trace = traces.find((item) => asNumber(item?.slot) === asNumber(slot?.slot));
        const labels = strings(trace?.labels);
        const status = trace?.status === 'pending' ? '（待续掷）' : trace?.status === 'suspended' ? '（重笑悬眼）' : '';
        const replay = labels.length ? `复：${labels.join('→')}${status}` : asString(trace?.finalLabel);
        return <div key={index} className="flex flex-col items-center justify-between gap-1 rounded-lg border border-border bg-popover px-2.5 py-2 text-center text-xs">
          <strong>{asString(slot?.seat)}</strong><small>{asString(slot?.domain)}</small>
          <div className="flex" aria-hidden="true">{cupFaces[kind].map((face, side) =>
            <DeckArtwork key={side} localSrc={`/divination-assets/ritual/shengbei-${face}.webp`} className="size-8 object-contain" alt="" />)}</div>
          <strong>{asString(slot?.label)}</strong>{replay && <small>{replay}</small>}
        </div>;
      })}</div>
      <BoardMetaGrid items={[
        ['鼎势', [asString(tripod?.name), asString(tripod?.pattern)].filter(Boolean).join(' · ')],
        ['衡平', baseBalance === targetBalance ? signed(baseBalance) : `${signed(baseBalance)} → ${signed(targetBalance)}`],
        ['局势', asString(evolution?.trend)], ['营盘', asString(patrol.stance)],
        ['气候', [asString(climate?.name), asString(climate?.nature)].filter(Boolean).join(' · ')],
        ['格局', formations.flatMap((item) => asString(item?.name) ?? []).join(' · ')],
      ]} />
    </SlipPaper>
    <CardMetaDetails label="三山鼎势与候气详析" title="三山圣筶 · 鼎势与候气详析" items={[
      ['三山鼎势', [asString(tripod?.summary), asString(tripod?.keyAdvice)].filter(Boolean).join(' ')],
      ['营盘行动', asString(patrol.actionGuide)],
      ['界石气候', [asString(climate?.imagery), asString(climate?.synergy)].filter(Boolean).join(' ')],
      ['应期线索', strings(timing?.milestones).join(' ')],
    ]} />
  </BoardShell>;
}

export type OracleLotBoardProps =
  | { method: 'ssgw'; data: SsgwData }
  | { method: 'zhuge'; data: ZhugeData }
  | { method: 'sanshan-shengbei'; data: ShengbeiData };

export function OracleLotBoard(props: OracleLotBoardProps) {
  switch (props.method) {
    case 'ssgw':
      return <SsgwBoard data={props.data} />;
    case 'zhuge':
      return <ZhugeBoard data={props.data} />;
    case 'sanshan-shengbei':
      return <ShengbeiBoard data={props.data} />;
  }
}
