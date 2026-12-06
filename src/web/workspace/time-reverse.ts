import timeReverseOptions from './time-reverse-options.json';
import { EARTHLY_BRANCHES } from '../../systems/shared/ganzhi-constants';
import { BIRTH_TIME_OPTIONS, enrichPlaceCoordinates, ensureCaseLocationResolverLoaded, type PersonalCase, type TimeReverseBirthRange } from './case-codec';
import { candidateMidpointTimestamp, resolveTimeReverseMidpoint } from './case-birth-validation';
import { LunarDay } from 'tyme4ts';
import { validateCivilDate } from '../../systems/shared/fixed-offset-time';
import type { calculateUnknownBaziTime } from '../../systems/bazi/unknown-time';
import type { calculateZiweiCandidateData } from '../../systems/ziwei';
import { applyGlobalRulesToPayload, loadGlobalRules } from '../web-settings';
import { runCalculateInBackground } from '../../workers/calc-runner';
import { bindTimeReverseTarget, type TimeReverseTarget } from './time-reverse-target';

type ReversePlace = Pick<Partial<PersonalCase>,
  'longitude' | 'latitude' | 'timezone' | 'timeZoneId' |
  'provinceId' | 'provinceName' | 'cityId' | 'cityName' | 'districtId' | 'districtName'>;

export interface TimeReverseKnownInfo extends ReversePlace, TimeReverseTarget {
  name: string;
  gender: '' | 'male' | 'female';
  calendar: 'solar' | 'lunar';
  isLeapMonth: boolean;
  year: string;
  month: string;
  day: string;
  birthPlace: string;
  useTrueSolarTime?: boolean;
  fuzzyTimeSlot: string;
  fuzzyHourFrom: string;
  fuzzyHourTo: string;
  birthMemory: string;
  selectedCandidate?: TimeReverseCandidateItem;
}

type CluePart =
  | readonly [field: string, prefix?: string, suffix?: string]
  | { readonly when: string; readonly event: string; readonly fallback: string; readonly prefix?: string; readonly suffix?: string };
type ClueGroup = readonly [label: string, ...parts: CluePart[]];

const PROFILE_CLUES = [
  ['身高体态与外貌特征', ['bodyBuild', '体型偏'], ['appearanceFeature', '特点为']],
  ['外在印象与真实内心', ['firstImpression', '给人第一印象偏「', '」'], ['innerSelf', '私下真实内心偏「', '」']],
  ['从小偏弱或易不适部位', ['healthWeakness']],
  ['家庭排行与六亲缘分', ['siblingRank', '家中排行'], ['parentsRelation', '早年与父母关系偏「', '」']],
] as const satisfies readonly ClueGroup[];

const MILESTONE_CLUES = [
  ['学业与考学', ['studyWhen', '约 '], ['studyResult', '经历「', '」'], ['studyMajor', '专业/方向偏「', '」']],
  ['职业与事业变动',
    ['careerStartWhen', '约 ', ' 开始入行/工作'],
    { when: 'careerChangeWhen', event: 'careerChangeEvent', fallback: '重要职场变动', prefix: '发生过「', suffix: '」' },
    ['careerField', '行业/岗位偏「', '」'],
  ],
  ['感情与婚姻',
    ['loveWhen', '约 ', ' 有过刻骨感情'],
    { when: 'marriageWhen', event: 'marriageStatus', fallback: '情感重要转折' },
    ['partnerTraits', '伴侣特征偏「', '」'],
  ],
  ['明显顺财/进账节点', ['wealthGoodWhen', '约 '], ['wealthGoodReason', '缘由：']],
  ['明显破财/经济压力节点', ['wealthBadWhen', '约 '], ['wealthBadReason', '缘由：']],
  ['置业与安居变动', ['propertyWhen', '约 '], ['propertyEvent', '事件：']],
  ['健康与意外/至亲变故', ['healthWhen', '约 '], ['healthType', '类型：'], ['healthDetail', '详情：']],
  ['离乡求学/外地发展', ['moveWhen', '约 ', ' 离开老家'], ['moveDirection', '方向大致在老家的「', '」']],
  ['贵人提携或官非是非',
    ['helperWhen', '约 ', ' 遇关键贵人相助'],
    { when: 'disputeWhen', event: 'disputeType', fallback: '是非纠纷', prefix: '遭遇「', suffix: '」' },
  ],
  ['近两三年真实体感', ['recentTrend', '主线感受偏「', '」'], ['recentEvent', '典型事件：']],
] as const satisfies readonly ClueGroup[];

