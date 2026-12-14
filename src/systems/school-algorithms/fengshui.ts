import type { XuankongData } from '../xuankong/flow-alerts';
import { extractSanYaoAndCourtsFromQuestion } from '../bazhai/sanyao-prompt';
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
  question = '',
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
      if (data.persons.length > 1) {
        const findings = data.persons.flatMap(candidate => {
          const matches = dedupedComps.filter(comp => comp.mingGua === candidate.gua)
            .map(comp => `与${comp.sitMountain}山${comp.houseGua}宅「${comp.match}」`);
          return [
            `${candidate.year === null ? '指定' : candidate.year + '年'}命卦${candidate.gua}（${candidate.group}）${matches.join('、') || '，未提供坐山'}`,
            ...signals(formatChain(candidate.gua, '命')),
          ];
        });
        return { ...item, findings: [...findings, ...signals(...dedupedHouses.map(h => formatChain(h.houseGua, '宅')))] };
      }
      const extra = dedupedComps.length > 1
        ? dedupedComps.slice(1).map((c) => `与${c.sitMountain}山${c.houseGua}宅「${c.match}」`)
        : [];
      return { ...item, findings: [...item.findings, ...signals(houseChain, mingChain), ...extra] };
    }
    if (item.school === 'yangzhaisanyao') {
      const targetHouse = dedupedHouses[0];
      const { door, master, stove, stoveFacing } = extractSanYaoAndCourtsFromQuestion(question);
      const chainSummary = targetHouse ? formatChain(targetHouse.houseGua, '宅') : (person?.gua ? formatChain(person.gua, '命') : '');
      const sanYao = door && master && stove
        ? analyzeYangZhaiSanYao({ door, master, stove, stoveFacing,
            house: dedupedHouses.length === 1 ? targetHouse?.houseGua : undefined,
            mingGua: data.persons.length === 1 ? person?.gua : undefined })
        : undefined;
      const sanYaoTabooLine = sanYao
        ? sanYao.taboos.length
          ? `阳宅三要禁忌（${sanYao.taboos.length}项）：${sanYao.taboos.map((t) => `${t.title}[${t.severity}]`).join('、')}${sanYao.verdict.remedies.length ? `；化解：${sanYao.verdict.remedies.slice(0, 2).join('；')}` : ''}`
          : '阳宅三要禁忌：门主灶未触火烧天门/水火相射等忌'
        : '阳宅三要禁忌待核：须提供门、主、灶实际方位。理论选址不能代替实测。';
      const extra = dedupedHouses.length > 1
        ? dedupedHouses.slice(1).flatMap((h) => {
            const mc = data.comparisons.find((c) => c.sitMountain === h.sitMountain && c.houseGua === h.houseGua);
            const good = mc?.directions.filter((d) => d.houseLuck === '吉').map((d) => `${d.direction}(${d.house})`).join('、');
            return [
              `${h.sitMountain}山${h.facingMountain}向（${h.houseGua}宅）`,
              ...(good ? [`宅卦四吉方（门、主房及灶口朝向参考，灶座另核压凶）：${good}`] : []),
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

type Plate = XuankongData['charts'][number];

function castleNote(plate: Plate) {
  const gates = plate.castleGate?.candidates ?? [];
  if (!gates.length) return '';
  const evidence = gates.map(c => {
    const reference = c.evidence?.referenceMountain;
    const path = reference ? `，运星${c.yunStar}参${reference}山${c.flyDirection}到${c.arrivalStar}` : '';
    return `${c.role}${c.mountain}方(${c.classification}${path})`;
  });
  return `城门诀：${evidence.join('、')}`;
}

function replacementNote(plate: Plate) {
  const { mountain, facing } = plate.replacement ?? {};
  return mountain && facing
    ? `替卦换星：山${mountain.originalCenterStar}→${mountain.replacementStar}、向${facing.originalCenterStar}→${facing.replacementStar}`
    : '';
}

function centerNote(plate?: Plate) {
  return plate?.isCenterReading === undefined ? '' : plate.isCenterReading ? '·中心读数' : '·误差候选';
}

function plateLabel(plate: Plate, index: number) {
  const center = centerNote(plate);
  return `候选盘${index + 1}（${plate.period.yun}运${plate.sitMountain}山${plate.facingMountain}向·${plate.mode}${center}）`;
}

export function evaluateXuankongSchoolAlgorithms(
  data: Pick<XuankongData, 'charts'>,
  schools: readonly ('shenshi' | 'wuchang')[] | undefined,
) {
  const first = data.charts[0];
  const yesNo = (value?: boolean) => value ? '是' : '否';
  const combinations = (plate: Plate) => plate.combinations.map(combo => combo.name).join('、') || '常规挨星';
  return evaluateSchoolRules('xuankong', schools, 'wuchang', {
    shenshi: () => ({ first, center: centerNote(first), findings: yesNo(first?.arrival.shanToMountain), findings2: yesNo(first?.arrival.xiangToFacing),
      combinations: first && combinations(first),
      extra: signals(first && castleNote(first), ...data.charts.slice(1).map((c, idx) =>
        `${plateLabel(c, idx + 1)}：${c.formation}，原建运到山${yesNo(c.arrival.shanToMountain)}、到向${yesNo(c.arrival.xiangToFacing)}，组合：${combinations(c)}；${castleNote(c)}`)) }),
    wuchang: () => ({ first, data, extra: data.charts.map((c, idx) =>
      `${plateLabel(c, idx)}：${signals(replacementNote(c), castleNote(c)).join('；')}`) }),
  });
}
