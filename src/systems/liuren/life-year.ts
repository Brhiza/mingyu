import { isProxyDivination } from '../shared/querent-gender';
import { getSixtyCycleIndex, getSixtyCycleName, getYearSixtyCycle } from '../ganzhi-foundation';
import { BEIJING_TIMEZONE_HOURS, createUtcTimestamp, getCivilDateTimeAtFixedOffset } from '../shared/fixed-offset-time';
import { getLunarDayAt } from '../lunar-calendar';
import { resolveExplicitLunarBirthToSolar } from '../shared/lunar-birth';

/** 同一课换题可以换年命，不能改变四课三传。无主体的首字段仅供核对本命落位，不参与行年或毕法。 */
function inspectLifeYear(question: string, timestamp: number) {
  const identity = '第三方或主体未明，只取一位明示本人的出生资料';
  const invalid = '生日残缺或无效，请补全公历出生年月日';
  const after = '出生时间晚于占时，请核对年日';
  if (!Number.isFinite(timestamp) || !/出生|生于/u.test(question)) return;
  // 只重排紧邻的公历出生表述，保留主体限定、日期校验和多人排除。
  const text = question.normalize('NFKC')
    .replace(/(\d{4}年(?:\d{1,2}月\d{1,2}[日号])?)\s*出生/gu, '出生于$1');
  if (/农历|阴历|夏历/u.test(text)) {
    if (isProxyDivination(text) || /双方|两人|我们俩/u.test(text)) return identity;
    const otherLunar = /(?:对方|朋友|女友|男友|伴侣|家人|丈夫|妻子|父亲|母亲|哥哥|弟弟|姐姐|妹妹|孩子|儿子|女儿|他|她)(?:是|于|的)?\s*(?:\d{4}|出生|生于|资料|背景|信息|性别|农历|阴历|夏历)/u;
    if (otherLunar.test(text) || /\d{4}年生(?!产|活|意)/u.test(text)) return identity;
    const lunarSubjects = [...text.matchAll(/所问对象:\s*([^|\n]*)/gu)];
    if (lunarSubjects.length > 1 || lunarSubjects.some((m) => m[1].trim() !== '自己')) return identity;
    const normalizedLunar = text.replace(/夏历/gu, '农历');
    if (!/(?:农历|阴历)\s*\d{4}\s*年/u.test(normalizedLunar)) return '含农历标注，请单列本人公历出生日期';
    if ((normalizedLunar.match(/出生|生于/gu) ?? []).length !== 1) return identity;
    const selfLunar = /(?:^|[\s,。;!?])(?:我|本人)[\s,]*(?:是?(?:男|女)(?:士|生|性)?[\s,。;]*)?(?:出生于?|生于)\s*(?:农历|阴历)\s*\d{4}年/u;
    const tagLunar = /(?:^|[|\n\s]|【求测背景】|本人)出生日期:\s*(?:农历|阴历)\s*\d{4}年/u;
    if (!selfLunar.test(normalizedLunar) && !tagLunar.test(normalizedLunar)) return identity;
    const resolved = resolveExplicitLunarBirthToSolar(normalizedLunar);
    if (!resolved.ok) return resolved.reason;
    if (resolved.year < 1800 || resolved.year > 2200) return '请核对出生年（1800–2200）';
    if (createUtcTimestamp(resolved.year, resolved.month - 1, resolved.day, -BEIJING_TIMEZONE_HOURS) > timestamp) return after;
    const nominalAge = getLunarDayAt(timestamp).getYear() - resolved.lunarYear + 1;
    if (nominalAge < 1) return after;
    const sexes = new Set([...text.matchAll(/(?:性别:\s*|(?:^|[\s,。;!?])(?:我|本人)[\s,]*是?)(男|女)(?:生|士|性)?(?=$|[|\s,。;!?]|出生|生于)/gu)].map((m) => m[1]));
    const gender = sexes.size === 1 ? [...sexes][0] : undefined;
    const birthCycle = getYearSixtyCycle(resolved.lunarYear);
    const male = getSixtyCycleName(getSixtyCycleIndex('丙寅') + nominalAge - 1);
    const female = getSixtyCycleName(getSixtyCycleIndex('壬申') - nominalAge + 1);
    const selected = gender === '男' ? male : gender === '女' ? female : undefined;
    return { birthCycle, nominalAge, gender, male, female, selected, precise: true, pendingSubject: false };
  }
  if (isProxyDivination(text) || /双方|两人|我们俩/u.test(text)) return identity;
  const other = /(?:对方|朋友|女友|男友|伴侣|家人|丈夫|妻子|父亲|母亲|哥哥|弟弟|姐姐|妹妹|孩子|儿子|女儿|他|她)(?:是|于|的)?\s*(?:\d{4}|出生|生于|资料|背景|信息|性别)/u;
  if (other.test(text) || /\d{4}年生(?!产|活|意)/u.test(text)) return identity;
  const subjects = [...text.matchAll(/所问对象:\s*([^|\n]*)/gu)];
  if (subjects.length > 1 || subjects.some(m => m[1].trim() !== '自己')) return identity;
  const tags = [...text.matchAll(/出生(年|日期):\s*(\d{4})(?:年|-(\d{1,2})-(\d{1,2}))?(?=$|[|\s,。;.!?])/gu)];
  const births = [...text.matchAll(/(?:出生于?|生于)\s*(\d{4})年(?:(\d{1,2})月(\d{1,2})[日号])?/gu)];
  if ((text.match(/出生|生于/gu) ?? []).length !== 1) return identity;
  if (tags.length + births.length !== 1) return invalid;
  const self = /(?:^|[\s,。;!?])(?:我|本人)[\s,]*(?:是?(?:男|女)(?:士|生|性)?[\s,。;]*)?(?:出生于?|生于)\s*\d{4}年/u;
  if (!tags.length && !self.test(text)) return identity;
  if (births[0] && /^[\s]*[\d零一二三四五六七八九十正腊冬闰]/u.test(text.slice(births[0].index! + births[0][0].length))) return invalid;
  if (tags[0] && (tags[0][1] === '日期') !== Boolean(tags[0][3])) return invalid;
  // 独立字段「出生年：1992，测合作走势」有明确生年，但未必指本人。
  const pendingSubject = Boolean(tags[0] && !subjects.length && !text.slice(0, tags[0].index).trim());
  if (pendingSubject && /对方|朋友|伴侣|家人|父母|孩子|姐姐|妹妹|哥哥|弟弟|他|她|另(?:一|有)|\d{4}年生/u.test(text)) return identity;
  if (tags.length && !pendingSubject) {
    const prefix = text.slice(0, tags[0].index);
    if (!subjects.length && !/【求测背景】|本人/u.test(prefix)) return identity;
    if (!/(?:^|[|\n\s]|【求测背景】|本人)出生(?:年|日期):/u.test(text)) return identity;
  }
  let year = Number(tags[0]?.[2] ?? births[0]?.[1]);
  if (year < 1800 || year > 2200) return '请核对出生年（1800–2200）';
  const month = Number(tags[0]?.[3] ?? births[0]?.[2]), day = Number(tags[0]?.[4] ?? births[0]?.[3]);
  const precise = tags[0]?.[1] === '日期' || Boolean(births[0]?.[2]);
  if (precise) {
    if (!month || !day) return invalid;
    const date = new Date(createUtcTimestamp(year, month - 1, day));
    if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return invalid;
    if (createUtcTimestamp(year, month - 1, day, -BEIJING_TIMEZONE_HOURS) > timestamp) return after;
    year = getLunarDayAt(date.getTime()).getYear();
  }
  const nominalAge = getLunarDayAt(timestamp).getYear() - year + 1;
  if (nominalAge < 1) return after;
  const sexes = new Set([...text.matchAll(/(?:性别:\s*|(?:^|[\s,。;!?])(?:我|本人)[\s,]*是?)(男|女)(?:生|士|性)?(?=$|[|\s,。;!?]|出生|生于)/gu)].map(m => m[1]));
  const gender = !pendingSubject && sexes.size === 1 ? [...sexes][0] : undefined;
  const birthCycle = getYearSixtyCycle(year);
  const male = getSixtyCycleName(getSixtyCycleIndex('丙寅') + nominalAge - 1);
  const female = getSixtyCycleName(getSixtyCycleIndex('壬申') - nominalAge + 1);
  const selected = gender === '男' ? male : gender === '女' ? female : undefined;
  return { birthCycle, nominalAge, gender, male, female, selected, precise, pendingSubject };
}

