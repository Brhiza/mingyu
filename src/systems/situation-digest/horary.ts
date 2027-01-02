import { formatOrb } from '../astronomy/circle-math';
import rules from './field-rules.json';
import { CLASSICAL_PLANETS, TRADITIONAL_RULER_BY_SIGN, WESTERN_PLANET_NAMES_ZH } from '../astrology/constants';
import { ASPECT_NAME_ZH } from './astrology-topic-labels';
import { horaryRoles } from '../horary/significator-roles';
import { arrayField, extractDigest, textField } from './fields';
import type { DigestRecord } from './types';

export function digestHorary(rec: DigestRecord): string[] {
  const planet = (value: unknown) => {
    const name = textField(value);
    const key = name.toLowerCase();
    return (CLASSICAL_PLANETS as readonly string[]).includes(key) ? WESTERN_PLANET_NAMES_ZH[key] : name;
  };
  const isVoid = Boolean((rec.voidOfCourse as { isVoid?: boolean } | undefined)?.isVoid);
  const nextMoon = (rec.moonFlow as { nextAspectBeforeSignExit?: { aspect?: string; other?: string; orbDeg?: number } | null } | undefined)?.nextAspectBeforeSignExit;
  const moon = isVoid
    ? '空亡'
    : nextMoon?.other
      ? `下一入相${ASPECT_NAME_ZH[nextMoon.aspect ?? ''] ?? nextMoon.aspect ?? ''}${planet(nextMoon.other)}${typeof nextMoon.orbDeg === 'number' ? `(${formatOrb(nextMoon.orbDeg)}°)` : ''}`
      : '仍有入相';
  const count = arrayField(rec.strictures).length;
  const planetsMap = rec.planets as Record<string, {
    nameZh?: string; retrograde?: boolean; viaCombusta?: boolean; house?: number;
    dignityBreakdown?: { total?: number; detriment?: boolean; fall?: boolean; peregrine?: boolean };
  }> | undefined;
  const checkKeys = new Set([
    textField(rec.querentLord).toLowerCase(),
    textField(rec.quesitedLord).toLowerCase(),
    'moon',
  ].filter(Boolean));
  if (Array.isArray(rec.cusps) && rec.cusps.length === 12) {
    for (const h of [4, 9, 10]) {
      const deg = Number(rec.cusps[h - 1]);
      if (Number.isFinite(deg)) {
        const sIdx = Math.floor((((deg % 360) + 360) % 360) / 30);
        if (TRADITIONAL_RULER_BY_SIGN[sIdx]) checkKeys.add(TRADITIONAL_RULER_BY_SIGN[sIdx]!);
      }
    }
  }
  const majorMutualPlanets = new Set(
    (rec.mutualReceptions as Array<{ type?: string; planetA?: string; planetB?: string }> | undefined)
      ?.filter((m) => m.type === 'major_mutual')
      .flatMap((m) => [m.planetA, m.planetB]) ?? [],
  );
  const weakSigs: string[] = [];
  if (planetsMap) {
    for (const k of checkKeys) {
      const st = planetsMap[k];
      if (!st) continue;
      const tot = st.dignityBreakdown?.total ?? 0;
      const tags = [
        st.dignityBreakdown?.detriment ? '失势' : '',
        st.dignityBreakdown?.fall ? '落陷' : '',
        st.dignityBreakdown?.peregrine ? '游走' : '',
        st.viaCombusta ? '燃烧之路' : '',
        st.retrograde ? '逆行' : '',
      ].filter(Boolean);
      if (tot <= -5 || (tags.length >= 2 && (st.dignityBreakdown?.detriment || st.dignityBreakdown?.fall || st.viaCombusta))) {
        const mutualTag = majorMutualPlanets.has(k) ? '·强互容缓和' : '';
        weakSigs.push(`${st.nameZh ?? planet(k)}(${tot}分·${tags.join('/')}${mutualTag})`);
      }
    }
  }
  const roles = horaryRoles(textField(rec.querentLord), textField(rec.quesitedLord));
  const strictSuffix = `${count ? `，审盘警示 ${count} 项` : roles.gap ? '' : '，盘面有效'}${roles.note ? `；${roles.note}` : ''}${weakSigs.length ? `；承压征象：${weakSigs.join('、')}` : ''}`;
  return extractDigest({ asc: rec.asc, querent: planet(rec.querentLord), quesited: planet(rec.quesitedLord),
    moon, strictures: strictSuffix }, rules.horary);
}
