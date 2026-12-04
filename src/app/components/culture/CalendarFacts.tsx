export type CalendarFact = readonly [label: string, value: string | readonly string[]];

export function CalendarFacts({ rows }: { rows: readonly CalendarFact[] }) {
  return <dl className="ganzhi-detail-facts grid grid-cols-2 gap-2">
    {rows.map(([label, value]) => (
      <div key={label} className="grid min-w-0 gap-0.5 rounded-md bg-card p-2">
        <dt className="text-[10px] text-muted-foreground">{label}</dt>
        {(typeof value === 'string' ? [value] : value).map((line, index) => (
          <dd key={index} className="text-xs font-bold text-foreground wrap-break-word">{line}</dd>
        ))}
      </div>
    ))}
  </dl>;
}
