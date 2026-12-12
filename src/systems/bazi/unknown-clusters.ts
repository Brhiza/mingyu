import { getYearSixtyCycle, isLiuchong, isStemHe, type EarthRule } from '../ganzhi-foundation';
import { parseQuestionContext } from '../question-context';
import { comparePillars } from './natal-facts';
import { buildPillarFact } from './pillars';
import { shortPillarLabels as shortLabels } from './pillar-labels';
import type { calculateUnknownBaziTime } from './unknown-time';
import { adultCueForProfile, minorCueForProfile } from './unknown-profile-cues';

type UnknownResult = Awaited<ReturnType<typeof calculateUnknownBaziTime>>;
type UnknownSegment = UnknownResult['segments'][number];

export interface EpochGroup {
  key: string;
  yearGanZhi: string;
  monthGanZhi: string;
  dayGanZhi: string;
  items: Array<{ idx: number; seg: UnknownSegment }>;
}

const KEY_REL_NAMES = new Set(['六冲', '六合', '相刑', '六害', '同柱伏吟', '天克地冲']);

function godBucket(tenGod: string): string {
  if (tenGod === '比肩' || tenGod === '劫财') return '比劫';
  if (tenGod === '食神' || tenGod === '伤官') return '食伤';
  if (tenGod === '正财' || tenGod === '偏财') return '财星';
  if (tenGod === '正官' || tenGod === '七杀') return '官杀';
  return '印绶';
}

function classifyHourProfile(seg: UnknownSegment): { key: string; label: string; isMixed: boolean } {
  const stemFam = godBucket(seg.pillars.hour.tenGod);
  const branchGod = seg.pillars.hour.hiddenStems[0]?.tenGod ?? seg.pillars.hour.tenGod;
  const branchFam = godBucket(branchGod);
  if (stemFam === branchFam) {
    return { key: `${stemFam}:pure`, label: `${stemFam}纯旺`, isMixed: false };
  }
  return { key: `${stemFam}/${branchFam}`, label: `${stemFam}坐${branchFam}支`, isMixed: true };
}

function findOpposingBenchmarkYears(
  items: ReadonlyArray<{ idx: number; seg: UnknownSegment }>,
  anchorYear: number,
  dayGan: string,
  earthRule: EarthRule | undefined,
): string {
  const camps = new Map<string, { fav: string[]; unfav: string[]; indices: number[]; items: Array<{ idx: number; seg: UnknownSegment }> }>();
  for (const item of items) {
    const { idx, seg } = item;
    const fav = [...seg.usefulGod.favorableWuxing];
    const unfav = [...seg.usefulGod.unfavorableWuxing];
    const key = `喜${fav.join('') || '调衡'}/忌${unfav.join('') || '无'}`;
    const entry = camps.get(key) ?? { fav, unfav, indices: [], items: [] };
    entry.indices.push(idx + 1);
    entry.items.push(item);
    camps.set(key, entry);
  }
  if (camps.size < 2) return '';
  const campList = [...camps.entries()].sort((a, b) => b[1].indices.length - a[1].indices.length).slice(0, 3);
  const yearSafeForCamp = (yPillar: ReturnType<typeof buildPillarFact>, campItems: Array<{ idx: number; seg: UnknownSegment }>) => {
    const sample = campItems[0]!.seg.pillars;
    for (const pos of ['year', 'month', 'day', 'hour'] as const) {
      const target = sample[pos];
      if (!campItems.every((it) => it.seg.pillars[pos].zhi === target.zhi)) continue;
      if (comparePillars(yPillar, target).some((r) => r.kind === 'tiankediChong' || r.kind === 'liuchong' || r.kind === 'xing')) {
        return false;
      }
    }
    return true;
  };
  const scoreYear = (yPillar: ReturnType<typeof buildPillarFact>, fav: readonly string[], unfav: readonly string[], campItems: Array<{ idx: number; seg: UnknownSegment }>) => {
    let s = 0;
    if (fav.includes(yPillar.stemElement)) s += 1;
    if (fav.includes(yPillar.branchElement)) s += 2;
    if (unfav.includes(yPillar.stemElement)) s -= 1;
    if (unfav.includes(yPillar.branchElement)) s -= 2;
    return {
      score: s,
      cleanWin: s >= 1 && !unfav.includes(yPillar.branchElement) && yearSafeForCamp(yPillar, campItems),
    };
  };
  const scanStart = Math.max(1900, anchorYear - 10);
  const scanEnd = Math.min(2100, anchorYear - 1);
  const perYearScores: Array<{ year: number; gz: string; results: Array<{ score: number; cleanWin: boolean }> }> = [];
  for (let y = scanStart; y <= scanEnd; y++) {
    const gz = getYearSixtyCycle(y);
    const yPillar = buildPillarFact(gz, dayGan, false, earthRule);
    perYearScores.push({
      year: y,
      gz,
      results: campList.map(([, camp]) => scoreYear(yPillar, camp.fav, camp.unfav, camp.items)),
    });
  }
  const campBest = campList.map(([name, camp], cIdx) => {
    const ranked = perYearScores
      .map((row) => {
        const self = row.results[cIdx]!;
        const othersMax = Math.max(...row.results.filter((_, i) => i !== cIdx).map((r) => r.score));
        return { year: row.year, gz: row.gz, diff: self.score - othersMax, cleanWin: self.cleanWin };
      })
      .filter((x) => x.diff > 0 && x.cleanWin)
      .sort((a, b) => b.diff - a.diff || b.year - a.year)
      .slice(0, 2);
    return { name, indices: camp.indices, ranked };
  }).filter((entry) => entry.ranked.length > 0);
  if (campBest.length < 2) return '';
  const fmt = (arr: Array<{ year: number; gz: string }>) => arr.map((x) => `${x.year}${x.gz}`).join('/');
  return `标杆流年反推：${campBest.map((c) => `${c.name}［候${c.indices.join(',')}］利${fmt(c.ranked)}`).join(' vs ')}（按顺遂年份辨阵营）。`;
}

