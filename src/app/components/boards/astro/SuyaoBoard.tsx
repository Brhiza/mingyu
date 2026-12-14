import { useId, useMemo, useState } from 'react';
import { TermChipsBar } from '../shared/BoardPrimitives';
import { BoardHeader, BoardMetaGrid, BoardShell } from '../shared/BoardShell';
import { type BoardComponentProps } from '../shared/types';
import { AstroChoices } from './AstroLayout';

import { decodeSuyaoBoard } from './suyao-board-decode';
import { buildSuyaoBoardModel } from './suyao-board-model';
import { MansionWheel, PersonCard, SuyaoCycles, TraditionalCards } from './SuyaoBoardDetails';

const SUYAO_MODES = [['27', '二十七宿 · 宿曜三九'], ['28', '二十八星宿 · 传统演禽']] as const;

export { describeSanjiuStep } from './suyao-board-model';

export function SuyaoBoard({ method, data, result, personName }: BoardComponentProps) {
  const [mode, setMode] = useState<'27' | '28'>('27');
  const modeId = useId();
  const model = useMemo(() => {
    const decoded = decodeSuyaoBoard({ method, data, result });
    return decoded && buildSuyaoBoardModel(decoded, personName);
  }, [method, data, result, personName]);
  if (!model) return null;
  const { heading, wheel, people, relationshipFacts, targetFacts, terms, cycles } = model;
  const selected = model.kind === 'dual' ? mode : '27';
  const [person1, person2] = people;

  return <BoardShell className="suyao-board-shell" ariaLabel="宿曜占星">
    <BoardHeader {...heading} />
    {model.ruleSummary && <p className="text-xs text-content-secondary">{model.ruleSummary}</p>}
    {model.clockNotes.map((line, i) => <p key={i} className="text-xs leading-relaxed">{line}</p>)}
    {model.kind === 'dual' && <AstroChoices className="suyao-mode-tabs" label="宿曜体系视图切换"
      active={selected} onSelect={setMode} options={SUYAO_MODES.map(([value, label]) => ({
        value, label, controls: `${modeId}-${value}`,
      }))} />}
    <div className="suyao-system-view grid gap-3" id={`${modeId}-27`} hidden={selected !== '27'}>
      <div className={wheel ? 'suyao-layout grid min-w-0 items-start gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))]' : undefined}>
        {wheel && <MansionWheel spec={wheel} />}
        <div className="suyao-info-col grid min-w-0 content-start gap-2">
          {relationshipFacts && <BoardMetaGrid items={relationshipFacts} />}
          <div className="suyao-cards-wrap grid min-w-0 content-start gap-2">
            {person1 && <PersonCard person={person1} />}{person2 && <PersonCard person={person2} />}
          </div>
          <TermChipsBar items={terms} category="七政宿曜" />
          {targetFacts && <BoardMetaGrid items={targetFacts} />}
        </div>
      </div>
      {cycles && <SuyaoCycles {...cycles} />}
    </div>
    {model.kind === 'dual' && (
      <div className="suyao-system-view grid gap-3" id={`${modeId}-28`} hidden={selected !== '28'}>
        <div className="suyao-layout grid min-w-0 items-start gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))]">
          <MansionWheel spec={model.traditional.wheel} />
          <TraditionalCards chart={model.traditional.chart} people={people} dateLabel={model.traditional.date} />
        </div>
      </div>
    )}
  </BoardShell>;
}
