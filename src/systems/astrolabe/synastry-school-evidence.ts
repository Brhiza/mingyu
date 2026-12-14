import { wholeSignHouse } from '../astronomy/circle-math';
import { selectedEvidence } from '../school-algorithms/selected-evidence';
import type { AstrolabeChart, AstrolabeSynastryData } from '../astrolabe-synastry';

function crossLuminaries(
  host: AstrolabeChart, hostName: string, visitor: AstrolabeChart, visitorName: string,
) {
  const asc = host.angles.find(point => point.id === 'asc');
  const sect = host.basis.dayChart ? '昼盘' : '夜盘';
  if (!asc) return `${hostName}${sect}未列上升，不能定位整宫`;
  const locations = visitor.points
    .filter(({ id }) => id === 'sun' || id === 'moon')
    .map(point => `${point.name}第${wholeSignHouse(point.signIndex, asc.signIndex)}宫`);
  return `${hostName}${sect}以上升${asc.sign}为一宫，${visitorName}日月互落：${locations.join('、') || '日月未列'}`;
}

export function synastrySchoolEvidence(
  full: AstrolabeSynastryData, names: [string, string],
  schools?: NonNullable<AstrolabeSynastryData['input']['prompt']>['schools'],
) {
  const { charts: { person1, person2 }, counts, receptions, transits, annualSync } = full;
  const [first, second] = names;
  return selectedEvidence('astrolabe-synastry', schools, {
    modern: () => [
      `全量跨盘相位${counts.matchedAspects}条，接口返回${counts.returnedAspects}条，省略${counts.omittedAspects}条`,
      full.settings.includeHouseOverlays ? `双向落宫${counts.overlays}条` : '未启用双向落宫',
      full.composite ? `中点组合盘全量相位${full.composite.aspects.length}条` : '未启用中点组合盘',
    ],
    traditional: () => {
      const mutual = receptions.filter(r => r.type === 'mutual').length;
      const firstHost = receptions.filter(r => r.receiver === 'person1').length;
      const secondHost = receptions.filter(r => r.receiver === 'person2').length;
      return [
        `庙旺互容${mutual}组（不要求成相）`,
        `有相位的单向接纳：${first}接纳${second}共${firstHost}条、${second}接纳${first}共${secondHost}条，互容另计`,
      ];
    },
    hellenistic: () => [
      crossLuminaries(person1, first, person2, second),
      crossLuminaries(person2, second, person1, first),
      '以上按双方本命日月另作整宫对照，不替换所选计算点或原宫制落宫',
    ],
    timing: () => [
      transits ? `同刻行运全量：${first}${transits.toPerson1.length}条、${second}${transits.toPerson2.length}条` : '无双人行运快照',
      annualSync ? `年度同步：${annualSync.startYear}–${annualSync.endYear}年中${annualSync.years.filter(y => y.validFrom).length}年有有效问期` : '无年度同步',
      annualSync ? `按双方同时入限取${annualSync.years.reduce((n, y) => n + y.windows.length, 0)}段同步窗口，按星和年份分别计。双方相位明细列每星共同最紧时点`
        : transits ? '参考时点之外的连续应期缺证' : '本次仅静态合盘，不推断具体应期',
    ],
  });
}
