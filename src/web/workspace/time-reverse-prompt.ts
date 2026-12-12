import { formatGenderLabel } from '../../systems/shared/declarative';
import { PROFILE_CLUES, MILESTONE_CLUES, CUSTOM_CLUE, type TimeReverseDraft, type ClueGroup } from './time-reverse-draft';
import type { TimeReverseCandidatesResult } from './time-reverse-candidates';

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
    ['性别', formatGenderLabel(known.gender)],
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
