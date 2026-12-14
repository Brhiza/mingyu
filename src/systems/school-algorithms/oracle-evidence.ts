import { decisionCombinations } from '../ziwei-card-combinations';
import type { ZiweiCardsData } from '../ziwei-cards';
import type { YapaiData } from '../yapai';
import type { NumberEnergyData } from '../number-energy';
import { selectedEvidence } from './selected-evidence';

export function numberEvidence(data: NumberEnergyData, schools?: readonly ('bagua-pairs' | 'numerology-80')[]) {
  return selectedEvidence('number-energy', schools, {
    'bagua-pairs': () => {
      const pairs = data.energyPairs;
      const counts = new Map<string, number>();
      for (const item of pairs) counts.set(item.pair, (counts.get(item.pair) ?? 0) + 1);
      const proof = [...new Map(pairs.map(({ pair, trigramEvidence }) => [pair, trigramEvidence]))]
        .map(([pair, e]) => `${pair}×${counts.get(pair)}：${e.from.name}→${e.to.name}，${e.changedLineText}，${e.name}·${e.starName}`);
      return pairs.length ? [
        `取${pairs.length}组，夹数按原位记录，末组${pairs.at(-1)!.span}取${pairs.at(-1)!.pair}`,
        ...proof,
      ] : ['去除夹数后不足两个卦数，无法判断八星卦变'];
    },
    'numerology-80': () => {
      const sum = data.alphanumericSum;
      const digits = data.alphanumeric.replace(/\D/g, '');
      const primary = data.input.purpose === 'plate' || !digits ? String(sum) : digits;
      return [
        `主取${primary}，八十循环得${data.primaryIndex}（${data.primaryNumerology.level}）`,
        `数字和${data.digitSum}＋字母序号和${sum - data.digitSum}＝${sum}，循环得${data.sumIndex}（${data.sumNumerology.level}）`,
        data.primaryIndex === data.sumIndex ? '两次取数同值，不作两条独立证据' : '主数与数值和不同，分开读数，不相加评分',
      ];
    },
  });
}

export function starCardEvidence(data: ZiweiCardsData, schools?: readonly ('xingqing' | 'sihua-geju')[]) {
  return selectedEvidence('ziwei-cards', schools, {
    xingqing: () => {
      const { major, auspicious, malefic } = data.groupCounts;
      const { counts } = data.elementFlow;
      return [
        `主星${major}、吉辅${auspicious}、煞曜${malefic}：${data.drawn.map(({ card, positionName }) => `${positionName}·${card.nameZh}（${card.groupZh}）`).join('、')}`,
        !major ? '无主星，按实际辅煞牌位参看，不补造主星' : '以实抽主星所在牌位为主',
        data.elementFlow.links.length ? `阵内相生${counts.相生}、相克${counts.相克}、比和${counts.比和}` : '单牌没有牌间生克',
      ];
    },
    'sihua-geju': () => {
      const hits = data.drawn.filter(item => item.siHua).map(item => `${item.positionName}·${item.card.nameZh}${item.siHua}`);
      return [
        data.enableSihua
          ? `${data.siHuaStemSource === 'manual' ? '手定' : '北京占日'}${data.siHuaStem}干：${hits.join('、') || '所抽牌均未命中四化'}`
          : '本次已关闭四化，仅核组合，不补取日干',
        data.spread === 'decision' ? `两案分核，跨案不并格：${decisionCombinations(data.drawn)}`
          : data.combinations.length ? `实成组合${data.combinations.length}组：${data.combinations.map(c => c.name).join('、')}` : '未命中已收录组合',
      ];
    },
  });
}

export function dominoEvidence(data: Pick<YapaiData, 'groups' | 'tiles'>, schools?: readonly ('fushu' | 'xiangyi')[]) {
  return selectedEvidence('yapai', schools, {
    fushu: () => data.groups.map(({ nameZh, result }) => {
      if (result.kind === 'pair') return `${nameZh}：${result.nameZh}，${result.isHeShi ? '合十' : '未合十'}，${result.gang ?? '无杠'}，去十余${result.remainderPips}`;
      if (result.kind === 'round') {
        const sum = result.sets.map(set => set.openings).join('＋') || '0';
        return `${nameZh}：${sum}＝${result.openings}开，${result.openings ? result.grade : '零开另论'}，未计开${result.unmatchedPositions.length}张`;
      }
      return `${nameZh}：点面1至6各${result.counts.slice(1).join('/')}次，${result.nameZh}（${result.grade}）`;
    }),
    xiangyi: () => data.groups.map(({ nameZh, indices }) => {
      const tiles = indices.map(index => data.tiles[index]!);
      const wen = tiles.filter(tile => tile.category === 'wen').length;
      const red = tiles.reduce((sum, tile) => sum + tile.redPips, 0);
      const black = tiles.reduce((sum, tile) => sum + tile.blackPips, 0);
      const doubles = tiles.filter(tile => tile.topPip === tile.bottomPip).length;
      return `${nameZh}：文${wen}武${tiles.length - wen}，红${red}黑${black}，上下同点${doubles}张`;
    }),
  });
}
