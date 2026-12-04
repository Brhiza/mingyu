import '../shared/boards-common.css';
import './traditional.css';
import type { ComponentType } from 'react';
import { BoardClassicsTrigger } from '../shared/ClassicsCard';
import { BoardShell } from '../shared/BoardShell';
import { asRecord, type UnknownRecord } from '../shared/types';

interface TraditionalChart {
  Chart: ComponentType<{ data: UnknownRecord }>;
  label: string;
}

export function TraditionalBoardShell({ method, data, charts }: {
  method: string;
  data: unknown;
  charts: Record<string, TraditionalChart>;
}) {
  const record = asRecord(data);
  if (!record || !Object.hasOwn(charts, method)) return null;
  const { Chart, label } = charts[method];
  return (
    <BoardShell key={method} ariaLabel={label} className="wb-align-triggers">
      <Chart data={record} />
      <BoardClassicsTrigger method={method} data={record} />
    </BoardShell>
  );
}