export function buildUnknownBaziClusters(params: {
  epochs: readonly EpochGroup[];
  anchorYear: number;
  birthYear: number;
  earthRule: EarthRule | undefined;
  question?: string;
}): string {
  const { epochs, anchorYear, birthYear, earthRule, question = '' } = params;
  const topic = question ? parseQuestionContext(question).inferredTopic : undefined;
  const totalCount = epochs.reduce((s, e) => s + e.items.length, 0);
  if (totalCount < 4) return '';
  const approxAge = anchorYear - birthYear;
  const isMinor = approxAge < 16;
  const ageLabel = approxAge < 6 ? '幼童' : '未成年';

  const headerTitle = isMinor
    ? `【考时定盘观察锚点（${ageLabel}专属）】`
    : '【考时预聚类与定盘核验锚点】';
  const lines: string[] = [];

  if (isMinor) {
    lines.push(`当前实龄约 ${Math.max(0, approxAge)} 岁（${ageLabel}）：免以过往成人大事定盘；下表仅列各时辰性格倾向与早年环境差异供照护观察。`);
  }
  if (epochs.length > 1) {
    lines.push(`分界核验：当日有 ${epochs.length} 个三柱纪元（跨交节/23:00换日），先核出生时窗再定盘。`);
  }

  for (const [eIdx, epoch] of epochs.entries()) {
    if (epoch.items.length === 1) {
      const only = epoch.items[0]!;
      lines.push(`- 纪元${eIdx + 1}［候${only.idx + 1}·${only.seg.pillars.hour.zhi}时］：切换为「${epoch.yearGanZhi} ${epoch.monthGanZhi} ${epoch.dayGanZhi}」，主格${only.seg.patternOverview.pattern}（${only.seg.strength.status}，喜${only.seg.usefulGod.favorableWuxing.join('') || '调衡'}），须先核查出生是否在该分界时窗内。`);
      continue;
    }

    if (epochs.length > 1) {
      lines.push(`纪元${eIdx + 1}（${epoch.yearGanZhi} ${epoch.monthGanZhi} ${epoch.dayGanZhi}，共${epoch.items.length}候）：`);
    }

    type ClusterBucket = {
      stemFam: string;
      branchFam: string;
      profileLabel: string;
      favKey: string;
      items: Array<{ idx: number; seg: UnknownSegment }>;
    };
    const clusterMap = new Map<string, ClusterBucket>();
    for (const item of epoch.items) {
      const { seg } = item;
      const favKey = seg.usefulGod.favorableWuxing.join('/') || '调衡';
      const prof = classifyHourProfile(seg);
      const stemFam = godBucket(seg.pillars.hour.tenGod);
      const branchFam = godBucket(seg.pillars.hour.hiddenStems[0]?.tenGod ?? seg.pillars.hour.tenGod);
      const strengthTier = ['极弱', '身弱', '偏弱'].includes(seg.strength.status)
        ? 'weak'
        : seg.strength.status === '中和'
          ? 'neutral'
          : 'strong';
      const bucketKey = `${favKey}|${prof.key}|${strengthTier}`;
      const existing = clusterMap.get(bucketKey);
      if (existing) existing.items.push(item);
      else clusterMap.set(bucketKey, { stemFam, branchFam, profileLabel: prof.label, favKey, items: [item] });
    }

    // 若簇数 > 5，按 喜用阵营 + 时干主导大类（官杀区分纯正与混杂）合并
    if (clusterMap.size > 5) {
      const merged = new Map<string, ClusterBucket>();
      for (const item of epoch.items) {
        const { seg } = item;
        const favKey = seg.usefulGod.favorableWuxing.join('/') || '调衡';
        const stemFam = godBucket(seg.pillars.hour.tenGod);
        const branchFam = godBucket(seg.pillars.hour.hiddenStems[0]?.tenGod ?? seg.pillars.hour.tenGod);
        const strengthTier = ['极弱', '身弱', '偏弱'].includes(seg.strength.status)
          ? 'weak'
          : seg.strength.status === '中和'
            ? 'neutral'
            : 'strong';
        const gods = (['year', 'month', 'hour'] as const).map((p) => seg.pillars[p].tenGod);
        const hasMixOK = gods.includes('正官') && gods.includes('七杀');
        const key = `${favKey}|${stemFam}|${strengthTier}${stemFam === '官杀' ? `|${hasMixOK ? 'mixOK' : 'pureOK'}` : ''}`;
        const label = stemFam === '官杀' ? (hasMixOK ? '官杀混杂' : `${seg.pillars.hour.tenGod}主事`) : `${stemFam}主事`;
        const existing = merged.get(key);
        if (existing) existing.items.push(item);
        else merged.set(key, { stemFam, branchFam, profileLabel: label, favKey, items: [item] });
      }
      clusterMap.clear();
      for (const [k, v] of merged) clusterMap.set(k, v);
    }

    for (const bucket of clusterMap.values()) {
      const indices = bucket.items.map((x) => x.idx + 1).join(',');
      const branches = [...new Set(bucket.items.map((x) => x.seg.pillars.hour.zhi))].join('/');
      const patterns = [...new Set(bucket.items.map((x) => x.seg.patternOverview.pattern))].slice(0, 2).join('/');
      const statuses = [...new Set(bucket.items.map((x) => x.seg.strength.status))].join('/');
      const usefulRoles = [...new Set(bucket.items.flatMap((x) => x.seg.usefulGod.useful ?? []))].join('/');
      const hasMixedOfficerKiller = bucket.items.some(({ seg }) => {
        const gods = (['year', 'month', 'hour'] as const).map((p) => seg.pillars[p].tenGod);
        return gods.includes('正官') && gods.includes('七杀');
      });
      const spouseFrictionCount = bucket.items.filter(({ seg }) =>
        seg.natalFacts.relations.some((r) => r.positions.includes('day') && r.positions.includes('hour') && ['六冲', '相刑', '自刑', '六害'].includes(r.name))).length;
      const hasSpouseFriction = spouseFrictionCount > 0 && spouseFrictionCount === bucket.items.length;
      const hasZhengHeSpouseStar = bucket.items.every(({ seg }) => {
        const officerHeCount = (['year', 'month', 'hour'] as const)
          .map((pos) => seg.pillars[pos])
          .filter((p) => (p.tenGod === '正官' || p.tenGod === '七杀') && isStemHe(p.gan, seg.pillars.day.gan))
          .length;
        return officerHeCount >= 2;
      });
      const hasRootClash = bucket.items.every(({ seg }) =>
        isLiuchong(seg.pillars.hour.zhi, seg.pillars.month.zhi) || isLiuchong(seg.pillars.hour.zhi, seg.pillars.day.zhi));
      const monthBranch = bucket.items[0]?.seg.pillars.month.zhi;
      const cue = isMinor
        ? minorCueForProfile(bucket.stemFam)
        : adultCueForProfile(bucket.stemFam, bucket.branchFam, statuses, topic, usefulRoles, { hasMixedOfficerKiller, hasSpouseFriction, hasZhengHeSpouseStar, hasRootClash, monthBranch });
      lines.push(`- 喜${bucket.favKey}·${bucket.profileLabel}簇［${branches}时，候${indices}］：${statuses}·${patterns}；${cue}。`);
    }

    const REL_SEVERITY: Record<string, number> = { 天克地冲: 5, 六冲: 4, 同柱伏吟: 4, 相刑: 3, 六合: 2, 六害: 1 };
    const perCandidateBest = epoch.items.flatMap(({ idx, seg }) => {
      const hourRels = seg.natalFacts.relations.filter((r) => r.positions.includes('hour') && KEY_REL_NAMES.has(r.name));
      if (!hourRels.length) return [];
      const sortedRels = [...hourRels].sort((a, b) => (REL_SEVERITY[b.name] ?? 0) - (REL_SEVERITY[a.name] ?? 0));
      const top = sortedRels[0]!;
      const other = top.positions.find((p) => p !== 'hour') ?? 'day';
      return [{
        idx,
        severity: REL_SEVERITY[top.name] ?? 0,
        label: `候${idx + 1}(${seg.pillars.hour.zhi}${top.name}${shortLabels[other]})`,
      }];
    });
    perCandidateBest.sort((a, b) => b.severity - a.severity || a.idx - b.idx);
    if (perCandidateBest.length) {
      lines.push(`定盘抓手：${perCandidateBest.slice(0, 6).map((x) => x.label).join('、')}${perCandidateBest.length > 6 ? ' 等' : ''}。`);
    }
    if (!isMinor) {
      const bench = findOpposingBenchmarkYears(epoch.items, anchorYear, epoch.items[0]!.seg.pillars.day.gan, earthRule);
      if (bench) lines.push(bench);
    }
  }

  return `${headerTitle}\n${lines.join('\n')}`;
}
