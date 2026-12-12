import { resolveBaziAnchorYear } from './bazi/natal-prompt';
import { getYearSixtyCycle } from './ganzhi-foundation';
import { getCivilDateTimeAtFixedOffset, getHistoricalTimezoneOffsetAt, parseIsoTimestamp } from './shared/civil-time';
import { parseSolarDate } from './ziwei/index';
import { formatScopeMutagens } from './ziwei-flying';
import { getMutagensByStem, type HeavenlyStem } from './ziwei/index';
import type { BaziZiweiData } from './bazi-ziwei';
import { type BaziZiweiView } from './bazi-ziwei-header';

export function collectTimingLine(value: BaziZiweiView, data: BaziZiweiData, anchorStr?: string, anchorYear = resolveBaziAnchorYear(anchorStr)) {
  const { bazi } = data.charts;
  const alignment = data.alignment.kind;
  let bzTimingText = value.baziLocated
    ? `当前${value.baziLocated.cycle ? `大运${value.baziLocated.cycle.ganZhi}` : '童限'}、流年${value.baziLocated.year.ganZhi}`
    : '';
  if (!bzTimingText && alignment === 'exact' && bazi.fortune && anchorStr) {
    const parsedTs = Date.parse(anchorStr);
    const cy = Number.isFinite(parsedTs)
      ? bazi.fortune.cycles.find((c) => c.startTimestamp <= parsedTs && parsedTs < c.endTimestamp)
      : undefined;
    const minTs = Date.UTC(anchorYear, 0, 1);
    const maxTs = Date.UTC(anchorYear + 2, 11, 31, 23, 59, 59);
    const nextIdx = bazi.fortune.cycles.findIndex((c, idx) => idx > 0 && c.startTimestamp >= minTs && c.startTimestamp <= maxTs);
    const transNote = nextIdx > 0
      ? (() => {
          const c = bazi.fortune.cycles[nextIdx]!;
          const prev = bazi.fortune.cycles[nextIdx - 1]!;
          const d = new Date(c.startTimestamp + (bazi.chart?.basis.timezone ?? 8) * 3600_000);
          return `（交脱:${d.getUTCFullYear()}/${d.getUTCMonth() + 1}月${prev.ganZhi}→${c.ganZhi}）`;
        })()
      : '';
    const yearsStr = [0, 1, 2].map((off) => `${anchorYear + off}${getYearSixtyCycle(anchorYear + off)}`).join('/');
    bzTimingText = `参考${cy ? `大运${cy.ganZhi}` : '大运已定'}${transNote}·近3年：${yearsStr}`;
  }
  let zwTimingText = value.ziweiReference
    ? `${value.ziweiReference.layers.decadal.name || '大限'}${value.ziweiReference.layers.decadal.heavenlyStem}${value.ziweiReference.layers.decadal.earthlyBranch}（${formatScopeMutagens(value.ziweiReference.layers.decadal.mutagenPlacements)}）、流年${value.ziweiReference.layers.yearly.heavenlyStem}${value.ziweiReference.layers.yearly.earthlyBranch}（${formatScopeMutagens(value.ziweiReference.layers.yearly.mutagenPlacements)}）`
    : '';
  if (!zwTimingText && alignment === 'exact' && anchorStr) {
    const birthDate = parseSolarDate(value.ziweiBasis.effectiveDate);
    let nomAge = Number.isFinite(birthDate.year) ? Math.max(1, anchorYear - birthDate.year + 1) : undefined;
    if (value.ziweiBasis.rules.ageDivide === 'birthday' && Number.isFinite(birthDate.year)) {
      const refTs = parseIsoTimestamp(anchorStr);
      if (Number.isFinite(refTs)) {
        const tzId = data.input.birth?.timeZoneId;
        const tz = tzId
          ? getHistoricalTimezoneOffsetAt(new Date(refTs), tzId)
          : (value.ziweiBasis.timezone ?? 8);
        const refCivil = getCivilDateTimeAtFixedOffset(new Date(refTs), tz);
        const beforeBirthday = refCivil.month < birthDate.month || (refCivil.month === birthDate.month && refCivil.day < birthDate.day);
        nomAge = Math.max(1, refCivil.year - birthDate.year + 1 - Number(beforeBirthday));
      }
    }
    const curDecadal = nomAge !== undefined
      ? value.ziwei.palaces.find((p) => nomAge >= p.decadal.range[0] && nomAge <= p.decadal.range[1])
      : undefined;
    const childhoodPalaceName = nomAge !== undefined && !curDecadal
      ? (['命宫', '财帛', '疾厄', '夫妻', '福德', '官禄'] as const)[(nomAge - 1) % 6]
      : undefined;
    const childhoodPalace = childhoodPalaceName
      ? value.ziwei.palaces.find((p) => p.name === childhoodPalaceName)
      : undefined;
    const mutLabel = (stem: string) => {
      const ms = getMutagensByStem(stem as HeavenlyStem, value.ziweiBasis.rules.mutagenSchool);
      return ms.length === 4 ? `禄${ms[0]}/权${ms[1]}/科${ms[2]}/忌${ms[3]}` : '';
    };
    const annSummary = [0, 1, 2].map((off) => {
      const yr = anchorYear + off;
      const gz = getYearSixtyCycle(yr);
      const p = value.ziwei.palaces.find((x) => x.earthlyBranch === gz[1]);
      const ms = getMutagensByStem(gz[0] as HeavenlyStem, value.ziweiBasis.rules.mutagenSchool);
      return `${yr}${gz}(${p?.name ?? gz[1]}·禄${ms[0]}/忌${ms[3]})`;
    }).join('/');
    zwTimingText = curDecadal
      ? `参考第${Math.ceil(curDecadal.decadal.range[0] / 10)}大限·${curDecadal.name}${curDecadal.heavenlyStem}${curDecadal.earthlyBranch}(${curDecadal.decadal.range.join('–')}岁·${mutLabel(curDecadal.heavenlyStem)})、流年${annSummary}`
      : childhoodPalace
        ? `参考童限·${childhoodPalace.name}${childhoodPalace.heavenlyStem}${childhoodPalace.earthlyBranch}(${nomAge}岁·${mutLabel(childhoodPalace.heavenlyStem)})、流年${annSummary}`
        : '未指定运限参考时刻';
  }
  return { bzTimingText, zwTimingText };
}
