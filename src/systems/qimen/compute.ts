import type { z } from 'zod';
import { inputError } from '../../core/domain-error-base';
import type { qimenInput } from '../../schemas/index';
import { generateQimen } from './chart';
import { withQimenFeipanMode } from './layout';
import { qimenBirthSolarTermClock } from './jushu';
import { BEIJING_TIMEZONE_HOURS, createTimezoneOffsetReader } from '../shared/civil-time';
import { resolveTrueSolarDivinationClock } from '../shared/divination-clock';

type Settings = z.infer<typeof qimenInput>['qimen'];
export async function computeQimen(date: Date, settings: Settings, includeEvidence = true) {
  const feipanMode = settings?.method === 'feipan' ? settings.feipanMode : undefined;
  const generateChart = (clock: Date, reference?: Date, offsetMinutes = 480, timeZoneId?: string, termClock?: ReturnType<typeof qimenBirthSolarTermClock>) =>
    withQimenFeipanMode(feipanMode, () => generateQimen(clock, settings?.method, settings?.scope, settings?.juMethod, reference, offsetMinutes, timeZoneId, {
      evidence: includeEvidence, centerPalace: settings?.centerPalace, feipanMode, termClock,
    }));
  if (settings?.timeStandard === 'civil') {
    const offset = settings.timeZoneId ? createTimezoneOffsetReader(settings.timeZoneId)(date.getTime()) : settings.timezone;
    if (offset === undefined || !Number.isFinite(offset) || offset < -12 || offset > 14 ||
        (!settings.timeZoneId && Math.abs(offset * 60 - Math.round(offset * 60)) >= 1e-8)) {
      throw inputError('地方时区须在 UTC-12 至 UTC+14 之间，固定时区须为整分钟偏移。', 'qimen.timezone');
    }
    const offsetMinutes = settings.timeZoneId ? Math.round(offset * 3600) / 60 : Math.round(offset * 60);
    const data = generateChart(date, undefined, offsetMinutes, settings.timeZoneId);
    data.civilTime = settings.timeZoneId ? { timeZoneId: settings.timeZoneId } : { timezone: settings.timezone };
    return data;
  }
  if (settings?.timeStandard !== 'true-solar') return generateChart(date);
  if (settings.longitude === undefined) throw inputError('真太阳时必须提供经度。', 'qimen.longitude');
  const solar = (await resolveTrueSolarDivinationClock(date, settings))!;
  const termClock = settings.juMethod === 'zhirun' ? qimenBirthSolarTermClock(solar.correction.longitude, BEIJING_TIMEZONE_HOURS) : undefined;
  const data = generateChart(solar.effectiveDate, date, 480, undefined, termClock);
  data.timeContext = solar.timeContext;
  return data;
}
