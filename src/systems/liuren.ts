import { makeSnapshotTimeBasis } from '../reprompt/snapshot-verifier';
import { LIUCHONG_MAP, type EarthlyBranch } from './ganzhi-foundation';
import { LIUREN_RI_DE, LU_SHEN, SANHE_SHENSHA } from './shared/shensha-tables';
import { legacyLiurenMonthVirtue } from './liuren/shensha';
import { formatLiurenBalance } from './liuren/balance';
import type { z } from 'zod';
import type { liurenInput } from '../schema';
import type { LiurenData } from './liuren/types';
import { analyzeLiurenEvidence, type LiurenEvidenceAnalysis } from './liuren/evidence';
import { generateLiurenChart, type LiurenChart } from './liuren/chart';
import { buildLiurenTemplateText } from './liuren-template';
import { getBranchWuxing, getStemWuxing, isChong, isHe, isKe, isPreGregorianReformUtc, isSheng, isXing } from './calendar';
import { sameJsonValue } from '../json-value';
import { formatSchoolGuidance, resolvePromptSelection } from '../prompt-selection';
import { evaluateLiurenSchoolAlgorithms, formatSchoolAlgorithmSection } from './school-algorithms';
import {
  formatClassicExcerpts,
  formatReferenceClassics,
  selectLiurenClassics,
  type ReferenceClassicEntry,
} from './classics';
import reference from './liuren-reference.json';
import { buildLiurenLifeYearSection, buildMethodSituationDigest } from './situation-digest';
import { parseQuestionContext } from './question-context';
import { noblemanDayNightRange, readNoblemanDayNightBasis, type SunlightAt } from './nobleman-day-night';
import { assertRangePillars, parseDivinationRange, partitionDivinationRange } from './divination-range';

type Input = z.infer<typeof liurenInput>;
type LiurenResult = LiurenData & Pick<LiurenChart, 'shenShaFacts'> & { evidenceAnalysis: LiurenEvidenceAnalysis };


