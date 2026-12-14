import { getBranchWuxing, getSeasonState, isKe, isLiuchong, isSheng } from './relations';
import type { LiuyaoUsefulGodCandidate } from './evidence-types';
import type { LiuyaoYaoDetail } from './types';
import { hiddenEarthEndsAtSi } from './life-stage';
import { hasReturnSupport, liuyaoChangeLabels } from './change-labels';

type Hidden = Pick<LiuyaoUsefulGodCandidate['references'][number], 'position' | 'branch' | 'sixRelative' | 'wuxing' | 'isVoid'>;

/**
 * 《增删卜易·飞伏神章》姤卦问财取寅卯日月，遁卦问子孙取亥子日月。
 * 以所缺六亲的五行判日月，非仅比较伏支同字；无对应日月才落到本宫首卦。
 * 只服务于选派解读，保留原卦全部飞伏和世应。
 */
export function concealedFocus(ref: Hidden | undefined, month: string, day: string) {
  if (!ref || !month || !day) return;
  const { position, branch, sixRelative, wuxing, isVoid } = ref;
  const clocks = [{ name: '月建', branch: month }, { name: '日辰', branch: day }];
  const same = clocks.filter(c => getBranchWuxing(c.branch) === wuxing);
  const season = getSeasonState(wuxing, month);
  const broken = isLiuchong(branch, month);
  const dayClash = isLiuchong(branch, day);
  const details = clocks.flatMap(c => {
    const source = getBranchWuxing(c.branch);
    if (hiddenEarthEndsAtSi(wuxing, c.branch, season)) return [c.name + c.branch + '伏神临绝'];
    const relation = source === wuxing ? '同气' : isSheng(source, wuxing) ? '生伏' : isKe(source, wuxing) ? '克伏' : '';
    return relation ? [c.name + c.branch + relation] : [];
  });
  const hidden = [
    `第${position}爻伏${sixRelative}${branch}${wuxing}`, `月令${season}`, ...details,
    isVoid && '伏神旬空', broken && '伏神月破', dayClash && '日冲伏神',
  ].filter(Boolean).join('·');
  const timeUse = same.map(c => c.name + c.branch + wuxing).join('、');
  const source = timeUse ? `先取${timeUse}为用，本宫伏神另参` : '日月无同类，取本宫首卦伏神';
  return { ref, season, broken, dayClash, hidden, timeUse, source, label: `用神${sixRelative}未现，${source}` };
}

export function hiddenReference(candidate?: LiuyaoUsefulGodCandidate | null) {
  if (candidate?.references.some(ref => ref.source === '本卦')) return;
  return candidate?.references.find(ref => ref.source === '伏神');
}

/** 动变属性可同时成立，但同一受制动爻不能再以“比和”重复计进生。 */
export function assessSchoolMove(line: LiuyaoYaoDetail, monthBranch: string) {
  const relations = line.changeRelations ?? [];
  const voidChange = relations.includes('化空') || line.changedYao?.isVoid;
  const broken = Boolean(monthBranch && line.changedYao?.dizhi && isLiuchong(line.changedYao.dizhi, monthBranch));
  const end = line.isHuaJue;
  const impaired = line.changeDirection === '化退神' || line.isHuaMu || end || broken || voidChange
    || relations.includes('回头克') || relations.includes('回头冲');
  const supported = !impaired && (line.changeDirection === '化进神' || hasReturnSupport(line));
  const tags = [...new Set([
    ...liuyaoChangeLabels(line),
    broken && '化破', voidChange && '化空',
  ].filter(Boolean))].join('、');
  return { broken, end, impaired, supported, tags };
}
