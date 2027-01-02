import { missingLifeYearNote } from './life-year';
import { noblemanBasisText } from '../nobleman-prompt';
import { getBranchWuxing, getStemWuxing } from '../ganzhi-foundation';
import { LU_SHEN } from '../shared/shensha-tables';
import { formatPromptQuestion } from '../../prompt/prompt-question';
import { formatSchoolGuidance, resolvePromptSelection } from '../../prompt/prompt-selection';
import { selectLiurenClassics } from '../classics/liuren';
import { formatClassicExcerpts, formatReferenceClassics, type ReferenceClassicEntry } from '../classics/types';
import reference from '../liuren-reference.json';
import { digestLiuren } from '../situation-digest/liuren';
import { buildLiurenLifeYearSection } from '../situation-digest/liuren-life-year';
import type { DigestRecord } from '../situation-digest/types';
import { formatSchoolAlgorithmSection } from '../school-algorithms/format';
import { evaluateLiurenSchoolAlgorithms } from '../school-algorithms/liuren';
import { formatDivinationTimeSection } from '../shared/divination-clock';
import { buildLiurenTemplateText } from '../liuren-template';
import type { z } from 'zod';
import type { liurenInput } from '../../schemas/index';
import { formatLiurenBalance } from './balance';
import { LIUREN_BIFA_SCOPE, evaluateLiurenBifa } from './bifa-rules';
import { getDayStemResidence, isLiurenNoblemanReversed } from './plate';
import { buildLiurenGanZhiAndKeyAnchors, buildLiurenPatternRelations } from './prompt-relations';
import { buildLiurenTopicFocusBlock } from './topic-focus';
import {
  buildLiurenChainVerdict,
  buildLiurenQuestionClassGodLine,
  liurenFocusQuestion,
  liurenSixRelative,
  resolveLiurenTopicSpec,
  type LiurenResult,
} from './prompt-verdict';
import {
  computeShichenBoundaryHint,
  describeLiurenPairImpact,
  formatCompactShenshaList,
  formatLiurenTraditionalSection,
} from './prompt-formatters';

type Input = z.infer<typeof liurenInput>;
export { liurenSixRelative, buildLiurenChainVerdict, type LiurenResult };

