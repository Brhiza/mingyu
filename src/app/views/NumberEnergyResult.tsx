type NumberReport = {
  alphanumeric?: string; energySequence?: string; energyFormula?: string;
  dominantFields?: string[]; primaryIndex?: number; primaryNumerology?: { poem: string; level: string };
  magneticSummary?: { pairCount: number; supportiveCount: number; steadyCount: number; challengingCount: number };
  magneticDistribution?: Array<{ name: string; nature: string; count: number }>;
  energyPairs?: Array<{ span: string; name: string; nature: string; keywords: string[]; meaning: string }>;
};

export function NumberEnergyResult({ data: result, value }: { data: unknown; value: string }) {
  const data = result as NumberReport;
  const summary = data.magneticSummary;
  const stats = summary && [['磁场组合', summary.pairCount], ['助益 / 守成', `${summary.supportiveCount} / ${summary.steadyCount}`], ['考验组合', summary.challengingCount]];
  return <article className="culture-number-report grid min-w-0 gap-4 wrap-anywhere">
    <div className="culture-number-main grid min-w-0 justify-items-start rounded-xl bg-accent p-5">
      <span className="text-xs text-muted-foreground">能量序列</span>
      <strong className="max-w-full text-3xl text-primary-strong">{data.energySequence ?? ''}</strong>
      <p className="leading-relaxed text-muted-foreground">
        { `数字字母：${data.alphanumeric ?? value} · 八十一数理 #${data.primaryIndex ?? ''}（${data.primaryNumerology?.level ?? ''}：${data.primaryNumerology?.poem ?? ''}）` }
      </p>
      <h3 className="mt-1 mb-2">{data.dominantFields?.length ? `高频磁场 · ${data.dominantFields.join('、')}` : '均衡分布磁场'}</h3>
    </div>
    {stats && <div className="culture-number-stats grid grid-cols-3 gap-2">
      {stats.map(([label, count]) => <div key={label} className="grid gap-1 rounded-xl border border-border p-3">
        <span className="text-xs text-muted-foreground">{label}</span><strong>{count}</strong>
      </div>)}
    </div>}
    {!!data.magneticDistribution?.length && <section className="culture-number-distribution grid gap-2">
      <h3 className="text-sm">磁场分布</h3>
      <div className="flex flex-wrap gap-2">
        {data.magneticDistribution.map(({ name, nature, count }) => <span key={name} data-nature={nature}
          className="inline-flex items-center gap-2 rounded-full border border-border bg-muted px-2.5 py-1.5">
          <strong>{name}</strong><small className="text-[10px] text-muted-foreground">{count} 组</small>
        </span>)}
      </div>
    </section>}
    {!!data.energyPairs?.length && <section className="culture-number-pairs grid gap-2">
      <h3 className="text-sm">逐组磁场</h3>
      <div className="grid gap-2">{data.energyPairs.map((pair, index) => <article key={index}
        className="grid grid-cols-[26px_72px_minmax(0,1fr)] items-start gap-2.5 rounded-xl border border-border bg-card p-3 max-[700px]:grid-cols-[26px_minmax(0,1fr)]">
        <span className="culture-number-pair-index pt-1 text-[10px] font-extrabold text-primary-strong">{String(index + 1).padStart(2, '0')}</span>
        <div className="culture-number-pair-code grid gap-0.5"><strong className="text-xl">{pair.span}</strong><small className="text-xs text-muted-foreground">{pair.nature}</small></div>
        <div className="culture-number-pair-copy grid min-w-0 gap-1 max-[700px]:col-start-2">
          <header className="flex flex-wrap items-center gap-1.5"><strong className="text-sm">{pair.name}</strong><span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-content-secondary">{pair.nature}</span></header>
          <p className="text-xs font-bold">{pair.keywords.join('、')}</p><small className="text-xs text-muted-foreground">{pair.meaning}</small>
        </div>
      </article>)}</div>
    </section>}
    {data.energyFormula && <div className="culture-number-rule grid gap-1 rounded-xl bg-muted px-3.5 py-3 text-xs text-muted-foreground">
      <strong className="text-foreground">换算规则</strong><span>{data.energyFormula}</span>
    </div>}
  </article>;
}

