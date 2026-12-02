import type { QizhengData } from '../qizheng';
import { isKe, isSheng } from '../ganzhi-foundation';
import { qizhengBranchOffset, qizhengStarElement, qizhengStarName } from '../qizheng/tradition';
import { clampScore } from './shared';
import type { SchoolAlgorithmEvaluation } from './shared';

export function evaluateAstrolabeSchoolAlgorithms(
  data: {
    basis: { dayChart: boolean; houseSystem: string };
    points: Array<{ name: string; sign: string; house: number; retrograde?: boolean }>;
    distributions: {
      retrograde: Array<{ name: string }>;
    };
    aspects: readonly unknown[];
    flow?: unknown;
  },
  schools: readonly ('modern' | 'traditional' | 'hellenistic' | 'timing')[] | undefined,
): SchoolAlgorithmEvaluation[] {
  const unique = [...new Set(schools ?? [])];
  const outer = data.points
    .filter((p) => ['天王星', '海王星', '冥王星'].includes(p.name))
    .map((p) => `${p.name}落${p.sign}${p.house}宫`)
    .join('、');
  const classical = data.points
    .filter((p) => ['太阳', '月亮', '水星', '金星', '火星', '木星', '土星'].includes(p.name))
    .map((p) => `${p.name}(${p.sign}${p.house}宫${p.retrograde ? '逆' : ''})`)
    .join('、');
  return unique.map((school) => {
    if (school === 'modern') {
      return {
        school,
        label: '现代心理占星口径',
        ruleFocus: '重四元素/三模式分布、外行星（天海冥）代际课题与相位格局',
        findings: [
          `共 ${data.aspects.length} 个本命相位；逆行星体：${data.distributions.retrograde.map((r) => r.name).join('、') || '无'}`,
          `外行星落座：${outer || '未列'}`,
        ],
      };
    }
    if (school === 'traditional') {
      return {
        school,
        label: '传统古典占星口径',
        ruleFocus: '重昼夜盘区分、七大古典星体庙旺陷落、宫主星飞宫与互溶接纳',
        findings: [
          `盘型：${data.basis.dayChart ? '昼盘' : '夜盘'}（${data.basis.houseSystem} 宫位制）`,
          `古典七政：${classical}`,
        ],
      };
    }
    if (school === 'hellenistic') {
      const sectTeam = data.basis.dayChart ? '昼盘阵营（日、木、土得时；火星为夜星易显张力）' : '夜盘阵营（月、金、火得时；土星为昼星易显张力）';
      const fortune = data.points.find((p) => p.name.includes('福点'));
      return {
        school,
        label: '希腊古典占星口径',
        ruleFocus: '重昼夜星体阵营（Sect）、整宫主星与阿拉伯点（福点）定位',
        findings: [
          `昼夜阵营：${sectTeam}`,
          fortune ? `福点落位：${fortune.sign}第${fortune.house}宫` : '福点按已列计算点核对',
        ],
      };
    }
    return {
      school,
      label: '推运时机口径',
      ruleFocus: '依据行运、太阳返照、次限与太阳弧快照核对阶段窗口',
      findings: [
        data.flow ? '已计算指定参考瞬时推运快照，可按实际触及相位论断' : '未提供推运参考时刻，仅限本命结构分析',
      ],
    };
  });
}