/** 构造大六壬提示词正文。 */
export function buildLiurenPrompt(
  data: LiurenResult,
  question: string,
  options: Input['prompt'],
  now: string,
  includeQuestion = true,
) {
  const evidence = data.evidenceAnalysis!;
  const selection = resolvePromptSelection('liuren', options);
  const topic = selection?.focusTopic;
  const template = topic === 'shiye' || topic === 'ganqing' || topic === 'caifu' || topic === 'general' ? topic : undefined;
  const focusQuestion = liurenFocusQuestion(question, topic);
  const schoolText = formatSchoolGuidance(options?.schools, reference.schools);
  const schoolResults = evaluateLiurenSchoolAlgorithms(data, options?.schools);

  const bifafu = schoolResults.find(item => item.school === 'bifafu');
  const bifa = bifafu || !options?.schools?.length ? evaluateLiurenBifa(data, question) : undefined;
  const bifaMatches = bifa?.matches ?? [];
  if (bifafu && bifa) {
    bifafu.findings.push(`《六壬大全》卷九、十选核${LIUREN_BIFA_SCOPE.split("、").length}个编号的部分条件，按月建、五行顺行、水土同墓（胎财另依原注）。其余未核，不穷百法`);
    bifafu.findings.push(...bifa.principles);
    bifafu.findings.push(bifaMatches.length ? `命中${bifaMatches.length}条的结构，须与占题相符方取象，空与救应分别看，禁据此断疾病、生死、妊娠` : '已实现的毕法条目未命中，不推为百法皆无');
    bifafu.findings.push(...bifaMatches.map(({ number, name, summary }) => `第${number}条${name}（${summary}）`));
  }
  const classics = options?.includeClassics
    ? formatReferenceClassics(
        reference.classics as readonly ReferenceClassicEntry[],
        (entry) => {
          if (entry.id === 'liuren-generals-and-relations') {
            const matched = Boolean(
              data.heavenlyPlate.length === 12
                && data.fourLessons.length === 4
                && data.threeTransmissions.length === 3,
            );
            return {
              matched,
              matchedCondition: `大六壬天地盘 12 位、四课与三传排布完整（日柱 ${data.ganzhi.day}，月将 ${data.monthLeader}）`,
            };
          }
          if (entry.id === 'liuren-nine-methods-transmissions') {
            const matched = Boolean(
              data.fourLessons.length === 4
                && data.threeTransmissions.length === 3
                && Boolean(data.transmissionRule),
            );
            return {
              matched,
              matchedCondition: `本次取传规则实测为“${data.transmissionRule ?? ''}”，三传 ${data.threeTransmissions.map((t) => `${t.branch}(${t.god})`).join('→')}`,
            };
          }
          return false;
        },
        '经典依据',
      )
    : '';
  const classicExcerpts = options?.includeClassics
    ? formatClassicExcerpts(
        selectLiurenClassics({
          transmissionRule: data.transmissionRule,
          generals: [
            ...data.threeTransmissions.map((item) => item.god),
            ...data.fourLessons.map((item) => item.god),
          ],
          lessonPatterns: [
            ...bifaMatches.map(({ name }) => name),
            ...(data.guaTi ?? []),
            ...(data.patternTags ?? []),
            ...(data.transmissionPattern ? [data.transmissionPattern] : []),
          ],
          guaTiFacts: data.guaTiFacts,
          schools: options.schools?.map((s) => reference.schools[s]?.label ?? s),
        }),
        '典籍片段',
        { showEmptyNote: true },
      )
    : '';
  const traditional = evidence.traditionalFacts.filter((item) => item.kind !== '神煞');
  const shensha = evidence.traditionalFacts.filter((item) => item.kind === '神煞');
  const formatFact = (item: typeof traditional[number]) => `${item.promptText}${item.originalText && !item.promptText.includes(item.originalText) ? `；参考资料：${item.originalText}` : ''}`;
  const calc = evidence.calculationFact;
  const monthBranch = calc.ganzhi.month.slice(-1);
  const dayBranch = calc.ganzhi.day.slice(-1);
  const dayElem = getStemWuxing(calc.ganzhi.day.charAt(0));
  const plateCompact = [
    evidence.plateFacts.slice(0, 6).join('；'),
    evidence.plateFacts.slice(6, 12).join('；'),
  ]
    .filter(Boolean)
    .join('\n');
  const topicGenerals: readonly string[] = resolveLiurenTopicSpec(question, topic)?.generals ?? [];
  const topicHits = topicGenerals.flatMap((god) => {
    const b = data.heavenlyPlate.find((p) => p.god === god)?.branch;
    return b ? [`${god}(${b}:${describeLiurenPairImpact(b, dayBranch, monthBranch, data.xunKong)})`] : [];
  });
  const leishen = schoolResults.find(item => item.school === 'leishen');
  if (leishen && topicHits.length) {
    const stageHits = data.threeTransmissions.filter(t => (topicGenerals as readonly string[]).includes(t.god));
    leishen.findings.push(`题域类神：${topicHits.join('、')}；${stageHits.length
      ? stageHits.map(t => `${t.god}入${t.stage}${t.branch}${t.isVoid ? '（旬空）' : ''}`).join('、')
      : '所列类神均未入传'}`);
  }
  const schoolAlgorithmsText = formatSchoolAlgorithmSection(schoolResults);
  const initialStage = data.threeTransmissions[0];
  const finalStage = data.threeTransmissions[2];
  const computedDayMonthLine = initialStage
    ? `三级日月实算：日支「${dayBranch}」与月建「${monthBranch}」引动——初传「${initialStage.branch}」（月令${initialStage.seasonState ?? '未定'}，${describeLiurenPairImpact(initialStage.branch, dayBranch, monthBranch, data.xunKong)}）${finalStage ? `；末传「${finalStage.branch}」（月令${finalStage.seasonState ?? '未定'}，${describeLiurenPairImpact(finalStage.branch, dayBranch, monthBranch, data.xunKong)}）` : ''}${topicHits.length ? `；类神${topicHits.join('、')}` : ''}。`
    : '';
  let dayResBranch = '';
  try {
    dayResBranch = getDayStemResidence(calc.ganzhi.day[0] ?? '');
  } catch { /* ignore */ }
  const initialGroundVoid = Boolean(evidence.transmissionBalance.stages[0]?.voidStatus === '陷空');
  const dayResVoid = Boolean(dayResBranch && calc.xunKong.includes(dayResBranch));
  const timingCompact = evidence.timingFacts
    .filter((item) => item.type !== '期限边界')
    .map((item) => {
      if (item.promptText.startsWith('三级日月：') && computedDayMonthLine) return computedDayMonthLine;
      if (initialStage && !initialStage.isVoid && item.type === '初传状态' && (initialGroundVoid || dayResVoid)) {
        const gBr = evidence.transmissionBalance.stages[0]?.ground;
        return `一级发用：初传${initialStage.branch}天盘虽不空，但${initialGroundVoid && gBr ? `坐地盘${gBr}陷空` : ''}${initialGroundVoid && dayResVoid ? '且' : ''}${dayResVoid ? `日干${calc.ganzhi.day[0]}寄${dayResBranch}旬空（寄宫坐空发用，非十干自空）` : ''}，须待${dayResVoid ? dayResBranch : gBr}出空填实或冲实方稳。`;
      }
      return item.promptText;
    });
  const lifeYearSection = buildLiurenLifeYearSection(
    question,
    data.termReferenceTimestamp ?? data.timestamp,
    data.heavenlyPlate.map(({ under, branch, god }) => ({ groundBranch: under, heavenBranch: branch, god })),
    data.xunKong ?? [],
  );
  const digestLines = digestLiuren(data as unknown as DigestRecord, focusQuestion);
  const generalOrderTag = calc.noblemanGroundBranch
    ? `（天将${isLiurenNoblemanReversed(calc.noblemanGroundBranch) ? '逆行' : '顺行'}）`
    : '';
  let dayResText = '';
  try {
    const res = getDayStemResidence(calc.ganzhi.day[0] ?? '');
    dayResText = `；日干${calc.ganzhi.day[0]}寄${res}${calc.xunKong.includes(res) ? '(旬空)' : ''}`;
  } catch { /* ignore */ }
  const boundaryHint = !data.timeContext ? computeShichenBoundaryHint(data.timestamp) : '';
  const shichenBoundaryHint = boundaryHint && !includeQuestion ? `；仅本段首秒${boundaryHint}` : boundaryHint;
  const noNianMingNote = lifeYearSection ? '' : '；' + (missingLifeYearNote(question, data.termReferenceTimestamp ?? data.timestamp)
    || '年命：未录生年或主体未明（不推本命与行年）');
  const setupLine = `四柱：${calc.ganzhi.year} ${calc.ganzhi.month} ${calc.ganzhi.day} ${calc.ganzhi.hour}；月将${calc.monthLeader}加占时${calc.divinationBranch}${dayResText}；${calc.dayNight}贵人${calc.noblemanBranch ?? '未列'}${calc.noblemanGroundBranch ? `临地盘${calc.noblemanGroundBranch}` : ''}${generalOrderTag}；旬空：${calc.xunKong.join('、') || '未列'}${noNianMingNote}${shichenBoundaryHint}`;
  const focusLines = evidence.focusFacts.map((item) =>
    item.promptText.replace(/；限制(?:仍须|具体类神仍须)[^；\n]+$/u, ''),
  );
  const traditionalSection = formatLiurenTraditionalSection(traditional, evidence, monthBranch, options?.includeClassics);
  const timeSection = formatDivinationTimeSection({ timestamp: data.timestamp, timeContext: data.timeContext, now });
  const timeLine = timeSection.replace(/^【时间】\n/, '');
  const chainVerdict = buildLiurenChainVerdict(data, question, topic);
  const topicFocusBlock = buildLiurenTopicFocusBlock(data, question, topic, options?.subtopicId);
  const patternBlock = [
    buildLiurenPatternRelations(data, focusQuestion, bifafu ? [] : bifaMatches),
    chainVerdict,
    !template ? buildLiurenQuestionClassGodLine(question, topic) : '',
    !options?.includeClassics && traditionalSection ? traditionalSection : '',
  ].filter(Boolean).join('\n');
  const classGodSection = template
    ? `【类神定位】\n${buildLiurenTemplateText(template, data)}${focusLines.length ? `\n${focusLines.join('\n')}` : ''}`
    : (focusLines.length ? `【类神焦点】\n${focusLines.join('\n')}` : '');
  const transmissionLines = evidence.transmissions.map((item, idx) => {
    const transItem = data.threeTransmissions[idx];
    const xunStem = transItem?.xunStem;
    const xunRel = xunStem && dayElem ? liurenSixRelative(dayElem, getStemWuxing(xunStem)) : '';
    const xunNote = xunStem ? `；遁干${xunStem}(${xunRel || '干'})` : '';
    const relTag = liurenSixRelative(dayElem, item.wuxing || getBranchWuxing(item.branch));
    const stageInfo = evidence.transmissionBalance.stages[idx];
    const groundNote = stageInfo
      ? `；坐地盘${stageInfo.ground}${
          stageInfo.voidStatus === '陷空'
            ? '（陷空）·天盘不空'
            : stageInfo.voidStatus === '空上乘空'
              ? '（旬空）·天地皆空'
              : stageInfo.voidStatus === '旬空'
                ? '（实）·天盘（旬空）'
                : '（实）'
        }`
      : '';
    return `${item.promptText}${relTag ? `；六亲${relTag}` : ''}${xunNote}${groundNote}`;
  });
  const shenshaCompactList = formatCompactShenshaList(shensha, data.xunKong, data.threeTransmissions);
  const prioritizedCounters = (() => {
    const sorted = [
      ...evidence.counterEvidenceFacts.filter((item) => item.scope === '三传'),
      ...evidence.counterEvidenceFacts.filter((item) => item.scope !== '三传'),
    ];
    const isYuanShou = Boolean(data.guaTi?.some((n) => n.includes('元首')) || data.transmissionRule?.includes('元首'));
    const isCareerOrOffer = /offer|录用|晋升|求职|面试|定岗|工作|事业|任职/iu.test(focusQuestion);
    const seenVoidKeys = new Set<string>();
    return sorted.filter((item) => {
      if (isYuanShou && isCareerOrOffer && item.scope === '三传' && /定传关系/u.test(item.promptText)) {
        return false;
      }
      if (item.basis !== '旬空') return true;
      const m = /「([子丑寅卯辰巳午未申酉戌亥])」/u.exec(item.promptText) ?? /([子丑寅卯辰巳午未申酉戌亥])/u.exec(item.detail);
      if (!m) return true;
      if (item.key.includes('ri-lu') || item.key.includes('ri-de')) {
        const mergedKey = `${m[1]}:lu_de`;
        if (seenVoidKeys.has(mergedKey)) return false;
        seenVoidKeys.add(mergedKey);
        return true;
      }
      const roleKey = (item.detail.includes('下神') || item.key.includes('lesson')) ? 'lesson' : 'other';
      const dedupeKey = `${m[1]}:${roleKey}`;
      if (seenVoidKeys.has(dedupeKey)) return false;
      seenVoidKeys.add(dedupeKey);
      return true;
    });
  })();
  const counterLines = prioritizedCounters.map((item) => {
    const dayStemChar = calc.ganzhi.day.charAt(0);
    if (item.basis === '旬空' && item.key.includes('ri-lu') && LU_SHEN[dayStemChar]) {
      const br = LU_SHEN[dayStemChar];
      if (evidence.counterEvidenceFacts.some((x) => x.key.includes('ri-de') && x.promptText.includes(br))) {
        return item.promptText.replace(/（[^）]*）$/u, '（日干寄宫、日禄与日德同落此支旬空·共损一处，出空填实则同解，不重复加倍计凶）');
      }
    }
    return item.promptText;
  }).filter(Boolean);
  const user = [
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    lifeYearSection,
    `【起课与时空】\n${timeLine}\n${setupLine}\n起贵：${noblemanBasisText(data, data.dayNightRule, data.shehaiMode ?? 'depth')}`,
    `【天地盘】\n${plateCompact}`,
    `【四课取传】\n${evidence.lessons.map((item) => item.promptText).join('；')}\n${buildLiurenGanZhiAndKeyAnchors(data)}`,
    `【三传与推进】\n${transmissionLines.join('\n')}`,
    `【三传制衡判据】\n${formatLiurenBalance(evidence.transmissionBalance, { compact: !options?.includeClassics, question: focusQuestion })}${options?.includeClassics ? `\n典据：${evidence.transmissionBalance.sources.join('、')}。` : ''}`,
    `【课传组合与干支制衡关系】\n${patternBlock}`,
    topicFocusBlock,
    counterLines.length ? `【反证】\n${counterLines.join('；')}` : '',
    timingCompact.length ? `【应期条件】\n${timingCompact.join('；')}` : '',
    shensha.length ? `【神煞】\n${options?.includeClassics ? shensha.map(formatFact).join('\n') : shenshaCompactList.join('、')}` : '',
    options?.includeClassics && traditionalSection ? `【课体及传统规则】\n${traditionalSection}` : '',
    classGodSection,
    selection ? `【解读选择】\n${selection.section}` : '',
    schoolText,
    schoolAlgorithmsText,
    classics,
    classicExcerpts,
    includeQuestion ? formatPromptQuestion(question) : '',
  ].filter(Boolean).join('\n\n');
  return { text: user };
}
