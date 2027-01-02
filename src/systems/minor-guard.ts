import { completedCivilYears, daysInGregorianMonth, getCivilDateTimeAtFixedOffset, parseIsoTimestamp } from './shared/fixed-offset-time';
import { stripNegatedClauses, stripQuestionBackground } from './question-context';

export interface PartialBirthYmd {
  year: number;
  month?: number;
  day?: number;
}

export interface CivilYmd {
  year: number;
  month: number;
  day: number;
}

/** 统一未成年（<16岁）文本线索匹配：剔除误伤已婚/同学/满月天象/起运岁数的表达。 */
export const MINOR_TEXT_RE = /(?:新生儿|婴儿|宝宝|男宝|女宝|小孩|幼儿|幼童|儿童|少儿|小朋友|青少年|满月酒|百天宴|宝宝满月|婴儿满月|抓周|乳名|小名|小学生|初中生|幼儿园|学龄前|童限|未成年|(?<!\d)(?:[0-9]|1[0-5])\s*周?岁(?!起运|交运|行运|大运))/u;
const EXPLICIT_MINOR_SUBJECT_RE = /(?:未成年|儿童|幼儿|幼童|少儿|新生儿|婴儿|(?<!\d)(?:[0-9]|1[0-5])\s*周?岁(?!起运|交运|行运|大运))/u;

/** 按公历年月日计算实龄；缺失月日时按年份差回退。 */
export function computeExactAge(birth: PartialBirthYmd, ref: CivilYmd): number {
  const rawDelta = ref.year - birth.year;
  if (typeof birth.month !== 'number' || !Number.isInteger(birth.month) || birth.month < 1 || birth.month > 12) return rawDelta;
  const maxDay = daysInGregorianMonth(birth.year, birth.month);
  const birthDay = typeof birth.day === 'number' && Number.isInteger(birth.day) && birth.day >= 1 && birth.day <= maxDay ? birth.day : 1;
  return completedCivilYears({ year: birth.year, month: birth.month, day: birthDay }, ref);
}

/** 判断在指定公历参考日期下是否未满 threshold（默认 16）周岁。 */
export function isMinorAge(
  birth: PartialBirthYmd | undefined,
  ref: CivilYmd | undefined,
  threshold = 16,
): boolean {
  if (!birth || !ref || !Number.isFinite(birth.year) || !Number.isFinite(ref.year)) return false;
  if (ref.year < birth.year) return false;
  return computeExactAge(birth, ref) < threshold;
}

/** 从 ISO 时间字符串（优先保留自身偏移日期）或当前北京时间提取公历年月日。 */
export function civilYmdFromIso(iso: string | undefined, fallbackNow = true): CivilYmd | undefined {
  if (iso) {
    const trimmed = iso.trim();
    const localMatch = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s]|$)/u.exec(trimmed);
    if (localMatch && !/Z$/i.test(trimmed)) {
      const year = Number(localMatch[1]);
      const month = Number(localMatch[2]);
      const day = Number(localMatch[3]);
      if (month >= 1 && month <= 12 && day >= 1 && day <= daysInGregorianMonth(year, month)) {
        return { year, month, day };
      }
      return undefined;
    }
    const ts = parseIsoTimestamp(trimmed);
    if (Number.isFinite(ts)) {
      const civil = getCivilDateTimeAtFixedOffset(new Date(ts));
      return { year: civil.year, month: civil.month, day: civil.day };
    }
  }
  if (!fallbackNow) return undefined;
  const nowCivil = getCivilDateTimeAtFixedOffset(new Date());
  return { year: nowCivil.year, month: nowCivil.month, day: nowCivil.day };
}

function minorSubjectText(question: string) {
  const semantic = stripNegatedClauses(stripQuestionBackground(question));
  return /(?:起名|取名|核名|宝宝.*?(?:命|盘|运|八字|紫微))/u.test(semantic) ? semantic
    : semantic.replace(/(?:刚?生(?:了|过|完)?|怀(?:了|过|上)?|产后|带|养|有了?)\s*(?:小?宝宝|婴儿)/gu, '');
}

/** 先剥离【求测背景】与否定子句，再检测问题文本是否指向未成年人。 */
export function hasMinorTextCue(question: string): boolean {
  return !!question && MINOR_TEXT_RE.test(minorSubjectText(question));
}

