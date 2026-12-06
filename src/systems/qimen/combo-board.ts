import catalog from './data/combo-board-catalog.json';
import { getBranchWuxing, isKe as isControlling, isSheng as isGenerating, EARTHLY_BRANCHES as branches } from '../calendar';
import { doorElements, getTianPanStars, getTianPanStems } from './palace';
import type { QimenJiuGongGe } from './types';
import type { BoardComboContext, QimenPatternCombo } from './pattern-combos';
import { emit } from './combo-matcher';
import ruleData from './data/combo-lookups.json';

type GuestKind = '星' | '门';

interface HostGuestRelation {
  text: string;
  action: '和' | '生' | '克';
  advice: '利客' | '利主' | '势均';
}

interface HostGuestEntry {
  palace: QimenJiuGongGe;
  guest: string;
  element: string;
  relation: HostGuestRelation;
}

const elements = catalog.elements;

const hostGuestRelations = {
  星: indexHostGuestRelations('星'),
  门: indexHostGuestRelations('门'),
};

function indexHostGuestRelations(kind: GuestKind) {
  const pairs = new Map<string, HostGuestRelation>();
  for (const host of elements) {
    for (const guest of elements) {
      let relation: HostGuestRelation;
      if (host === guest) {
        relation = { text: `${kind}宫比和`, action: '和', advice: '势均' };
      } else if (isGenerating(host, guest)) {
        relation = { text: `宫生${kind}`, action: '生', advice: '利客' };
      } else if (isGenerating(guest, host)) {
        relation = { text: `${kind}生宫`, action: '生', advice: '利主' };
      } else if (isControlling(guest, host)) {
        relation = { text: `${kind}克宫`, action: '克', advice: '利客' };
      } else {
        relation = { text: `宫克${kind}`, action: '克', advice: '利主' };
      }
      pairs.set(host + guest, relation);
    }
  }
  return pairs;
}

type DoorSeasonQiState = '旺' | '相' | '休' | '囚' | '死';

type StemPressureRule = {
  stemElement: string;
  palaceElement: string;
  palaces: number[];
  issue: string;
};

const stemPressureRules: Record<string, StemPressureRule> = ruleData.stemPressureRules;

const stemObjectClues: Record<string, string> = ruleData.stemObjectClues;

const starObjectClues: Record<string, string> = ruleData.starObjectClues;

const godObjectClues: Record<string, string> = ruleData.godObjectClues;

const doorObjectClues: Record<string, string> = ruleData.doorObjectClues;

const starElements: Record<string, string> = ruleData.starElements;

const branchElements: Record<string, string> = Object.fromEntries(branches.map((branch) => [branch, getBranchWuxing(branch)]));

/** 八门月令旺相休囚死（与 evidence-state.ts 同口径：当令为旺、令生为相、生令为休、克令为囚、令克为死）。 */
function getDoorSeasonQiState(
  doorElement: string,
  monthElement: string,
): DoorSeasonQiState | undefined {
  if (!doorElement || !monthElement) return undefined;
  if (doorElement === monthElement) return '旺';
  if (isGenerating(monthElement, doorElement)) return '相';
  if (isGenerating(doorElement, monthElement)) return '休';
  if (isControlling(doorElement, monthElement)) return '囚';
  if (isControlling(monthElement, doorElement)) return '死';
  return undefined;
}

interface PalaceDescription {
  gong: number;
  key: string | number;
  text: string;
}

const doorSeasonStates = new Map(elements.flatMap((door) =>
  elements.map((month) => [door + month, getDoorSeasonQiState(door, month)] as const),
));

