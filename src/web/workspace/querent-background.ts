import { declaredQuerentGender, isProxyDivination } from '../../systems/shared/querent-gender';
import type { SupplementaryInfoValues } from './supplementary-info';

/** 仅读取界面实际写入的结构字段。题中原话保留在提问正文，绝不再附一次推测的性别或年份。 */
export function parseDivinationAppendix(raw: string): Partial<SupplementaryInfoValues> {
  const fields: Partial<SupplementaryInfoValues> = {};
  const meta = /【求测背景】([^\n]*)/u.exec(raw)?.[1] ?? '';
  const tags = new Map(meta.split(/[|｜]/u).map(entry => {
    const split = entry.search(/[:：]/u);
    return [entry.slice(0, split).trim(), entry.slice(split + 1).trim()];
  }));
  const gender = tags.get('性别');
  if (gender === '男' || gender === '女') fields.gender = gender;
  const date = tags.get('出生日期');
  const year = tags.get('出生年');
  if (date) fields.birthDate = date;
  else if (year) fields.birthYear = year.replace(/年$/u, '');
  const calendar = tags.get('历法');
  if (calendar && /农历|阴历/u.test(calendar)) fields.birthCalendar = calendar.includes('闰') ? 'leap-lunar' : 'lunar';
  const role = tags.get('所问对象');
  if (role && ['自己','伴侣对象','家人长辈','子女晚辈','职场合作方'].includes(role)) {
    fields.subjectRole = role as SupplementaryInfoValues['subjectRole'];
  }
  const horizon = tags.get('关注周期');
  if (horizon && ['近期几天','一三个月','半年一年','长期走向'].includes(horizon)) {
    fields.timeHorizon = horizon as SupplementaryInfoValues['timeHorizon'];
  }
  if (tags.get('当前处境')) fields.lifeStageContext = tags.get('当前处境');
  const headings = {
    现状与已知前提:'userSupplement', 当前情况:'currentSituation', 当前状态:'currentState',
    已知事实:'knownFacts', 期望结果:'desiredOutcome', 期望目标与现实限制:'constraints',
  } as const;
  for (const part of raw.matchAll(/【([^】\n]+)】([\s\S]*?)(?=\n【|$)/gu)) {
    if (Object.hasOwn(headings, part[1])) fields[headings[part[1] as keyof typeof headings]] = part[2].trim();
  }
  return fields;
}

/** 背景须整份核验。性别相冲时也不能把另一个人的生日合入本题。 */
export function querentConflict(question: string, background: Partial<SupplementaryInfoValues>) {
  if (!background.gender && !background.birthDate && !background.birthYear) return '';
  if (isProxyDivination(question)) return '本题为代问，未附入求测人的资料。请在题中注明被问者及所问事项。';
  const explicit = declaredQuerentGender(question);
  if (background.gender && explicit && explicit !== background.gender) {
    return '题中自述性别与资料不一致，本次未附入。请核对所选资料或问题。';
  }
  if ((background.birthDate || background.birthYear)
      && /(?:出生(?:日期|年|于)?|生于)\s*[:：]?\s*\d{4}|\d{4}年[^，。；,;\n]{0,12}(?:出生|生(?!活|产|意))/u.test(question.normalize('NFKC'))) {
    return '题中已有出生资料，本次不重复附入。请在原题中核对或补全。';
  }
  return '';
}
