import { nowWholeSecondIso } from '../core/whole-second-iso';
import { WESTERN_PLANET_NAMES_ZH as PLANET_ZH } from './astrology/constants';
import type { z } from 'zod';
import { assertSavedSnapshotMatch, savedSnapshotClock } from '../core/snapshot-verify';
import type { horaryInput } from '../schemas/index';
import { renderHoraryPrompt } from './horary/prompt';
import { horaryRoles } from './horary/significator-roles';
import { calculateHoraryData, type HoraryCalculationSource, type HoraryData } from './horary/chart';

export { CLASSICAL_PLANETS, type ClassicalPlanet } from './astrology/constants';
export {
  ASPECT_NAME_ZH,
  HORARY_SCHOOL_LABELS,
  PTOLEMAIC_ASPECTS,
  aspectTargets,
  evaluateSignificatorPerfection,
  queryPairAspect,
  scanHoraryMoonEvents,
  type HoraryAspectRecord,
  type HoraryHouseSystem,
  type LightTransferRecord,
  type MoonAspectScanItem,
  type MutualReceptionResult,
  type PlanetHoraryStatus,
  type PlanetPositions,
  type ReceptionDetail,
  type SignificatorPerfection,
  type StrictureItem,
  type ZodiacElement,
} from './horary/ephemeris-events';
export { formatHoraryClassics, renderHoraryPrompt, type RenderableHoraryData } from './horary/prompt';

type Input = z.infer<typeof horaryInput>;

export { calculateHoraryChart, calculateHoraryData, type HoraryCalculationSource, type HoraryData } from './horary/chart';

function normalizeHorarySource(input: Input, now: string): HoraryCalculationSource {
  return {
    divinationTime: input.divinationTime ?? now,
    horary: {
      latitude: input.horary?.latitude ?? 39.9042,
      longitude: input.horary?.longitude ?? 116.4074,
      ...(input.horary?.timezone === undefined ? {} : { timezone: input.horary.timezone }),
      ...(input.horary?.timeZoneId === undefined ? {} : { timeZoneId: input.horary.timeZoneId }),
      quesitedHouse: input.horary?.quesitedHouse ?? 7,
      houseSystem: input.horary?.houseSystem ?? 'regiomontanus',
      ...(input.horary?.termsMode === undefined ? {} : { termsMode: input.horary.termsMode }),
    },
  };
}

export async function horary(input: Input, now = nowWholeSecondIso()) {
  const source = normalizeHorarySource(input, now);
  const data = calculateHoraryData(source);
  const roles = horaryRoles(data.querentLord, data.quesitedLord);
  return {
    data,
    summary: {
      title: `卜卦占星 · ${data.quesitedHouseLabelZh.split('（')[0]}`,
      lines: [
        `1宫主 ${data.querentLord ? PLANET_ZH[data.querentLord] : '无'} vs 事体主 ${data.quesitedLord ? PLANET_ZH[data.quesitedLord] : '无'} · ${data.voidOfCourse.isVoid ? '月亮空亡' : '月亮出座前有入相'}`,
        `${data.strictures.length ? `审盘提示 ${data.strictures.length} 项` : roles.gap ? '征象缺证' : '盘面有效'} · ${data.asc?.formattedDeg ?? '退化'}`,
        ...(roles.note ? [roles.note] : []),
      ],
    },
    prompt: renderHoraryPrompt(data, input.question, input.prompt),
  };
}

export async function promptForSavedHorary(
  data: unknown,
  input: Input,
) {
  const saved = (data && typeof data === 'object' ? data : undefined) as Partial<HoraryData> | undefined;
  const source = normalizeHorarySource(input, savedSnapshotClock(saved?.input?.divinationTime, 'result.data.input.divinationTime'));
  assertSavedSnapshotMatch(saved?.input, source, '卜卦盘面与保存的起卦时刻资料不一致。');
  const expected = calculateHoraryData(source);
  assertSavedSnapshotMatch(data, expected, '卜卦盘面与保存资料或当前起卦口径不一致，请重新排盘。', 1e-9);
  return renderHoraryPrompt(expected, input.question, input.prompt);
}
