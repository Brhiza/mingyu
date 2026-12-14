import { asNumber, asRecord, asString, records, type UnknownRecord } from '../shared/types';

/** 使用引擎已经匹配的命卦、山向和飞星盘索引。单层资料也保留每个候选。 */
export function flyingStarCandidates(data: UnknownRecord, residential: boolean) {
  const bazhai = asRecord(data.bazhai);
  const charts = records((residential ? asRecord(data.xuankong) : data)?.charts);
  const links = records(data.links);
  const comparisons = records(bazhai?.comparisons);
  const persons = records(bazhai?.persons);
  const houses = records(data.houses ?? bazhai?.houses);
  const mingPalaces = records(bazhai?.mingPalaces);
  const housePalaces = records(data.housePalaces ?? bazhai?.housePalaces);
  function row(chart?: UnknownRecord, comparison?: UnknownRecord, person?: UnknownRecord, house?: UnknownRecord) {
    const year = comparison?.year ?? person?.year;
    const mountain = chart?.sitMountain ?? comparison?.sitMountain ?? house?.sitMountain;
    const resident = person ?? persons.find(p => p.year === year);
    const building = house ?? houses.find(h => h.sitMountain === mountain);
    const ming = asString(comparison?.mingGua ?? resident?.gua);
    const period = asNumber(asRecord(chart?.period)?.yun);
    const label = [
      year && `${year}年`, ming && `${ming}命`, period && `${period}运`, mountain && `${mountain}山`, asString(chart?.mode),
    ].filter(Boolean).join(' · ');
    return { chart, comparison, person: resident, house: building, label,
      mingPalace: mingPalaces.find(p => p.year === year), housePalace: housePalaces.find(h => h.sitMountain === mountain) };
  }
  if (links.length) return links.map(link => row(charts[asNumber(link.xuanChartIndex) ?? -1], comparisons.find(c =>
    c.year === link.personYear && c.mingGua === link.mingGua && c.sitMountain === link.sitMountain)));
  if (charts.length) return charts.map(chart => row(chart, comparisons.find(c => c.sitMountain === chart.sitMountain)));
  if (comparisons.length) return comparisons.map(c => row(undefined, c));
  if (persons.length) return persons.map(p => row(undefined, undefined, p));
  return houses.map(h => row(undefined, undefined, undefined, h));
}
