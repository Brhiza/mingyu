import { civilDateAtReference } from '../shared/civil-time';
import type { RuntimeContext } from '../../runtime-context';
import type { z } from 'zod';
import type { baziIndependentInput, ziweiIndependentInput } from '../../schema';
import { isChinaHistoricalDstZone, resolveBirthClock } from '../birth-time';
import { assembleFullHecanResult } from './assemble';
import {
  DEFAULT_HECAN_SYSTEMS,
  HECAN_SYSTEM_MAP,
  normalizeHecanSystems,
  type HecanComputedEntry,
  type HecanOmittedEntry,
  type HecanPersonMeta,
  type HecanPromptPrefs,
  type HecanSystemId,
  type MultiHecanResult,
} from './meta';

type BaziBirthInput = NonNullable<z.output<typeof baziIndependentInput>['birth']>;
type ZiweiRulesInput = z.output<typeof ziweiIndependentInput>['rules'];

export interface FullHecanInput {
  question: string;
  birth: BaziBirthInput;
  gender?: 'male' | 'female';
  name?: string;
  location?: {
    latitude: number;
    longitude: number;
    locationName?: string;
  };
  systems?: readonly HecanSystemId[];
  referenceTime?: string;
  flowYear?: number | null;
  ziweiRules?: ZiweiRulesInput;
  includeClassics?: boolean;
  promptPrefs?: HecanPromptPrefs;
  currentTime?: string;
  missingLocationPolicy?: 'skip-coord-systems' | 'default-beijing';
}

function wholeSecondIsoNow(now?: string): string {
  const ts = now ? Date.parse(now) : Date.now();
  const base = Number.isFinite(ts) ? ts : Date.now();
  return new Date(Math.floor(base / 1000) * 1000).toISOString().replace('.000Z', 'Z');
}

function resolveBirthMetaForSuyaoAndSummary(birth: BaziBirthInput, locationName?: string): {
  solarYmd: { year: number; month: number; day: number; hour?: number; minute?: number; second?: number };
  timezone: number;
  timeZoneId?: string;
  personMeta: HecanPersonMeta['birth'];
} {
  const exactClock = birth.clock.kind === 'exact' ? birth.clock : null;
  const baseHour = exactClock ? exactClock.hour : 12;
  const baseMinute = exactClock ? exactClock.minute : 0;
  const baseSecond = exactClock ? (exactClock.second ?? 0) : 0;

  const resolved = resolveBirthClock({
    year: birth.year,
    month: birth.month,
    day: birth.day,
    hour: baseHour,
    minute: baseMinute,
    second: baseSecond,
    calendar: birth.calendar,
    leapMonth: birth.leapMonth,
    timezone: exactClock || !birth.timeZoneId ? birth.timezone : undefined,
    timeZoneId: birth.timeZoneId,
    timeStandard: birth.timeStandard,
    longitude: birth.longitude,
    applyChinaDst: birth.applyChinaDst,
  });

  return {
    solarYmd: {
      year: resolved.localTime.year,
      month: resolved.localTime.month,
      day: resolved.localTime.day,
      ...(exactClock
        ? {
            hour: resolved.localTime.hour,
            minute: resolved.localTime.minute,
            second: resolved.localTime.second,
          }
        : {}),
    },
    timezone: resolved.timezone,
    timeZoneId: 'usedChinaDstCorrection' in resolved && resolved.usedChinaDstCorrection &&
      isChinaHistoricalDstZone(birth.timeZoneId) ? undefined : birth.timeZoneId,
    personMeta: {
      calendar: birth.calendar,
      isLeapMonth: birth.leapMonth,
      year: birth.year,
      month: birth.month,
      day: birth.day,
      ...(exactClock
        ? {
            hour: exactClock.hour,
            minute: exactClock.minute,
          }
        : {
            timeLabel:
              birth.clock.kind === 'shichen'
                ? `时辰索引 ${birth.clock.index}`
                : '未知时辰',
          }),
      useTrueSolarTime: birth.timeStandard === 'true-solar',
      birthPlace: locationName,
    },
  };
}

