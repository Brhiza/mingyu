import { getDunJiaStem } from '../qimen/layout';
import { analyzeQimenPatternRelations } from '../qimen/patterns';
import { QIMEN_PALACE_ELEMENTS, hasTianPanStar, hasTianPanStem, inspectQimenPalaceObstructions } from '../qimen/palace';
import type { QimenData, QimenJiuGongGe } from '../qimen/types';
import { clampScore, compareWuxing } from './shared';
import type { SchoolAlgorithmEvaluation } from './shared';

const QIMEN_GOOD_DOORS = new Set(['开门', '休门', '生门']);
const QIMEN_BAD_DOORS = new Set(['死门', '惊门', '伤门']);

function inspectQimenPalaceFlags(
  palace: QimenJiuGongGe | undefined,
  voidPalaceNums: ReadonlySet<number>,
): string[] {
  if (!palace) return [];
  const { doorPressure, punishments, tombs } = inspectQimenPalaceObstructions(palace);
  return [
    ...(doorPressure ? ['门迫'] : []),
    ...punishments.map((stem) => stem + '击刑'),
    ...tombs.map(({ stem }) => stem + '入墓'),
    ...(voidPalaceNums.has(palace.gong) ? ['逢旬空'] : []),
  ];
}

export function evaluateQimenSchoolAlgorithms(
  data: QimenData,
  schools: readonly ('gongwei' | 'geju' | 'zhuke')[] | undefined,
): SchoolAlgorithmEvaluation[] {
  const unique = [...new Set(schools ?? [])];
  if (!unique.length) return [];
  const zhiFuPalace = data.jiuGongGe.find((g) => hasTianPanStar(g, data.zhiFu));
  const zhiShiPalace = data.jiuGongGe.find((g) => g.renPan.door === data.zhiShi);
  const voidPalaceNums = new Set(data.voidPalaces?.map((item) => item.palace));

  const methodLabel = data.method === 'feipan'
    ? `飞盘法（${data.feipanMode === 'all-fly' ? '九星八门九神全飞' : '九星飞宫·门神环转'}）`
    : '转盘法';

  const dayStem = getDunJiaStem(data.ganzhi.day);
  const hourStem = getDunJiaStem(data.ganzhi.hour);
  const dayPalace = data.jiuGongGe.find((g) => hasTianPanStem(g, dayStem));
  const hourPalace = data.jiuGongGe.find((g) => hasTianPanStem(g, hourStem));

  const dayElem = dayPalace ? QIMEN_PALACE_ELEMENTS[dayPalace.gong] : '';
  const hourElem = hourPalace ? QIMEN_PALACE_ELEMENTS[hourPalace.gong] : '';
  const zfElem = zhiFuPalace ? QIMEN_PALACE_ELEMENTS[zhiFuPalace.gong] : '';
  const zsElem = zhiShiPalace ? QIMEN_PALACE_ELEMENTS[zhiShiPalace.gong] : '';

  const dayFlags = inspectQimenPalaceFlags(dayPalace, voidPalaceNums);
  const hourFlags = inspectQimenPalaceFlags(hourPalace, voidPalaceNums);
  const zfFlags = inspectQimenPalaceFlags(zhiFuPalace, voidPalaceNums);
  const zsFlags = inspectQimenPalaceFlags(zhiShiPalace, voidPalaceNums);

  const dayHourRel = dayPalace && hourPalace ? compareWuxing(dayElem, hourElem) : '未明';
  const dayHourDesc = dayPalace && hourPalace
    ? `日干${dayStem}落${dayPalace.name}(${dayPalace.renPan.door}${dayFlags.length ? `·${dayFlags.join('/')}` : ''})，时干${hourStem}落${hourPalace.name}(${hourPalace.renPan.door}${hourFlags.length ? `·${hourFlags.join('/')}` : ''})：${
      dayHourRel === '客生主' ? '时干宫生日干宫（事来就我·偏利成事）'
        : dayHourRel === '比和' ? '日时同宫或比和（主客相合·易推进）'
          : dayHourRel === '主克客' ? '日干宫克时干宫（我方主导可控·需亲力推促）'
            : dayHourRel === '主生客' ? '日干宫生时干宫（我方投入偏多·宜控成本）'
              : dayHourRel === '客克主' ? '时干宫克日干宫（事来克我·阻力偏大）'
                : '日时五行平势'
    }`
    : `值符${data.zhiFu}落${zhiFuPalace?.name ?? '中宫寄位'}，值使${data.zhiShi}落${zhiShiPalace?.name ?? '中宫寄位'}`;

  const zfZsRel = zhiFuPalace && zhiShiPalace ? compareWuxing(zfElem, zsElem) : '未明';
  const zfZsDesc = zfZsRel === '主生客'
    ? '值符生值使（顶层谋划助力执行落地）'
    : zfZsRel === '客生主'
      ? '值使生值符（行动反哺大局）'
      : zfZsRel === '比和'
        ? '值符值使比和（谋划与执行同频）'
        : zfZsRel === '主克客'
          ? '值符克值使（统筹约束执行，推进偏紧）'
          : zfZsRel === '客克主'
            ? '值使克值符（执行反制计划，易生中途改弦）'
            : '值符值使平势';

  const allCriticalFlags = [
    ...dayFlags.map((f) => `日干宫${f}`),
    ...hourFlags.map((f) => `时干宫${f}`),
    ...zsFlags.map((f) => `值使宫${f}`),
    ...(data.specialConditions?.isWuBuYuShi ? ['五不遇时'] : []),
    ...(data.specialConditions?.isShiGanRuMu ? ['时干入墓'] : []),
  ];
  const uniqueFlags = [...new Set(allCriticalFlags)];
  const hasGoodDoor = Boolean(
    (hourPalace && QIMEN_GOOD_DOORS.has(hourPalace.renPan.door))
    || (zhiShiPalace && QIMEN_GOOD_DOORS.has(zhiShiPalace.renPan.door)),
  );
  const hasBadDoor = Boolean(hourPalace && QIMEN_BAD_DOORS.has(hourPalace.renPan.door));

  const outcomeVerdict = (() => {
    if (uniqueFlags.length >= 2 || data.specialConditions?.isWuBuYuShi) {
      return `成败裁定：关键宫位叠加「${uniqueFlags.slice(0, 4).join('、')}」，阻碍与损耗明显，不宜贸然硬推，须先避忌化解`;
    }
    if ((dayHourRel === '客生主' || dayHourRel === '比和' || dayHourRel === '主克客') && hasGoodDoor && uniqueFlags.length === 0) {
      return '成败裁定：吉门得位且日时生比可控、无门迫击刑入墓拖累，整体成象偏顺';
    }
    if (uniqueFlags.length === 1 || hasBadDoor || dayHourRel === '客克主') {
      return `成败裁定：盘面见「${[...uniqueFlags, ...(dayHourRel === '客克主' ? ['时克日'] : []), ...(hasBadDoor && hourPalace ? [`时干临${hourPalace.renPan.door}`] : [])].join('、')}」，主先阻后调、须按条件补救方能推进`;
    }
    return '成败裁定：盘面吉凶持衡，宜借吉门方与主动协调逐步落实';
  })();

  const horseLabel = data.horseStar ? data.horseStar.name + '(' + data.horseStar.branch + ')' : '无';

  const timingHints: string[] = [];
  if (uniqueFlags.some((f) => f.includes('旬空'))) timingHints.push('逢空以出空填实或对宫冲实之时应验');
  if (uniqueFlags.some((f) => f.includes('入墓'))) timingHints.push('入墓须待冲墓之日/时方解滞塞');
  if (uniqueFlags.some((f) => f.includes('门迫') || f.includes('击刑'))) timingHints.push('门迫击刑宜待相冲化解或转换方位后动');
  if (horseLabel !== '无') timingHints.push(`马星临${horseLabel}主事态动速偏快或有行程变动`);
  if (!timingHints.length) timingHints.push('未见空墓滞阻，应期可按值使宫数及日时落宫地支值临参断');

  // 门迫 / 击刑 / 入墓 / 旬空 / 五不遇时 扣分与吉凶倾向量化
  const flagPenalty = (flags: string[]): number =>
    flags.reduce((acc, f) => {
      if (f.includes('门迫')) return acc + 12;
      if (f.includes('击刑')) return acc + 12;
      if (f.includes('入墓')) return acc + 10;
      if (f.includes('旬空')) return acc + 8;
      if (f.includes('五不遇时')) return acc + 18;
      return acc + 6;
    }, 0);

  const totalPenalty = flagPenalty(uniqueFlags);
  const doorBonus = hasGoodDoor ? 12 : hasBadDoor ? -10 : 0;
  const dayHourBonus = dayHourRel === '客生主'
    ? 14
    : dayHourRel === '比和'
      ? 10
      : dayHourRel === '主克客'
        ? 5
        : dayHourRel === '主生客'
          ? -4
          : dayHourRel === '客克主'
            ? -14
            : 0;
  const zfZsBonus = zfZsRel === '主生客' || zfZsRel === '客生主'
    ? 8
    : zfZsRel === '比和'
      ? 6
      : zfZsRel === '客克主'
        ? -10
        : zfZsRel === '主克客'
          ? -4
          : 0;

  // 盘式侧重：转盘重星门落宫迫刑墓空、飞盘重全宫飞动连环、阴遁偏重守成暗动
  const panStyleTag = data.method === 'feipan'
    ? '飞盘'
    : data.isYangDun
      ? '阳遁转盘'
      : '阴遁转盘';
  const gongweiScore = clampScore(68 + doorBonus + Math.round(dayHourBonus * 0.6) - totalPenalty);
  const goodPatterns = data.classicPatterns?.filter((p) => p.type === 'good') ?? [];
  const badPatterns = data.classicPatterns?.filter((p) => p.type === 'bad') ?? [];
  const relations = unique.includes('geju') ? analyzeQimenPatternRelations(data) : undefined;
  const rescues = relations?.badRescuePalaces.filter((p) => p.hasRescue) ?? [];
  const damaged = relations?.damagedGoodPalaces ?? [];
  const globalConstraints = relations?.globalConstraints ?? [];
  const gejuPatternBonus = Math.min(12, goodPatterns.length * 3) - Math.min(20, badPatterns.length * 3)
    + Math.min(6, rescues.length * 2) - Math.min(12, damaged.length * 3 + globalConstraints.length * 3);
  const gejuScore = clampScore(64 + doorBonus + gejuPatternBonus - Math.round(totalPenalty * 1.15));
  const zhukeScore = clampScore(62 + dayHourBonus + zfZsBonus - Math.round(totalPenalty * 0.5) + (data.isYangDun ? 3 : -2));

  const qimenTone = (score: number, prefix: string): string =>
    score >= 70 ? `${prefix}·偏顺可进` : score >= 50 ? `${prefix}·吉凶互见` : `${prefix}·弊病偏重宜避`;

  const qimenFav: string[] = [];
  if (hasGoodDoor) qimenFav.push(`得三吉门（${hourPalace?.renPan.door ?? zhiShiPalace?.renPan.door ?? ''}）`);
  if (dayHourRel === '客生主' || dayHourRel === '比和') qimenFav.push('日时生比可控');
  if (zfZsRel === '主生客' || zfZsRel === '客生主' || zfZsRel === '比和') qimenFav.push(zfZsDesc);
  if (uniqueFlags.length === 0) qimenFav.push('关键宫无门迫击刑入墓空亡');

  return unique.map((school) => {
    if (school === 'gongwei') {
      return {
        school,
        label: '宫位星门神仪派口径',
        ruleFocus: '核对转/飞盘式、值符值使与日干时干落宫生克，严辨门迫/击刑/入墓/空亡',
        findings: [
          `盘式：${methodLabel}·${data.isYangDun ? '阳遁' : '阴遁'}${data.juShu}局；值符${data.zhiFu}落${zhiFuPalace?.name ?? '中宫寄位'}（${zhiFuPalace?.tianPan.stem ?? ''}/${zhiFuPalace?.diPan.stem ?? ''}，${zhiFuPalace?.shenPan.god ?? ''}${zfFlags.length ? `·${zfFlags.join('/')}` : ''}）；值使${data.zhiShi}落${zhiShiPalace?.name ?? '中宫寄位'}（${zsFlags.length ? zsFlags.join('/') : '无迫刑空墓'}，空亡${data.voidBranches?.join('、') || '无'}，马星${horseLabel}）`,
          dayHourDesc,
          `${outcomeVerdict}；应期指向：${timingHints.join('；')}`,
        ],
        structuredVerdict: {
          stance: qimenTone(gongweiScore, `${panStyleTag}宫位核验`),
          primaryFocus: '星门落宫与门迫/击刑/入墓/空亡扣分',
          favorableSignals: qimenFav.length ? qimenFav : ['宫位能量持平'],
          riskSignals: uniqueFlags,
          score: gongweiScore,
          keyConclusion: `${panStyleTag}迫刑墓空扣分-${totalPenalty}，宫位吉凶分${gongweiScore}/100；${outcomeVerdict.replace(/^成败裁定：/, '')}`,
        },
      };
    }
    if (school === 'geju') {
      return {
        school,
        label: '吉凶格局派口径',
        ruleFocus: '辨别全局吉凶格局与门迫、击刑、入墓、空亡对成败的实质权重',
        findings: [
          `全局格局：吉格${goodPatterns.slice(0, 4).map((p) => p.name).join('、') || '无'}；凶格${badPatterns.slice(0, 4).map((p) => p.name).join('、') || '无'}`,
          `关键弊病核验：${uniqueFlags.length ? uniqueFlags.join('、') : '日干/时干/值使未见门迫、击刑、入墓或旬空'}`,
          `${outcomeVerdict}；应期指向：${timingHints.join('；')}`,
        ],
        structuredVerdict: {
          stance: qimenTone(gejuScore, '格局净值'),
          primaryFocus: '全局吉凶格局与关键弊病实质权重',
          favorableSignals: [
            ...goodPatterns.slice(0, 4).map((p) => p.name),
            ...rescues.slice(0, 3).map((p) => p.palaceName + '救应：' + p.rescueFactors.join('、')),
            ...qimenFav.slice(0, 2),
          ],
          riskSignals: [...uniqueFlags, ...badPatterns.slice(0, 4).map((p) => p.name),
            ...damaged.slice(0, 3).map((p) => p.palaceName + p.verdict), ...globalConstraints],
          score: gejuScore,
          keyConclusion: `格局净权重${gejuPatternBonus}、弊病重扣-${Math.round(totalPenalty * 1.15)}，格局分${gejuScore}/100。`,
        },
      };
    }
    return {
      school,
      label: '主客动静派口径',
      ruleFocus: '以阴阳遁、天盘为客、地盘为主及值符值使、日干时干生克定主客胜负',
      findings: [
        `${methodLabel}·${data.isYangDun ? '阳遁' : '阴遁'}${data.juShu}局（${data.isYangDun ? '阳遁利客先动' : '阴遁利主后发'}）；${zfZsDesc}`,
        dayHourDesc,
        outcomeVerdict,
      ],
      structuredVerdict: {
        stance: `${data.isYangDun ? '阳遁利客先动' : '阴遁利主后发'}·${zhukeScore >= 65 ? '主客顺协' : zhukeScore >= 48 ? '主客拉锯' : '主客受制'}`,
        primaryFocus: '阴阳遁动静先机与日时/符使主客生克',
        favorableSignals: [
          data.isYangDun ? '阳遁宜主动出击' : '阴遁宜稳守后发',
          ...(dayHourBonus > 0 ? ['日时关系向我'] : []),
          ...(zfZsBonus > 0 ? ['符使相生比和'] : []),
        ],
        riskSignals: [
          ...(dayHourBonus < 0 ? ['时干宫克泄日干宫'] : []),
          ...(zfZsBonus < 0 ? ['符使相克易改弦'] : []),
          ...uniqueFlags.slice(0, 2),
        ],
        score: zhukeScore,
        keyConclusion: `${data.isYangDun ? '阳遁利客' : '阴遁利主'}，主客态势分${zhukeScore}/100；${zfZsDesc}。`,
      },
    };
  });
}
