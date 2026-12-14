import { getSeasonState, isChong, isHe, isXing } from '../calendar';
import { getBranchWuxing, getElementRelation, getSixRelative, getStemWuxing, isBranch, isStem } from '../ganzhi-foundation';
import { LU_SHEN } from '../shared/shensha-tables';
import { parseQuestionContext, stripNegatedClauses } from '../question-context';
import type { CastTopic } from '../../prompt/classical-topic';
import type { LiurenChart } from './chart';
import type { LiurenEvidenceAnalysis } from './evidence';
import { getDayStemResidence } from './plate';
import ruleData from './prompt-topics.json';
import topicSpecs from './template-topics.json';
import type { LiurenData } from './types';

export type LiurenResult = LiurenData & Pick<LiurenChart, 'shenShaFacts'> & { evidenceAnalysis: LiurenEvidenceAnalysis };

const LIUREN_TOPIC_CLASS_GODS: Record<
  string,
  { label: string; generals: readonly string[]; tip: string }
> = ruleData.LIUREN_TOPIC_CLASS_GODS;

export const liurenSixRelative: (dayElem: string, branchElem: string) => string = getSixRelative;
const relativeToDay = { 比和: '比和', 生: '我生', 被生: '生我', 克: '我克', 被克: '克我' } as const;

export function dayRelTag(branch: string, dayElement: string) {
  return dayElement && branch ? relativeToDay[getElementRelation(dayElement, getBranchWuxing(branch))] : '';
}

export function liurenFocusQuestion(question: string, topic?: CastTopic) {
  const ctx = parseQuestionContext(question);
  if (topic && topic !== ctx.inferredTopic && !ctx.allTopics?.includes(topic)) return '';
  return stripNegatedClauses(ctx.cleanQuestion);
}

export function resolveLiurenTopicSpec(question: string, topic?: CastTopic) {
  if (topic && Object.hasOwn(topicSpecs, topic)) {
    const spec = topicSpecs[topic as keyof typeof topicSpecs];
    return { label: spec.label, generals: spec.gods, tip: spec.main };
  }
  if (topic) return LIUREN_TOPIC_CLASS_GODS[topic];
  const ctx = parseQuestionContext(question);
  question = stripNegatedClauses(ctx.cleanQuestion);
  const isCoop = /合作|合伙|商务|签约|谈判|协议|伙伴/u.test(question);
  if (isCoop && !/工作|事业|求职|晋升/u.test(question)) {
    return {
      label: '商务合作',
      generals: ['六合', '朱雀', '贵人', '青龙'] as const,
      tip: '重看六合（合作媒介）、朱雀（文书契约）、贵人偏向及干支上神生合刑冲',
    };
  }
  const isOfferOrComp = /offer|录用|入职|定岗|通知|薪资|薪酬|待遇|谈薪|底薪|年薪/iu.test(question);
  const isCompTopic = /薪资|薪酬|谈薪|待遇|底薪|年薪|加薪|涨薪|offer|录用/iu.test(question);
  const base = LIUREN_TOPIC_CLASS_GODS[ctx.inferredTopic]
    ?? (ctx.secondaryTopic ? LIUREN_TOPIC_CLASS_GODS[ctx.secondaryTopic] : undefined);
  const resolved = (() => {
    if (base && isCoop) {
      return {
        ...base,
        generals: [...new Set(['六合', '朱雀', ...base.generals])] as readonly string[],
        tip: `${base.tip}；兼察六合（合作媒介）与朱雀（契约沟通）`,
      };
    }
    return base;
  })();
  if (resolved && isOfferOrComp && (!resolved.generals.includes('朱雀') || !resolved.generals.includes('六合') || (isCompTopic && !resolved.tip.includes('妻财（期望薪资）')))) {
    return {
      ...resolved,
      generals: [...new Set([...resolved.generals, '朱雀', '六合', '贵人'])] as readonly string[],
      tip: `${resolved.tip}${!resolved.generals.includes('朱雀') ? '；兼察父母（录用文书）、朱雀（通知）、六合（签约）与贵人（终面决策者）' : ''}${isCompTopic ? '；谈薪/offer 须以妻财（期望薪资）与日禄（俸禄实落）并观，兼核父母（录用文书）、六合（签约）与贵人（终面决策）' : ''}`,
    };
  }
  return resolved;
}