const CUSTOM_CLUE = ['补充大事记', ['when', '时间 '], ['event', '事件「', '」'], ['impact', '影响：']] as const;

type PartKeys<Part extends CluePart> = Part extends { when: infer When extends string; event: infer Event extends string }
  ? When | Event
  : Part extends readonly [infer Field extends string, ...unknown[]] ? Field : never;
type GroupKeys<Group extends ClueGroup> = Group extends readonly [string, ...infer Parts extends CluePart[]]
  ? PartKeys<Parts[number]>
  : never;
type ClueFields<Groups extends readonly ClueGroup[]> = Record<GroupKeys<Groups[number]>, string>;

export interface TimeReverseProfileInfo extends ClueFields<typeof PROFILE_CLUES> {}

export interface TimeReverseCustomMilestone extends ClueFields<readonly [typeof CUSTOM_CLUE]> {
  id: string;
}

export interface TimeReverseMilestones extends ClueFields<typeof MILESTONE_CLUES> {
  customMilestones: TimeReverseCustomMilestone[];
}

function clueKeys([, ...parts]: ClueGroup): string[] {
  return parts.flatMap((part) => 'when' in part ? [part.when, part.event] : [part[0]]);
}

const MILESTONE_FIELDS = MILESTONE_CLUES.map(clueKeys);

function emptyClues<Groups extends readonly ClueGroup[]>(groups: Groups): ClueFields<Groups> {
  return Object.fromEntries(groups.flatMap(clueKeys).map((key) => [key, ''])) as ClueFields<Groups>;
}

export interface TimeReverseDraft {
  known: TimeReverseKnownInfo;
  profile: TimeReverseProfileInfo;
  milestones: TimeReverseMilestones;
  extraNote: string;
}

export interface TimeReverseCandidateItem extends TimeReverseTarget {
  birthRange: TimeReverseBirthRange;
  civilOffset: number;
  shichenIndex: number;
  shichenLabel: string;
  timeWindow: string;
  pillarsText: string;
  hourPillar: string;
  baziNote: string;
  ziweiNote: string;
}

export function buildTimeReverseCandidatePatch(candidate: TimeReverseCandidateItem): Partial<PersonalCase> {
  const { birthRange, shichenIndex } = candidate;
  const local = resolveTimeReverseMidpoint(birthRange);
  const pad = (value: number) => String(value).padStart(2, '0');
  return {
    calendar: 'solar',
    isLeapMonth: false,
    year: String(local.year),
    month: String(local.month),
    day: String(local.day),
    birthHour: pad(local.hour),
    birthMinute: pad(local.minute),
    birthSecond: pad(local.second),
    birthTimeKind: 'candidate-midpoint',
    timeIndex: shichenIndex,
    timezone: local.timezone,
    timeZoneId: birthRange.timeZoneId,
    useTrueSolarTime: birthRange.timeStandard === 'true-solar',
    timeReverseBirthRange: birthRange,
  };
}

export interface TimeReverseCandidatesResult extends TimeReverseTarget {
  solarDate: string;
  calendarNote: string;
  candidates: TimeReverseCandidateItem[];
  known?: TimeReverseKnownInfo;
  error?: string;
}

export const FUZZY_TIME_SLOTS: readonly string[] = timeReverseOptions.slots;

export const TIME_REVERSE_CHIPS: { readonly [Key in keyof typeof timeReverseOptions.chips]: readonly string[] } = timeReverseOptions.chips;

