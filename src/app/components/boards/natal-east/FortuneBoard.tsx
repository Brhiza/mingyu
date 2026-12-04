import '../shared/boards-common.css';
import './natal-east.css';
import { DetailList } from '../shared/BoardLayout';
import { BoardHeader, BoardMetaGrid, BoardMiniCardGrid, BoardShell } from '../shared/BoardShell';
import { BoardDetailBar, BoardModalTrigger } from '../shared/BoardPrimitives';
import { asNumber, asRecord, asString, unwrapBoardData, strings, records, type BoardComponentProps } from '../shared/types';

const CATEGORY_LABELS: Record<string, string> = {
  bazi: '八字', ziwei: '紫微', astrolabe: '星盘', almanac: '黄历', wuyun: '五运六气',
};

export function FortuneBoard({ data, result }: BoardComponentProps) {
  const rec = unwrapBoardData(data ?? result);
  const overview = asRecord(rec?.overview);
  const calendar = asRecord(rec?.calendar);
  if (!rec || !overview || !calendar) return null;

  const scope = asString(rec.scopeLabel) ?? '运势';
  const score = asNumber(overview.overallScore) ?? 70;
  const gz = asRecord(calendar.ganzhi);
  const guide = asRecord(overview.actionGuide);
  const lucky = asRecord(guide?.luckyElements);
  const luckySummary = [
    ['五行', strings(lucky?.wuxing).join('/')],
    ['方位', strings(lucky?.directions).join('/')],
    ['色系', strings(lucky?.colors).join('/')],
    ['吉时', strings(lucky?.hours).join('、')],
  ].flatMap(([label, value]) => value ? [`${label}:${value}`] : []).join(' · ');
  const suitable = strings(guide?.suitable).slice(0, 6).join('、');
  const caution = strings(guide?.caution).slice(0, 4).join('、');
  const dimensions = records(overview.dimensions);
  const factors = records(overview.scoreFactors);
  const tip = asString(lucky?.focusTip);

  return (
    <BoardShell className="fortune-board-shell">
      <BoardHeader title={`${asString(rec.targetLabel) ?? ''}${scope}`} subtitle={asString(overview.headline)} badges={[
        { text: scope, tone: 'accent' },
        ...(rec.mode === 'personalized' ? [{ text: `定制 · ${asString(rec.caseName) || '已选档案'}`, tone: 'good' as const }] : []),
        { text: `${asString(overview.overallTier) ?? '平稳'} · ${score}分`, tone: score >= 74 ? 'good' : score >= 62 ? 'neutral' : 'warn' },
      ]} />
      <BoardMetaGrid items={[
        ['公历 / 农历', `${asString(calendar.targetDate) ?? ''} · ${asString(calendar.lunarDate) ?? ''}（${asString(calendar.weekday) ?? ''}）`],
        ['流时干支', gz && `${asString(gz.year) ?? ''}年 ${asString(gz.month) ?? ''}月 ${asString(gz.day) ?? ''}日`],
        ['节气 / 值神', `${asString(calendar.solarTerm) ?? ''} · ${asString(calendar.dayOfficer) ?? ''}日 · ${asString(calendar.twelveStar) ?? ''}`],
        ['冲煞 / 二十八宿', `${asString(calendar.clash) ?? ''} · ${asString(calendar.twentyEightStar) ?? ''}宿`],
        ['开运吉象', luckySummary],
        ['趋吉 / 避谨', [suitable && `宜:${suitable}`, caution && `慎:${caution}`].filter(Boolean).join(' ｜ ')],
      ]} />
      <BoardMiniCardGrid title="五维运势趋势速览" items={dimensions} describe={(dimension) => {
        const trend = asString(dimension.trend) ?? '平';
        const tone = trend === '旺' ? 'good' : trend === '谨' ? 'bad' : undefined;
        return {
          title: asString(dimension.label) ?? '维度',
          tone,
          badge: <span className={`wb-badge wb-badge-${tone === 'bad' ? 'warn' : tone ?? 'neutral'}`}>
            {trend} · {asNumber(dimension.score) ?? 68}分
          </span>,
          range: asString(dimension.summary) || undefined,
        };
      }} />
      {(factors.length > 0 || tip) && (
        <BoardDetailBar>
          <BoardModalTrigger label="运势评分依据" title="运势评分因子与合参依据"
            badge={factors.length ? `${factors.length}项` : undefined} renderContent={() => (
              <>
                {tip && <p className="wb-note-box">{tip}</p>}
                {factors.length > 0 && <DetailList items={factors.map((factor) => {
                    const category = asString(factor.category) ?? '';
                    const impact = asNumber(factor.impact);
                    return {
                      tone: factor.sentiment === 'positive' ? 'good' : factor.sentiment === 'caution' ? 'bad' : undefined,
                      title: <>
                        {category && `${CATEGORY_LABELS[category] ?? category} · `}{asString(factor.label)}
                        {impact !== undefined && `（${impact >= 0 ? '+' : ''}${impact}）`}
                      </>,
                      description: asString(factor.detail),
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