export function evaluateQizhengSchoolAlgorithms(
  data: Pick<QizhengData, 'mingZhu' | 'mingDu' | 'stars' | 'enNan' | 'tenStemTransforms' | 'patterns' | 'timeLords'>,
  schools: readonly ('guolao' | 'qintang')[] | undefined,
): SchoolAlgorithmEvaluation[] {
  const unique = [...new Set(schools ?? [])];
  if (!unique.length) return [];
  const { mingDu, tenStemTransforms, timeLords } = data;
  const good = data.patterns.filter((p) => p.matched && p.category === 'auspicious');
  const bad = data.patterns.filter((p) => p.matched && p.category === 'malefic');
  const duZhu = data.stars.find((star) => qizhengStarName(star.name) === qizhengStarName(mingDu.duZhu));
  const strong = duZhu?.dignityStates?.some((state) => state === 'temple' || state === 'exalted');
  const weak = duZhu?.retrograde || duZhu?.dignityStates?.includes('fall');
  const linked = data.stars.filter((star) =>
    [0, 4, 6, 8].includes(qizhengBranchOffset(star.signBranch, mingDu.signBranch)));
  const degreeElement = qizhengStarElement(mingDu.duZhu);
  const degreeRoles = linked.map((star) => ({ star, element: qizhengStarElement(star.name) ?? '' }));
  const degreeSupport = degreeRoles.filter(({ element }) => isSheng(element, degreeElement ?? '')).map(({ star }) => star);
  const degreeRisk = degreeRoles.filter(({ element }) => isKe(element, degreeElement ?? '')).map(({ star }) => star);
  const major = timeLords?.currentMajorLimit;
  const limitStars = major ? data.stars.filter((star) => star.palace === major.palace) : [];
  return unique.map((school) => {
    if (school === 'guolao') {
      const describe = (item: typeof tenStemTransforms.transforms[number]) => item.role + item.star + '入' + item.palace;
      const support = tenStemTransforms.transforms.filter((item) => item.protectsMing);
      const risk = tenStemTransforms.transforms.filter((item) => item.harmsMing || item.turnsDifficult || item.remainderOffends);
      const score = clampScore(55 + support.length * 5 - risk.length * 7 + good.length * 2 - bad.length * 3);
      return {
        school,
        label: '《果老星宗》口径',
        ruleFocus: '重十干化曜、恩难仇用与限度行年',
        findings: [
          tenStemTransforms.yearStem + '干十干化曜：' + tenStemTransforms.transforms.map(describe).join('、'),
          '命主' + data.mingZhu + '，恩星' + data.enNan.enStars.join('、') + '，难星' + data.enNan.nanStars.join('、'),
          '当前行限：' + (major ? major.palace + '，本命守宫' + (limitStars.map((star) => star.name).join('、') || '无曜') : '大限资料未列')
            + (timeLords?.currentMinorLimit ? '，小限' + timeLords.currentMinorLimit.palace : ''),
          '实见格局：' + ([...good, ...bad].map((p) => p.name).join('、') || '无'),
        ],
        structuredVerdict: {
          stance: support.length > risk.length ? '化曜护持较显' : risk.length ? '难曜待核制化' : '化曜待行限引动',
          primaryFocus: '年干化曜护命、转难与行限引动',
          favorableSignals: [...support.map(describe), ...good.map((p) => p.name)],
          riskSignals: [...risk.map(describe), ...bad.map((p) => p.name)],
          score,
          keyConclusion: '护命化曜' + support.length + '项，转难或犯命' + risk.length + '项，结合行限守宫与恩难核验。',
        },
      };
    }
    const position = duZhu ? duZhu.name + '落' + duZhu.palace + '、' + duZhu.xiu + '宿' : mingDu.duZhu + '待定位';
    const describe = (star: typeof linked[number]) => star.name + '在' + star.palace + '（' + star.signBranch + '）';
    const score = clampScore(58 + (strong ? 12 : 0) - (weak ? 12 : 0) + 5 * (degreeSupport.length - degreeRisk.length));
    return {
      school,
      label: '《琴堂指要》口径',
      ruleFocus: '重命度宿度浅深、度主星格与诸星庙旺吊照',
      findings: [
        '命度' + mingDu.xiu + '宿' + mingDu.xiuDegree.toFixed(2) + '°，度主' + position,
        '命度同宫、三方与对照：' + (linked.map(describe).join('、') || '无'),
        ...good.concat(bad).slice(0, 3).map((pattern) => pattern.name + '：' + pattern.evidence.slice(0, 2).join('、')),
      ],
      structuredVerdict: {
        stance: weak ? '度主受制' : strong ? '度主庙旺' : '度主以守照判势',
        primaryFocus: '宿度、度主庙陷与命度守照',
        favorableSignals: [...(strong ? [position + '得庙旺'] : []), ...degreeSupport.map(describe)],
        riskSignals: [...(weak ? [position + '见逆行或陷'] : []), ...degreeRisk.map(describe)],
        score,
        keyConclusion: position + '，命度关联恩星' + degreeSupport.length + '颗、难星' + degreeRisk.length + '颗。',
      },
    };
  });
}
