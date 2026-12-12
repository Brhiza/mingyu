import { getBranchWuxing, isChong, isHe, isKe, isSheng, isXing } from '../calendar';
import { isLiuhai, isLiupo } from '../ganzhi-foundation';
import { trueSolarTime } from '../astronomy/true-solar';
import { getCivilDateTimeAtFixedOffset } from '../shared/civil-time';
import type { LiurenEvidenceAnalysis } from './evidence';
import { getDayStemResidence } from './plate';
import type { LiurenData } from './types';

const SANHE_GROUPS: ReadonlyArray<readonly [string, string, string, string]> = [
  ['申', '子', '辰', '水'],
  ['亥', '卯', '未', '木'],
  ['寅', '午', '戌', '火'],
  ['巳', '酉', '丑', '金'],
];
const DE_STEM_RESIDENCE_RE = /^(天德|月德)在([甲乙丙丁戊己庚辛壬癸])$/u;

export function formatCompactShenshaList(
  shensha: LiurenEvidenceAnalysis['traditionalFacts'],
  xunKong?: readonly string[],
  transmissions?: LiurenData['threeTransmissions'],
): string[] {
  const diWangFacts = shensha.filter((item) => item.name === '地网');
  const otherRaw: string[] = [];
  for (const item of shensha) {
    if (item.name === '地网') continue;
    const label = item.originalText || item.promptText;
    const m = DE_STEM_RESIDENCE_RE.exec(label);
    if (m) {
      try {
        const resBranch = getDayStemResidence(m[2]);
        const voidNote = xunKong?.includes(resBranch) ? '·寄宫旬空' : '';
        otherRaw.push(`${m[1]}在${m[2]}(寄${resBranch}${voidNote})`);
        continue;
      } catch {
        // 保留原值兜底
      }
    }
    otherRaw.push(label);
  }
  const uniqueOther = [...new Set(otherRaw)];
  const branchHorse = uniqueOther.find((s) => s.startsWith('支马在'));
  const monthHorse = uniqueOther.find((s) => s.startsWith('驿马在'));
  const sameHorse = Boolean(branchHorse && monthHorse && branchHorse.slice(3) === monthHorse.slice(3));
  const normalizedBase = sameHorse
    ? uniqueOther.filter((s) => s !== branchHorse && s !== monthHorse).concat([`驿马（日支/月建同在${branchHorse!.slice(3)}）`])
    : uniqueOther.map((s) => (s.startsWith('驿马在') ? `月${s}` : s));
  const stageByBranch = new Map<string, string[]>();
  for (const t of transmissions ?? []) {
    const list = stageByBranch.get(t.branch) ?? [];
    list.push(`入${t.stage}`);
    stageByBranch.set(t.branch, list);
  }
  const normalized = normalizedBase.map((s) => {
    const base = /^(?:劫煞在|亡神在|咸池在)/.test(s) ? `月${s}` : s;
    const bm = base.match(/(?:在|寄)([子丑寅卯辰巳午未申酉戌亥])/u);
    const stages = bm?.[1] ? stageByBranch.get(bm[1]) : undefined;
    return stages?.length && !base.includes('入初传') && !base.includes('入中传') && !base.includes('入末传')
      ? `${base}(${stages.join('/')})`
      : base;
  });

  if (diWangFacts.length) {
    const opp = diWangFacts.find((item) => item.promptText.includes('天罗对冲'));
    const ahead = diWangFacts.find((item) => item.promptText.includes('前一'));
    const oppBranch = opp?.originalText?.replace(/^地网在/u, '') ?? '';
    const aheadBranch = ahead?.originalText?.replace(/^地网在/u, '') ?? '';
    if (oppBranch && aheadBranch && oppBranch !== aheadBranch) {
      normalized.push(`地网：${aheadBranch}（日支前一辰派）/${oppBranch}（天罗对冲派）`);
    } else {
      const only = (ahead ?? opp ?? diWangFacts[0]!).originalText || (ahead ?? opp ?? diWangFacts[0]!).promptText;
      if (only) normalized.push(only);
    }
  }
  return normalized;
}

export function formatLiurenTraditionalSection(
  traditional: LiurenEvidenceAnalysis['traditionalFacts'],
  evidence: LiurenEvidenceAnalysis,
  monthBranch: string,
  includeClassics?: boolean,
): string {
  if (!traditional.length) return '';
  const isWinterMonth = ['亥', '子', '丑'].includes(monthBranch);
  const formatFact = (item: typeof traditional[number]) =>
    `${item.promptText}${item.originalText && !item.promptText.includes(item.originalText) ? `；参考资料：${item.originalText}` : ''}`;
  const patternTagHits: string[] = [];
  const restLines: string[] = [];
  for (const item of traditional) {
    if (!includeClassics && (item.kind === '天将乘神' || item.kind === '经典取传规则' || item.kind === '天将属性')) continue;
    const m = /^盘面命中“([^”]+)”结构标签。$/u.exec(item.promptText);
    if (m) {
      const tag = m[1] === '冬蛇掩目' && !isWinterMonth
        ? '冬蛇掩目（阴日昴星课体名，主收敛静守、非指冬季）'
        : m[1] === '递传'
          ? (evidence.transmissionBalance.changes.direction === '逆间传'
            ? (!includeClassics ? '' : '退间传（逆隔一）')
            : evidence.transmissionBalance.changes.direction.includes('逆隔二')
              ? '四孟/仲/季逆传（逆跳三位，非退间传）'
              : evidence.transmissionBalance.changes.direction)
          : m[1] === '传不逢空' && evidence.transmissionBalance.stages.some((s) => s.voidStatus === '陷空')
            ? `天盘传不逢空（仅${evidence.transmissionBalance.stages.filter((s) => s.voidStatus === '陷空').map((s) => `${s.stage}${s.branch}`).join('、')}坐地盘陷空，余传坐实）`
            : m[1];
      if (tag) patternTagHits.push(tag);
    } else if (item.kind === '天将属性' && item.name && !item.promptText.startsWith(item.name)) {
      restLines.push(`${item.name}：${item.promptText}`);
    } else {
      restLines.push(includeClassics ? formatFact(item) : item.promptText);
    }
  }
  return [
    patternTagHits.length ? `课体：${patternTagHits.join('、')}。` : '',
    ...restLines,
  ]
    .filter(Boolean)
    .join('\n');
}