export function timeReversePlacePatch(birthPlace: string, place?: ReversePlace): ReversePlace & { birthPlace: string } {
  return {
    birthPlace: birthPlace.trim(),
    longitude: place?.longitude, latitude: place?.latitude,
    timezone: place?.timezone, timeZoneId: place?.timeZoneId,
    provinceId: place?.provinceId, provinceName: place?.provinceName,
    cityId: place?.cityId, cityName: place?.cityName,
    districtId: place?.districtId, districtName: place?.districtName,
  };
}

export async function resolveTimeReverseKnownPlace(known: TimeReverseKnownInfo): Promise<TimeReverseKnownInfo> {
  if (!known.birthPlace.trim()) return known;
  await ensureCaseLocationResolverLoaded();
  const { longitude, latitude, timezone, timeZoneId, provinceName, cityName, districtName } = enrichPlaceCoordinates(timeReversePlacePatch(known.birthPlace, known));
  return { ...known, longitude, latitude, timezone, timeZoneId, provinceName, cityName, districtName };
}

export function createEmptyTimeReverseDraft(person?: Partial<PersonalCase>): TimeReverseDraft {
  const calendar: 'solar' | 'lunar' =
    person && person.calendar === 'lunar' ? 'lunar' : 'solar';
  return {
    known: {
      ...bindTimeReverseTarget(person),
      name: person?.name?.trim() ?? '',
      gender: person?.gender === 'male' || person?.gender === 'female' ? person.gender : '',
      calendar,
      isLeapMonth: calendar === 'lunar' ? Boolean(person?.isLeapMonth) : false,
      year: person?.year?.trim() ?? '',
      month: person?.month?.trim() ?? '',
      day: person?.day?.trim() ?? '',
      ...timeReversePlacePatch(person?.birthPlace ?? '', person),
      useTrueSolarTime: person?.useTrueSolarTime,
      fuzzyTimeSlot: '',
      fuzzyHourFrom: '',
      fuzzyHourTo: '',
      birthMemory: '',
    },
    profile: emptyClues(PROFILE_CLUES),
    milestones: { ...emptyClues(MILESTONE_CLUES), customMilestones: [] },
    extraNote: '',
  };
}

export function countFilledTimeReverseClues(draft: TimeReverseDraft): number {
  const { known, profile, milestones: { customMilestones, ...milestones }, extraNote } = draft;
  const filled = (value: unknown) => typeof value === 'string' && Boolean(value.trim());
  const fields: Readonly<Record<string, string>> = milestones;
  const separate = [known.gender, known.birthPlace, known.birthMemory, known.fuzzyTimeSlot, ...Object.values(profile), extraNote];
  return separate.filter(filled).length +
    Number([known.year, known.month, known.day].every(filled)) +
    Number([known.fuzzyHourFrom, known.fuzzyHourTo].some(filled)) +
    MILESTONE_FIELDS.filter((group) => group.some((key) => filled(fields[key]))).length +
    customMilestones.filter(({ when, event, impact }) => [when, event, impact].some(filled)).length;
}

function readKnownDate({ year, month, day }: TimeReverseKnownInfo) {
  return { year: Number(year.trim()), month: Number(month.trim()), day: Number(day.trim()) };
}

export function hasValidBirthDateForCandidates(known: TimeReverseKnownInfo): boolean {
  const { year, month, day } = readKnownDate(known);
  if (![year, month, day].every(Number.isInteger) || year < 1900 || year > 2100 ||
      month < 1 || month > 12 || day < 1 || day > 31) return false;
  try {
    if (known.calendar === 'lunar') LunarDay.fromYmd(year, known.isLeapMonth ? -month : month, day).getSolarDay();
    else validateCivilDate({ year, month, day });
    return true;
  } catch {
    return false;
  }
}

type BaziCandidates = Awaited<ReturnType<typeof calculateUnknownBaziTime>>;
type ZiweiCandidate = Pick<BaziCandidates['segments'][number], 'startTimestamp' | 'endTimestamp'> & {
  chart: Awaited<ReturnType<typeof calculateZiweiCandidateData>>;
};