/** 统一未成年判定：已知出生实龄优先；全部已知成人时仅在明确指代未成年第三方且无自称成年时才覆写。 */
export function resolveIsMinor(opts: {
  births?: readonly (PartialBirthYmd | undefined)[];
  birth?: PartialBirthYmd;
  ref?: CivilYmd;
  question?: string;
  threshold?: number;
}): boolean {
  const threshold = opts.threshold ?? 16;
  const births = (opts.births ?? (opts.birth ? [opts.birth] : [])).filter(
    (b): b is PartialBirthYmd => Boolean(b && Number.isFinite(b.year)),
  );
  if (births.length && opts.ref && Number.isFinite(opts.ref.year)) {
    if (births.some((b) => isMinorAge(b, opts.ref!, threshold))) return true;
    if (!opts.question) return false;
    const semantic = minorSubjectText(opts.question);
    if (/(?:我\s*(?:今年|自己|本人)?\s*(?:1[6-9]|[2-9]\d)|(?:1[6-9]|[2-9]\d)\s*周?岁)/u.test(semantic)) {
      return false;
    }
    return EXPLICIT_MINOR_SUBJECT_RE.test(semantic) && !/(?:同学聚会|中学同学|小学同学|亲子育儿)/u.test(semantic);
  }
  return hasMinorTextCue(opts.question ?? '');
}

/** 统一未成年场景婚恋/配偶敏感词脱敏。 */
export function sanitizeMinorRomanceWording(text: string): string {
  return text
    .replace(/夫妻宫?/gu, '人际互动位')
    .replace(/妻妾宫?/gu, '人际互动位')
    .replace(/婚姻点/gu, '互动交际点')
    .replace(/八部合婚/gu, '双人盘度对照')
    .replace(/火星煞/gu, '火位张力')
    .replace(/红鸾|天喜|咸池/gu, '人缘贵气')
    .replace(/婚恋|伴侣|夫妻|恋爱|婚姻|配偶|桃花|暧昧|复合|另一半|亲密|姻缘|夫星|妻星|正缘|异性缘|合婚/gu, '同伴互动');
}

/** 统一从自然语言文本中提取去重后的显式岁数（兼容「虚岁N」「虚岁N岁」「N虚岁」「N周岁」「N岁」）。 */
export function extractAgeMentions(text: string): number[] {
  const ages = new Set<number>();
  for (const m of text.matchAll(/(?:虚岁\s*(\d{1,3})(?:\s*岁)?|(\d{1,3})\s*(?:周岁|虚岁|岁))/gu)) {
    const val = Number(m[1] ?? m[2]);
    if (Number.isInteger(val) && val >= 0 && val <= 130) ages.add(val);
  }
  return [...ages];
}

/** 统一从提示词文本提取周岁实龄：优先显式实龄，其次出生与参考日期差，最后将孤立虚岁保守折算为 N - 1 周岁；多龄/合盘取最小值。 */
export function extractExactAgeFromText(promptText: string): number | null {
  const body = promptText.split(/\n+【问题】\n/u)[0] ?? promptText;
  const exactAges = [...body.matchAll(/(?:基准\d{4}-\d{2}-\d{2}[（(]约?\s*|当前实龄约?\s*|实龄约?\s*|流年小限：[^\n]*?[（(])(\d{1,3})\s*(?:周岁|岁)/gu)]
    .map((m) => Number(m[1]));
  if (exactAges.length) return Math.min(...exactAges);
  const birthMatches = [...body.matchAll(/(?:出生[^\n]*?|(?:当地)?公历日\s*)(\d{4})(?:-(\d{2})-(\d{2}))?/gu)];
  const refMatch = body.match(/(?:当前参考[：:]\s*|基准|推演基准日[：:]\s*|参考年份\s*|流年小限：|流年：|参考(?:当地|时刻)?\s*)(\d{4})(?:-(\d{2})-(\d{2}))?/u);
  if (birthMatches.length && refMatch) {
    const derived: number[] = [];
    for (const birthMatch of birthMatches) {
      if (birthMatch[2] && birthMatch[3] && refMatch[2] && refMatch[3]) {
        const exact = computeExactAge(
          { year: Number(birthMatch[1]), month: Number(birthMatch[2]), day: Number(birthMatch[3]) },
          { year: Number(refMatch[1]), month: Number(refMatch[2]), day: Number(refMatch[3]) },
        );
        if (exact >= 0) derived.push(exact);
      } else {
        const diff = Number(refMatch[1]) - Number(birthMatch[1]);
        if (diff >= 0) derived.push(diff);
      }
    }
    if (derived.length) return Math.min(...derived);
  }
  const nominalAges = [...body.matchAll(/虚岁(\d{1,3})岁/gu)].map((m) => Math.max(0, Number(m[1]) - 1));
  if (nominalAges.length) return Math.min(...nominalAges);
  return null;
}
