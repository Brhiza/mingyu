import catalog from './data/evidence-state-catalog.json';
import type { QimenData } from './types';
import { getBranchWuxing, getSeasonState, isKe, isSheng } from '../calendar';
import { getDunJiaStem } from './layout';
import { getTianPanStars, hasTianPanStem } from './palace';

const QIMEN_STAR_WUXING: Record<string, string> = catalog.QIMEN_STAR_WUXING;
const QIMEN_DOOR_WUXING: Record<string, string> = catalog.QIMEN_DOOR_WUXING;

/** 《烟波钓叟歌》九星月令旺相休囚废（我生之月诚为旺，与我同行即为相，废于父母休于财，囚于鬼兮真不妄）及八门旺衰迫制。 */
export function buildQimenStarDoorStateSummary(data: QimenData, focalGongs?: ReadonlySet<number>): string {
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
  const isCompactFocal = Boolean(focalGongs?.size);
  const getDoorPalaceRel = (doorEl: string, palaceEl: string) => {
    if (doorEl === palaceEl) return '比和';
    if (isSheng(doorEl, palaceEl)) return isCompactFocal ? '和' : '门生宫(和)';
    if (isSheng(palaceEl, doorEl)) return isCompactFocal ? '义' : '宫生门(义)';
    if (isKe(doorEl, palaceEl)) return isCompactFocal ? '迫' : '门克宫(迫)';
    return isCompactFocal ? '制' : '宫克门(制)';
  };
  const items = data.jiuGongGe.flatMap((p) => {
    if (isCompactFocal && !focalGongs!.has(p.gong)) return [];
    const parts = getTianPanStars(p).flatMap((star) => {
      const starEl = QIMEN_STAR_WUXING[star];
      return starEl ? [`${star}(${getStarState(starEl)})`] : [];
    });
    const door = p.renPan.door;
    const doorEl = QIMEN_DOOR_WUXING[door];
    if (doorEl) {
      const season = getSeasonState(doorEl, monthBranch);
      parts.push(`${door}(${isCompactFocal ? '' : '月'}${season}·${getDoorPalaceRel(doorEl, p.element)})`);
    }
    return parts.length ? [`${p.name}［${parts.join('/')}］`] : [];
  });
  return items.length ? `${isCompactFocal ? `焦点旺衰(${monthBranch}月${monthEl}令)` : `九星旺相休囚废与八门迫制和义（按${monthBranch}月${monthEl}令）`}：${items.join('、')}` : '';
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
  const clarifyShiGanTomb = (text: string): string => {
    if (!conditions.isShiGanRuMu) return text.replace(/[；;]+$/u, '');
    const hourStem = data.ganzhi.hour?.charAt(0);
    const actualTianPalace = hourStem
      ? data.jiuGongGe.find((item) => (data.method === 'feipan' || item.gong !== 5) && hasTianPanStem(item, hourStem))
      : undefined;
    return text
      .replace(
        /（([甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥])，([乙丙丁戊己庚辛壬癸])入(\d+)宫\/([未戌丑辰])支），事情停滞，不宜举事/gu,
        (_m, hourGz: string, stem: string, gongNum: string, branch: string) =>
          actualTianPalace && actualTianPalace.gong !== Number(gongNum)
            ? `（时柱${hourGz}干自坐${branch}支五行墓，主气机受敛停滞；天盘${stem}实落${actualTianPalace.name}）`
            : `（时柱${hourGz}干自坐${branch}支墓且天盘${stem}亦落${gongNum}宫，事情停滞，不宜举事）`,
      )
      .replace(/[；;]+$/u, '');
  };
  if (!conditions.isRiGanRuMu || data.scope !== 'day') return clarifyShiGanTomb(description);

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
  if (!palace) return clarifyShiGanTomb(description);

  const segments = clarifyShiGanTomb(description)
    .split('；')
    .map((item) => item.trim())
    .filter((item) => item && !item.startsWith(`${stemLabel}落${palace.name}入墓`));
  return segments.join('；');
}
