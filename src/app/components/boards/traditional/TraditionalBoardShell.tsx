import '../shared/boards-common.css';
import './traditional.css';
import { useState, type ComponentType } from 'react';
import type { Method } from '../../../../schemas/index';
import type { MethodData } from '../shared/method-types';
import { BoardClassicsTrigger } from '../shared/ClassicsCard';
import { BoardTabs } from '../shared/BoardLayout';
import { BoardSection, BoardShell } from '../shared/BoardShell';
import { asNumber, asRecord, formatCandidateClock, records, type UnknownRecord } from '../shared/types';

export type SingleMethodData<M extends Method> = Exclude<MethodData<M>, { kind: 'range' }>;

export interface TraditionalChart {
  Chart: ComponentType<{ data: UnknownRecord; personName?: string }>;
  label: string;
}

export function typedTraditionalChart<M extends Method>(
  label: string,
  Chart: ComponentType<{ data: SingleMethodData<M>; personName?: string }>,
): TraditionalChart {
  return { label, Chart: Chart as unknown as ComponentType<{ data: UnknownRecord; personName?: string }> };
}

function RangeTraditionalBoard({ method, data, personName, charts }: {
  method: string;
  data: UnknownRecord;
  personName?: string;
  charts: Record<string, TraditionalChart>;
}) {
  const [selected, setSelected] = useState(0);
  const branches = records(data.branches);
  const active = branches[selected] ? selected : 0;
  if (!branches.length || !Object.hasOwn(charts, method)) return null;
  const { Chart, label } = charts[method];
  const source = asRecord(data.source);
  const offsetMin = asNumber(source?.timezoneOffsetMinutes);
  const tzHours = offsetMin === undefined ? 8 : offsetMin / 60;
  const branchData = asRecord(branches[active].chart) ?? asRecord(branches[active].data);
  if (!branchData) return null;
  return (
    <>
      <BoardSection title={`起盘时段分支（UTC${tzHours >= 0 ? `+${tzHours}` : tzHours}，起点含、终点不含）`}>
        <BoardTabs label="起盘时段分支" active={active} onSelect={setSelected} options={branches.map((branch, value) => ({
          value,
          label: `分支 ${value + 1} [${formatCandidateClock(branch.startTimestamp, tzHours, undefined, true)}, ${formatCandidateClock(branch.endTimestamp, tzHours, undefined, true)})`,
        }))} />
      </BoardSection>
      <BoardShell key={`${method}:${active}`} ariaLabel={label} className="wb-align-triggers">
        <Chart data={branchData} personName={personName} />
        <BoardClassicsTrigger method={method} data={branchData} />
      </BoardShell>
    </>
  );
}

export function TraditionalBoardShell({ method, data, personName, charts }: {
  method: string;
  data: unknown;
  personName?: string;
  charts: Record<string, TraditionalChart>;
}) {
  const record = asRecord(data);
  if (!record || !Object.hasOwn(charts, method)) return null;
  if (record.kind === 'range') {
    return <RangeTraditionalBoard method={method} data={record} personName={personName} charts={charts} />;
  }
  const { Chart, label } = charts[method];
  return (
    <BoardShell key={method} ariaLabel={label} className="wb-align-triggers">
      <Chart data={record} personName={personName} />
      <BoardClassicsTrigger method={method} data={record} />
    </BoardShell>
  );
}
