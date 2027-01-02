import { dingDuOrbText } from '../qizheng/degree-text';
import { solarContactText } from '../qizheng/solar-state';
import type { QizhengData } from '../qizheng';
import { evaluateQizhengDingDuAndFlanking, qizhengBranchOffset, qizhengStarElement, qizhengStarName } from '../qizheng/tradition';
import { isKe, isSheng } from '../ganzhi-foundation';
import { evaluateSchoolRules, clampScore, formatCappedList, signals } from './shared';

const names = (rows: readonly { name: string }[]) => rows.map((item) => item.name);

export function evaluateQizhengSchoolAlgorithms(
  data: Pick<QizhengData, 'mingZhu' | 'mingDu' | 'stars' | 'enNan' | 'tenStemTransforms' | 'patterns' | 'timeLords'>
    & Partial<Pick<QizhengData, 'dingDuFlanking'>>,
  schools: readonly ('guolao' | 'qintang')[] | undefined,
) {
  if (!schools?.length) return [];
  const { mingDu, stars, tenStemTransforms, timeLords, patterns } = data;
  const matched = patterns.filter((p) => p.matched);
  const good = matched.filter((p) => p.category === 'auspicious');
  const bad = matched.filter((p) => p.category === 'malefic');
  const dingDuFlanking = data.dingDuFlanking ?? (
    typeof (mingDu as { longitude?: number }).longitude === 'number' && mingDu.duZhu && mingDu.signBranch
      ? evaluateQizhengDingDuAndFlanking({ mingZhu: data.mingZhu, mingDu: mingDu as QizhengData['mingDu'], stars })
      : undefined
  );
  const fiveMotions: string[] = [];
  const fiveRisks: string[] = [];
  for (const star of stars) {
    if (!star.solarState) continue;
    const m = (star as { motionState?: string }).motionState;
    const fuTag = solarContactText(star, 1);
    const mTag = star.retrograde ? (m === '留' ? '逆留' : '逆') : m && m !== '顺' ? m : '';
    if (mTag || fuTag) {
      const label = `${star.name}[${signals(mTag, fuTag).join('·')}]`;
      fiveMotions.push(label);
      if (mTag === '逆留' || mTag === '留' || mTag === '逆' || star.solarState === '伏日焦伤') fiveRisks.push(label);
    }
  }
  const dingDuHits = dingDuFlanking?.dingDuHits ?? [];
  const dingDuSupport = dingDuHits.filter((h) => h.polarity === 'supportive').map((h) => `${h.star}顶${h.targetLabel}(${dingDuOrbText(h)}°·${h.relationToDuZhu})`);
  const dingDuRisk = dingDuHits.filter((h) => h.polarity === 'afflicting').map((h) => `${h.star}伤${h.targetLabel}(${dingDuOrbText(h)}°·${h.relationToDuZhu})`);
  const flankLine = dingDuFlanking
    ? `邻宫夹辅(${dingDuFlanking.flanking.isFlanked ? '成夹' : '未成夹'})：前${dingDuFlanking.flanking.prevPalace.join('、') || '无'}／后${dingDuFlanking.flanking.nextPalace.join('、') || '无'}；三方朝拱${dingDuFlanking.chaoGong.trineStars.join('、') || '无'}`
    : '';
  const dingDuLine = dingDuHits.length
    ? `顶度紧贴(≤3°)：${dingDuHits.map((h) => `${h.star}顶${h.targetLabel}${dingDuOrbText(h)}°(${h.polarity === 'afflicting' ? '克伤' : h.polarity === 'supportive' ? '扶助' : '中性'})`).join('、')}`
    : dingDuFlanking ? '顶度紧贴(≤3°)：命度与度主3°内无紧贴顶度' : '';
  const motionLine = fiveMotions.length ? `五星伏留疾迟：${fiveMotions.join('、')}` : '五星伏留疾迟：五星均顺行无伏留';

  return evaluateSchoolRules('qizheng', schools, 'qintang', {
    guolao: () => {
      const { transforms, yearStem } = tenStemTransforms;
      const describe = (item: typeof transforms[number]) => item.role + item.star + '入' + item.palace;
      const support = [...transforms.filter((item) => item.protectsMing).map(describe), ...dingDuSupport];
      const risk = [...transforms.filter((item) => item.harmsMing || item.turnsDifficult || item.remainderOffends).map(describe), ...dingDuRisk, ...fiveRisks];
      const major = timeLords?.currentMajorLimit, minor = timeLords?.currentMinorLimit;
      const limit = major ? major.palace + '，本命守宫' + (names(stars.filter((star) => star.palace === major.palace)).join('、') || '无曜') : '大限资料未列';
      return {
        data, yearStem, transforms: transforms.map(describe).join('、'), support, risk, good: names(good), bad: names(bad),
        enStars: data.enNan.enStars.join('、'), nanStars: data.enNan.nanStars.join('、'),
        limit: limit + (minor ? '，小限' + minor.palace : ''), patterns: names([...good, ...bad]).join('、') || '无',
        extra: signals(dingDuLine, motionLine),
        moreSupport: support.length > risk.length,
        score: clampScore(55 + support.length * 5 - risk.length * 7 + good.length * 2 - bad.length * 3),
      };
    },
    qintang: () => {
      const duZhu = stars.find((star) => qizhengStarName(star.name) === qizhengStarName(mingDu.duZhu));
      const strong = duZhu?.dignityStates?.some((state) => state === 'temple' || state === 'exalted');
      const weak = duZhu?.retrograde || duZhu?.dignityStates?.includes('fall');
      const linked = stars.filter((star) => [0, 4, 6, 8].includes(qizhengBranchOffset(star.signBranch, mingDu.signBranch)));
      const position = duZhu ? `${duZhu.name}落${duZhu.palace}、${duZhu.xiu}宿` : mingDu.duZhu + '待定位';
      const describe = (star: typeof stars[number]) => `${star.name}在${star.palace}（${star.signBranch}）`;
      const element = qizhengStarElement(mingDu.duZhu) ?? '';
      const roles = (relates: typeof isKe) => linked.filter((star) => relates(qizhengStarElement(star.name) ?? '', element)).map(describe);
      const degreeSupport = [...roles(isSheng), ...dingDuSupport];
      const degreeRisk = [...roles(isKe), ...dingDuRisk];
      return {
        mingDu, position, strong, weak, degreeSupport, degreeRisk, degree: mingDu.xiuDegree.toFixed(2),
        linked: linked.map(describe).join('、') || '无',
        patterns: (() => {
          const allPatterns = good.concat(bad);
          const shown = allPatterns.slice(0, 3).map((p) => p.name + '：' + formatCappedList(p.evidence, 2));
          if (allPatterns.length > 3) shown.push(`其余 ${allPatterns.length - 3} 格见全盘`);
          return shown;
        })(),
        extra: signals(dingDuLine, flankLine, motionLine),
        score: clampScore(58 + (strong ? 12 : 0) - (weak ? 12 : 0) + 5 * (degreeSupport.length - degreeRisk.length) + (dingDuFlanking?.flanking.isFlanked ? 3 : 0)),
      };
    },
  });
}