function collectBoardCombos(ctx: BoardComboContext) {
  const monthElement = ctx.monthBranch ? branchElements[ctx.monthBranch] : undefined;
  const stars: HostGuestEntry[] = [];
  const doors: HostGuestEntry[] = [];
  const doorsByGong = new Map<number, HostGuestEntry>();
  const seasons: PalaceDescription[] = [];
  const objectClues: PalaceDescription[] = [];
  const pressures: PalaceDescription[] = [];

  for (const palace of ctx.jiuGongGe) {
    const { gong, name, element, renPan, shenPan } = palace;
    const door = renPan.door;
    const god = shenPan.god;
    const doorElement = doorElements[door];
    const doorRelation = doorElement && hostGuestRelations.门.get(element + doorElement);
    if (doorRelation) {
      const entry = { palace, guest: door, element: doorElement, relation: doorRelation };
      doors.push(entry);
      doorsByGong.set(gong, entry);
    }
    if (door && doorElement && monthElement) {
      const state = doorSeasonStates.get(doorElement + monthElement);
      if (state) seasons.push({ gong, key: gong, text: `${name}${door}属${doorElement}为${state}` });
    }

    const stems = getTianPanStems(palace);
    const palaceStars = getTianPanStars(palace);
    const clues: string[] = [];
    for (const stem of stems) {
      const clue = stemObjectClues[stem];
      if (clue) clues.push(`天盘${stem}${clue}`);
      const pressure = stemPressureRules[stem];
      if (pressure?.palaces.includes(gong)) {
        pressures.push({
          gong,
          key: gong,
          text: `${name}天盘${stem}属${pressure.stemElement}临${pressure.palaceElement}宫，${pressure.issue}`,
        });
      }
    }
    for (const star of palaceStars) {
      const clue = starObjectClues[star];
      if (clue) clues.push(star + clue);
      const starElement = starElements[star];
      const relation = starElement && hostGuestRelations.星.get(element + starElement);
      if (relation) stars.push({ palace, guest: star, element: starElement, relation });
    }
    if (godObjectClues[god]) clues.push(god + godObjectClues[god]);
    if (doorObjectClues[door]) clues.push(door + doorObjectClues[door]);
    if (clues.length) {
      objectClues.push({
        gong,
        key: `${gong}${stems.join('')}${palaceStars.join('')}${god || ''}${door || ''}`,
        text: `${name}：${clues.join('；')}`,
      });
    }
  }
  return { stars, doors, doorsByGong, seasons, objectClues, pressures, monthElement };
}

const hostGuestCombos = ruleData.hostGuestCombos;

function pushHostGuestCombo(
  kind: GuestKind,
  entries: HostGuestEntry[],
  out: QimenPatternCombo[],
): void {
  if (!entries.length) return;
  const { key, label } = hostGuestCombos[kind];
  const sources = entries.map(({ guest, element, palace, relation }) =>
    `${guest}${element}落${palace.name}（${palace.element}），${relation.text}，${relation.advice}`,
  );
  const palaceKeys = entries.map(({ palace, relation }) => `${palace.gong}${relation.text}`);
  out.push(emit("hostGuest",
             [key, palaceKeys.join(':'), kind, label, sources.join('；')],
             sources,
             { palace: entries.length === 1 ? entries[0].palace.gong : undefined },
           ));
}

function formatHostGuest({ guest, element, relation }: HostGuestEntry): string {
  return `${guest}${element}${relation.text}${relation.advice}`;
}

function pushStarDoorHostGuestInjuryCombo(
  stars: HostGuestEntry[],
  doorsByGong: Map<number, HostGuestEntry>,
  out: QimenPatternCombo[],
): void {
  const palaceKeys: number[] = [];
  const sources: string[] = [];
  for (const star of stars) {
    const door = doorsByGong.get(star.palace.gong);
    if (!door) continue;
    const starAction = star.relation.action;
    const doorAction = door.relation.action;
    if (starAction === '和' || doorAction === '和' || starAction === doorAction) continue;
    palaceKeys.push(star.palace.gong);
    sources.push(`${star.palace.name}：${formatHostGuest(star)}，${formatHostGuest(door)}`);
  }
  if (!sources.length) return;
  out.push(emit("starDoorHostGuestInjury",
             [palaceKeys.join(':'), sources.join('；')],
             sources,
             { palace: palaceKeys.length === 1 ? palaceKeys[0] : undefined },
           ));
}

const boardDescriptions = ruleData.boardDescriptions;

function pushBoardDescription(
  id: keyof typeof boardDescriptions, entries: PalaceDescription[], out: QimenPatternCombo[],
) {
  if (!entries.length) return;
  const { name, intro, note } = boardDescriptions[id];
  const sources = entries.map((entry) => entry.text);
  out.push(emit("boardDescription",
             [id, entries.map((entry) => entry.key).join(':'), name, intro, sources.join('；'), note],
             sources,
             { palace: entries.length === 1 ? entries[0].gong : undefined },
           ));
}

export function pushBoardCombos(ctx: BoardComboContext, out: QimenPatternCombo[]) {
  const { stars, doors, doorsByGong, seasons, monthElement, objectClues, pressures } = collectBoardCombos(ctx);
  pushHostGuestCombo('星', stars, out);
  pushHostGuestCombo('门', doors, out);
  pushStarDoorHostGuestInjuryCombo(stars, doorsByGong, out);
  if (seasons.length) {
    const month = `${ctx.monthBranch}月属${monthElement}`;
    const sources = seasons.map((entry) => entry.text);
    out.push(emit("doorSeasonQi", [ctx.monthBranch, seasons.map((entry) => entry.key).join(':'), month, sources.join('；')], [month, ...sources]));
  }
  pushBoardDescription('objectClues', objectClues, out);
  pushBoardDescription('stemPressure', pressures, out);
}
