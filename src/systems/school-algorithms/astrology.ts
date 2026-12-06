import type { QizhengData } from '../qizheng';
import { isKe, isSheng } from '../ganzhi-foundation';
import { formatAstroHouseSystem } from '../prompt-format';
import { qizhengBranchOffset, qizhengStarElement, qizhengStarName } from '../qizheng/tradition';
import { evaluateSchoolRules, clampScore } from './shared';

type Point = { id?: string; name: string; sign: string; house: number; retrograde?: boolean };
const outerPlanets = ['天王星', '海王星', '冥王星'];
const classicalPlanets = ['太阳', '月亮', '水星', '金星', '火星', '木星', '土星'];
const names = (rows: readonly { name: string }[]) => rows.map((item) => item.name);

export function evaluateAstrolabeSchoolAlgorithms(
  data: { basis: { dayChart: boolean; houseSystem: string }; points: Point[]; derived?: Point[]; aspects: readonly unknown[];
    distributions: { retrograde: Array<{ name: string }> }; flow?: unknown },
  schools: readonly ('modern' | 'traditional' | 'hellenistic' | 'timing')[] | undefined,
) {
  const { points, derived, basis } = data;
  return evaluateSchoolRules('astrolabe', schools, 'timing', {
    modern: () => ({ data, retrograde: names(data.distributions.retrograde).join('、') || '无',
      outer: points.filter((p) => outerPlanets.includes(p.name)).map((p) => `${p.name}落${p.sign}${p.house}宫`).join('、') || '未列' }),
    traditional: () => ({ data, dayNight: basis.dayChart ? '昼盘' : '夜盘',
      houseSystemLabel: formatAstroHouseSystem(basis.houseSystem),
      classical: points.filter((p) => classicalPlanets.includes(p.name)).map((p) => `${p.name}(${p.sign}${p.house}宫${p.retrograde ? '逆' : ''})`).join('、') }),
    hellenistic: () => ({
      data,
      fortune: derived?.find((p) => p.id === 'fortune' || p.name.includes('福点'))
        ?? points.find((p) => p.id === 'fortune' || p.name.includes('福点')),
    }),
    timing: () => ({ data }),
  });
}

export function evaluateQizhengSchoolAlgorithms(
  data: Pick<QizhengData, 'mingZhu' | 'mingDu' | 'stars' | 'enNan' | 'tenStemTransforms' | 'patterns' | 'timeLords'>,
  schools: readonly ('guolao' | 'qintang')[] | undefined,
) {
  if (!schools?.length) return [];
  const { mingDu, stars, tenStemTransforms, timeLords, patterns } = data;
  const matched = patterns.filter((p) => p.matched);
  const good = matched.filter((p) => p.category === 'auspicious'), bad = matched.filter((p) => p.category === 'malefic');
  return evaluateSchoolRules('qizheng', schools, 'qintang', {
    guolao: () => {
      const { transforms, yearStem } = tenStemTransforms;
      const describe = (item: typeof transforms[number]) => item.role + item.star + '入' + item.palace;
      const support = transforms.filter((item) => item.protectsMing).map(describe);
      const risk = transforms.filter((item) => item.harmsMing || item.turnsDifficult || item.remainderOffends).map(describe);
      const major = timeLords?.currentMajorLimit, minor = timeLords?.currentMinorLimit;
      const limit = major ? major.palace + '，本命守宫' + (names(stars.filter((star) => star.palace === major.palace)).join('、') || '无曜') : '大限资料未列';
      return {
        data, yearStem, transforms: transforms.map(describe).join('、'), support, risk, good: names(good), bad: names(bad),
        enStars: data.enNan.enStars.join('、'), nanStars: data.enNan.nanStars.join('、'),
        limit: limit + (minor ? '，小限' + minor.palace : ''), patterns: names([...good, ...bad]).join('、') || '无',
        moreSupport: support.length > risk.length, score: clampScore(55 + support.length * 5 - risk.length * 7 + good.length * 2 - bad.length * 3),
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
      const degreeSupport = roles(isSheng), degreeRisk = roles(isKe);
      return {
        mingDu, position, strong, weak, degreeSupport, degreeRisk, degree: mingDu.xiuDegree.toFixed(2),
        linked: linked.map(describe).join('、') || '无',
        patterns: good.concat(bad).slice(0, 3).map((p) => p.name + '：' + p.evidence.slice(0, 2).join('、')),
        score: clampScore(58 + (strong ? 12 : 0) - (weak ? 12 : 0) + 5 * (degreeSupport.length - degreeRisk.length)),
      };
    },
  });
}
