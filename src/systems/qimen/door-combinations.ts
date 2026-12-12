/** 奇门八门克应（天盘门 + 地盘原位门）极简静态查表。 */

const DOOR_ORDER = ['休', '生', '伤', '杜', '景', '死', '惊', '开'] as const;
type DoorShort = (typeof DOOR_ORDER)[number];

const DOOR_ELEMENTS: Record<DoorShort, '木' | '火' | '土' | '金' | '水'> = {
  休: '水', 生: '土', 伤: '木', 杜: '木', 景: '火', 死: '土', 惊: '金', 开: '金',
};

const AUSPICIOUS = new Set<DoorShort>(['开', '休', '生']);

const SPECIAL_COMBOS: Record<string, string> = {
  '开+开': '大吉顺遂', '开+休': '见贵利谋', '开+生': '财官并旺', '开+伤': '变动防损', '开+杜': '阻滞待通', '开+景': '文书显达', '开+死': '事难成须守', '开+惊': '忧疑口舌',
  '休+开': '得人提携', '休+休': '安稳守成', '休+生': '求财得利', '休+伤': '变动防耗', '休+杜': '谋事闭塞', '休+景': '文喜微动', '休+死': '寻医问讼不利', '休+惊': '损财生疑',
  '生+开': '商谋大吉', '生+休': '财源渐聚', '生+生': '置产倍利', '生+伤': '亲友防损', '生+杜': '谋难成阻', '生+景': '名利渐兴', '生+死': '田宅产滞', '生+惊': '财后防惊',
  '伤+开': '变迁有阻', '伤+休': '变动防争', '伤+生': '变动得财后稳', '伤+伤': '冲动损财', '伤+杜': '变动反滞', '伤+景': '文书口舌', '伤+死': '灾阻重重', '伤+惊': '口舌官非',
  '杜+开': '失物可寻谋缓', '杜+休': '谋隐难通', '杜+生': '田宅财迟', '杜+伤': '谋事受阻', '杜+杜': '事多阻隔', '杜+景': '文书印信阻', '杜+死': '闭塞难通', '杜+惊': '隐忧惊疑',
  '景+开': '声名利文', '景+休': '文书微阻', '景+生': '先虚后实', '景+伤': '因文生讼', '景+杜': '文书失期', '景+景': '文喜兼防躁', '景+死': '文印不利', '景+惊': '口舌惊忧',
  '死+开': '先滞后通', '死+休': '病讼难愈', '死+生': '阴晴不定', '死+伤': '大凶防伤', '死+杜': '闭阻难行', '死+景': '文书先阻', '死+死': '滞塞宜静', '死+惊': '忧疑破耗',
  '惊+开': '先惊后稳', '惊+休': '惊疑散财', '惊+生': '先忧后喜', '惊+伤': '斗讼防伤', '惊+杜': '虚惊失财', '惊+景': '文书虚惊', '惊+死': '官非重重', '惊+惊': '虚惊反复',
};

function normDoor(name?: string): DoorShort | undefined {
  if (!name) return undefined;
  const ch = name[0] as DoorShort;
  return DOOR_ORDER.includes(ch) ? ch : undefined;
}

/** 查表天盘飞临门与地盘本宫原位门的克应定性（仅门门相叠）。 */
export function lookupDoorCombination(tianDoorName?: string, diDoorName?: string): string | undefined {
  const t = normDoor(tianDoorName);
  const d = normDoor(diDoorName);
  if (!t || !d) return undefined;
  const key = `${t}+${d}`;
  if (SPECIAL_COMBOS[key]) return `${t}加${d}(${SPECIAL_COMBOS[key]})`;
  const tGood = AUSPICIOUS.has(t);
  const dGood = AUSPICIOUS.has(d);
  const elT = DOOR_ELEMENTS[t];
  const elD = DOOR_ELEMENTS[d];
  if (tGood && dGood) return `${t}加${d}(双吉助谋)`;
  if (!tGood && !dGood) return `${t}加${d}(凶门叠阻)`;
  if (elT === elD) return `${t}加${d}(比和半吉)`;
  return `${t}加${d}(${tGood ? '吉临凶门需慎' : '凶加吉门先阻'})`;
}
