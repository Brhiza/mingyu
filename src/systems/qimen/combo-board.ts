import { BRANCH_WUXING, getElementSeasonState, isKe, STEM_WUXING, tryGetElementRelation, type WuxingRelation } from '../ganzhi-foundation';
import { eightDoorElements, getTianPanStars, getTianPanStems, starElements } from './palace';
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

const hostGuestRelations = {
  星: indexHostGuestRelations('星'),
  门: indexHostGuestRelations('门'),
};

function indexHostGuestRelations(kind: GuestKind) {
  return {
    比和: { text: `${kind}宫比和`, action: '和', advice: '势均' },
    生: { text: `宫生${kind}`, action: '生', advice: '利客' },
    被生: { text: `${kind}生宫`, action: '生', advice: '利主' },
    被克: { text: `${kind}克宫`, action: '克', advice: '利客' },
    克: { text: `宫克${kind}`, action: '克', advice: '利主' },
  } satisfies Record<WuxingRelation, HostGuestRelation>;
}

const stemObjectClues: Record<string, string> = ruleData.stemObjectClues;

const starObjectClues: Record<string, string> = ruleData.starObjectClues;

const godObjectClues: Record<string, string> = ruleData.godObjectClues;

const doorObjectClues: Record<string, string> = ruleData.doorObjectClues;


const branchElements: Record<string, string> = BRANCH_WUXING;
const stemElements: Record<string, string> = STEM_WUXING;

/** 十干迫制按外八宫；壬癸临土只取坤艮，飞盘中五不作外宫。 */
export function pressuredStemElement({ gong, element }: Pick<QimenJiuGongGe, 'gong' | 'element'>, stem: string) {
  const stemElement = stemElements[stem];
  return gong !== 5 && stemElement && isKe(element, stemElement) ? stemElement : undefined;
}

interface PalaceDescription {
  gong: number;
  key: string | number;
  text: string;
}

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
    const doorElement = eightDoorElements[door];
    const doorPair = doorElement && tryGetElementRelation(element, doorElement);
    const doorRelation = doorPair && hostGuestRelations.门[doorPair];
    if (doorRelation) {
      const entry = { palace, guest: door, element: doorElement, relation: doorRelation };
      doors.push(entry);
      doorsByGong.set(gong, entry);
    }
    if (door && doorElement && monthElement) {
      const state = getElementSeasonState(monthElement, doorElement);
      seasons.push({ gong, key: gong, text: `${name}${door}属${doorElement}为${state}` });
    }

    const stems = getTianPanStems(palace);
    const palaceStars = getTianPanStars(palace);
    const clues: string[] = [];
    for (const stem of stems) {
      const clue = stemObjectClues[stem];
      if (clue) clues.push(`天盘${stem}${clue}`);
      const stemElement = pressuredStemElement(palace, stem);
      if (stemElement) {
        pressures.push({
          gong,
          key: gong,
          text: `${name}天盘${stem}属${stemElement}临${element}宫，${stemElement}被${element}克`,
        });
      }
    }
    for (const star of palaceStars) {
      const clue = starObjectClues[star];
      if (clue) clues.push(star + clue);
      const starElement = starElements[star];
      const starPair = starElement && tryGetElementRelation(element, starElement);
      const relation = starPair && hostGuestRelations.星[starPair];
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
