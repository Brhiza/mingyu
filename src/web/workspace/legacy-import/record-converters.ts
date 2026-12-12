import { methodIds, methodLabels } from '../../../method-meta';
import { decodeCompatibilityRecord, type CompatibilityRecord } from '../case-codec';
import type { DivinationRecord } from '../divination-codec';
import { LEGACY_V1_COMPAT_KEY, asLegacyObject, parseLegacyJson } from '../legacy-sydf-keys';
import { finalizeLegacyPersonalCase } from './case-converters';
import { safeGet, sanitizeV1TimeZoneFields, toIsoTimestamp } from './storage-helpers';

const CUSTOM_ORACLE_ID = 'custom-oracle';
const CUSTOM_ORACLE_LABEL = '时月神谕';

const LEGACY_HISTORY_ALIASES = new Map([
  ['daily', 'fortune'],
  ['shiyue-oracle', CUSTOM_ORACLE_ID],
  ['huangji', 'huangji-jingshi'],
  ['wuyun', 'wuyun-liuqi'],
]);

const LEGACY_HISTORY_LABELS = new Map<string, string>([
  [CUSTOM_ORACLE_ID, CUSTOM_ORACLE_LABEL],
  ['kongming', '孔明神数'],
]);

const SUPPORTED_LEGACY_HISTORY_METHODS = new Set<string>([...methodIds, CUSTOM_ORACLE_ID, 'kongming']);

const LEGACY_TOP_LEVEL_INPUT_KEYS = [
  'spreadId', 'cardIds', 'instantType', 'timeStandard', 'timeBasis',
  'date', 'time', 'year', 'month', 'day', 'hour', 'minute', 'second',
  'locationName', 'longitude', 'latitude', 'timezone',
] as const;

export function convertV1CompatRecord(raw: unknown): CompatibilityRecord | null {
  const obj = asLegacyObject(raw);
  const input = asLegacyObject(obj?.input);
  const id = typeof obj?.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
  if (!obj || !input || !id) return null;

  const updatedAt = toIsoTimestamp(obj.updatedAt) ?? '1970-01-01T00:00:00.000Z';
  const person1Input = {
    id: `${id}-p1`,
    name: typeof obj.primaryName === 'string' && obj.primaryName.trim() ? obj.primaryName.trim() : (typeof input.name === 'string' ? input.name : ''),
    gender: input.gender,
    generatedName: Boolean(obj.primaryNameGenerated),
    input,
    updatedAt,
  };
  const person2Input = {
    id: `${id}-p2`,
    name: typeof obj.partnerName === 'string' && obj.partnerName.trim() ? obj.partnerName.trim() : (typeof input.partnerName === 'string' ? input.partnerName : ''),
    gender: input.partnerGender,
    generatedName: Boolean(obj.partnerNameGenerated),
    dateType: input.partnerDateType,
    year: input.partnerYear,
    month: input.partnerMonth,
    day: input.partnerDay,
    isLeapMonth: input.partnerIsLeapMonth,
    timeIndex: input.partnerTimeIndex,
    birthHour: input.partnerBirthHour,
    birthMinute: input.partnerBirthMinute,
    birthSecond: input.partnerBirthSecond,
    birthPlace: input.partnerBirthPlace,
    birthLongitude: input.partnerBirthLongitude,
    birthLatitude: input.partnerBirthLatitude,
    useTrueSolarTime: input.partnerUseTrueSolarTime,
    birthReverseSource: input.partnerBirthReverseSource,
    updatedAt,
  };

  const chartType = input.chartType === 'ziwei' ? 'ziwei-synastry'
    : input.chartType === 'astrolabe' ? 'astrolabe-synastry'
      : 'bazi-synastry';

  return decodeCompatibilityRecord({
    id,
    type: 'compatibility',
    name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : `${person1Input.name || '甲方'} × ${person2Input.name || '乙方'}`,
    primaryName: person1Input.name || '命主一',
    partnerName: person2Input.name || '命主二',
    person1: sanitizeV1TimeZoneFields({ ...person1Input, input: sanitizeV1TimeZoneFields(input) }),
    person2: sanitizeV1TimeZoneFields(person2Input),
    method: chartType,
    pinned: Boolean(obj.pinned),
    createdAt: updatedAt,
    updatedAt,
  }, true);
}

export function collectLegacyCompatibility(storage: Storage): { records: CompatibilityRecord[]; invalidCount: number } {
  const rawList = parseLegacyJson<unknown>(safeGet(storage, LEGACY_V1_COMPAT_KEY));
  if (!Array.isArray(rawList) || rawList.length === 0) return { records: [], invalidCount: 0 };
  const records: CompatibilityRecord[] = [];
  let invalidCount = 0;
  for (const row of rawList) {
    const converted = convertV1CompatRecord(row);
    if (!converted) {
      invalidCount += 1;
      continue;
    }
    const person1 = finalizeLegacyPersonalCase(converted.person1, '甲方出生资料');
    const person2 = finalizeLegacyPersonalCase(converted.person2, '乙方出生资料');
    if (!person1 || !person2) {
      invalidCount += 1;
      continue;
    }
    records.push({ ...converted, person1, person2 });
  }
  return { records, invalidCount };
}