function formatHm(hour: number, minute: number): string {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export async function computeTimeReverseCandidates(
  input: TimeReverseKnownInfo,
  signal?: AbortSignal,
): Promise<TimeReverseCandidatesResult | null> {
  signal?.throwIfAborted();
  if (!hasValidBirthDateForCandidates(input)) return null;
  const known = await resolveTimeReverseKnownPlace(input);
  signal?.throwIfAborted();
  const { targetCaseId, targetCaseUpdatedAt } = known;
  const target = { targetCaseId, targetCaseUpdatedAt };

  const { year, month, day } = readKnownDate(known);
  const hasPlaceCoords = typeof known.longitude === 'number' && Number.isFinite(known.longitude);
  const zone = known.timeZoneId ? { timeZoneId: known.timeZoneId } : { timezone: known.timezone ?? 8 };
  const timeBasis = known.useTrueSolarTime !== false && hasPlaceCoords
    ? { timeStandard: 'true-solar' as const, longitude: known.longitude }
    : { timeStandard: 'civil' as const };
  const rules = loadGlobalRules();
  const baseBirth: Record<string, unknown> = {
    year,
    month,
    day,
    calendar: known.calendar,
    ...(known.calendar === 'lunar' ? { leapMonth: known.isLeapMonth } : {}),
    clock: { kind: 'unknown' },
    ...zone,
    ...timeBasis,
  };

  const calculate = (method: 'bazi' | 'ziwei', gender: TimeReverseKnownInfo['gender']) => {
    const payload = applyGlobalRulesToPayload(method, {
      birth: baseBirth,
      ...(gender ? { gender } : {}),
      question: '未知时辰候选对照',
    }, false, rules);
    return runCalculateInBackground(method, payload, { promptGuidance: rules.prompt, signal });
  };

  try {
    const baziRes = await calculate('bazi', known.gender) as { data?: { unknown?: BaziCandidates } };
    const { segments = [], source } = baziRes.data?.unknown ?? {};
    signal?.throwIfAborted();
    if (!segments.length) return null;

    let ziweiCandidates: ZiweiCandidate[] = [];
    try {
      const ziweiRes = await calculate('ziwei', known.gender || 'male') as {
        data?: { unknown?: { candidates?: ZiweiCandidate[] } };
      };
      ziweiCandidates = ziweiRes.data?.unknown?.candidates ?? [];
    } catch {
      // A failed 紫微 calculation still leaves the 八字 candidates available.
    }
    signal?.throwIfAborted();

    const candidates: TimeReverseCandidateItem[] = segments.map((seg) => {
      const branchIndex = EARTHLY_BRANCHES.findIndex((branch) => branch === seg.pillars.hour.ganZhi[1]);
      const shichenIdx = branchIndex === 0 && seg.localStart.hour >= 12 ? 12 : Math.max(0, branchIndex);
      const optionMeta = BIRTH_TIME_OPTIONS[shichenIdx];
      const offsetHours = typeof seg.timezone === 'number' ? seg.timezone : 8;
      const endLocal = new Date(seg.endTimestamp - 1000 + offsetHours * 3600_000);
      const start = formatHm(seg.localStart.hour, seg.localStart.minute);
      const timeWindow = optionMeta ? `${start}–${formatHm(endLocal.getUTCHours(), endLocal.getUTCMinutes())}` : start;
      const { pillars } = seg;
      const pillarsText = [pillars.year, pillars.month, pillars.day, pillars.hour].map(({ ganZhi }) => ganZhi).join(' ');
      const fav = seg.usefulGod?.favorableWuxing?.join('、') || '待判';
      const unfav = seg.usefulGod?.unfavorableWuxing?.join('、') || '待判';
      const baziNote = `旺衰${seg.strength?.status ?? '待核'} · ${seg.ordinaryPattern?.candidate ?? '格局待核'} · 喜${fav}/忌${unfav}`;

      const middle = candidateMidpointTimestamp(seg.startTimestamp, seg.endTimestamp);
      const matchedZw = ziweiCandidates.find((z) => z.startTimestamp <= middle && middle < z.endTimestamp);
      let ziweiNote = '';
      if (matchedZw) {
        const natal = matchedZw.chart.natal;
        const ming = natal.palaces.find((p) => p.name === '命宫');
        const opposite = ming ? natal.palaces[(ming.index + 6) % 12] : undefined;
        const formatStars = (stars: Array<{ name: string; mutagen?: string }>) =>
          stars.map((s) => `${s.name}${s.mutagen ? `化${s.mutagen}` : ''}`).join('、');
        const mingStars = ming?.majorStars.length
          ? formatStars(ming.majorStars)
          : opposite?.majorStars.length
            ? `空宫(借${formatStars(opposite.majorStars)})`
            : '无主星';
        ziweiNote = `命宫${natal.soulBranch}[${mingStars}] · 身宫${natal.bodyBranch} · ${natal.fiveElementsClass}`;
      }

      return {
        ...target,
        birthRange: {
          startTimestamp: seg.startTimestamp,
          endTimestamp: seg.endTimestamp,
          endExclusive: true,
          ...zone,
          ...timeBasis,
        },
        civilOffset: offsetHours,
        shichenIndex: shichenIdx,
        shichenLabel: branchIndex === 0 && timeBasis.timeStandard === 'true-solar' ? '子时' : optionMeta?.label ?? `时辰${shichenIdx}`,
        timeWindow,
        pillarsText,
        hourPillar: seg.pillars.hour.ganZhi,
        baziNote,
        ziweiNote,
      };
    });

    const dateLabel = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const calendarLabel = known.calendar === 'lunar' ? `农历${known.isLeapMonth ? '闰' : ''}${month}月${day}日` : `公历 ${dateLabel}`;
    const basisLabel = hasPlaceCoords ? `（按出生地 ${known.birthPlace || ''} 经度校正真太阳时）` : '（按民用钟表时间）';
    return { ...target, solarDate: source?.solarDate ?? dateLabel, calendarNote: calendarLabel + basisLabel, candidates, known };
  } catch (err) {
    signal?.throwIfAborted();
    return {
      ...target, solarDate: '', calendarNote: '', candidates: [],
      error: err instanceof Error ? err.message : '未能生成候选对照表',
    };
  }
}

function renderClue([label, ...parts]: ClueGroup, fields: Readonly<Record<string, string>>): string[] {
  const values = parts.flatMap((part) => {
    if ('when' in part) {
      const { when, event, fallback, prefix = '', suffix = '' } = part;
      const date = fields[when].trim();
      const detail = fields[event].trim();
      return date || detail ? [`${date ? `${date} ` : ''}${prefix}${detail || fallback}${suffix}`] : [];
    }
    const [field, prefix = '', suffix = ''] = part;
    const value = fields[field].trim();
    return value ? [`${prefix}${value}${suffix}`] : [];
  });
  return values.length ? [`- ${label}：${values.join('；')}`] : [];
}

export function buildTimeReversePrompt(
  draft: TimeReverseDraft,
  candidatesResult?: TimeReverseCandidatesResult | null,
): string {
  const { known, profile, milestones, extraNote } = draft;

  const [year, month, day] = [known.year, known.month, known.day].map((value) => value.trim());
  const calendar = known.calendar === 'lunar' ? `农历${known.isLeapMonth ? '闰' : ''}` : '公历';
  const date = year || month || day
    ? `${calendar} ${year ? year + '年' : '年份未填'}${month ? month + '月' : '月份未填'}${day ? day + '日' : '日期未填'}` : '';
  const [from, to] = [known.fuzzyHourFrom.trim(), known.fuzzyHourTo.trim()];
  const hour = (value: string) => value ? value + '点' : '不详';
  const knownLines = [
    ['称呼/姓名', known.name.trim()],
    ['性别', known.gender ? (known.gender === 'male' ? '男' : '女') : ''],
    ['出生日期', date],
    ['出生地点', known.birthPlace.trim()],
    ['模糊时段印象', known.fuzzyTimeSlot.trim()],
    ['大致钟点范围', from || to ? `约 ${hour(from)} 到 ${hour(to)} 之间` : ''],
    ['出生当天家人记忆细节', known.birthMemory.trim()],
  ].flatMap(([label, value]) => value ? [`- ${label}：${value}`] : []);

  const { customMilestones, ...milestoneFields } = milestones;
  const profileFields = { ...profile };
  const profileLines = PROFILE_CLUES.flatMap((group) => renderClue(group, profileFields));
  const milestoneLines = [
    ...MILESTONE_CLUES.flatMap((group) => renderClue(group, milestoneFields)),
    ...customMilestones.flatMap((item) => renderClue(CUSTOM_CLUE, { ...item })),
  ];

  const candidateSection =
    candidatesResult && candidatesResult.candidates.length > 0
      ? [
          `【本地排盘十二时辰候选对照（${candidatesResult.calendarNote}）】`,
          ...candidatesResult.candidates.map(
            (c, idx) =>
              `${idx + 1}. ${c.shichenLabel}（${c.timeWindow}）｜八字：${c.pillarsText}（${c.baziNote}）${c.ziweiNote ? `｜紫微：${c.ziweiNote}` : ''}`,
          ),
        ].join('\n')
      : '';

  const sections: string[] = [
    `【任务角色与目标】\n请作为同时精通传统八字命理（子平格局、十神体用、大运流年应期）与紫微斗数（三合宫位星情、四化飞星、大限流年定盘）的生时校正顾问。命主不知道自己的准确出生时辰，请根据下面提供的已知线索、外貌性格与已发生的人生重大节点，通过“现实事象 ↔ 命盘结构与岁运应期”的双向交叉校验，逆向推算最可能的出生时辰。`,
    `【已知出生线索】\n${knownLines.length ? knownLines.join('\n') : '（命主暂未提供明确出生年月日与地点，请结合下方性格体貌与重大节点先做特征归类，并指出最需要补充的出生时间边界。）'}`,
    `【外貌体貌、体质与性格底色】\n${profileLines.length ? profileLines.join('\n') : '（暂未填写外貌与性格线索。）'}`,
    `【已发生的人生重大节点】\n${milestoneLines.length ? milestoneLines.join('\n') : '（暂未填写过往重大事件节点。）'}`,
    candidateSection,
    extraNote.trim() ? `【命主特别补充与关注问题】\n${extraNote.trim()}` : '',
    `【定盘推演与回答要求】
1. 若上方已列出「十二时辰候选对照」，请逐段结合命主给出的模糊时段、外貌性格特征（如紫微命身宫主星外貌、八字时柱透干十神）以及重大事件发生年份的流年/大限应期，排除明显不符的时辰；若尚未提供完整出生日期，请先总结命盘倾向（如偏哪种命宫主星或日主喜忌/十神配置），并说明哪类时辰最贴近。
2. 给出【最可能的 1–3 个候选时辰排序】（注明优先级/匹配度），分别说明：① 命理匹配依据（哪些年份的事件、性格或体貌特征正好踩中该时辰的宫位/十神/四化）；② 仍存疑或需进一步核实的细节。
3. 请不要把推测直接当成 100% 确定结论，而是给出【2–4 个“一问定乾坤”的反推验证小问题】（例如用通俗白话问：“如果偏 A 时辰，某一年前后家里/感情/学业往往会有……请问当时是否发生过？”），方便命主继续通过追问把时辰锁定到唯一答案。
4. 全程用通俗易懂、条理清晰的简体中文解释，少堆砌生僻术语；如果涉及术语（如命宫、食伤、正官、化忌等），顺手用一句话白话解释其现实含义。`,
  ];

  return sections.filter(Boolean).join('\n\n');
}