function buildLiurenGanZhiAndKeyAnchors(data: LiurenData): string {
  const dayStem = data.ganzhi.day[0] ?? '';
  const dayBranch = data.ganzhi.day[1] ?? '';
  const stemElem = getStemWuxing(dayStem);
  const branchElem = getBranchWuxing(dayBranch);
  const ganZhiRel =
    stemElem === branchElem
      ? '干支比和（人宅同气、主客相应）'
      : isSheng(stemElem, branchElem)
        ? '干生支（我生事/人生宅，主我方主动投入或耗力就事）'
        : isSheng(branchElem, stemElem)
          ? '支生干（事生我/宅生人，主得环境或事项生扶助益）'
          : isKe(stemElem, branchElem)
            ? '干克支（我克事/人克宅，主我方主动进取掌控）'
            : '支克干（事克我/宅克人，主受客观境遇或对方牵制）';

  const l1 = data.fourLessons[0];
  const l3 = data.fourLessons[2];
  let upperRelLine = '';
  if (l1 && l3) {
    const u1Elem = getBranchWuxing(l1.upper);
    const u3Elem = getBranchWuxing(l3.upper);
    const uRel =
      u1Elem === u3Elem
        ? '干上支上比和'
        : isSheng(u1Elem, u3Elem)
          ? '干上生支上'
          : isSheng(u3Elem, u1Elem)
            ? '支上生干上'
            : isKe(u1Elem, u3Elem)
              ? '干上克支上'
              : '支上克干上';
    const uTags: string[] = [uRel];
    if (isHe(l1.upper, l3.upper)) uTags.push('干支上神六合');
    if (isChong(l1.upper, l3.upper)) uTags.push('干支上神六冲');
    if (isXing(l1.upper, l3.upper)) uTags.push('干支上神相刑');
    upperRelLine = `干支四课交涉：${ganZhiRel}；干上${l1.upper}（乘${l1.god}）与支上${l3.upper}（乘${l3.god}）为${uTags.join('、')}。`;
  }

  const describeAnchor = (label: string, branch: string | undefined) => {
    if (!branch) return '';
    const asHeaven = data.heavenlyPlate.find((p) => p.branch === branch);
    const inLessons = data.fourLessons.filter((l) => l.upper === branch).map((l) => l.name);
    const inTrans = data.threeTransmissions.filter((t) => t.branch === branch).map((t) => t.stage);
    const isVoid = data.xunKong?.includes(branch) ? '，旬空' : '';
    const hits = [...inLessons, ...inTrans];
    return `${label}${branch}（天盘临地盘${asHeaven?.under ?? '?'}乘${asHeaven?.god ?? '?'}${hits.length ? `，入${hits.join('/')}` : ''}${isVoid}）`;
  };

  const anchors = [
    describeAnchor('日禄', LU_SHEN[dayStem]),
    describeAnchor('日德', LIUREN_RI_DE[dayStem]),
    describeAnchor('驿马', SANHE_SHENSHA[dayBranch]?.yima),
  ].filter(Boolean);

  return [
    upperRelLine,
    anchors.length ? `禄德马落位：${anchors.join('；')}。` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function describeLiurenElementPair(fromElem: string, toElem: string): '生' | '被生' | '克' | '被克' | '比和' {
  if (fromElem === toElem) return '比和';
  if (isSheng(fromElem, toElem)) return '生';
  if (isSheng(toElem, fromElem)) return '被生';
  if (isKe(fromElem, toElem)) return '克';
  return '被克';
}

function isLiurenSeasonStrong(state: string | undefined): boolean {
  return state === '旺' || state === '相';
}

export function buildLiurenPatternRelations(data: LiurenData): string {
  const dayStem = data.ganzhi.day[0] ?? '';
  const dayBranch = data.ganzhi.day[1] ?? '';
  const monthBranch = data.ganzhi.month[1] ?? '';
  const stemElem = getStemWuxing(dayStem);
  const branchElem = getBranchWuxing(dayBranch);

  // 1. 课体与干支体用格局
  const ganZhiPattern =
    stemElem === branchElem
      ? '干支比和'
      : isSheng(stemElem, branchElem)
        ? '干生支'
        : isSheng(branchElem, stemElem)
          ? '支生干'
          : isKe(stemElem, branchElem)
            ? '干克支'
            : '支克干';
  const l1 = data.fourLessons[0];
  const l3 = data.fourLessons[2];
  let upperPattern = '';
  if (l1 && l3) {
    const u1 = getBranchWuxing(l1.upper);
    const u3 = getBranchWuxing(l3.upper);
    const rel =
      u1 === u3
        ? '干上支上比和'
        : isSheng(u1, u3)
          ? '干上生支上'
          : isSheng(u3, u1)
            ? '支上生干上'
            : isKe(u1, u3)
              ? '干上克支上'
              : '支上克干上';
    const extra = [
      isHe(l1.upper, l3.upper) ? '六合' : '',
      isChong(l1.upper, l3.upper) ? '六冲' : '',
      isXing(l1.upper, l3.upper) ? '相刑' : '',
    ].filter(Boolean);
    upperPattern = `；干上${l1.upper}与支上${l3.upper}呈${rel}${extra.length ? `兼${extra.join('、')}` : ''}`;
  }
  const guaTiText = data.guaTi?.length ? `，兼见课体：${data.guaTi.join('、')}` : '';
  const patternLine = `- 课体与干支体用格局：${data.transmissionRule}（传式：${data.transmissionPattern}）${guaTiText}；日干支呈${ganZhiPattern}${upperPattern}。`;

  // 2. 三传阶段演变与生克链
  const [chu, zhong, mo] = data.threeTransmissions;
  const elemOf = (t: LiurenData['threeTransmissions'][number] | undefined) =>
    t ? (t.wuxing ?? getBranchWuxing(t.branch)) : '';
  const chuElem = elemOf(chu);
  const zhongElem = elemOf(zhong);
  const moElem = elemOf(mo);

  const stageTokens = data.threeTransmissions.map(
    (t) => `${t.stage}${t.branch}${elemOf(t)}（月令${t.seasonState ?? '未知'}${t.isVoid ? '、旬空' : ''}，乘${t.god}）`,
  );
  const chuToZhong = chuElem && zhongElem ? describeLiurenElementPair(chuElem, zhongElem) : '比和';
  const zhongToMo = zhongElem && moElem ? describeLiurenElementPair(zhongElem, moElem) : '比和';

  const formatStepRel = (a: string, b: string, rel: ReturnType<typeof describeLiurenElementPair>) => {
    if (rel === '生') return `${a}生${b}`;
    if (rel === '被生') return `${b}生${a}`;
    if (rel === '克') return `${a}克${b}`;
    if (rel === '被克') return `${b}克${a}`;
    return `${a}${b}比和`;
  };
  const chainRelText =
    chu && zhong && mo
      ? `${formatStepRel('初传', '中传', chuToZhong)}、${formatStepRel('中传', '末传', zhongToMo)}`
      : '';

  const chuStrong = isLiurenSeasonStrong(chu?.seasonState) && !chu?.isVoid;
  const zhongStrong = isLiurenSeasonStrong(zhong?.seasonState) && !zhong?.isVoid;
  const moStrong = isLiurenSeasonStrong(mo?.seasonState) && !mo?.isVoid;
  const chuHelpsGan = chuElem ? isSheng(chuElem, stemElem) || chuElem === stemElem : false;
  const chuHarmsGan = chuElem ? isKe(chuElem, stemElem) : false;
  const moHelpsGan = moElem ? isSheng(moElem, stemElem) || moElem === stemElem : false;
  const moHarmsGan = moElem ? isKe(moElem, stemElem) : false;

  const isForwardFlow =
    (chuToZhong === '生' || chuToZhong === '比和') &&
    (zhongToMo === '生' || zhongToMo === '比和');

  let evolutionLabel: string;
  if (chu?.isVoid && mo?.isVoid) {
    evolutionLabel = '空亡待填（初末俱空，发端与归宿均待出空填实）';
  } else if (chu?.isVoid && (zhongStrong || moStrong)) {
    evolutionLabel = '空亡待填兼先阻后通（初传落空，中末传旺相不空接续）';
  } else if (mo?.isVoid && chuStrong) {
    evolutionLabel = '先顺后折兼空亡待填（初传旺实而末传落空，尾段虚浮待填）';
  } else if (chu?.isVoid || zhong?.isVoid || mo?.isVoid) {
    const voidStages = data.threeTransmissions.filter((t) => t.isVoid).map((t) => t.stage).join('、');
    evolutionLabel = `空亡待填（${voidStages}逢旬空，须待出空或冲实）`;
  } else if (isForwardFlow && chuStrong && moStrong && !moHarmsGan) {
    evolutionLabel = '顺生递进（三传生比相续且月令旺相不空）';
  } else if ((!chuStrong || chuHarmsGan) && (moStrong || moHelpsGan || zhongToMo === '生')) {
    evolutionLabel = '先阻后通（初段受制或休囚，中末段转旺或得生扶归结）';
  } else if ((chuStrong || chuHelpsGan) && (!moStrong || moHarmsGan || zhongToMo === '被克')) {
    evolutionLabel = '先顺后折（初段起势有力，末段转休囚、受克或克干）';
  } else if (data.transmissionPattern === '伏吟') {
    evolutionLabel = '伏吟滞缓（天地盘同位，三传以刑冲推进，节奏迟滞）';
  } else if (data.transmissionPattern === '反吟') {
    evolutionLabel = '反吟往复（天地盘对冲，进退反复）';
  } else {
    evolutionLabel = '递传互制（三传旺衰与生克交错，须按阶段分段核验）';
  }

  const evolutionLine = `- 三传阶段演变与生克链：${stageTokens.join(' → ')}；生克走向：${chainRelText}；阶段定性：${evolutionLabel}。`;

  // 3. 关键制衡因子（三传空衰救应 + 日禄/日德/驿马受冲克空破）
  const factors: string[] = [];

  if (chu && (chu.isVoid || !isLiurenSeasonStrong(chu.seasonState))) {
    const rescuers = [zhong, mo]
      .filter((t): t is NonNullable<typeof t> => Boolean(t))
      .filter((t) => {
        const te = elemOf(t);
        return (
          !t.isVoid &&
          isLiurenSeasonStrong(t.seasonState) &&
          (isSheng(te, chuElem) || isSheng(te, stemElem) || te === stemElem)
        );
      });
    if (rescuers.length) {
      factors.push(
        `初传${chu.branch}${chu.isVoid ? '落空' : `月令${chu.seasonState}`}，但${rescuers.map((t) => `${t.stage}${t.branch}（月令${t.seasonState}）`).join('、')}旺相不空形成救应`,
      );
    } else if (!moStrong) {
      factors.push(
        `初传${chu.branch}${chu.isVoid ? '落空' : `月令${chu.seasonState}`}且末传${mo?.branch ?? ''}亦无旺相实气救应，推进阻力偏重`,
      );
    }
  }

  const anchorSpecs: Array<{ label: string; branch: string | undefined }> = [
    { label: '日禄', branch: LU_SHEN[dayStem] },
    { label: '日德', branch: LIUREN_RI_DE[dayStem] },
    { label: '驿马', branch: SANHE_SHENSHA[dayBranch]?.yima },
  ];
  for (const spec of anchorSpecs) {
    if (!spec.branch) continue;
    const plateItem = data.heavenlyPlate.find((p) => p.branch === spec.branch);
    const inLessons = data.fourLessons.filter((l) => l.upper === spec.branch).map((l) => l.name);
    const inTrans = data.threeTransmissions.filter((t) => t.branch === spec.branch).map((t) => t.stage);
    const placements = [...inLessons, ...inTrans];
    const issues: string[] = [];
    if (data.xunKong?.includes(spec.branch)) issues.push('落旬空');
    if (monthBranch && isChong(spec.branch, monthBranch)) issues.push('逢月破');
    if (dayBranch && isChong(spec.branch, dayBranch)) issues.push('受日冲');
    if (plateItem) {
      const upperElem = getBranchWuxing(plateItem.branch);
      const underElem = getBranchWuxing(plateItem.under);
      if (isKe(underElem, upperElem)) issues.push(`临地盘${plateItem.under}受下贼克`);
    }
    if (placements.length || issues.length) {
      const posText = placements.length ? `入${placements.join('/')}` : '未入课传';
      const statusText = issues.length ? `见${issues.join('、')}` : '不空不破且无下贼';
      factors.push(`${spec.label}${spec.branch}（${posText}，${statusText}）`);
    }
  }

  const factorsLine = `- 关键制衡因子：${factors.length ? factors.join('；') : '三传无空亡破损，禄德马未见明显冲克空亡'}。`;

  const yingQiParts: string[] = [];
  if (chu?.isVoid) yingQiParts.push(`初传${chu.branch}空亡→待${chu.branch}（填实）或${LIUCHONG_MAP[chu.branch as EarthlyBranch]}（冲空）`);
  else if (chu) yingQiParts.push(`发端看初传${chu.branch}值/合之期`);
  if (mo?.isVoid) yingQiParts.push(`末传${mo.branch}空亡→归宿待${mo.branch}出空填实`);
  else if (mo && mo.branch !== chu?.branch) yingQiParts.push(`收尾归宿看末传${mo.branch}`);
  const yimaBranch = SANHE_SHENSHA[dayBranch]?.yima;
  if (yimaBranch && data.threeTransmissions.some((t) => t.branch === yimaBranch)) {
    yingQiParts.push(`驿马${yimaBranch}入传，应期偏快`);
  }
  const yingQiLine = yingQiParts.length ? `- 应期地支候选窗：${yingQiParts.join('；')}。` : '';

  return [patternLine, evolutionLine, factorsLine, yingQiLine].filter(Boolean).join('\n');
} 

async function generateLiuren(date: Date, settings: Settings = {}, sunlight?: SunlightAt, legacyCalendar = false): Promise<LiurenResult> {
  const correction = settings.timeStandard === 'true-solar' ? (await import('./astronomy/true-solar')).trueSolarTime(date, settings.longitude!) : undefined;
  const chart = generateLiurenChart(correction ? new Date(correction.effectiveTimestamp) : date, correction ? date : undefined, { ...settings, sunlight, legacyCalendar });
  if (correction) chart.timeContext = { standard: 'true-solar', longitude: correction.longitude, referenceTimestamp: date.getTime(), longitudeCorrectionMinutes: correction.longitudeCorrectionMinutes, equationOfTimeMinutes: correction.equationOfTimeMinutes, totalCorrectionMinutes: correction.totalCorrectionMinutes };
  return { ...chart, evidenceAnalysis: analyzeLiurenEvidence(chart) };
}

const LIUREN_TOPIC_CLASS_GODS: Record<
  string,
  { label: string; generals: readonly string[]; tip: string }
> = {
  caifu: { label: '求财投资', generals: ['青龙', '太常'], tip: '重看妻财爻、青龙所乘及日干支生财旺衰' },
  shiye: { label: '事业职场', generals: ['青龙', '太常', '贵人'], tip: '重看官鬼爻、太常/贵人与驿马动向' },
  ganqing: { label: '感情婚恋', generals: ['六合', '天后'], tip: '重看干支生合刑冲、六合（媒介）与天后（女方）' },
  guaishen: { label: '健康疾厄', generals: ['白虎', '腾蛇'], tip: '重看白虎鬼爻、天医及子孙救神是否入传' },
  lost: { label: '失物寻人', generals: ['玄武', '六合'], tip: '重看玄武落宫方向与妻财爻是否空亡/被克' },
  travel: { label: '出行迁移', generals: ['青龙', '白虎'], tip: '重看干上神、驿马与初末传顺逆阻滞' },
  litigation: { label: '官非纠纷', generals: ['朱雀', '勾陈', '贵人'], tip: '重看朱雀文书、勾陈争执与贵人偏向（生干/生支）' },
  house: { label: '家宅安居', generals: ['太常', '六合'], tip: '重看支上神（宅）与干上神（人）的生克关系' },
  academic: { label: '考试学业', generals: ['朱雀', '贵人', '青龙'], tip: '重看父母印绶、朱雀文书与贵人扶持' },
};

function buildLiurenQuestionClassGodLine(question: string, data: LiurenResult): string {
  const ctx = parseQuestionContext(question);
  const spec = LIUREN_TOPIC_CLASS_GODS[ctx.inferredTopic];
  if (!spec) return '';
  const hits: string[] = [];
  for (const general of spec.generals) {
    const inTrans = data.threeTransmissions.find((t) => t.god === general);
    if (inTrans) {
      hits.push(`${general}乘${inTrans.branch}入${inTrans.stage}${inTrans.isVoid ? '（旬空）' : ''}`);
      continue;
    }
    const inPlate = data.heavenlyPlate.find((p) => p.god === general);
    if (inPlate) {
      hits.push(`${general}乘${inPlate.branch}临地盘${inPlate.under}${data.xunKong?.includes(inPlate.branch) ? '（旬空）' : ''}`);
    }
  }
  if (!hits.length) return '';
  return `- 问事类神自动定位（${spec.label}）：${hits.join('；')}（${spec.tip}）。`;
}

function buildPrompt(data: LiurenResult, question: string, options: Input['prompt'], now: string) {
  const evidence = data.evidenceAnalysis!;
  const selection = resolvePromptSelection('liuren', options);
  const schoolText = formatSchoolGuidance(options?.schools, reference.schools);
  const schoolAlgorithmsText = formatSchoolAlgorithmSection(evaluateLiurenSchoolAlgorithms(data, options?.schools));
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
  const formatTraditionalSection = () => {
    if (!traditional.length) return '';
    const patternTagHits: string[] = [];
    const restLines: string[] = [];
    for (const item of traditional) {
      if (!options?.includeClassics && item.kind === '天将乘神') continue;
      const m = /^盘面命中“([^”]+)”结构标签。$/u.exec(item.promptText);
      if (m) {
        patternTagHits.push(m[1]);
      } else if (item.kind === '天将属性' && item.name && !item.promptText.startsWith(item.name)) {
        restLines.push(`${item.name}：${item.promptText}`);
      } else {
        restLines.push(options?.includeClassics ? formatFact(item) : item.promptText);
      }
    }
    return [
      patternTagHits.length ? `结构标签：${patternTagHits.join('、')}。` : '',
      ...restLines,
    ]
      .filter(Boolean)
      .join('\n');
  };
  const showAdjudicationTrace =
    Boolean(options?.includeClassics) ||
    !/^(?:元首|重审)/u.test(data.transmissionRule ?? '');
  const plateCompact = [
    evidence.plateFacts.slice(0, 6).join('；'),
    evidence.plateFacts.slice(6, 12).join('；'),
  ]
    .filter(Boolean)
    .join('\n');
  const timingCompact = evidence.timingFacts
    .filter((item) => item.type !== '期限边界')
    .map((item) => item.promptText);
  const lifeYearSection = buildLiurenLifeYearSection(
    question,
    data.timestamp,
    data.heavenlyPlate,
    data.xunKong ?? [],
  );
  const digestLines = buildMethodSituationDigest('liuren', data, question);
  const user = [
    '【传统依据】\n按月将加时排天地盘，以四课定取传规则、三传和类神；课体、天将、神煞与应期只结合实际课盘使用。',
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    lifeYearSection,
    data.timeContext
      ? `【时间】\n实际起课：${new Date(data.timeContext.referenceTimestamp).toISOString()}；真太阳时钟表：${new Date(data.timestamp + 8 * 3_600_000).toISOString().slice(0, 19)}（北京时间钟表口径）；经度 ${data.timeContext.longitude}°，经度修正 ${data.timeContext.longitudeCorrectionMinutes.toFixed(3)} 分钟，均时差 ${data.timeContext.equationOfTimeMinutes.toFixed(3)} 分钟。节气、年月及月将依据实际起课时刻，日时依据真太阳时；提示词时间：${now}。`
      : `【时间】\n起课：${new Date(data.timestamp).toISOString()}；历法时区 UTC+08:00；提示词时间：${now}。`,
    `【起课】\n${evidence.calculationFacts.join('；')}`,
    `【天地盘】\n${plateCompact}`,
    `【四课取传】\n${evidence.lessons.map((item) => item.promptText).join('；')}\n${buildLiurenGanZhiAndKeyAnchors(data)}\n${evidence.transmissionRuleFact.promptText}${showAdjudicationTrace ? `\n${evidence.ordinaryTransmissionAdjudicationFact.promptText}` : ''}`,
    `【三传与推进】\n${evidence.transmissions.map((item) => item.promptText).join('\n')}`,
    `【三传制衡判据】\n${formatLiurenBalance(evidence.transmissionBalance)}${options?.includeClassics ? `\n典据：${evidence.transmissionBalance.sources.join('、')}。` : ''}`,
    `【课传组合与干支制衡关系】\n${[buildLiurenPatternRelations(data), buildLiurenQuestionClassGodLine(question, data)].filter(Boolean).join('\n')}`,
    evidence.counterEvidenceFacts.length ? `【反证】\n${evidence.counterEvidenceFacts.map((item) => item.promptText).join('；')}` : '',
    timingCompact.length ? `【应期条件】\n${timingCompact.join('；')}` : '',
    evidence.focusFacts.length ? `【类神焦点】\n${evidence.focusFacts.map((item) => item.promptText).join('\n')}` : '',
    shensha.length ? `【神煞】\n${options?.includeClassics ? shensha.map(formatFact).join('\n') : shensha.map((item) => item.originalText || item.promptText).join('、')}` : '',
    traditional.length ? `【课体及传统规则】\n${formatTraditionalSection()}` : '',
    `【断课模板】\n${buildLiurenTemplateText(options?.liurenTemplate ?? 'general', data)}`,
    selection ? `【解读选择】\n${selection.section}` : '',
    schoolText,
    schoolAlgorithmsText,
    classics,
    classicExcerpts,
    `【任务】\n围绕问题核对天地盘、四课发用和三传推进，依据选定模板定位事项类神；列出支持、反证、成立条件与边界限制。${selection ? `\n${selection.task}` : ''}\n应期、课体及神煞只作条件性传统取象，不换算唯一日期或事件保证。`,
    `【问题】\n${question}`,
  ].filter(Boolean).join('\n\n');
  return { text: user };
}

type RangeInput = NonNullable<Input['range']>;
type Settings = NonNullable<Input['liuren']>;
type LiurenRange = {
  kind: 'range'; input: { range: RangeInput; liuren: Settings };
  source: { startTimestamp: number; endTimestamp: number; endExclusive: true; timezone: 'UTC+08:00' };
  status: 'stable' | 'conditional';
  branches: Array<{ startTimestamp: number; endTimestamp: number; endExclusive: true; data: LiurenResult }>;
};

function chartFacts(data: LiurenResult) {
  const { timestamp: _timestamp, termReferenceTimestamp: _reference, timeContext: _context, evidenceAnalysis: _evidence, ...facts } = data;
  return JSON.stringify(facts);
}

/** 范围只对离散课盘分段；每段保留起点对应的完整课盘。 */
export async function generateLiurenRange(range: RangeInput, liuren: Settings = {}, legacyCalendar = false): Promise<LiurenRange> {
  const { start, end } = parseDivinationRange(range, '大六壬');
  const { sunlight, extraCuts } = noblemanDayNightRange(start, end, liuren);
  const segments = await partitionDivinationRange({ start, end }, liuren, { label: '大六壬', extraCuts, calculate: (timestamp) => generateLiuren(new Date(timestamp), liuren, sunlight, legacyCalendar), fingerprint: chartFacts,
    check: (data) => assertRangePillars(range.pillars, data.ganzhi, '大六壬') });
  const branches = segments.map(({ startTimestamp, endTimestamp, endExclusive, first }) => ({ startTimestamp, endTimestamp, endExclusive, data: first }));
  return { kind: 'range', input: { range, liuren }, source: { startTimestamp: start, endTimestamp: end, endExclusive: true, timezone: 'UTC+08:00' }, status: branches.length === 1 ? 'stable' : 'conditional', branches };
}

function rangePrompt(range: LiurenRange, question: string, options: Input['prompt'], now: string) {
  const format = (timestamp: number) => `${new Date(timestamp + 8 * 3_600_000).toISOString().slice(0, 19).replace('T', ' ')}（北京时间）`;
  const branches = range.branches.map((branch, index) => `【分支 ${index + 1}】\n${format(branch.startTimestamp)} 至 ${format(branch.endTimestamp)}（起点含、终点不含）；以下课盘时间为该分支起点的代表时刻。\n${buildPrompt(branch.data, question, options, now).text}`);
  const standard = range.input.liuren.timeStandard === 'true-solar' ? `真太阳时（经度 ${range.input.liuren.longitude}°）` : '北京时间';
  const text = [`【时间范围】\n${format(range.source.startTimestamp)} 至 ${format(range.source.endTimestamp)}（起点含、终点不含）；按${standard}计算日时，按实际起课时刻计算节气与月将。`, ...branches,
    '【范围任务】\n分别比较各分支的共同点和差异，结论须标明适用时间段；不能把某一分支起点当作确定起课时刻。'].join('\n\n');
  return { text };
}

function sameSavedLiurenChart(value: unknown, rebuilt: LiurenResult, allowLegacyXun = true) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const { evidenceAnalysis: _cached, shenShaSummary: summary, ...saved } = value as LiurenResult;
  const { evidenceAnalysis: _rebuilt, shenShaSummary: fullSummary, ...expected } = rebuilt;
  const legacyXun = allowLegacyXun && Array.isArray(saved.heavenlyPlate) && Array.isArray(saved.threeTransmissions)
    && saved.heavenlyPlate.every((item) => item && !Object.hasOwn(item, 'xunStem') && !Object.hasOwn(item, 'isVoid'))
    && saved.threeTransmissions.every((item) => item && !Object.hasOwn(item, 'xunStem'));
  const expectedSummary = legacyXun ? fullSummary?.filter((line) => !line.startsWith('旬丁在')) : fullSummary;
  if (legacyXun) {
    expected.shenShaFacts = expected.shenShaFacts?.filter((item) => item.name !== '旬丁');
    expected.patternTags = expected.patternTags?.filter((tag) => tag !== '旬丁入课' && tag !== '旬丁入传');
  }
  let archivedVirtue: NonNullable<LiurenResult['shenShaFacts']>[number] | undefined;
  let comparableSummary = expectedSummary;
  if (Array.isArray(saved.shenShaFacts) && expected.shenShaFacts) {
    const hasSecondNet = saved.shenShaFacts.some((fact) => fact?.name === '地网' && fact.basis === '日支');
    expected.shenShaFacts = expected.shenShaFacts.filter((fact) => hasSecondNet || fact.name !== '地网' || fact.basis !== '日支');
    saved.shenShaFacts = saved.shenShaFacts.map((fact, index) => {
      const current = expected.shenShaFacts![index];
      if (!fact || current?.name !== fact.name) return fact;
      if (fact.name === '月德') {
        const oldTarget = legacyLiurenMonthVirtue(current.input);
        const oldStem = { ...current,
          rule: '寅午戌月丙、申子辰月壬、亥卯未月甲、巳酉丑月庚',
          sources: ['《六壬大全》卷一“逐月神煞”表'],
        };
        const oldBranch = oldTarget && { ...current, target: oldTarget, targetType: '地支',
          rule: '按逐月神煞表定位', sources: ['《六壬大全》卷一逐月表'],
        };
        if (sameJsonValue(fact, oldStem) || (oldBranch && sameJsonValue(fact, oldBranch))) {
          archivedVirtue = fact;
          comparableSummary = expectedSummary?.map((line) => line === `月德在${current.target}` ? `月德在${fact.target}` : line);
          return current;
        }
      }
      if (!hasSecondNet && fact.name === '地网' && fact.basis === '日干' && !Object.hasOwn(fact, 'ruleId')) {
        const { ruleId, rule, ...rest } = current;
        if (fact.rule === '天罗对冲之支为地网（另有日支前一位为地网一说）' && sameJsonValue(fact, { ...rest, rule: fact.rule })) return current;
      }
      return fact;
    });
  }
  const summaryFromExpectedFacts = expected.shenShaFacts?.map((fact) =>
    `${fact.name}在${fact.name === '月德' && archivedVirtue ? archivedVirtue.target : fact.target}`);
  if (!sameJsonValue(summary, expectedSummary) && !sameJsonValue(summary, comparableSummary)
    && !sameJsonValue(summary, summaryFromExpectedFacts)) return false;
  if (Array.isArray(saved.guaTiFacts) && !saved.guaTiFacts.some((fact) => fact?.id === 'san-jiao-daquan')) {
    const absent = expected.guaTiFacts?.filter((fact) => fact.id === 'san-jiao-daquan'
      || (fact.id === 'san-jiao' && fact.branches.length < 3 && !saved.guaTiFacts!.some((item) => item?.id === fact.id))) ?? [];
    const names = new Set(absent.map((fact) => fact.name));
    expected.guaTiFacts = expected.guaTiFacts?.filter((fact) => !absent.includes(fact));
    expected.guaTi = expected.guaTi?.filter((name) => !names.has(name));
    expected.patternTags = expected.patternTags?.filter((name) => !names.has(name));
  }
  return sameJsonValue(saved, {
    ...expected,
    ...(legacyXun ? {
      heavenlyPlate: expected.heavenlyPlate.map(({ xunStem: _stem, isVoid: _void, ...item }:
        LiurenData['heavenlyPlate'][number] & { xunStem?: string | null; isVoid?: boolean }) => item),
      threeTransmissions: expected.threeTransmissions.map(({ xunStem: _stem, ...item }:
        LiurenData['threeTransmissions'][number] & { xunStem?: string | null }) => item),
    } : {}),
    ...(!Object.hasOwn(saved, 'ordinaryTransmissionAdjudication') && { ordinaryTransmissionAdjudication: undefined }),
  });
}

export async function promptForLiurenRange(data: unknown, input: Input, now: string) {
  if (!data || typeof data !== 'object' || !input.range) throw new Error('大六壬范围结果缺少有效区间。');
  const saved = data as LiurenRange;
  if (saved.kind !== 'range' || !saved.input || !Array.isArray(saved.branches)) throw new Error('大六壬范围结果缺少原始输入或分支。');
  const expected = await generateLiurenRange(input.range, input.liuren);
  const matchesRange = (candidate: LiurenRange) => {
    const { branches, ...metadata } = saved;
    const { branches: expectedBranches, ...expectedMetadata } = candidate;
    return sameJsonValue(metadata, expectedMetadata) && branches.length === expectedBranches.length
      && branches.every((branch, index) => {
        if (!branch || typeof branch !== 'object') return false;
        const { data, ...interval } = branch;
        const { data: expectedData, ...expectedInterval } = expectedBranches[index];
        return sameJsonValue(interval, expectedInterval) && sameSavedLiurenChart(data, expectedData);
      });
  };
  let verified = expected;
  if (!matchesRange(expected)) {
    let matchedLegacy = false;
    if (isPreGregorianReformUtc(Date.parse(input.range.start))) {
      try {
        const legacyExpected = await generateLiurenRange(input.range, input.liuren, true);
        if (matchesRange(legacyExpected)) {
          verified = legacyExpected;
          matchedLegacy = true;
        }
      } catch {
        matchedLegacy = false;
      }
    }
    if (!matchedLegacy) throw new Error('大六壬范围结果与原始输入不一致。');
  }
  return rangePrompt(verified, input.question, input.prompt, now);
}

export async function liuren(input: Input, now: string) {
  if (input.range) {
    const data = await generateLiurenRange(input.range, input.liuren);
    return { data, summary: { title: '大六壬范围起课', tags: [data.status === 'stable' ? '课盘稳定' : '条件分支', `${data.branches.length} 段`], lines: data.branches.map((branch, index) => `分支 ${index + 1}：${new Date(branch.startTimestamp).toISOString()} 至 ${new Date(branch.endTimestamp).toISOString()}（终点不含）；月将${branch.data.monthLeader}，发用${branch.data.transmissionRule}`) },
      prompt: rangePrompt(data, input.question, input.prompt, now) };
  }
  const data = await generateLiuren(new Date(input.divinationTime ?? now), input.liuren);
  const evidence = data.evidenceAnalysis!;
  return {
    timeBasis: makeSnapshotTimeBasis(now, input.divinationTime, '起盘时间无效。').timeBasis,
    data,
    summary: { title: '大六壬排盘', tags: [`月将：${data.monthLeader}`, `发用：${data.transmissionRule}`, `三传：${data.threeTransmissions.map((item) => item.branch).join('→')}`], lines: evidence.calculationFacts },
    prompt: buildPrompt(data, input.question, input.prompt, now),
  };
}

export async function promptForLiuren(value: unknown, question: string, options: Input['prompt'], now: string, allowLegacyXun = true) {
  const data = (value && typeof value === 'object' ? value : undefined) as (LiurenResult & { pointSnapshotTime?: unknown }) | undefined;
  const context = data?.timeContext;
  if (!data || !Number.isSafeInteger(data.timestamp) || !Number.isFinite(new Date(data.timestamp).getTime()) || data.timezoneOffsetMinutes !== 480 ||
    (context ? context.standard !== 'true-solar' || !Number.isSafeInteger(context.referenceTimestamp) || !Number.isFinite(new Date(context.referenceTimestamp).getTime()) || !Number.isFinite(context.longitude) || context.longitude < -180 || context.longitude > 180 || data.termReferenceTimestamp !== context.referenceTimestamp : data.termReferenceTimestamp !== undefined)) {
    throw new Error('大六壬结果缺少有效的起课时间或经度。');
  }
  if (data.guiRenTable !== undefined && data.guiRenTable !== 'jia-wu-geng-chou-wei' && data.guiRenTable !== 'jia-yang-wu-geng-niu') {
    throw new Error('大六壬结果的贵人起例口诀无效。');
  }
  if (data.shehaiMode !== undefined && data.shehaiMode !== 'meng-zhong-ji') throw new Error('大六壬结果的涉害口径无效。');
  const rebuiltOptions = {
    guiRenTable: data.guiRenTable, shehaiMode: data.shehaiMode,
    ...readNoblemanDayNightBasis(data),
    ...(context ? { timeStandard: 'true-solar' as const, longitude: context.longitude } : {}),
  };
  const refTimestamp = context?.referenceTimestamp ?? data.timestamp;
  const rebuilt = await generateLiuren(new Date(refTimestamp), rebuiltOptions);
  const { pointSnapshotTime: _pointSnapshotTime, ...chart } = data;
  let verified = rebuilt;
  if (!sameSavedLiurenChart(chart, rebuilt, allowLegacyXun)) {
    let matchedLegacy = false;
    if (isPreGregorianReformUtc(refTimestamp)) {
      try {
        const legacyRebuilt = await generateLiuren(new Date(refTimestamp), rebuiltOptions, undefined, true);
        if (sameSavedLiurenChart(chart, legacyRebuilt, allowLegacyXun)) {
          verified = legacyRebuilt;
          matchedLegacy = true;
        }
      } catch {
        matchedLegacy = false;
      }
    }
    if (!matchedLegacy) throw new Error('大六壬课盘与起课时间不一致。');
  }
  return buildPrompt(verified, question, options, now);
}