export function describeLiurenPairImpact(
  branch: string,
  dayBranch: string,
  monthBranch: string,
  xunKong?: readonly string[],
): string {
  const tags: string[] = [];
  const isVoid = Boolean(xunKong?.includes(branch));
  const sanhuiFull = [
    ['寅', '卯', '辰', '木'],
    ['巳', '午', '未', '火'],
    ['申', '酉', '戌', '金'],
    ['亥', '子', '丑', '水'],
  ].find((g) => {
    const m: readonly string[] = g.slice(0, 3);
    return m.includes(branch) && m.includes(dayBranch) && m.includes(monthBranch)
      && new Set([branch, dayBranch, monthBranch]).size === 3;
  });
  if (sanhuiFull) tags.push(`与日月三会${sanhuiFull[3]}局`);
  const sanheFull = SANHE_GROUPS.find((g) => {
    const m: readonly string[] = g.slice(0, 3);
    return m.includes(branch) && m.includes(dayBranch) && m.includes(monthBranch)
      && new Set([branch, dayBranch, monthBranch]).size === 3;
  });
  if (sanheFull) tags.push(`与日月三合${sanheFull[3]}局`);
  if (branch === dayBranch) tags.push('值日支');
  if (isChong(branch, dayBranch)) tags.push('日冲');
  if (isHe(branch, dayBranch)) tags.push('日合');
  if (isXing(branch, dayBranch)) tags.push('日刑');
  if (isLiuhai(branch, dayBranch)) tags.push('日害');
  if (isLiupo(branch, dayBranch)) tags.push('与日支相破');
  if (!sanheFull) {
    const halfDay = SANHE_GROUPS.find((g) => {
      const m: readonly string[] = g.slice(0, 3);
      return branch !== dayBranch && m.includes(branch) && m.includes(dayBranch);
    });
    if (halfDay) tags.push(`日半合${halfDay[3]}`);
  }
  if (branch === monthBranch) {
    tags.push(isVoid ? '值月建逢旬空（当令不作真空论，出旬即实）' : '值月建');
  }
  if (isChong(branch, monthBranch)) tags.push('月破');
  if (isHe(branch, monthBranch)) tags.push('月合');
  if (isXing(branch, monthBranch)) tags.push('月刑');
  if (isLiuhai(branch, monthBranch)) tags.push('月害');
  if (isLiupo(branch, monthBranch)) tags.push('与月建相破');
  if (!sanheFull) {
    const halfMonth = SANHE_GROUPS.find((g) => {
      const m: readonly string[] = g.slice(0, 3);
      return branch !== monthBranch && m.includes(branch) && m.includes(monthBranch);
    });
    if (halfMonth) tags.push(`月半合${halfMonth[3]}`);
  }
  if (tags.length) return [...new Set(tags)].join('·');
  const brEl = getBranchWuxing(branch);
  const mEl = getBranchWuxing(monthBranch);
  if (brEl && mEl) {
    if (isKe(mEl, brEl)) return `日月无冲合刑害·月令${mEl}克${brEl}`;
    if (isSheng(mEl, brEl)) return `日月无冲合刑害·月令${mEl}生${brEl}`;
    if (isKe(brEl, mEl)) return `日月无冲合刑害·${brEl}耗克月令${mEl}`;
    if (isSheng(brEl, mEl)) return `日月无冲合刑害·${brEl}泄气于月令${mEl}`;
  }
  return '日月中平（无冲合刑害·与月令比和）';
}

export function computeShichenBoundaryHint(timestamp: number): string {
  const c = getCivilDateTimeAtFixedOffset(new Date(timestamp), 8);
  const totalMin = c.hour * 60 + c.minute;
  let bestDist = Infinity;
  let bestBoundary = 0;
  for (let h = 1; h <= 23; h += 2) {
    const bMin = h * 60;
    const diff = totalMin - bMin;
    const wrappedDiff = diff > 720 ? diff - 1440 : diff < -720 ? diff + 1440 : diff;
    if (Math.abs(wrappedDiff) < Math.abs(bestDist)) {
      bestDist = wrappedDiff;
      bestBoundary = h;
    }
  }
  if (Math.abs(bestDist) > 25) return '';
  const eotMin = trueSolarTime(new Date(timestamp), 120).equationOfTimeMinutes;
  const lonCut = (120 - (bestDist + eotMin) / 4).toFixed(1);
  return `（提示：占时距${String(bestBoundary).padStart(2, '0')}:00换时仅${Math.abs(bestDist)}分，${bestDist >= 0 ? `东经约${lonCut}°以西` : `东经约${lonCut}°以东`}若按起课地真太阳时将跨入相邻时辰重排，当前未设经度默认北京时间）`;
}
