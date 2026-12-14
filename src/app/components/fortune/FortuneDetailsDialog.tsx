import { fortuneCalendarWarnings } from '../../../systems/fortune/calendar-warnings';
import type { ReactNode } from 'react';
import type { FortuneCalculatedData } from '../../hooks/fortune-cache';
import {
  CopyButton,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../../components/ui/index';
import { cn } from '../../../lib/utils';

export interface FortuneDetailsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fortuneData: FortuneCalculatedData | null;
  promptText: string;
}

const detailsCard = 'rounded-[12px] border border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] p-3';
const factorCard = 'rounded-[10px] border border-[var(--border-soft)] bg-[var(--surface-soft)] px-2.5 py-2';

function DetailSection({ title, children, className = 'gap-2' }: {
  title: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return <section className={cn('grid', className)}>
    <h4 className="m-0 text-[12.5px] font-bold text-[var(--text-strong)]">{title}</h4>
    {children}
  </section>;
}

function CalendarFact({ label, children, wide, plain, className }: {
  label: string;
  children: ReactNode;
  wide?: boolean;
  plain?: boolean;
  className?: string;
}) {
  const Value = plain ? 'span' : 'strong';
  return <div className={cn(wide && 'sm:col-span-2', className) || undefined}>
    <span className="text-[var(--text-muted)]">{label}：</span>
    <Value className={plain ? 'text-[var(--text-primary)]' : 'text-[var(--text-strong)]'}>{children}</Value>
  </div>;
}

type Factor = FortuneCalculatedData['overview']['scoreFactors'][number];
const factorGroups = {
  support: { title: '支持与助力因子', tone: 'text-[var(--success-text)]', empty: '以平稳基础气场为主。' },
  caution: { title: '需防消耗与冲克', tone: 'text-[var(--secondary-strong)]', empty: '未见突出冲克信号，按正常节奏推进即可。' },
};

function FactorGroup({ kind, factors }: { kind: keyof typeof factorGroups; factors: readonly Factor[] }) {
  const { title, tone, empty } = factorGroups[kind];
  return <div className="grid content-start gap-1.5">
    <span className={cn('text-[11.5px] font-bold', tone)}>{title}</span>
    {factors.length ? factors.map(({ label, detail, impact }, index) => {
      const background = kind === 'support' && impact <= 0;
      const score = kind === 'caution' ? impact : background ? '背景' : `+${impact}`;
      return <div key={`${label}-${index}`} className={cn('flex items-start justify-between gap-2', factorCard)}>
        <div className="grid gap-0.5">
          <strong className="text-[var(--text-strong)]">{label}</strong>
          <span className="text-[var(--text-secondary)]">{detail}</span>
        </div>
        <span className={cn('shrink-0 font-mono text-[11px] font-bold', background ? 'text-[var(--text-muted)]' : tone)}>
          {score}
        </span>
      </div>;
    }) : <div className={cn(factorCard, 'text-[var(--text-muted)]')}>{empty}</div>}
  </div>;
}

export function FortuneDetailsDialog({
  open,
  onOpenChange,
  fortuneData,
  promptText,
}: FortuneDetailsDialogProps) {
  const ov = fortuneData?.overview;
  const cal = fortuneData?.calendar;
  const qimen = fortuneData?.qimenSummary;
  const bazi = fortuneData?.baziSummary;
  const ziwei = fortuneData?.ziweiSummary;
  const astro = fortuneData?.astrolabeSummary;

  const supportFactors = ov?.scoreFactors.filter((f) => f.sentiment !== 'caution') ?? [];
  const cautionFactors = ov?.scoreFactors.filter((f) => f.sentiment === 'caution') ?? [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85dvh]">
        <DialogHeader>
          <DialogTitle>黄历速查与推演明细</DialogTitle>
          <DialogDescription>
            {fortuneData
              ? `${fortuneData.targetLabel}${fortuneData.scopeLabel} · ${fortuneData.mode === 'personalized' ? `定制案例「${fortuneData.caseName || '已选档案'}」` : '通用黄历推演'}`
              : '传统黄历参数、本地评分依据与 AI 提示词'}
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="grid gap-4 text-xs">
          {cal && <DetailSection title="一、传统黄历速查">
            <p>{fortuneData.basis}</p>
            {fortuneData && fortuneCalendarWarnings(fortuneData).map(warning => <p key={warning}>{warning}</p>)}
            <div className={cn('grid grid-cols-1 gap-1.5 sm:grid-cols-2', detailsCard)}>
              <CalendarFact label="公历农历">
                {cal.targetDate}（{cal.lunarDate} · {cal.weekday} · {cal.solarTerm}）
              </CalendarFact>
              <CalendarFact label="三柱干支">
                {cal.ganzhi.year}年({cal.nayin.year}) · {cal.ganzhi.month}月({cal.nayin.month}) · {cal.ganzhi.day}日({cal.nayin.day})
              </CalendarFact>
              {fortuneData.scope === 'daily' ? <>
                <CalendarFact label="建除值神">
                  {cal.dayOfficer}日 · {cal.twelveStar} · {cal.twentyEightStar}宿{cal.twentyEightStarLuck ? `(${cal.twentyEightStarLuck})` : ''} · {cal.nineStar}
                </CalendarFact>
                <CalendarFact label="冲煞吉方">
                  {cal.clash} · 财{cal.dailyDirections.wealth} / 喜{cal.dailyDirections.joy} / 福{cal.dailyDirections.mascot} / 贵{cal.dailyDirections.yangGui}
                </CalendarFact>
                <CalendarFact label="传统宜" wide plain>{cal.recommends.join('、') || '常规事务'}</CalendarFact>
                <CalendarFact label="传统忌" wide plain>{cal.avoids.join('、') || '无特别忌讳'}</CalendarFact>
                {!!cal.goodGods?.length && <CalendarFact label="正统吉神" wide plain>{cal.goodGods.join('、')}</CalendarFact>}
              </> : <>
                {!!fortuneData.timeline.solarTerms?.length && <CalendarFact label="本月节气" wide>
                  {fortuneData.timeline.solarTerms.map(({ name, date, time }) => `${name}（${date} ${time}）`).join('、')}
                </CalendarFact>}
                {fortuneData.wuyunSummary && <CalendarFact label="五运六气" wide>{fortuneData.wuyunSummary}</CalendarFact>}
              </>}
              {qimen && <div className="sm:col-span-2 border-t border-[var(--border-soft)] pt-1.5 mt-0.5">
                <span className="text-[var(--text-muted)]">奇门局象：</span>
                <strong className="text-[var(--text-strong)]">
                  {qimen.juLabel} · 值符{qimen.zhiFu} / 值使{qimen.zhiShi}落{qimen.zhiShiPalace}（{qimen.zhiShiGod}
                  {qimen.zhiShiVoid ? ' · 空亡' : ''}）
                </strong>
                <span className="ml-1.5 text-[var(--text-secondary)]">
                  {[
                    ['吉格', qimen.topGoodPattern], ['警示', qimen.topBadPattern],
                    ['得气方', qimen.goodDirection], ['避忌方', qimen.avoidDirection],
                  ].flatMap(([label, value]) => value ? [`${label}：${value}`] : []).join(' · ')}
                </span>
              </div>}
            </div>
          </DetailSection>}

          {ov && ov.scoreFactors.length > 0 && <DetailSection title={`二、本地算法评分依据（共 ${ov.scoreFactors.length} 项）`}>
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
              <FactorGroup kind="support" factors={supportFactors} />
              <FactorGroup kind="caution" factors={cautionFactors} />
            </div>
          </DetailSection>}

          {bazi && <DetailSection title="三、个人命盘联动明细">
              <div className={cn('grid gap-1.5 text-[var(--text-secondary)]', detailsCard)}>
                <div>
                  <strong className="text-[var(--text-strong)]">八字四柱：</strong>
                  {bazi.natalPillars.year} / {bazi.natalPillars.month} / {bazi.natalPillars.day} / {bazi.natalPillars.hour}
                  （日主 {bazi.dayMaster ?? '待定'}{bazi.dayMasterElement} · {bazi.strengthStatus} · {bazi.pattern}）
                </div>
                <div>
                  <strong className="text-[var(--text-strong)]">喜用方位：</strong>
                  {bazi.useful}（喜 {bazi.favorableWuxing.join('、') || '未定'}；忌 {bazi.unfavorableWuxing.join('、') || '未定'}）
                </div>
                <div>
                  <strong className="text-[var(--text-strong)]">当前流运：</strong>
                  {bazi.dayunGanZhi ? `大运 ${bazi.dayunGanZhi}(${bazi.flowTenGods.dayun}) · ` : ''}
                  流年 {bazi.flowYearGanZhi}({bazi.flowTenGods.year ?? '十神未定'})
                  {fortuneData.scope !== 'yearly' && ` · 流月 ${bazi.flowMonthGanZhi}(${bazi.flowTenGods.month ?? '十神未定'})`}
                  {fortuneData.scope === 'daily' && ` · 流日 ${bazi.flowDayGanZhi}(${bazi.flowTenGods.day ?? '十神未定'})`}
                  {bazi.activeChangSheng ? ` · 十二长生「${bazi.activeChangSheng}」` : ''}
                  {bazi.isKongWang ? ' · 落入日柱旬空' : ''}
                </div>
                {bazi.interactions.length > 0 ? (
                  <div>
                    <strong className="text-[var(--text-strong)]">干支互动：</strong>
                    {bazi.interactions.slice(0, 8).join('；')}
                  </div>
                ) : null}
                {bazi.shenshaHits.length > 0 ? (
                  <div>
                    <strong className="text-[var(--text-strong)]">岁运神煞：</strong>
                    {bazi.shenshaHits.join('、')}
                  </div>
                ) : null}
                {ziwei ? (
                  <div>
                    <strong className="text-[var(--text-strong)]">紫微流运：</strong>
                    {[
                      ziwei.yearlyPalace ? `流年${ziwei.yearlyPalace}(${ziwei.yearlyMutagens.map((m) => `${m.star}化${m.mutagen}`).join('、')})` : '',
                      ziwei.monthlyPalace ? `流月${ziwei.monthlyPalace}(${ziwei.monthlyMutagens.map((m) => `${m.star}化${m.mutagen}`).join('、')})` : '',
                      ziwei.dailyPalace ? `流日${ziwei.dailyPalace}(${ziwei.dailyMutagens.map((m) => `${m.star}化${m.mutagen}`).join('、')})` : '',
                    ].filter(Boolean).join('；')}
                  </div>
                ) : null}
                {astro ? (
                  <div>
                    <strong className="text-[var(--text-strong)]">星盘行运：</strong>
                    太阳{astro.sunSign} / 月亮{astro.moonSign} / 上升{astro.ascSign}；
                    {astro.topAspects.map((a) => `${a.movingName}${a.aspectLabel}${a.natalName}(${a.orb !== undefined ? `偏${a.orb.toFixed(1)}°·` : ''}强度${Math.round(a.strength)}%)`).join('、') || '无紧相位'}
                  </div>
                ) : null}
                {bazi.precisionNote ? (
                  <div className="text-[11px] text-[var(--text-muted)]">提示：{bazi.precisionNote}</div>
                ) : null}
              </div>
          </DetailSection>}

          {!!fortuneData?.omitted?.length && <DetailSection title="未参与计算说明" className="gap-1">
              <ul className="m-0 list-disc pl-4 text-[var(--text-secondary)]">
                {fortuneData.omitted.map((o) => (
                  <li key={o.system}>
                    <strong>{o.system}：</strong>
                    {o.reason}
                  </li>
                ))}
              </ul>
          </DetailSection>}

          <DetailSection
            title={
              <div className="flex items-center justify-between gap-2">
                <span>{promptText ? `完整 AI 提示词（约 ${promptText.length} 字）` : '完整 AI 提示词'}</span>
                <CopyButton
                  variant="secondary"
                  size="xs"
                  text={promptText}
                  label="复制提示词"
                  copiedLabel="已复制"
                  toastSuccess="已复制提示词"
                  disabled={!promptText}
                />
              </div>
            }
          >
            <pre className="m-0 max-h-[260px] overflow-auto whitespace-pre-wrap break-words rounded-[12px] border border-[var(--border-soft)] bg-[var(--surface-soft)] p-3 font-sans text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
              {promptText || '正在生成提示词…'}
            </pre>
          </DetailSection>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
