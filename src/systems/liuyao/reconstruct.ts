import { decodeLiuyaoSnapshotData } from './snapshot-codec';
import { assertSavedSnapshotMatch, snapshotTampered } from '../../core/snapshot-verify';
import { castLiuyao, castYarrow, yarrowSamplingModels } from './cast';
import { generateLiuyaoChart } from './chart';
import type { LiuyaoData } from './types';

export function reconstruct(data: LiuyaoData & { evidenceAnalysis?: unknown }) {
  if (!data || !Number.isSafeInteger(data.timestamp) || !Number.isFinite(new Date(data.timestamp).getTime()) || !Number.isInteger(data.timezoneOffsetMinutes) || data.timezoneOffsetMinutes! < -720 || data.timezoneOffsetMinutes! > 840 || !data.generation) {
    throw snapshotTampered('六爻结果缺少有效的起卦时间、时区或起卦记录。');
  }
  const generation = data.generation;
  let cast: ReturnType<typeof castLiuyao>;
  if (generation.method === 'manual') {
    cast = castLiuyao(data.timestamp, { method: 'manual', yaos: data.yaoArray });
  } else if (generation.method === 'time') {
    cast = castLiuyao(data.timestamp, { method: 'time' });
  } else if (generation.method === 'coins') {
    if (!Array.isArray(generation.coinThrows)) throw snapshotTampered('六爻结果缺少三钱记录。');
    if (!['user-record', 'simulated'].includes(generation.coinSource ?? '')) throw snapshotTampered('六爻结果缺少有效的三钱来源。');
    const reconstructed = castLiuyao(data.timestamp, { method: 'coins', coinThrows: generation.coinThrows });
    cast = { ...reconstructed, generation: { ...reconstructed.generation, coinSource: generation.coinSource } };
  } else if (generation.method === 'yarrow') {
    const saved = generation.yarrow;
    if (!saved || !Array.isArray(saved.lines) || saved.lines.length !== 6 || !saved.lines.every((line) => Array.isArray(line?.changes) && line.changes.length === 3)) {
      throw snapshotTampered('六爻结果缺少有效的蓍草分堆记录。');
    }
    const splitSource = saved.splitSource ?? (saved.samplingModel === yarrowSamplingModels.simulated ? 'simulated' : undefined);
    const reconstructed = castYarrow(saved.lines.flatMap((line) => line.changes.map((change) => change.left)), splitSource);
    if (reconstructed.samplingModel !== saved.samplingModel) throw snapshotTampered('六爻结果的蓍草分堆方式与记录来源不一致。');
    const yarrow = saved.splitSource === undefined
      ? (({ splitSource: _omit, ...rest }) => rest)(reconstructed)
      : reconstructed;
    cast = { yaos: yarrow.yaos, generation: { method: 'yarrow', yarrow } };
  } else {
    throw snapshotTampered('六爻结果的起卦方式无效。');
  }
  if (data.ziHourMode !== undefined && data.ziHourMode !== '23:00' && data.ziHourMode !== '00:00') {
    throw snapshotTampered('六爻结果的早晚子时换日口径无效。');
  }
  const timeCtx = data.timeContext;
  if (
    timeCtx &&
    (timeCtx.standard !== 'true-solar' ||
      !Number.isFinite(timeCtx.longitude) ||
      timeCtx.longitude < -180 ||
      timeCtx.longitude > 180)
  ) {
    throw snapshotTampered('六爻结果的真太阳时经度无效。');
  }
  const chart = generateLiuyaoChart(
    new Date(data.timestamp),
    cast,
    data.timezoneOffsetMinutes,
    data.ziHourMode,
    timeCtx ? { timeStandard: 'true-solar', longitude: timeCtx.longitude } : undefined,
  );
  const { evidenceAnalysis: _cached, ...saved } = data;
  assertSavedSnapshotMatch(decodeLiuyaoSnapshotData(saved), chart, '六爻卦盘与起卦记录不一致。');
  return { chart, cast };
}