function legacySummaryTitle(obj: Record<string, unknown>, resultObj?: Record<string, unknown>): string | undefined {
  const original = asLegacyObject(resultObj?.data) ?? resultObj;
  const candidates = [
    obj.summaryTitle,
    original?.originalName,
    asLegacyObject(original?.mainHexagram)?.name,
    original?.title,
    original?.patternName,
    asLegacyObject(resultObj?.summary)?.title,
    resultObj?.summary,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === 'string') {
      const firstLine = candidate.trim().split('\n')[0]?.trim();
      if (firstLine) return firstLine;
    }
  }
  return undefined;
}

function buildLegacyInputJson(obj: Record<string, unknown>): string {
  if (typeof obj.inputJson === 'string' && obj.inputJson.trim()) return obj.inputJson;
  const rawInput = asLegacyObject(obj.inputJson) ?? asLegacyObject(obj.input) ?? asLegacyObject(obj.draft);
  if (rawInput) return JSON.stringify(rawInput);
  const extracted: Record<string, unknown> = {};
  for (const key of LEGACY_TOP_LEVEL_INPUT_KEYS) {
    if (obj[key] !== undefined) extracted[key] = obj[key];
  }
  return Object.keys(extracted).length > 0 ? JSON.stringify(extracted) : '{}';
}

export function convertLegacyHistoryRow(raw: unknown) {
  const obj = asLegacyObject(raw);
  const id = typeof obj?.id === 'string' ? obj.id.trim() : '';
  if (!obj || !id) return null;
  const method = [obj.kind, obj.method, obj.requestedMethod, obj.instantType, obj.type].flatMap((value) => {
    if (typeof value !== 'string') return [];
    const kind = value.trim();
    const mapped = LEGACY_HISTORY_ALIASES.get(kind) ?? kind;
    return SUPPORTED_LEGACY_HISTORY_METHODS.has(mapped) ? [mapped] : [];
  })[0];
  if (!method) return null;
  const methodLabel =
    (typeof obj.methodLabel === 'string' && obj.methodLabel.trim()) ||
    LEGACY_HISTORY_LABELS.get(method) ||
    (methodLabels as Record<string, string>)[method] ||
    method;
  const isoTime = toIsoTimestamp(obj.createdAt) ?? toIsoTimestamp(obj.timestamp) ?? toIsoTimestamp(obj.updatedAt) ?? '1970-01-01T00:00:00.000Z';
  const question = (typeof obj.question === 'string' && obj.question.trim()) || `${methodLabel}排盘`;
  const resultObj = asLegacyObject(obj.result);
  const summaryTitle = legacySummaryTitle(obj, resultObj);
  const notice = '旧版原盘快照，仅作历史存档回看。';
  const recordType = obj.type === 'instant' ? 'instant' : 'divination';
  const instantType = typeof obj.instantType === 'string' &&
    (['bazi', 'ziwei', 'bazi-ziwei', 'astrolabe', 'qizheng'] as const).includes(obj.instantType as NonNullable<DivinationRecord['instantType']>)
    ? obj.instantType as NonNullable<DivinationRecord['instantType']>
    : undefined;
  const timeStandard = obj.timeStandard === 'true-solar' || obj.timeBasis === 'trueSolar'
    ? 'true-solar'
    : obj.timeStandard === 'beijing'
      ? 'beijing'
      : undefined;

  return {
    id,
    type: recordType,
    method,
    methodLabel,
    ...(instantType ? { instantType } : {}),
    ...(timeStandard ? { timeStandard } : {}),
    question,
    ...(summaryTitle ? { summaryTitle } : {}),
    ...(typeof obj.caseId === 'string' && obj.caseId.trim() ? { caseId: obj.caseId.trim() } : {}),
    inputJson: buildLegacyInputJson(obj),
    pinned: Boolean(obj.pinned),
    createdAt: isoTime,
    updatedAt: toIsoTimestamp(obj.updatedAt) ?? isoTime,
    result: {
      summary: {
        title: summaryTitle || methodLabel,
        lines: [notice, `占问：${question}`, `时间：${isoTime}`],
      },
      prompt: {
        text: [
          `【旧版记录回放 · ${methodLabel}】`,
          notice,
          `所问：${question}`,
          `记录时间：${isoTime}`,
          ...(summaryTitle ? [`摘要：${summaryTitle}`] : []),
          `原始快照：\n${JSON.stringify(obj, null, 2)}`,
        ].join('\n'),
      },
    },
  } satisfies DivinationRecord & { result: Record<string, unknown> };
}
