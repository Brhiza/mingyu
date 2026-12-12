import { evaluateSchoolRules, signals } from './shared';
import { deriveDaYouNianChain } from '../bazhai/dayounian';
import { analyzeYangZhaiSanYao } from '../bazhai/sanyao';

type Mountain = { sitMountain: string; houseGua: string };
export function evaluateBazhaiSchoolAlgorithms(
  data: { persons: Array<{ gua: string; group: string; year: number | null }>;
    houses: Array<Mountain & { facingMountain: string }>;
    comparisons: Array<Mountain & { mingGua: string; match: string;
      directions: Array<{ direction: string; ming: string; mingLuck: string; house: string; houseLuck: string }> }> },
  schools: readonly ('bazhaimingjing' | 'yangzhaisanyao')[] | undefined,
) {
  const person = data.persons[0], house = data.houses[0], comp = data.comparisons[0];
  const base = evaluateSchoolRules('bazhai', schools, 'yangzhaisanyao', {
    bazhaimingjing: () => ({ person, comp, house }),
    yangzhaisanyao: () => ({ house, houseGood: comp?.directions
      .filter((direction) => direction.houseLuck === '吉').map((direction) => `${direction.direction}(${direction.house})`).join('、') }),
  });
  const dedupedHouses = data.houses.filter((h, i, arr) => arr.findIndex((x) => x.houseGua === h.houseGua) === i);
  const dedupedComps = data.comparisons.filter((c, i, arr) =>
    arr.findIndex((x) => x.houseGua === c.houseGua && x.mingGua === c.mingGua) === i);
  const formatChain = (gua: string, label: string) => {
    try {
      return `大游年翻卦（${gua}${label}）：${deriveDaYouNianChain(gua).steps.map((s) => `${s.flippedLine}→${s.toGua}(${s.label})`).join('、')}`;
    } catch {
      return '';
    }
  };
  return base.map((item) => {
    if (item.school === 'bazhaimingjing') {
      const targetHouse = dedupedHouses[0];
      const houseChain = targetHouse ? formatChain(targetHouse.houseGua, '宅') : '';
      const mingChain = person?.gua && person.gua !== targetHouse?.houseGua ? formatChain(person.gua, '命') : '';
      const extra = dedupedComps.length > 1
        ? dedupedComps.slice(1).map((c) => `与${c.sitMountain}山${c.houseGua}宅「${c.match}」`)
        : [];
      return { ...item, findings: [...item.findings, ...signals(houseChain, mingChain), ...extra] };
    }
    if (item.school === 'yangzhaisanyao') {
      const targetHouse = dedupedHouses[0];
      const matchedComp = targetHouse
        ? data.comparisons.find((c) => c.sitMountain === targetHouse.sitMountain && c.houseGua === targetHouse.houseGua)
        : undefined;
      const goodList = matchedComp?.directions.filter((d) => d.houseLuck === '吉').map((d) => d.direction) ?? [];
      const nonMetalBad = matchedComp?.directions.filter((d) => d.houseLuck === '凶' && d.direction !== '西北' && d.direction !== '西').map((d) => d.direction) ?? [];
      const badList = nonMetalBad.length ? nonMetalBad : (matchedComp?.directions.filter((d) => d.houseLuck === '凶').map((d) => d.direction) ?? []);
      const chainSummary = targetHouse ? formatChain(targetHouse.houseGua, '宅') : (person?.gua ? formatChain(person.gua, '命') : '');
      const sanYao = targetHouse && goodList.length && badList.length
        ? analyzeYangZhaiSanYao({
            door: goodList[0]!,
            master: goodList[1] ?? goodList[0]!,
            stove: badList[0]!,
            stoveFacing: goodList[0]!,
            house: targetHouse.houseGua,
            mingGua: person?.gua,
          })
        : undefined;
      const sanYaoTabooLine = sanYao
        ? sanYao.taboos.length
          ? `阳宅三要禁忌（${sanYao.taboos.length}项）：${sanYao.taboos.map((t) => `${t.title}[${t.severity}]`).join('、')}${sanYao.verdict.remedies.length ? `；化解：${sanYao.verdict.remedies.slice(0, 2).join('；')}` : ''}`
          : '阳宅三要禁忌：门主灶未触火烧天门/水火相射等忌'
        : '';
      const extra = dedupedHouses.length > 1
        ? dedupedHouses.slice(1).flatMap((h) => {
            const mc = data.comparisons.find((c) => c.sitMountain === h.sitMountain && c.houseGua === h.houseGua);
            const good = mc?.directions.filter((d) => d.houseLuck === '吉').map((d) => `${d.direction}(${d.house})`).join('、');
            return [
              `${h.sitMountain}山${h.facingMountain}向（${h.houseGua}宅）`,
              ...(good ? [`宅卦四吉方（宜门/主/灶）：${good}`] : []),
            ];
          })
        : [];
      return {
        ...item,
        findings: [...item.findings, ...signals(chainSummary, sanYao?.verdict.summary, sanYaoTabooLine), ...extra],
      };
    }
    return item;
  });
}

export function evaluateXuankongSchoolAlgorithms(
  data: { charts: Array<{ period: { yuan: string; yun: number }; sitMountain: string; facingMountain: string;
    mode: string; formation: string; arrival: { shanToMountain: boolean; xiangToFacing: boolean };
    combinations: readonly { name: string }[];
    castleGate?: { candidates?: ReadonlyArray<{ role: string; mountain: string; classification: string }> };
    replacement?: { mountain?: { originalCenterStar: number; replacementStar: number }; facing?: { originalCenterStar: number; replacementStar: number } } }> },
  schools: readonly ('shenshi' | 'wuchang')[] | undefined,
) {
  const first = data.charts[0];
  const yesNo = (value?: boolean) => value ? '是' : '否';
  const castleNote = first?.castleGate?.candidates?.length
    ? `城门诀：${first.castleGate.candidates.map((c) => `${c.role}${c.mountain}方(${c.classification})`).join('、')}`
    : '';
  const replaceNote = first?.replacement?.mountain && first?.replacement?.facing
    ? `替卦换星：山${first.replacement.mountain.originalCenterStar}→${first.replacement.mountain.replacementStar}、向${first.replacement.facing.originalCenterStar}→${first.replacement.facing.replacementStar}`
    : '';
  const base = evaluateSchoolRules('xuankong', schools, 'wuchang', {
    shenshi: () => ({ first, findings: yesNo(first?.arrival.shanToMountain), findings2: yesNo(first?.arrival.xiangToFacing),
      combinations: first?.combinations.map((combo) => combo.name).join('、') || '常规挨星',
      extra: signals(castleNote) }),
    wuchang: () => ({ first, data, extra: signals(castleNote, replaceNote) }),
  });
  if (data.charts.length <= 1) return base;
  return base.map((item) => {
    if (item.school !== 'shenshi') return item;
    const extra = data.charts.slice(1).map((c, idx) =>
      `候选盘${idx + 2}（${c.period.yun}运${c.sitMountain}山${c.facingMountain}向·${c.mode}）：到山${yesNo(c.arrival.shanToMountain)}、到向${yesNo(c.arrival.xiangToFacing)}，组合：${c.combinations.map((combo) => combo.name).join('、') || '常规挨星'}`);
    return { ...item, findings: [...item.findings, ...extra] };
  });
}