export function resolveLiurenLifeYear(question: string, timestamp: number) {
  const inspected = inspectLifeYear(question, timestamp);
  return typeof inspected === 'string' ? undefined : inspected;
}

export function missingLifeYearNote(question: string, timestamp: number) {
  const inspected = inspectLifeYear(question, timestamp);
  return typeof inspected === 'string' ? '年命未取：' + inspected : '';
}

type QuestionBranch<T> = { startTimestamp: number; endTimestamp: number; data: T };

/** 范围至多两小时。年命和相对日期随题，不改变原盘指纹、分支编号或金口诀已选地分。 */
export async function prepareQuestionPeriods<T>(
  branches: readonly QuestionBranch<T>[], question: string, at: (timestamp: number, data: T) => Promise<T>,
  dateSensitive = false,
) {
  return Promise.all(branches.map(async branch => {
    if (!dateSensitive && !/出生|生于/u.test(question)) return [branch];
    const { year, month, day } = getCivilDateTimeAtFixedOffset(new Date(branch.startTimestamp));
    const cut = createUtcTimestamp(year, month - 1, day + 1, -BEIJING_TIMEZONE_HOURS);
    if (cut >= branch.endTimestamp) return [branch];
    const before = resolveLiurenLifeYear(question, branch.startTimestamp);
    const after = resolveLiurenLifeYear(question, cut);
    if (!dateSensitive && (before?.pendingSubject || before?.nominalAge === after?.nominalAge)) return [branch];
    return [
      { ...branch, endTimestamp: cut },
      { ...branch, startTimestamp: cut, data: await at(cut, branch.data) },
    ];
  }));
}

export function renderQuestionPeriods<T>(
  periods: QuestionBranch<T>[], format: (timestamp: number) => string, render: (data: T) => string,
) {
  return periods.map(({ startTimestamp, endTimestamp, data }, i) => {
    const label = periods.length > 1 ? `【同课时段 ${i + 1} · 按北京时间零点分列】\n` : '';
    const source = periods.length > 1 ? '时段' : '分支';
    return `${label}${format(startTimestamp)} 至 ${format(endTimestamp)}（起点含、终点不含）；以下课盘时间为该${source}起点的代表时刻。\n${render(data)}`;
  }).join('\n\n');
}
