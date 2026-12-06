import '../shared/boards-common.css';
import './traditional.css';
import type { ComponentType } from 'react';
import type { Method } from '../../../../schemas/index';
import type { MethodData } from '../shared/method-types';
import { BoardClassicsTrigger } from '../shared/ClassicsCard';
import { BoardShell } from '../shared/BoardShell';
import { asRecord, type UnknownRecord } from '../shared/types';

export type SingleMethodData<M extends Method> = Exclude<MethodData<M>, { kind: 'range' }>;

export interface TraditionalChart {
  Chart: ComponentType<{ data: UnknownRecord }>;
  label: string;
}

export function typedTraditionalChart<M extends Method>(
  label: string,
  Chart: ComponentType<{ data: SingleMethodData<M> }>,
): TraditionalChart {
  return { label, Chart: Chart as unknown as ComponentType<{ data: UnknownRecord }> };
}

export function TraditionalBoardShell({ method, data, charts }: {
  method: string;
  data: unknown;
  charts: Record<string, TraditionalChart>;
}) {
  const record = asRecord(data);
  if (!record || record.kind === 'range' || !Object.hasOwn(charts, method)) return null;
  const { Chart, label } = charts[method];
  return (
    <BoardShell key={method} ariaLabel={label} className="wb-align-triggers">
      <Chart data={record} />
      <BoardClassicsTrigger method={method} data={record} />
    </BoardShell>
  );
}
