import type { ReactNode } from 'react';
import type { AgentToolTrace } from '../../web/web-agent-storage';
import { cn } from '../../lib/utils';

type Data = Record<string, unknown>;
type BoardProps = { data: Data };
const boardClass = 'mt-2 grid gap-1.5';
const tileClass = 'rounded-lg border border-border bg-muted';
const tagClass = 'rounded-md bg-muted px-1.5 py-0.5';
const pillarLabels = { year: '年柱', month: '月柱', day: '日柱', hour: '时柱' };
const palaceNames = ['命宫', '财帛', '官禄', '迁移', '夫妻', '福德'];
const compassOrder = [4, 9, 2, 3, 5, 7, 8, 1, 6];

function record(value: unknown): Data | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Data : null;
}

function records(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function label(value: unknown) {
  return String(value ?? '');
}

function Facts({ values }: { values: Array<readonly [string, unknown]> }) {
  return <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-content-secondary">
    {values.map(([name, value]) => Boolean(value) && <span key={name} className={cn(tagClass, !name && 'font-semibold text-foreground')}>
      {name && `${name}：`}{label(value)}
    </span>)}
  </div>;
}

function BaziMiniBoard({ data }: BoardProps) {
  const chart = record(data.chart);
  const pillars = record(chart?.pillars);
  if (!pillars) return null;
  const strength = record(chart?.strength)?.status;
  const pattern = record(chart?.patternOverview)?.pattern;
  return <div className={boardClass}>
    <div className="grid grid-cols-4 gap-1.5">
      {Object.entries(pillarLabels).map(([key, title]) => {
        const pillar = record(pillars[key]);
        if (!pillar) return null;
        return <div key={key} className={cn(tileClass, 'flex flex-col items-center p-1.5 text-center')}>
          <span className="text-[10px] text-muted-foreground">{title}</span>
          <span className="text-[10px] font-semibold text-primary-strong">{key === 'day' ? '日主' : label(pillar.tenGod)}</span>
          <strong className="mt-0.5 text-[15px] tracking-wider text-foreground">{label(pillar.gan)}{label(pillar.zhi)}</strong>
          {Boolean(pillar.naYin) && <span className="text-[9.5px] text-muted-foreground">{label(pillar.naYin)}</span>}
        </div>;
      })}
    </div>
    {Boolean(strength || pattern) && <Facts values={[[ '旺衰', strength], ['格局', pattern]]} />}
  </div>;
}

function ZiweiMiniBoard({ data }: BoardProps) {
  const natal = record(data.natal);
  const palaces = records(natal?.palaces);
  const picked = palaceNames.flatMap((name) => {
    const palace = palaces.find((item) => {
      const title = label(record(item)?.name);
      return title === name || title === name.replace('宫', '');
    });
    const value = record(palace);
    return value ? [value] : [];
  });
  if (!picked.length) return null;
  return <div className={boardClass}>
    <Facts values={[[ '', natal?.fiveElementsClass], ['命主', natal?.soul], ['身主', natal?.body]]} />
    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
      {picked.map((palace, index) => {
        const stars = records(palace.majorStars).flatMap((item) => {
          const star = record(item);
          if (!star?.name) return [];
          return [label(star.name) + (star.brightness ? `(${star.brightness})` : '') + (star.mutagen ? `[化${star.mutagen}]` : '')];
        });
        return <div key={index} className={cn(tileClass, 'px-2 py-1.5')}>
          <div className="flex items-center justify-between text-[10.5px]">
            <strong className="text-foreground">{label(palace.name)}</strong>
            <span className="text-muted-foreground">{label(palace.heavenlyStem)}{label(palace.earthlyBranch)}</span>
          </div>
          <div className="mt-0.5 text-[11px] leading-snug text-content-secondary">{stars.length ? stars.join('、') : '空宫（借对宫）'}</div>
        </div>;
      })}
    </div>
  </div>;
}

function LiuyaoMiniBoard({ data }: BoardProps) {
  const lines = records(data.yaosDetail);
  if (lines.length !== 6) return null;
  const original = label(data.originalName);
  const changed = label(data.changedName);
  return <div className={boardClass}>
    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-foreground">
      <span>{original}</span>
      {changed && changed !== original && <><span className="text-muted-foreground">→</span><span className="text-primary-strong">{changed}</span></>}
      {Boolean(data.specialPattern) && <span className={cn(tagClass, 'text-[10px] font-medium text-content-secondary')}>{label(data.specialPattern)}</span>}
    </div>
    <div className={cn(tileClass, 'grid gap-1 px-2.5 py-2 font-mono text-[11px]')}>
      {[...lines].reverse().map((raw, index) => {
        const line = record(raw);
        if (!line) return null;
        const yang = line.yaoType === '阳';
        return <div key={index} className="grid grid-cols-[40px_1fr_76px_26px] items-center gap-1.5">
          <span className="text-[10px] text-muted-foreground">{label(line.sixGod)}</span>
          <div className="flex items-center gap-1">
            <span className="flex w-full items-center gap-2">
              {Array.from({ length: yang ? 1 : 2 }, (_, part) => <span key={part} className="h-1.5 flex-1 rounded-sm bg-foreground" />)}
            </span>
            {Boolean(line.isChanging) && <span className="shrink-0 text-[10px] font-bold text-primary-strong">{yang ? '○' : '×'}</span>}
          </div>
          <span className="truncate text-right text-[10.5px] text-card-foreground">{['sixRelative', 'najiaDizhi', 'wuxing'].map((key) => label(line[key])).join('')}</span>
          <span className="text-right text-[10px] font-bold text-primary-strong">{line.isWorld ? '世' : line.isResponse ? '应' : ''}</span>
        </div>;
      })}
    </div>
  </div>;
}

function QimenMiniBoard({ data }: BoardProps) {
  const cells = records(data.jiuGongGe);
  if (!cells.length) return null;
  const palaces = new Map<number, Data>();
  for (const raw of cells) {
    const cell = record(raw);
    if (cell && typeof cell.gong === 'number') palaces.set(cell.gong, cell);
  }
  return <div className={boardClass}>
    <Facts values={[[ '', `${data.isYangDun ? '阳遁' : '阴遁'}${label(data.juShu)}局`], ['值符', data.zhiFu], ['值使', data.zhiShi]]} />
    <div className="grid grid-cols-3 gap-1">
      {compassOrder.map((number) => {
        const cell = palaces.get(number);
        const heaven = record(cell?.tianPan);
        return <div key={number} className={cn(tileClass, 'px-1.5 py-1 text-[10px] leading-tight')}>
          <div className="flex items-center justify-between text-muted-foreground">
            <span>{label(record(cell?.shenPan)?.god ?? (number === 5 ? '中五宫' : ''))}</span>
            <span>{label(heaven?.stem)}/{label(record(cell?.diPan)?.stem)}</span>
          </div>
          <div className="mt-0.5 flex items-center justify-between font-semibold text-foreground">
            <span>{label(heaven?.star)}</span><span className="text-primary-strong">{label(record(cell?.renPan)?.door)}</span>
          </div>
        </div>;
      })}
    </div>
  </div>;
}

function CardsMiniBoard({ data }: BoardProps) {
  const cards = records(data.cards);
  if (!cards.length) return null;
  return <div className="mt-2 flex flex-wrap gap-1.5">
    {cards.slice(0, 6).map((raw, index) => {
      const card = record(raw);
      if (!card?.name) return null;
      const reversed = Boolean(card.reversed);
      return <div key={index} className={cn(tileClass, 'flex flex-col px-2 py-1 text-[11px]')}>
        {Boolean(card.position) && <span className="text-[9.5px] text-muted-foreground">{label(card.position)}</span>}
        <span className="font-semibold text-foreground">{label(card.name)}{'reversed' in card &&
          <span className={cn('ml-1 text-[10px] font-medium', reversed ? 'text-destructive' : 'text-primary-strong')}>
            {reversed ? '逆位' : '正位'}
          </span>}
        </span>
      </div>;
    })}
  </div>;
}

function SummaryFallbackMiniBoard({ trace }: { trace: AgentToolTrace }) {
  const { tags = [], lines = [] } = trace.summary ?? {};
  if (!tags.length && !lines.length) return null;
  return <div className={boardClass}>
    {tags.length > 0 && <div className="flex flex-wrap gap-1">
      {tags.slice(0, 8).map((tag, index) => <span key={index}
        className={cn(tagClass, 'border border-border text-[10.5px] font-medium text-card-foreground')}>{tag}</span>)}
    </div>}
    {lines.length > 0 && <ul className="m-0 list-disc space-y-0.5 pl-4 text-[11px] leading-snug text-content-secondary">
      {lines.slice(0, 3).map((line, index) => <li key={index}>{line}</li>)}
    </ul>}
  </div>;
}

const miniBoards: Partial<Record<string, (props: BoardProps) => ReactNode>> = {
  bazi: BaziMiniBoard, ziwei: ZiweiMiniBoard, liuyao: LiuyaoMiniBoard,
  qimen: QimenMiniBoard, 'qimen-lifetime': QimenMiniBoard, tarot: CardsMiniBoard, lenormand: CardsMiniBoard,
};

export function AgentMiniBoard({ trace }: { trace: AgentToolTrace }) {
  if (trace.status !== 'success') return null;
  const raw = record(trace.fullResult);
  const data = record(raw?.data) ?? raw;
  const Board = Object.hasOwn(miniBoards, trace.method ?? '') ? miniBoards[trace.method ?? ''] : undefined;
  return Board && data ? <Board data={data} /> : <SummaryFallbackMiniBoard trace={trace} />;
}