/**
 * 纯后端全术数合参计算总入口（供 CLI / MCP / API / 单元测试直接调用，不依赖任何浏览器环境）。
 * 并行调度全量 8 项本命体系，并统一由第一性原理同源互证 plugins 与 5 层合参框架组装输出。
 */
export async function calculateFullHecan(
  input: FullHecanInput,
  context?: RuntimeContext,
): Promise<{
  result: MultiHecanResult;
  computedMap: Partial<Record<HecanSystemId, HecanComputedEntry>>;
  omitted: HecanOmittedEntry[];
}> {
  const selectedSystems = normalizeHecanSystems(input.systems ?? DEFAULT_HECAN_SYSTEMS);
  const flowYear =
    typeof input.flowYear === 'number' && Number.isInteger(input.flowYear)
      ? input.flowYear
      : null;
  const refIso = input.referenceTime ?? (flowYear
    ? `${flowYear}-06-15T12:00:00+08:00`
    : wholeSecondIsoNow(input.currentTime));
  // The two sky snapshots share an explicit instant. Annual-only requests
  // retain each technique's own anchor (Western July 1 and 七政立春).
  const skyReference = input.referenceTime ? { kind: 'instant' as const, at: input.referenceTime }
    : flowYear === null ? null : { kind: 'year' as const, year: flowYear };
  const nowIso = wholeSecondIsoNow(input.currentTime);
  const includeClassics = Boolean(input.includeClassics);
  const isExactClock = input.birth.clock.kind === 'exact';
  const hasExplicitLocation = Boolean(
    input.location
    && Number.isFinite(input.location.latitude)
    && Number.isFinite(input.location.longitude),
  );
  const missingLocationPolicy = input.missingLocationPolicy ?? 'skip-coord-systems';
  const coordRequiredSystems = new Set<HecanSystemId>(['astrolabe', 'qizheng', 'vedic']);
  const latitude = input.location?.latitude ?? 39.9042;
  const longitude = input.location?.longitude ?? input.birth.longitude ?? 116.4074;
  const effectiveLocationName = input.location?.locationName
    ?? (!hasExplicitLocation && missingLocationPolicy === 'default-beijing' ? '默认参考地（北京估算）' : undefined);
  const useTrueSolar = input.birth.timeStandard === 'true-solar';

  const resolvedMeta = resolveBirthMetaForSuyaoAndSummary(
    input.birth,
    effectiveLocationName,
  );
  const personMeta: HecanPersonMeta = {
    gender: input.gender,
    birth: resolvedMeta.personMeta,
  };

  const omitted: HecanOmittedEntry[] = [];
  const computable: HecanSystemId[] = [];

  for (const id of selectedSystems) {
    const meta = HECAN_SYSTEM_MAP.get(id);
    if (!meta) {
      omitted.push({ id, label: id, reason: '暂不支持该术数' });
      continue;
    }
    if (!isExactClock && meta.needsKnownTime) {
      omitted.push({ id, label: meta.label, reason: '未知时辰' });
      continue;
    }
    if (id === 'ziwei' && !input.gender) {
      omitted.push({ id, label: meta.label, reason: '需要提供性别' });
      continue;
    }
    if (!hasExplicitLocation && missingLocationPolicy === 'skip-coord-systems' && coordRequiredSystems.has(id)) {
      omitted.push({
        id,
        label: meta.label,
        reason: '缺少出生地经纬度（默认不套用北京坐标，可在设置中改为按默认出生地估算）',
      });
      continue;
    }
    computable.push(id);
  }

  const astroBirth = isExactClock
    ? {
        ...(input.name ? { name: input.name } : {}),
        ...(input.gender ? { gender: input.gender } : {}),
        year: resolvedMeta.solarYmd.year,
        month: resolvedMeta.solarYmd.month,
        day: resolvedMeta.solarYmd.day,
        hour: resolvedMeta.solarYmd.hour!,
        minute: resolvedMeta.solarYmd.minute!,
        second: resolvedMeta.solarYmd.second ?? 0,
        latitude,
        longitude,
        timezone: resolvedMeta.timezone,
        ...(resolvedMeta.timeZoneId ? { timeZoneId: resolvedMeta.timeZoneId } : {}),
        ...(effectiveLocationName ? { locationName: effectiveLocationName } : {}),
        ...(useTrueSolar ? { useTrueSolarTime: true } : {}),
      }
    : null;

  const computedMap: Partial<Record<HecanSystemId, HecanComputedEntry>> = {};

  const settled = await Promise.all(
    computable.map(async (sysId) => {
      const label = HECAN_SYSTEM_MAP.get(sysId)?.label ?? sysId;
      try {
        switch (sysId) {
          case 'bazi': {
            const { baziIndependent } = await import('../bazi');
            const payload = {
              question: input.question,
              birth: input.birth,
              ...(input.gender ? { gender: input.gender } : {}),
              ...(isExactClock && input.gender
                ? {
                    referenceTime: refIso,
                    ...(flowYear ? { timelineYear: flowYear } : {}),
                  }
                : {}),
              prompt: { includeClassics },
            };
            const res = await baziIndependent(
              payload as Parameters<typeof baziIndependent>[0],
              context,
            );
            return { ok: true as const, sysId, payload, res };
          }
          case 'ziwei': {
            const { ziweiIndependent } = await import('../ziwei');
            const payload = {
              question: input.question,
              birth: input.birth,
              gender: input.gender!,
              referenceTime: refIso,
              ...(input.ziweiRules ? { rules: input.ziweiRules } : {}),
              prompt: { includeClassics },
            };
            const res = await ziweiIndependent(
              payload as Parameters<typeof ziweiIndependent>[0],
            );
            return { ok: true as const, sysId, payload, res };
          }
          case 'qimen-lifetime': {
            const { qimenLifetime } = await import('../qimen-lifetime');
            const payload = {
              question: input.question,
              ...(input.name ? { name: input.name } : {}),
              birth: {
                year: resolvedMeta.solarYmd.year,
                month: resolvedMeta.solarYmd.month,
                day: resolvedMeta.solarYmd.day,
                hour: resolvedMeta.solarYmd.hour!,
                minute: resolvedMeta.solarYmd.minute!,
                second: resolvedMeta.solarYmd.second ?? 0,
                timezone: resolvedMeta.timezone,
                ...(resolvedMeta.timeZoneId ? { timeZoneId: resolvedMeta.timeZoneId } : {}),
                ...(useTrueSolar
                  ? { timeStandard: 'true-solar' as const, longitude }
                  : {}),
              },
              ...(input.gender
                ? { gender: input.gender, stagePolicy: { model: 'decadalGanzhi' as const } }
                : {}),
              prompt: { includeClassics },
            };
            const res = await qimenLifetime(
              payload as Parameters<typeof qimenLifetime>[0],
              nowIso,
            );
            return { ok: true as const, sysId, payload, res };
          }
          case 'astrolabe': {
            const { astrolabeIndependent } = await import('../astrolabe');
            const payload = {
              question: input.question,
              birth: astroBirth!,
              ...(skyReference
                ? {
                    flow: {
                      reference: skyReference,
                      techniques: [
                        'transit',
                        'solar-return',
                        'secondary',
                        'solar-arc',
                        'profection',
                        'zodiacal-releasing',
                        'firdaria',
                      ] as const,
                    },
                  }
                : {}),
              prompt: { includeClassics },
            };
            const res = await astrolabeIndependent(
              payload as Parameters<typeof astrolabeIndependent>[0],
              context,
            );
            return { ok: true as const, sysId, payload, res };
          }
          case 'qizheng': {
            const { qizheng } = await import('../qizheng');
            const payload = {
              question: input.question,
              birth: {
                year: resolvedMeta.solarYmd.year,
                month: resolvedMeta.solarYmd.month,
                day: resolvedMeta.solarYmd.day,
                hour: resolvedMeta.solarYmd.hour!,
                minute: resolvedMeta.solarYmd.minute!,
                second: resolvedMeta.solarYmd.second ?? 0,
                latitude,
                longitude,
                timezone: resolvedMeta.timezone,
                ...(resolvedMeta.timeZoneId ? { timeZoneId: resolvedMeta.timeZoneId } : {}),
                ...(useTrueSolar ? { timeStandard: 'true-solar' as const } : {}),
              },
              ...(skyReference
                ? {
                    ...(input.gender ? { gender: input.gender } : {}),
                    flow: skyReference,
                  }
                : {}),
              prompt: { includeClassics },
            };
            const res = await qizheng(payload as Parameters<typeof qizheng>[0]);
            return { ok: true as const, sysId, payload, res };
          }
          case 'vedic': {
            const { vedic } = await import('../vedic');
            const payload = {
              question: input.question,
              birth: astroBirth!,
              referenceTime: refIso,
              prompt: { includeClassics },
            };
            const res = await vedic(
              payload as Parameters<typeof vedic>[0],
              nowIso,
            );
            return { ok: true as const, sysId, payload, res };
          }
          case 'suyao': {
            const { suyao } = await import('../suyao');
            const referenceDate = civilDateAtReference(refIso, {
              timezone: resolvedMeta.timezone, timeZoneId: input.birth.timeZoneId,
            });
            const payload = {
              question: input.question,
              person1: {
                ...(input.name ? { name: input.name } : {}),
                year: resolvedMeta.solarYmd.year,
                month: resolvedMeta.solarYmd.month,
                day: resolvedMeta.solarYmd.day,
                ...(isExactClock
                  ? {
                      hour: resolvedMeta.solarYmd.hour,
                      minute: resolvedMeta.solarYmd.minute,
                      second: resolvedMeta.solarYmd.second,
                    }
                  : {}),
                ...(!resolvedMeta.timeZoneId || isExactClock ? { timezone: resolvedMeta.timezone } : {}),
                ...(resolvedMeta.timeZoneId ? { timeZoneId: resolvedMeta.timeZoneId } : {}),
              },
              currentTime: refIso,
              ...(flowYear || input.referenceTime ? { targetDate: referenceDate } : {}),
              prompt: { includeClassics },
            };
            const res = await suyao(payload as Parameters<typeof suyao>[0]);
            return { ok: true as const, sysId, payload, res };
          }
          case 'human-design': {
            const { humanDesign } = await import('../human-design');
            const payload = {
              question: input.question,
              birth: astroBirth!,
              referenceTime: refIso,
            };
            const res = await humanDesign(payload as Parameters<typeof humanDesign>[0]);
            return { ok: true as const, sysId, payload, res };
          }
        }
      } catch (err) {
        return {
          ok: false as const,
          sysId,
          label,
          reason: err instanceof Error ? err.message : '计算失败',
        };
      }
    }),
  );

  for (const item of settled) {
    if (item.ok) {
      computedMap[item.sysId] = {
        systemId: item.sysId,
        payload: item.payload as Record<string, unknown>,
        result: item.res as HecanComputedEntry['result'],
      };
    } else {
      omitted.push({ id: item.sysId, label: item.label, reason: item.reason });
    }
  }

  const result = assembleFullHecanResult({
    person: personMeta,
    selectedSystems,
    computedMap,
    omitted,
    question: input.question,
    options: {
      flowYear,
      includeClassics,
      promptPrefs: input.promptPrefs,
    },
  });

  return { result, computedMap, omitted };
}
