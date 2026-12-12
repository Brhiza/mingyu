import timeReverseOptions from './time-reverse-options.json';
import { enrichPlaceCoordinates, ensureCaseLocationResolverLoaded, type PersonalCase } from './case-codec';
import { bindTimeReverseTarget, type TimeReverseTarget } from './time-reverse-target';

import type { TimeReverseCandidateItem } from './time-reverse-candidates';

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
export type ClueGroup = readonly [label: string, ...parts: CluePart[]];

export const PROFILE_CLUES = [
  ['身高体态与外貌特征', ['bodyBuild', '体型偏'], ['appearanceFeature', '特点为']],
  ['外在印象与真实内心', ['firstImpression', '给人第一印象偏「', '」'], ['innerSelf', '私下真实内心偏「', '」']],
  ['从小偏弱或易不适部位', ['healthWeakness']],
  ['家庭排行与六亲缘分', ['siblingRank', '家中排行'], ['parentsRelation', '早年与父母关系偏「', '」']],
] as const satisfies readonly ClueGroup[];

export const MILESTONE_CLUES = [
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

export const CUSTOM_CLUE = ['补充大事记', ['when', '时间 '], ['event', '事件「', '」'], ['impact', '影响：']] as const;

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
