import type { ZiweiExactData } from '../ziwei';
import { clampScore } from './shared';
import type { SchoolAlgorithmEvaluation } from './shared';

const ZIWEI_SIX_GOOD = new Set(['左辅', '右弼', '文昌', '文曲', '天魁', '天钺', '禄存', '天马']);
const ZIWEI_SIX_SHA = new Set(['擎羊', '陀罗', '火星', '铃星', '地空', '地劫']);
const ZIWEI_SELF_PALACES = new Set(['命', '财帛', '官禄', '疾厄', '田宅', '福德']);

export function evaluateZiweiSchoolAlgorithms(
  data: Pick<ZiweiExactData, 'natal' | 'reference'>,
  schools: readonly ('sanhe' | 'feixing' | 'sihua' | 'zhongzhou')[] | undefined,
): SchoolAlgorithmEvaluation[] {
  const unique = [...new Set(schools ?? [])];
  if (!unique.length) return [];
  const palaces = data.natal.palaces;
  const mingPalace = palaces.find((p) => p.earthlyBranch === data.natal.soulBranch) ?? palaces[0];
  const birthStem = data.natal.chineseDate.slice(0, 1);

  const sanfangIndices = [0, 4, 8, 6].map((offset) => (mingPalace.index + offset) % 12);
  const sanfangPalaces = sanfangIndices.map((idx) => palaces[idx]).filter(Boolean);

  // 统计三方四正庙旺、吉煞与生年四化
  let brightCount = 0;
  let weakCount = 0;
  let emptyCount = 0;
  const goodHits: string[] = [];
  const shaHits: string[] = [];
  const sanfangMutagens: string[] = [];
  const sanfangJi: string[] = [];
  const sanfangLuQuanKe: string[] = [];

  for (const p of sanfangPalaces) {
    if (p.majorStars.length === 0) emptyCount += 1;
    for (const s of p.majorStars) {
      if (s.brightness === '庙' || s.brightness === '旺' || s.brightness === '得') brightCount += 1;
      if (s.brightness === '陷') weakCount += 1;
      if (s.mutagen) {
        const tag = `${p.name}${s.name}化${s.mutagen}`;
        sanfangMutagens.push(tag);
        if (s.mutagen === '忌') sanfangJi.push(tag);
        else sanfangLuQuanKe.push(tag);
      }
    }
    for (const s of p.minorStars) {
      if (ZIWEI_SIX_GOOD.has(s.name)) goodHits.push(`${p.name}${s.name}`);
      if (ZIWEI_SIX_SHA.has(s.name)) shaHits.push(`${p.name}${s.name}`);
      if (s.mutagen) {
        const tag = `${p.name}${s.name}化${s.mutagen}`;
        sanfangMutagens.push(tag);
        if (s.mutagen === '忌') sanfangJi.push(tag);
        else sanfangLuQuanKe.push(tag);
      }
    }
  }

  // 运限叠宫摘要（大限 / 流年）
  const decadalLayer = data.reference?.layers?.decadal;
  const yearlyLayer = data.reference?.layers?.yearly;
  const decadalPalace = decadalLayer ? palaces[decadalLayer.index] : undefined;
  const yearlyPalace = yearlyLayer ? palaces[yearlyLayer.index] : undefined;

  const overlapSummary = (() => {
    const parts: string[] = [];
    if (decadalLayer && decadalPalace) {
      const inSanfang = sanfangIndices.includes(decadalLayer.index);
      const decLu = decadalLayer.mutagenPlacements?.find((m) => m.mutagen === '禄');
      const decJi = decadalLayer.mutagenPlacements?.find((m) => m.mutagen === '忌');
      parts.push(
        `大限(${decadalLayer.heavenlyStem}${decadalLayer.earthlyBranch})叠本命${decadalPalace.name}${inSanfang ? '（直入命财官迁主轴）' : ''}${decLu?.natalPalace ? `，大限禄入${decLu.natalPalace}（限${decLu.scopePalace}）` : ''}${decJi?.natalPalace ? `、大限忌入${decJi.natalPalace}（限${decJi.scopePalace}）` : ''}`,
      );
    }
    if (yearlyLayer && yearlyPalace) {
      const yrLu = yearlyLayer.mutagenPlacements?.find((m) => m.mutagen === '禄');
      const yrJi = yearlyLayer.mutagenPlacements?.find((m) => m.mutagen === '忌');
      parts.push(
        `流年(${yearlyLayer.heavenlyStem}${yearlyLayer.earthlyBranch})叠本命${yearlyPalace.name}${yrLu?.natalPalace ? `，流年禄入${yrLu.natalPalace}（年${yrLu.scopePalace}）` : ''}${yrJi?.natalPalace ? `、流年忌入${yrJi.natalPalace}（年${yrJi.scopePalace}）` : ''}`,
      );
    }
    return parts.join('；');
  })();

  return unique.map((school) => {
    if (school === 'sanhe') {
      const sanfangSummary = sanfangPalaces
        .map((p) => {
          const opp = palaces[(p.index + 6) % 12];
          const stars = p.majorStars.length
            ? p.majorStars.map((s) => `${s.name}${s.brightness ?? ''}${s.mutagen ? `化${s.mutagen}` : ''}`).join('、')
            : `空宫借${opp?.name ?? '对宫'}(${opp?.majorStars.map((s) => s.name).join('、') || '无'})`;
          return `${p.name}(${stars})`;
        })
        .join('；');
      const patternNames = data.natal.patterns?.slice(0, 6).map((p) => p.name).join('、') || '未见特殊格局';
      const sanheVerdict = (() => {
        const netGood = goodHits.length + sanfangLuQuanKe.length;
        const netSha = shaHits.length + sanfangJi.length * 2;
        if (brightCount >= 2 && netGood > netSha && weakCount === 0) {
          return '三方庙旺吉多煞轻，格局成象有力，主根基稳健可担大任';
        }
        if (shaHits.length > 0 || sanfangJi.length > 0) {
          return netGood > 0
            ? `三方见煞忌（${[...shaHits.slice(0, 3), ...sanfangJi].join('、')}）冲破，幸有吉曜/吉化（${[...goodHits.slice(0, 3), ...sanfangLuQuanKe].join('、')}）救应，属成中有破、劳中得成之格`
            : `三方煞忌偏重（${[...shaHits.slice(0, 3), ...sanfangJi].join('、')}）且缺少吉曜救应，易生起伏阻滞，宜借运限扶助稳步推进`;
        }
        if (emptyCount >= 2 || weakCount > brightCount) {
          return '三方正星偏弱或空宫较多，格局偏依外缘借力与后天运限催发';
        }
        return '三方强弱中和，格局平稳，成败重在行运引动';
      })();
      const sanheScore = clampScore(
        56 + brightCount * 7 + goodHits.length * 5 + sanfangLuQuanKe.length * 6 - weakCount * 7 - shaHits.length * 6 - sanfangJi.length * 10 - emptyCount * 3,
      );
      const sanheStance = sanheScore >= 72
        ? '三方庙旺吉多煞轻'
        : shaHits.length > 0 || sanfangJi.length > 0
          ? (goodHits.length + sanfangLuQuanKe.length > 0 ? '成中有破·吉煞交战' : '三方煞忌偏重')
          : '三方中和待运';
      return {
        school,
        label: '三合派口径',
        ruleFocus: '重命财官迁三方四正强弱、格局成败、煞忌冲破与吉曜救应及运限叠宫',
        findings: [
          `三方四正主星：${sanfangSummary}`,
          `吉煞与四化配置：吉曜${goodHits.length}颗（${goodHits.slice(0, 5).join('、') || '无'}），煞曜${shaHits.length}颗（${shaHits.slice(0, 5).join('、') || '无'}）${sanfangMutagens.length ? `，生年四化见${sanfangMutagens.join('、')}` : ''}`,
          `本命格局：${patternNames}；成败裁定：${sanheVerdict}`,
          ...(overlapSummary ? [`运限叠宫裁定：${overlapSummary}`] : []),
        ],
        structuredVerdict: {
          stance: sanheStance,
          primaryFocus: '命财官迁三方四正庙旺与吉煞成败',
          favorableSignals: [
            ...(brightCount > 0 ? [`三方庙旺得地主星${brightCount}颗`] : []),
            ...(goodHits.length ? [`吉曜护持(${goodHits.length}颗)：${goodHits.slice(0, 3).join('、')}`] : []),
            ...(sanfangLuQuanKe.length ? [`三方吉化：${sanfangLuQuanKe.join('、')}`] : []),
          ],
          riskSignals: [
            ...(weakCount > 0 ? [`落陷主星${weakCount}颗`] : []),
            ...(shaHits.length ? [`煞曜冲破(${shaHits.length}颗)：${shaHits.slice(0, 3).join('、')}`] : []),
            ...(sanfangJi.length ? [`三方见忌：${sanfangJi.join('、')}`] : []),
          ],
          score: sanheScore,
          keyConclusion: `三合庙旺吉煞分${sanheScore}/100（庙旺${brightCount}/落陷${weakCount}，吉${goodHits.length}/煞${shaHits.length}）；${sanheVerdict}`,
        },
      };
    }
    if (school === 'feixing') {
      const selfMutagens: string[] = [];
      const centripetalHits: string[] = [];
      const coreTracks: string[] = [];
      const coreNames = new Set(['命', '财帛', '官禄', '迁移']);
      for (const p of palaces) {
        const opp = palaces[(p.index + 6) % 12];
        for (const m of p.flyingTransformations) {
          if (m.relation === 'self') {
            selfMutagens.push(`${p.name}(${p.heavenlyStem})离心自化${m.mutagen}(${m.star})`);
          } else if (opp && m.relation === 'opposite') {
            centripetalHits.push(`${p.name}(${p.heavenlyStem})化${m.mutagen}(${m.star})入对宫${opp.name}向心冲照`);
          }
          if (coreNames.has(p.name.replace(/宫$/u, '')) && (m.mutagen === '禄' || m.mutagen === '忌') && m.targetName) {
            coreTracks.push(`${p.name}干${p.heavenlyStem}化${m.mutagen}入${m.targetName}`);
          }
        }
      }
      const selfJiCount = selfMutagens.filter((s) => s.includes('自化忌')).length;
      const selfLuCount = selfMutagens.filter((s) => s.includes('自化禄')).length;
      const coreLuCount = coreTracks.filter((t) => t.includes('化禄')).length;
      const coreJiCount = coreTracks.filter((t) => t.includes('化忌')).length;
      const feixingScore = clampScore(64 + centripetalHits.length * 5 + coreLuCount * 4 - selfJiCount * 12 - selfLuCount * 3 - coreJiCount * 4);
      const feixingStance = selfJiCount > 0
        ? `离心自化忌(${selfJiCount}处)·防耗散`
        : centripetalHits.length > 0
          ? `向心冲照活跃(${centripetalHits.length}处)·对宫联动`
          : '宫干飞化平稳·无显性自化忌';
      const feixingVerdict = selfMutagens.some((s) => s.includes('自化忌'))
        ? '盘面见离心自化忌，主对应宫位易有耗散或反复，须防资源外流并结合向心/飞禄补救'
        : centripetalHits.length
          ? '见对宫向心冲照脉络，主本宫与对宫互动频密，宜顺势借对宫资源转化'
          : '本命宫干自化干扰较轻，飞化脉络以命财官迁禄忌流向为主轴';
      return {
        school,
        label: '飞星派口径',
        ruleFocus: '重宫干四化飞星轨迹、离心/向心自化、对宫冲照与运限叠宫禄忌交会',
        findings: [
          `离心自化：${selfMutagens.slice(0, 6).join('、') || '未见本宫干离心自化'}`,
          `对宫冲照（向心）：${centripetalHits.slice(0, 5).join('、') || '未见本宫干直飞对宫向心冲照'}`,
          ...(coreTracks.length ? [`核心三方禄忌飞向：${coreTracks.join('；')}`] : []),
          `飞星裁定：${feixingVerdict}`,
          ...(overlapSummary ? [`运限叠宫飞化：${overlapSummary}`] : []),
        ],
        structuredVerdict: {
          stance: feixingStance,
          primaryFocus: '宫干离心自化与对宫向心冲照轨迹',
          favorableSignals: [
            ...(centripetalHits.length ? [`向心冲照${centripetalHits.length}处`] : []),
            ...(coreLuCount > 0 ? [`核心宫干飞禄${coreLuCount}条`] : []),
            ...(selfJiCount === 0 ? ['无离心自化忌耗散'] : []),
          ],
          riskSignals: [
            ...(selfJiCount > 0 ? [`离心自化忌${selfJiCount}处`] : []),
            ...(selfLuCount > 0 ? [`离心自化禄${selfLuCount}处（主外散）`] : []),
            ...(coreJiCount > 0 ? [`核心宫干飞忌${coreJiCount}条`] : []),
          ],
          score: feixingScore,
          keyConclusion: `离心自化${selfMutagens.length}处（忌${selfJiCount}）、向心冲照${centripetalHits.length}处，飞星稳健分${feixingScore}/100。`,
        },
      };
    }
    if (school === 'sihua') {
      const birthMutagens: Array<{ star: string; mutagen: string; palace: string }> = [];
      for (const p of palaces) {
        for (const s of [...p.majorStars, ...p.minorStars]) {
          if (s.mutagen) birthMutagens.push({ star: s.name, mutagen: s.mutagen, palace: p.name });
        }
      }
      const laiyinCandidates = palaces.filter((p) => p.heavenlyStem === birthStem);
      const laiyinPalace = laiyinCandidates.find((p) => p.earthlyBranch !== '子' && p.earthlyBranch !== '丑') ?? laiyinCandidates[0];
      const selfHits = birthMutagens.filter((m) => ZIWEI_SELF_PALACES.has(m.palace.replace(/宫$/u, '')));
      const otherHits = birthMutagens.filter((m) => !ZIWEI_SELF_PALACES.has(m.palace.replace(/宫$/u, '')));
      const jiEntry = birthMutagens.find((m) => m.mutagen === '忌');
      const luEntry = birthMutagens.find((m) => m.mutagen === '禄');
      const sihuaVerdict = (() => {
        const notes: string[] = [];
        if (luEntry) {
          notes.push(`生年禄落${luEntry.palace}（${ZIWEI_SELF_PALACES.has(luEntry.palace.replace(/宫$/u, '')) ? '我宫得禄，主自主聚财得缘' : '他宫见禄，主资源外显或利人际合作'}）`);
        }
        if (jiEntry) {
          notes.push(`生年忌落${jiEntry.palace}（${ZIWEI_SELF_PALACES.has(jiEntry.palace.replace(/宫$/u, '')) ? '我宫收藏粘滞，主执着深耕亦防内耗' : '他宫冲照我宫，须防外缘牵制损耗'}）`);
        }
        if (!notes.length) notes.push('本盘未列显性生年四化，以宫干飞化与运限四化为主');
        return notes.join('；');
      })();
      const luInSelf = Boolean(luEntry && ZIWEI_SELF_PALACES.has(luEntry.palace.replace(/宫$/u, '')));
      const jiInSelf = Boolean(jiEntry && ZIWEI_SELF_PALACES.has(jiEntry.palace.replace(/宫$/u, '')));
      const sihuaScore = clampScore(
        58 + (luInSelf ? 14 : luEntry ? 6 : 0) + (jiInSelf ? 4 : jiEntry ? -12 : 0) + (selfHits.length - otherHits.length) * 3,
      );
      const sihuaStance = luInSelf && jiInSelf
        ? '我宫得禄藏忌·自主聚敛'
        : luInSelf && !jiInSelf
          ? '我宫得禄·防他宫生年忌冲'
          : !luInSelf && jiInSelf
            ? '他宫见禄·我宫藏忌深耕'
            : '四化偏落他宫·重外缘互动';
      return {
        school,
        label: '钦天四化派口径',
        ruleFocus: '重来因宫立极、生年四化我宫/他宫归属与运限叠宫引动',
        findings: [
          `生年天干「${birthStem}」对应来因宫：${laiyinPalace ? `${laiyinPalace.name}(${laiyinPalace.heavenlyStem}${laiyinPalace.earthlyBranch})` : '未在所列宫干中检出（按生年四化落宫直断）'}`,
          `生年四化落宫：${birthMutagens.map((m) => `${m.star}化${m.mutagen}落${m.palace}`).join('、') || '未见显性生年四化'}（我宫${selfHits.length}项／他宫${otherHits.length}项）`,
          `四化裁定：${sihuaVerdict}`,
          ...(overlapSummary ? [`运限引动：${overlapSummary}`] : []),
        ],
        structuredVerdict: {
          stance: sihuaStance,
          primaryFocus: '来因宫立极与生年四化我他宫归属',
          favorableSignals: [
            ...(laiyinPalace ? [`来因宫立于${laiyinPalace.name}`] : []),
            ...(luEntry ? [`生年禄落${luEntry.palace}(${luInSelf ? '我宫' : '他宫'})`] : []),
            `我宫承接四化${selfHits.length}项`,
          ],
          riskSignals: [
            ...(jiEntry && !jiInSelf ? [`生年忌落他宫${jiEntry.palace}防冲我宫`] : []),
            ...(jiEntry && jiInSelf ? [`生年忌落我宫${jiEntry.palace}防执着内耗`] : []),
          ],
          score: sihuaScore,
          keyConclusion: `我宫${selfHits.length}项 vs 他宫${otherHits.length}项，钦天四化归属分${sihuaScore}/100；${sihuaVerdict}`,
        },
      };
    }
    const isEmptyMing = mingPalace.majorStars.length === 0;
    const oppPalace = palaces[(mingPalace.index + 6) % 12];
    const prevPalace = palaces[(mingPalace.index + 11) % 12];
    const nextPalace = palaces[(mingPalace.index + 1) % 12];
    const adjStars = [...(prevPalace?.minorStars ?? []), ...(nextPalace?.minorStars ?? [])].map((s) => s.name);
    const hasGoodClamp = (adjStars.includes('左辅') && adjStars.includes('右弼'))
      || (adjStars.includes('文昌') && adjStars.includes('文曲'))
      || (adjStars.includes('天魁') && adjStars.includes('天钺'));
    const hasShaClamp = (adjStars.includes('擎羊') && adjStars.includes('陀罗'))
      || (adjStars.includes('火星') && adjStars.includes('铃星'))
      || (adjStars.includes('地空') && adjStars.includes('地劫'));
    const adjSummary = [prevPalace, nextPalace]
      .filter(Boolean)
      .map((p) => `${p.name}[${p.minorStars.map((s) => s.name).slice(0, 3).join('、') || '无辅煞'}]`)
      .join(' 夹 ');
    const clampVerdict = hasGoodClamp && !hasShaClamp
      ? '邻宫呈吉曜夹命，主得左右助力护持'
      : hasShaClamp && !hasGoodClamp
        ? '邻宫见煞星夹命，须防环境挤压与突发阻滞'
        : hasGoodClamp && hasShaClamp
          ? '邻宫吉煞并夹，主机会与压力并存'
          : '邻宫无成对吉煞夹命，重本宫双星组合与对宫牵动';
    const adjGoodCount = adjStars.filter((s) => ZIWEI_SIX_GOOD.has(s)).length;
    const adjShaCount = adjStars.filter((s) => ZIWEI_SIX_SHA.has(s)).length;
    const zhongzhouScore = clampScore(
      58 + (hasGoodClamp ? 18 : 0) - (hasShaClamp ? 18 : 0) + (adjGoodCount - adjShaCount) * 4 + (isEmptyMing ? -4 : 4),
    );
    const zhongzhouStance = hasGoodClamp && !hasShaClamp
      ? '吉曜夹命·助力强'
      : hasShaClamp && !hasGoodClamp
        ? '煞星夹命·承压重'
        : hasGoodClamp && hasShaClamp
          ? '吉煞并夹·机压并存'
          : isEmptyMing
            ? '命宫借星·依对宫转化'
            : '星系常规·重双星组合';
    return {
      school,
      label: '中州派口径',
      ruleFocus: '重对宫借星、双星组合、邻宫夹辅与运限叠宫流曜冲照',
      findings: [
        isEmptyMing
          ? `命宫(${mingPalace.earthlyBranch})为空宫，借对宫${oppPalace.name}(${oppPalace.majorStars.map((s) => s.name).join('、') || '无'})`
          : `命宫(${mingPalace.earthlyBranch})正星：${mingPalace.majorStars.map((s) => `${s.name}${s.brightness ?? ''}`).join('、')}`,
        `邻宫夹辅：${adjSummary}（${clampVerdict}）`,
        ...(overlapSummary ? [`运限叠宫：${overlapSummary}`] : []),
      ],
      structuredVerdict: {
        stance: zhongzhouStance,
        primaryFocus: '邻宫夹辅强弱与本对宫星系转化',
        favorableSignals: [
          ...(hasGoodClamp ? ['成对吉曜夹命'] : []),
          ...(adjGoodCount > 0 ? [`邻宫吉辅${adjGoodCount}颗`] : []),
          ...(!isEmptyMing ? [`本宫坐守${mingPalace.majorStars.map((s) => s.name).join('、')}`] : []),
        ],
        riskSignals: [
          ...(hasShaClamp ? ['成对煞星夹命'] : []),
          ...(adjShaCount > 0 ? [`邻宫见煞${adjShaCount}颗`] : []),
          ...(isEmptyMing ? ['命宫空宫须借对宫'] : []),
        ],
        score: zhongzhouScore,
        keyConclusion: `中州夹辅强弱分${zhongzhouScore}/100（邻宫吉${adjGoodCount}/煞${adjShaCount}）；${clampVerdict}`,
      },
    };
  });
}
