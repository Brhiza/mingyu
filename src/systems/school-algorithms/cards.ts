import type { SchoolAlgorithmEvaluation } from './shared';

export function evaluateTarotSchoolAlgorithms(
  data: {
    spreadName: string;
    cards: Array<{ id: number; name: string; position: string; reversed: boolean; element: string }>;
  },
  schools: readonly ('rws' | 'yuansu' | 'narrative' | 'marseille')[] | undefined,
): SchoolAlgorithmEvaluation[] {
  const unique = [...new Set(schools ?? [])];
  const majorCount = data.cards.filter((c) => c.id <= 22).length;
  const reversedCount = data.cards.filter((c) => c.reversed).length;
  const elementCounts = data.cards.reduce<Record<string, number>>((acc, c) => {
    acc[c.element] = (acc[c.element] ?? 0) + 1;
    return acc;
  }, {});
  const elementSummary = Object.entries(elementCounts).map(([k, v]) => `${k}${v}张`).join('、');

  return unique.map((school) => {
    if (school === 'rws') {
      return {
        school,
        label: '韦特（RWS）体系口径',
        ruleFocus: '重图像象征、牌位职能与正逆位张力平衡',
        findings: [
          `${data.spreadName}共 ${data.cards.length} 张（大阿卡纳 ${majorCount} 张，逆位 ${reversedCount} 张）`,
        ],
      };
    }
    if (school === 'yuansu') {
      return {
        school,
        label: '四元素能量派口径',
        ruleFocus: '重火土风水四元素比例、缺失元素与相邻牌生克增减',
        findings: [
          `元素分布：${elementSummary || '无显性四元素占比（以主牌核心象义参断）'}`,
        ],
      };
    }
    if (school === 'narrative') {
      return {
        school,
        label: '叙事串联派口径',
        ruleFocus: '重牌序起承转合、人物视线与关键转折牌位呼应',
        findings: [
          `叙事序列：${data.cards.map((c) => `${c.position}[${c.name}${c.reversed ? '逆' : ''}]`).join(' → ')}`,
        ],
      };
    }
    return {
      school,
      label: '马赛（Marseille）传统口径',
      ruleFocus: '重大小阿卡纳结构比例、数字牌阶梯升降与传统对称排布',
      findings: [
        `大牌占比 ${majorCount}/${data.cards.length}，小牌/宫廷 ${data.cards.length - majorCount} 张；按数字阶梯与几何位置参断`,
      ],
    };
  });
}

export function evaluateLenormandSchoolAlgorithms(
  data: {
    spreadType: string;
    cards: Array<{ id: number; name: string; position: string; house?: string }>;
  },
  combinationsCount: number,
  schools: readonly ('combination' | 'eventline' | 'significator')[] | undefined,
): SchoolAlgorithmEvaluation[] {
  const unique = [...new Set(schools ?? [])];
  return unique.map((school) => {
    if (school === 'combination') {
      return {
        school,
        label: '双牌组合派口径',
        ruleFocus: '重相邻牌「主体+修饰」直接叠加与固定组合词典',
        findings: [
          `共生成 ${combinationsCount} 组邻牌/镜像组合`,
        ],
      };
    }
    if (school === 'eventline') {
      return {
        school,
        label: '事件线叙事口径',
        ruleFocus: '重牌阵从左至右的现实事件因果推进与终局落点',
        findings: [
          `事件链：${data.cards.map((c) => `${c.name}(#${c.id})`).join(' → ')}`,
        ],
      };
    }
    const sig = data.cards.find((c) => c.id === 28 || c.id === 29);
    return {
      school,
      label: '指示牌定位口径',
      ruleFocus: '重指示牌（28绅士/29淑女或主题牌）所在宫位与前后远近距离',
      findings: [
        sig ? `指示牌落位：${sig.name}在${sig.position}${sig.house ? `（${sig.house}宫）` : ''}` : '未抽中28/29人物牌，以中心牌或第一张为主题指示',
      ],
    };
  });
}
