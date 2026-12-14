import { evaluateLinksForResidential } from './matrix';
import type { BazhaiData, ResidentialLinksContext } from './types';

type Choice = 'bazhaimingjing' | 'shenshi' | 'hecan';

export function residentialSchoolEvidence(
  data: ResidentialLinksContext & { bazhai: BazhaiData | null },
  schools?: readonly Choice[],
) {
  return schools?.map(school => {
    if (school === 'bazhaimingjing') {
      const matches = data.bazhai?.comparisons.map(c =>
        `${c.year === null ? '' : c.year + '年'}${c.mingGua}命×${c.sitMountain}山${c.houseGua}宅${c.match}，命生气在${c.directions.find(d => d.ming === '生气')?.direction ?? '待核'}、宅生气在${c.directions.find(d => d.house === '生气')?.direction ?? '待核'}`);
      return `八宅明镜取证｜${matches?.join('；') || '缺居住人命卦或住宅坐向，无法对照人宅游年'}`;
    }
    if (school === 'shenshi') {
      const plates = data.xuankong?.charts.map(c =>
        `${c.period.yun}运${c.sitMountain}山${c.facingMountain}向，${c.mode}，${c.formation}`);
      return `沈氏玄空取证｜${plates?.join('；') || '缺坐向或宅运依据，不能推出山向星'}`;
    }
    const tiers = { safe: '同向', conflict: '有分歧', avoid: '有制约' };
    const pairs = evaluateLinksForResidential(data).map(({ link, yun, evalDirs }) => {
      const directions = evalDirs.filter(d => d.bothBazhaiLucky).map(d =>
        `${d.direction}方命${d.ming}宅${d.house}、山${d.shanStar}向${d.xiangStar}（${tiers[d.tier]}·${d.summaryTag}）`);
      const year = link.personYear === null ? '' : link.personYear + '年';
      const period = yun !== link.yun ? `（按${yun}运评估）` : '';
      const contrast = evalDirs.filter(d => !d.bothBazhaiLucky && d.mingLucky !== d.houseLucky);
      const split = contrast.length ? `；命宅不一致：${contrast.map(d => `${d.direction}方命${d.ming}/宅${d.house}`).join('、')}` : '';
      return `${year}${link.mingGua}命×${link.yun}运${link.sitMountain}山${period}，人宅同吉方与飞星对照：${directions.join('、') || '无人宅同吉方'}${split}`;
    });
    return `八宅玄空合参取证｜${pairs.join('；') || '两盘资料未齐，不能做八方交叉判断'}`;
  }).join('\n') ?? '';
}