export function buildLiurenQuestionClassGodLine(question: string, topic?: CastTopic): string {
  const spec = resolveLiurenTopicSpec(question, topic);
  if (!spec) return '';
  return `- 问事类神${topic ? '' : '自动'}定位（${spec.label}）：${spec.tip}（类神落势见上）。`;
}

/** 结合问事主题、三传六亲缺位、天盘妻财与四课上神冲合，汇总类神聚焦链。 */
export function buildLiurenChainVerdict(
  data: LiurenResult,
  question: string,
  topic?: CastTopic,
): string {
  const dayStem = data.ganzhi.day?.[0] ?? '';
  const dayBranch = data.ganzhi.day?.slice(-1) ?? '';
  const monthBranch = data.ganzhi.month?.slice(-1) ?? '';
  const dayElem = dayStem ? getStemWuxing(dayStem) : '';
  const transNotes = data.threeTransmissions.map((t) => {
    const rel = dayRelTag(t.branch, dayElem);
    const sixRel = liurenSixRelative(dayElem, getBranchWuxing(t.branch));
    const flags = [sixRel, rel, t.seasonState ? `月${t.seasonState}` : '', t.isVoid ? '天盘旬空' : ''].filter(Boolean).join('·');
    return `${t.stage}${t.branch}${t.god}(${flags})`;
  });
  const topicSpec = resolveLiurenTopicSpec(question, topic);
  const gods = [...new Set(topicSpec?.generals ?? [])];
  let helpCount = 0;
  let blockCount = 0;
  let inTransCount = 0;
  const godHits = gods.map((god) => {
    const inTrans = data.threeTransmissions.find((t) => t.god === god);
    const inLesson = data.fourLessons.find((l) => l.god === god);
    const branch = inTrans?.branch ?? data.heavenlyPlate.find((p) => p.god === god)?.branch;
    const rel = branch ? dayRelTag(branch, dayElem) : '';
    const isVoid = inTrans ? inTrans.isVoid : Boolean(branch && data.xunKong?.includes(branch));
    const isMonthDutyVoid = Boolean(isVoid && branch && branch === monthBranch);
    const isMonthBroken = Boolean(branch && monthBranch && isChong(branch, monthBranch));
    const dayClashed = Boolean(branch && dayBranch && isChong(branch, dayBranch));
    const inPlate = data.heavenlyPlate.find((p) => p.god === god);
    const underVoid = Boolean(inPlate && data.xunKong?.includes(inPlate.under));
    const seasonState = inTrans?.seasonState ?? (branch && monthBranch ? getSeasonState(getBranchWuxing(branch), monthBranch) : '');
    const isSeasonStrong = seasonState === '旺' || seasonState === '相';
    const isSeasonWeak = seasonState === '囚' || seasonState === '死';
    const voidTag = isMonthDutyVoid ? '旬空·值月建非真空' : isVoid ? '旬空' : '';
    if (inTrans) inTransCount += 1;
    if ((!isVoid || isMonthDutyVoid) && !isMonthBroken && !underVoid && !dayClashed && (rel === '生我' || rel === '比和' || isSeasonStrong)) helpCount += 1;
    if ((isVoid && !isMonthDutyVoid) || isMonthBroken || underVoid || dayClashed || rel === '克我' || isSeasonWeak) blockCount += 1;
    if (inTrans) {
      return `${god}入${inTrans.stage}${inTrans.branch}(${rel}${inTrans.seasonState ? `·月${inTrans.seasonState}` : ''}${voidTag ? `·${voidTag}` : ''}${isMonthBroken ? '·月破' : ''}${underVoid && inPlate ? `·坐${inPlate.under}陷空` : ''})`;
    }
    if (!inPlate) return '';
    const underVoidTag = underVoid ? `·坐${inPlate.under}空亡` : '';
    const posTag = inLesson ? `${inLesson.name}` : `临${inPlate.under}`;
    return `${inPlate.branch}乘${god}(${posTag}·${rel}${seasonState ? `·月${seasonState}` : ''}${voidTag ? `·${voidTag}` : ''}${isMonthBroken ? '·月破' : ''}${dayClashed ? '·日冲' : ''}${underVoidTag})`;
  }).filter(Boolean);

  const transRels = new Set(data.threeTransmissions.map((t) => liurenSixRelative(dayElem, getBranchWuxing(t.branch))));
  const focus = liurenFocusQuestion(question, topic);
  const wantWealth = topic === 'caifu' || /财|投资|收入|收益|盈利|回款|回本|分红|赚钱|变现|利润|报价|报酬|薪资|薪酬|薪水|待遇|底薪|提成|年薪|福利/u.test(focus);
  const wantCareer = topic === 'shiye' || /事业|工作|官|升职|面试|合作|合伙|商务|签约|谈判|项目|求职|录用|入职|定岗|offer/iu.test(focus);
  const wantDocument = topic === 'academic' || /offer|录用|合同|签约|考试|文书|调动|面试|求职|入职|通知|资质|审批|协议/iu.test(focus);
  const focusRelatives = [
    ...(wantWealth ? (['妻财'] as const) : []),
    ...(wantCareer ? (['官鬼'] as const) : []),
    ...(wantDocument ? (['父母'] as const) : []),
  ];
  const presentDocHint = wantDocument && transRels.has('父母')
    ? (() => {
        const docs = data.threeTransmissions
          .filter((t) => liurenSixRelative(dayElem, getBranchWuxing(t.branch)) === '父母')
          .map((t) => `${t.stage}${t.branch}乘${t.god}(月${t.seasonState ?? '未定'}${t.isVoid ? '·旬空' : ''})`);
        return docs.length ? `- 父母文书核验（${topic === 'academic' ? '考试/文凭' : '录用/通知/合同'}）：入传见 ${docs.join('、')}。` : '';
      })()
    : '';
  const hasBirthYear = Boolean(parseQuestionContext(question).birthYear);
  const missingRelNotes = focusRelatives
    .filter((rel) => !transRels.has(rel))
    .map((rel) => {
      const onPlate = data.heavenlyPlate
        .filter((p) => liurenSixRelative(dayElem, getBranchWuxing(p.branch)) === rel)
        .map((p) => {
          const lessonHits = data.fourLessons.filter((l) => l.upper === p.branch);
          const season = monthBranch ? getSeasonState(getBranchWuxing(p.branch), monthBranch) : '';
          const pos = lessonHits.length ? `入${lessonHits.map(l => l.name).join('、')}·` : `临地盘${p.under}·`;
          return `「${p.branch}」(${p.god}/${pos}月${season}${data.xunKong?.includes(p.branch) ? '·旬空' : ''})`;
        });
      const qinglongWarn = rel === '妻财'
        ? data.threeTransmissions
            .filter((t) => t.god === '青龙')
            .map((t) => {
              const tRel = liurenSixRelative(dayElem, getBranchWuxing(t.branch));
              return tRel !== '妻财' ? `；注意${t.stage}「${t.branch}」乘青龙实为${tRel}非妻财` : '';
            })
            .find(Boolean) ?? ''
        : '';
      const hiddenXunRels = data.threeTransmissions
        .filter((t) => t.xunStem && liurenSixRelative(dayElem, getStemWuxing(t.xunStem)) === rel)
        .map((t) => `${t.stage}遁干${t.xunStem}(${t.branch}${t.god})`);
      if (hiddenXunRels.length) {
        return `- 关键六亲遁隐提示：三传地支未显${rel}，惟遁干暗藏${rel}［${hiddenXunRels.join('、')}］（兼参天盘${rel}见${onPlate.join('、') || '隐伏'}${qinglongWarn}）。`;
      }
      return `- 关键六亲缺位提示：三传未见${rel}（天盘${rel}见${onPlate.join('、') || '隐伏'}${qinglongWarn}，须结合四课与${hasBirthYear ? '本命行年' : '类神'}参看）。`;
    });
  const wealthFocusNote = wantWealth
    ? (() => {
        const luBranch = LU_SHEN[dayStem];
        const luSeason = luBranch && monthBranch ? getSeasonState(getBranchWuxing(luBranch), monthBranch) : '';
        const luVoid = luBranch && data.xunKong?.includes(luBranch) ? '·旬空' : '';
        const luLine = luBranch ? `日禄${luBranch}(月${luSeason || '未定'}${luVoid})` : '';
        if (transRels.has('妻财')) {
          const wealthStages = data.threeTransmissions
            .filter((t) => liurenSixRelative(dayElem, getBranchWuxing(t.branch)) === '妻财')
            .map((t) => `${t.stage}${t.branch}乘${t.god}(月${t.seasonState ?? '未定'}${t.isVoid ? '·旬空' : ''})`);
          const luHint = luBranch && data.xunKong?.includes(luBranch) ? `；日禄${luBranch}落旬空（财虽入传但禄空宜核实际兑现）` : luLine ? `；${luLine}` : '';
          return `- 财禄聚焦：${wealthStages.join('、')}${luHint}。`;
        }
        return luLine ? `- 财禄聚焦：三传未见妻财明透，俸禄实落主看${luLine}（财不入传须防议价弹性受限或滞后兑现）。` : '';
      })()
    : '';

  const [l1, , l3] = data.fourLessons;
  const upperClashTags = l1 && l3
    ? [
        isChong(l1.upper, l3.upper) ? '干支上神六冲（主客分歧阻力）' : '',
        isXing(l1.upper, l3.upper) ? '干支上神相刑' : '',
        isHe(l1.upper, l3.upper) ? '干支上神六合（易达成呼应）' : '',
      ].filter(Boolean)
    : [];
  const verdict = godHits.length
    ? helpCount > blockCount
      ? (inTransCount > 0 ? '类神偏助/入传有力' : '类神偏助（未入三传，力偏隐性/待引）')
      : blockCount > helpCount
        ? '类神受空破克宜防阻力'
        : '类神得失互见'
    : '';
  const scopeLabel = topicSpec?.label;
  const deRescueHits = (() => {
    const facts = (data.shenShaFacts ?? []).filter((item) => item.name === '天德' || item.name === '月德');
    const hits: string[] = [];
    for (const item of facts) {
      let deBranch = item.target;
      let stemNote = '';
      if (isStem(item.target)) {
        try {
          deBranch = getDayStemResidence(item.target);
          stemNote = `${item.target}寄${deBranch}`;
        } catch {
          continue;
        }
      }
      if (!isBranch(deBranch)) continue;
      if (data.xunKong?.includes(deBranch)) continue;
      const transPlaces = data.threeTransmissions.filter((t) => t.branch === deBranch).map((t) => `${t.stage}${t.branch}`);
      const lessonPlaces = [data.fourLessons[0], data.fourLessons[2]]
        .filter((l): l is NonNullable<typeof l> => Boolean(l && l.upper === deBranch))
        .map((l) => `${l.name}上神${l.upper}`);
      const places = [...transPlaces, ...lessonPlaces];
      if (!places.length) continue;
      hits.push(`${item.name}(${stemNote || deBranch})临${places.join('/')}`);
    }
    return [...new Set(hits)];
  })();
  return [
    dayStem && transNotes.length ? `- 传日生克总链（日干${dayStem}${dayElem}）：${transNotes.join(' → ')}。` : '',
    wealthFocusNote,
    presentDocHint,
    ...missingRelNotes,
    deRescueHits.length ? `- 德神解救：${deRescueHits.join('、')}（德神临传/上神不空，具化解凶煞之功）。` : '',
    godHits.length ? `- 核心类神落势${scopeLabel ? `（${scopeLabel}）` : ''}：${godHits.join('；')}${upperClashTags.length ? `；${upperClashTags.join('、')}` : ''}${verdict ? `（${verdict}）` : ''}。` : '',
  ].filter(Boolean).join('\n');
}
