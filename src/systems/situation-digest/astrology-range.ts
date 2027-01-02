import { arrayField, digestFields } from './fields';
import type { DigestRecord } from './types';

export function digestAstrologyRange(rec: DigestRecord): string[] {
  const range = rec.range as { totalSeconds?: number; startIndex?: number; endIndex?: number; complete?: boolean } | undefined;
  const count = arrayField(rec.branches).length;
  const start = range?.startIndex ?? 0, end = range?.endIndex ?? start;
  const covered = Math.max(0, end - start);
  const endSecond = Math.max(start, end - 1);
  const total = range?.totalSeconds ?? end;
  const status = range?.complete && count === 1
    ? '全区间盘面骨架稳定无跳宫切换'
    : `${range?.complete ? '全区间' : '当前区间'}包含 ${count} 个分支`;
  return digestFields([
    ['出生范围概览', `${range?.complete ? `全区间覆盖 ${covered} 秒` : `本页覆盖 ${covered} 秒，全区间共 ${total} 秒（当前展示第 ${start}–${endSecond} 秒）；未覆盖其余秒数不作推演`}；${status}。`],
    ['核对要点', count >= 2 && '严禁私自选盘，须对照各分支命宫/宫位切换与共同稳定特征。'],
  ]);
}
