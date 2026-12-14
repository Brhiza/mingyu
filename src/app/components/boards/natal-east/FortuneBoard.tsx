import { fortuneCalendarWarnings } from '../../../../systems/fortune/calendar-warnings';
import '../shared/boards-common.css';
import './natal-east.css';
import { DetailList } from '../shared/BoardLayout';
import { BoardHeader, BoardMetaGrid, BoardMiniCardGrid, BoardShell } from '../shared/BoardShell';
import { BoardDetailBar, BoardModalTrigger } from '../shared/BoardPrimitives';
import { readTypedBoardData } from '../shared/method-types';
import { type BoardComponentProps } from '../shared/types';

const CATEGORY_LABELS: Record<string, string> = {
  bazi: '八字', ziwei: '紫微', astrolabe: '星盘', almanac: '黄历', wuyun: '五运六气',
};

export function FortuneBoard({ data, result }: BoardComponentProps) {
  const rec = readTypedBoardData<'fortune'>({ data, result });
  const overview = rec?.overview;
  const calendar = rec?.calendar;
  if (!rec || !overview || !calendar) return null;

  const scope = rec.scopeLabel ?? '运势';
  const score = Number.isFinite(overview.overallScore) ? overview.overallScore : undefined;
  const gz = calendar.ganzhi;
  const guide = overview.actionGuide;
  const lucky = guide?.luckyElements;
  const luckySummary = [
    ['五行', (lucky?.wuxing ?? []).join('/')],
    ['方位', (lucky?.directions ?? []).join('/')],
    ['色系', (lucky?.colors ?? []).join('/')],
    ['吉时', (lucky?.hours ?? []).join('、')],
  ].flatMap(([label, value]) => (value ? [`${label}:${value}`] : [])).join(' · ');
  const suitable = (guide?.suitable ?? []).slice(0, 6).join('、');
  const caution = (guide?.caution ?? []).slice(0, 4).join('、');
  const dimensions = overview.dimensions ?? [];
  const factors = overview.scoreFactors ?? [];
  const tip = lucky?.focusTip;

  return (
    <BoardShell className="fortune-board-shell">
      <BoardHeader title={`${rec.targetLabel ?? ''}${scope}`} subtitle={overview.headline} badges={[
        { text: scope, tone: 'accent' },
        ...(rec.mode === 'personalized' ? [{ text: `定制 · ${rec.caseName || '已选档案'}`, tone: 'good' as const }] : []),
        { text: [overview.overallTier, score === undefined ? '未评分' : `${score}分`].filter(Boolean).join(' · '),
          tone: score === undefined ? 'neutral' : score >= 74 ? 'good' : score >= 62 ? 'neutral' : 'warn' },
      ]} />
      <BoardMetaGrid items={[
        ['公历 / 农历', `${calendar.targetDate ?? ''} · ${calendar.lunarDate ?? ''}（${calendar.weekday ?? ''}）`],
        ['历法核对', fortuneCalendarWarnings(rec).join(' ')],
        ['未参与计算', rec.omitted?.map(o => o.reason).join(' ')],
        ['年月日干支', gz && `${gz.year ?? ''}年 ${gz.month ?? ''}月 ${gz.day ?? ''}日`],
        ['节气 / 值神', `${calendar.solarTerm ?? ''} · ${calendar.dayOfficer ?? ''}日 · ${calendar.twelveStar ?? ''}`],
        ['冲煞 / 二十八宿', `${calendar.clash ?? ''} · ${calendar.twentyEightStar ?? ''}宿`],
        ['开运吉象', luckySummary],
        ['趋吉 / 避谨', [suitable && `宜:${suitable}`, caution && `慎:${caution}`].filter(Boolean).join(' ｜ ')],
      ]} />
      <BoardMiniCardGrid title="五维运势趋势速览" items={dimensions} describe={(dimension) => {
        const trend = dimension.trend;
        const tone = trend === '旺' ? 'good' : trend === '谨' ? 'bad' : undefined;
        return {
          title: dimension.label ?? '维度',
          tone,
          badge: <span className={`wb-badge wb-badge-${tone === 'bad' ? 'warn' : tone ?? 'neutral'}`}>
            {[trend, Number.isFinite(dimension.score) ? `${dimension.score}分` : '未评分'].filter(Boolean).join(' · ')}
          </span>,
          range: dimension.summary || undefined,
        };
      }} />
      {(factors.length > 0 || tip) && (
        <BoardDetailBar>
          <BoardModalTrigger label="运势评分依据" title="运势评分因子与合参依据"
            badge={factors.length ? `${factors.length}项` : undefined} renderContent={() => (
              <>
                {tip && <p className="wb-note-box">{tip}</p>}
                {factors.length > 0 && <DetailList items={factors.map((factor) => {
                  const category = factor.category ?? '';
                  const impact = typeof factor.impact === 'number' ? factor.impact : undefined;
                  return {
                    tone: factor.sentiment === 'positive' ? 'good' : factor.sentiment === 'caution' ? 'bad' : undefined,
                    title: <>
                      {category && `${CATEGORY_LABELS[category] ?? category} · `}{factor.label}
                      {impact !== undefined && `（${impact >= 0 ? '+' : ''}${impact}）`}
                    </>,
                    description: factor.detail,
                  };
                })} />}
              </>
            )}
          />
        </BoardDetailBar>
      )}
    </BoardShell>
  );
}
