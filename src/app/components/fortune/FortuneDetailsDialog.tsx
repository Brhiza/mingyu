import type { FortuneCalculatedData } from '../../hooks/fortune-cache';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../../components/ui';
import { cn } from '../../../lib/utils';
import { PromptPreviewBox } from '../shared/PromptPreviewBox';

export interface FortuneDetailsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fortuneData: FortuneCalculatedData | null;
  promptText: string;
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
          {/* 一、传统黄历速查 */}
          {cal ? (
            <section className="grid gap-2">
              <h4 className="m-0 text-[12.5px] font-bold text-[var(--text-strong)]">
                一、传统黄历速查
              </h4>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 rounded-[12px] border border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] p-3">
                <div>
                  <span className="text-[var(--text-muted)]">公历农历：</span>
                  <strong className="text-[var(--text-strong)]">
                    {cal.targetDate}（{cal.lunarDate} · {cal.weekday} · {cal.solarTerm}）
                  </strong>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">三柱干支：</span>
                  <strong className="text-[var(--text-strong)]">
                    {cal.ganzhi.year}年({cal.nayin.year}) · {cal.ganzhi.month}月({cal.nayin.month}) · {cal.ganzhi.day}日({cal.nayin.day})
                  </strong>
                </div>
                {fortuneData.scope === 'daily' ? (
                  <>
                    <div>
                      <span className="text-[var(--text-muted)]">建除值神：</span>
                      <strong className="text-[var(--text-strong)]">
                        {cal.dayOfficer}日 · {cal.twelveStar} · {cal.twentyEightStar}宿{cal.twentyEightStarLuck ? `(${cal.twentyEightStarLuck})` : ''} · {cal.nineStar}
                      </strong>
                    </div>
                    <div>
                      <span className="text-[var(--text-muted)]">冲煞吉方：</span>
                      <strong className="text-[var(--text-strong)]">
                        {cal.clash} · 财{cal.dailyDirections.wealth} / 喜{cal.dailyDirections.joy} / 福{cal.dailyDirections.mascot} / 贵{cal.dailyDirections.yangGui}
                      </strong>
                    </div>
                    <div className="sm:col-span-2">
                      <span className="text-[var(--text-muted)]">传统宜：</span>
                      <span className="text-[var(--text-primary)]">{cal.recommends.join('、') || '常规事务'}</span>
                    </div>
                    <div className="sm:col-span-2">
                      <span className="text-[var(--text-muted)]">传统忌：</span>
                      <span className="text-[var(--text-primary)]">{cal.avoids.join('、') || '无特别忌讳'}</span>
                    </div>
                    {cal.goodGods?.length ? (
                      <div className="sm:col-span-2">
                        <span className="text-[var(--text-muted)]">正统吉神：</span>
                        <span className="text-[var(--text-primary)]">{cal.goodGods.join('、')}</span>
                      </div>
                    ) : null}
                  </>
                ) : (
                  <>
                    {fortuneData.timeline.solarTerms?.length ? (
                      <div className="sm:col-span-2">
                        <span className="text-[var(--text-muted)]">本月节气：</span>
                        <strong className="text-[var(--text-strong)]">
                          {fortuneData.timeline.solarTerms.map((s) => `${s.name}（${s.date} ${s.time}）`).join('、')}
                        </strong>
                      </div>
                    ) : null}
                    {fortuneData.wuyunSummary ? (
                      <div className="sm:col-span-2">
                        <span className="text-[var(--text-muted)]">五运六气：</span>
                        <strong className="text-[var(--text-strong)]">{fortuneData.wuyunSummary}</strong>
                      </div>
                    ) : null}
                  </>
                )}
                {qimen ? (
                  <div className="sm:col-span-2 border-t border-[var(--border-soft)] pt-1.5 mt-0.5">
                    <span className="text-[var(--text-muted)]">奇门局象：</span>
                    <strong className="text-[var(--text-strong)]">
                      {qimen.juLabel} · 值符{qimen.zhiFu} / 值使{qimen.zhiShi}落{qimen.zhiShiPalace}（{qimen.zhiShiGod}
                      {qimen.zhiShiVoid ? ' · 空亡' : ''}）
                    </strong>
                    <span className="ml-1.5 text-[var(--text-secondary)]">
                      {[
                        qimen.topGoodPattern ? `吉格：${qimen.topGoodPattern}` : '',
                        qimen.topBadPattern ? `警示：${qimen.topBadPattern}` : '',
                        qimen.goodDirection ? `得气方：${qimen.goodDirection}` : '',
                        qimen.avoidDirection ? `避忌方：${qimen.avoidDirection}` : '',
                      ].filter(Boolean).join(' · ')}
                    </span>
                  </div>
                ) : null}
              </div>
            </section>
          ) : null}

          {/* 二、本地算法评分依据（支持 vs 消耗） */}
          {ov && ov.scoreFactors.length > 0 ? (
            <section className="grid gap-2">
              <h4 className="m-0 text-[12.5px] font-bold text-[var(--text-strong)]">
                二、本地算法评分依据（共 {ov.scoreFactors.length} 项）
              </h4>
              <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                <div className="grid content-start gap-1.5">
                  <span className="text-[11.5px] font-bold text-[var(--success-text)]">支持与助力因子</span>
                  {supportFactors.length > 0 ? (
                    supportFactors.map((f, idx) => (
                      <div
                        key={`sup-${f.label}-${idx}`}
                        className="flex items-start justify-between gap-2 rounded-[10px] border border-[var(--border-soft)] bg-[var(--surface-soft)] px-2.5 py-2"
                      >
                        <div className="grid gap-0.5">
                          <strong className="text-[var(--text-strong)]">{f.label}</strong>
                          <span className="text-[var(--text-secondary)]">{f.detail}</span>
                        </div>
                        <span className={cn('shrink-0 font-mono text-[11px] font-bold', f.impact > 0 ? 'text-[var(--success-text)]' : 'text-[var(--text-muted)]')}>
                          {f.impact > 0 ? `+${f.impact}` : '背景'}
                        </span>
                      </div>
                    ))
                  ) : (
                    <div className="rounded-[10px] border border-[var(--border-soft)] bg-[var(--surface-soft)] px-2.5 py-2 text-[var(--text-muted)]">
                      以平稳基础气场为主。
                    </div>
                  )}
                </div>

                <div className="grid content-start gap-1.5">
                  <span className="text-[11.5px] font-bold text-[var(--secondary-strong)]">需防消耗与冲克</span>
                  {cautionFactors.length > 0 ? (
                    cautionFactors.map((f, idx) => (
                      <div
                        key={`cau-${f.label}-${idx}`}
                        className="flex items-start justify-between gap-2 rounded-[10px] border border-[var(--border-soft)] bg-[var(--surface-soft)] px-2.5 py-2"
                      >
                        <div className="grid gap-0.5">
                          <strong className="text-[var(--text-strong)]">{f.label}</strong>
                          <span className="text-[var(--text-secondary)]">{f.detail}</span>
                        </div>
                        <span className="shrink-0 font-mono text-[11px] font-bold text-[var(--secondary-strong)]">
                          {f.impact}
                        </span>
                      </div>
                    ))
                  ) : (
                    <div className="rounded-[10px] border border-[var(--border-soft)] bg-[var(--surface-soft)] px-2.5 py-2 text-[var(--text-muted)]">
                      未见突出冲克信号，按正常节奏推进即可。
                    </div>
                  )}
                </div>
              </div>
            </section>
          ) : null}

          {/* 三、个人命盘联动明细 */}
          {bazi ? (
            <section className="grid gap-2">
              <h4 className="m-0 text-[12.5px] font-bold text-[var(--text-strong)]">
                三、个人命盘联动明细
              </h4>
              <div className="grid gap-1.5 rounded-[12px] border border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] p-3 text-[var(--text-secondary)]">
                <div>
                  <strong className="text-[var(--text-strong)]">八字四柱：</strong>
                  {bazi.natalPillars.year} / {bazi.natalPillars.month} / {bazi.natalPillars.day} / {bazi.natalPillars.hour}
                  （日主 {bazi.dayMaster}{bazi.dayMasterElement} · {bazi.strengthStatus} · {bazi.pattern}）
                </div>
                <div>
                  <strong className="text-[var(--text-strong)]">喜用方位：</strong>
                  {bazi.useful}（喜 {bazi.favorableWuxing.join('、') || '调候'}；忌 {bazi.unfavorableWuxing.join('、') || '无'}）
                </div>
                <div>
                  <strong className="text-[var(--text-strong)]">当前流运：</strong>
                  {bazi.dayunGanZhi ? `大运 ${bazi.dayunGanZhi}(${bazi.flowTenGods.dayun}) · ` : ''}
                  流年 {bazi.flowYearGanZhi}({bazi.flowTenGods.year}) · 流月 {bazi.flowMonthGanZhi}({bazi.flowTenGods.month}) · 流日 {bazi.flowDayGanZhi}({bazi.flowTenGods.day})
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
                    {astro.topAspects.map((a) => `${a.movingName}${a.aspectLabel}${a.natalName}(${a.strength}%)`).join('、') || '无紧相位'}
                  </div>
                ) : null}
                {bazi.precisionNote ? (
                  <div className="text-[11px] text-[var(--text-muted)]">提示：{bazi.precisionNote}</div>
                ) : null}
              </div>
            </section>
          ) : null}

          {fortuneData?.omitted && fortuneData.omitted.length > 0 ? (
            <section className="grid gap-1">
              <h4 className="m-0 text-[12.5px] font-bold text-[var(--text-strong)]">
                未参与计算说明
              </h4>
              <ul className="m-0 list-disc pl-4 text-[var(--text-secondary)]">
                {fortuneData.omitted.map((o) => (
                  <li key={o.system}>
                    <strong>{o.system}：</strong>
                    {o.reason}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <PromptPreviewBox promptText={promptText} copyToastSuccess="已复制提示词" />
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
