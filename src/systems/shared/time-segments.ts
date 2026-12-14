import { civilOffsetSegments } from './civil-time';

/** 出生候选专用。先断开所有民用偏移变化和民用整点，防止回拨窗口内两端都被排除。
 * 每个民用小时内纳入条件固定，节月、司令、真太阳时日时键只向前变，不会返回先前键。
 * 在每段反求首次变化秒，不依赖固定步长，保留短至一秒的候选。
 */
export function* birthTimeSegments<State extends { key: string | number }>(
  start: number,
  end: number,
  civilOffsetAt: (timestamp: number) => number,
  at: (timestamp: number) => State,
) {
  if (start >= end) return;
  let segmentStart = start;
  let state = at(start);
  for (const part of civilOffsetSegments(start, end, civilOffsetAt)) {
    const offset = Math.round(part.offset * 3_600_000);
    for (let left = part.start; left < part.end;) {
      const right = Math.min(part.end, (Math.floor((left + offset) / 3_600_000) + 1) * 3_600_000 - offset);
      const first = at(left);
      if (first.key !== state.key) {
        yield { startTimestamp: segmentStart, endTimestamp: left, state };
        segmentStart = left;
        state = first;
      }
      const last = at(right - 1000);
      while (last.key !== state.key) {
        let low = Math.max(left, segmentStart) / 1000, high = right / 1000 - 1;
        while (high - low > 1) {
          const mid = Math.floor((low + high) / 2);
          if (at(mid * 1000).key === state.key) low = mid;
          else high = mid;
        }
        const boundary = high * 1000;
        yield { startTimestamp: segmentStart, endTimestamp: boundary, state };
        segmentStart = boundary;
        state = boundary === right - 1000 ? last : at(boundary);
      }
      left = right;
    }
  }
  yield { startTimestamp: segmentStart, endTimestamp: end, state };
}
