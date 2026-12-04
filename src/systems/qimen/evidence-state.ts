import catalog from './data/evidence-state-catalog.json';
import type { QimenData } from './types';
import { getBranchWuxing, getSeasonState, isKe, isSheng } from '../calendar';
import { getDunJiaStem } from './layout';
import { hasTianPanStem } from './palace';

const QIMEN_STAR_WUXING: Record<string, string> = catalog.QIMEN_STAR_WUXING;
const QIMEN_DOOR_WUXING: Record<string, string> = catalog.QIMEN_DOOR_WUXING;

/** 《烟波钓叟歌》九星月令旺相休囚废（我生之月诚为旺，与我同行即为相，废于父母休于财，囚于鬼兮真不妄）及八门旺衰迫制。 */
export function buildQimenStarDoorStateSummary(data: QimenData): string {
  const monthBranch = data.ganzhi.month.slice(-1);
  const monthEl = getBranchWuxing(monthBranch);
  if (!monthEl) return '';
  const getStarState = (starEl: string) => {
    if (isSheng(starEl, monthEl)) return '旺';
    if (starEl === monthEl) return '相';
    if (isKe(starEl, monthEl)) return '休';
    if (isKe(monthEl, starEl)) return '囚';
    return '废';
  };
  const getDoorPalaceRel = (doorEl: string, palaceEl: string) => {
    if (doorEl === palaceEl) return '比和';
    if (isSheng(doorEl, palaceEl)) return '门生宫(和)';
    if (isSheng(palaceEl, doorEl)) return '宫生门(义)';
    if (isKe(doorEl, palaceEl)) return '门克宫(迫)';
    return '宫克门(制)';
  };
  const items = data.jiuGongGe
    .filter((p) => p.gong !== 5)
    .map((p) => {
      const star = p.tianPan.star;
      const starEl = QIMEN_STAR_WUXING[star] ?? '';
      const door = p.renPan.door;
      const doorEl = QIMEN_DOOR_WUXING[door] ?? '';
      const starPart = star && starEl ? `${star}(${getStarState(starEl)})` : '';
      const doorPart =
        door && doorEl
          ? `${door}(月${getSeasonState(doorEl, monthBranch)}·${getDoorPalaceRel(doorEl, p.element)})`
          : '';
      return `${p.name}［${[starPart, doorPart].filter(Boolean).join('/')}］`;
    });
  return `九星旺相休囚废与八门迫制和义（按${monthBranch}月${monthEl}令）：${items.join('、')}`;
}
export function getQimenActiveSpecialConditionText(data: QimenData): string {
  const conditions = data.specialConditions;
  if (
    !conditions ||
    !(
      conditions.isLiuJiaHour ||
      conditions.isLiuGuiHour ||
      conditions.isShiGanRuMu ||
      conditions.isRiGanRuMu ||
      conditions.isWuBuYuShi
    )
  ) {
    return '';
  }
  const description = conditions.description.trim();
  if (!conditions.isRiGanRuMu || data.scope !== 'day') return description;

  const activeStem = getDunJiaStem(data.ganzhi.day);
  const dayStem = data.ganzhi.day.charAt(0);
  const stemLabel =
    dayStem === activeStem
      ? `日干${dayStem}`
      : `日干${dayStem}（${data.ganzhi.day}遁${activeStem}）`;
  const palace = data.jiuGongGe.find(
    (item) =>
      hasTianPanStem(item, activeStem) &&
      data.patternTags?.includes(`入墓（日干${activeStem}落${item.name}）`),
  );
  if (!palace) return description;

  const segments = description
    .split('；')
    .map((item) => item.trim())
    .filter((item) => item && !item.startsWith(`${stemLabel}落${palace.name}入墓`));
  return segments.length ? `${segments.join('；')}；` : '';
}
