import { formatOrb } from '../astronomy/circle-math';
import { isGenericOverviewOnly, parseQuestionContext, stripNegatedClauses, stripQuestionBackground } from '../question-context';
import { resolveNatalMinor } from '../shared/natal-age';
import { sanitizeMinorRomanceWording } from '../minor-guard';
import type { AstrolabeSynastryData } from '../astrolabe-synastry';
import { classicalRulers } from './compact-fortune';
import { promptSynastryNames } from '../../prompt/prompt-question';

export type AstrolabeSynastryTopicKey =
  | 'marriage'
  | 'romance'
  | 'ex'
  | 'friendship'
  | 'parents'
  | 'children'
  | 'siblings'
  | 'career'
  | 'workplace'
  | 'mentor'
  | 'inlaws';

interface SynastryTopicSpec {
  label: string;
  houses: readonly number[];
  planets: readonly string[];
  planetsLabel: string;
  compositeIds: readonly string[];
  nonRomantic: boolean;
}

export const ASTROLABE_SYNASTRY_SPECS: Readonly<Record<AstrolabeSynastryTopicKey, SynastryTopicSpec>> = {
  marriage: {
    label: '婚姻伴侣',
    houses: [7, 5, 8, 4],
    planets: ['venus', 'mars', 'sun', 'moon', 'saturn'],
    planetsLabel: '金火日月土',
    compositeIds: ['sun', 'moon', 'venus'],
    nonRomantic: false,
  },
  romance: {
    label: '恋爱暧昧',
    houses: [5, 7, 8, 4],
    planets: ['venus', 'mars', 'moon', 'sun', 'saturn'],
    planetsLabel: '金火月日土',
    compositeIds: ['sun', 'moon', 'venus'],
    nonRomantic: false,
  },
  ex: {
    label: '前任复合',
    houses: [7, 5, 8, 4],
    planets: ['venus', 'mars', 'moon', 'sun', 'saturn', 'pluto'],
    planetsLabel: '金火日月土冥',
    compositeIds: ['sun', 'moon', 'venus'],
    nonRomantic: false,
  },
  friendship: {
    label: '友人知己',
    houses: [11, 3],
    planets: ['mercury', 'venus', 'jupiter', 'moon', 'sun'],
    planetsLabel: '水金木月日',
    compositeIds: ['sun', 'moon', 'mercury', 'jupiter'],
    nonRomantic: true,
  },
  parents: {
    label: '父母长辈',
    houses: [4, 10],
    planets: ['moon', 'saturn', 'sun', 'jupiter', 'mercury'],
    planetsLabel: '月土木日水',
    compositeIds: ['sun', 'moon', 'saturn'],
    nonRomantic: true,
  },
  children: {
    label: '亲子育儿',
    houses: [5, 4, 3, 6],
    planets: ['mercury', 'jupiter', 'moon', 'sun', 'saturn'],
    planetsLabel: '水木月日土',
    compositeIds: ['sun', 'moon', 'mercury', 'jupiter'],
    nonRomantic: true,
  },
  siblings: {
    label: '同胞手足',
    houses: [3, 11],
    planets: ['mercury', 'moon', 'mars', 'jupiter', 'sun'],
    planetsLabel: '水月火木日',
    compositeIds: ['sun', 'moon', 'mercury'],
    nonRomantic: true,
  },
  career: {
    label: '事业合伙',
    houses: [10, 6, 2, 11],
    planets: ['saturn', 'mercury', 'jupiter', 'sun'],
    planetsLabel: '土水木日',
    compositeIds: ['sun', 'saturn', 'jupiter', 'mercury'],
    nonRomantic: true,
  },
  workplace: {
    label: '职场协作',
    houses: [10, 6, 2, 11],
    planets: ['saturn', 'mercury', 'jupiter', 'sun', 'mars'],
    planetsLabel: '土水木日火',
    compositeIds: ['sun', 'saturn', 'mercury', 'mars'],
    nonRomantic: true,
  },
  mentor: {
    label: '师生导学',
    houses: [9, 10],
    planets: ['jupiter', 'saturn', 'mercury', 'sun'],
    planetsLabel: '木土水日',
    compositeIds: ['sun', 'jupiter', 'saturn', 'mercury'],
    nonRomantic: true,
  },
  inlaws: {
    label: '姻亲长辈',
    houses: [4, 7, 10],
    planets: ['moon', 'saturn', 'mercury', 'sun', 'venus'],
    planetsLabel: '月土水日金',
    compositeIds: ['sun', 'moon', 'saturn'],
    nonRomantic: true,
  },
};

const VALID_KEYS = new Set<string>(Object.keys(ASTROLABE_SYNASTRY_SPECS));
const CORE_OVERLAY_POINTS = new Set(['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'asc', 'mc']);
const QUESTION_REL_RULES: ReadonlyArray<[RegExp, AstrolabeSynastryTopicKey]> = [
  [/(?:前任|复合|复婚|旧爱|旧情|前男友|前女友|前夫|前妻|挽回|分手)/u, 'ex'],
  [/(?:姻亲|婆媳|公婆|婆婆|公公|岳父|岳母|岳父母|亲家|女婿|儿媳|大姑姐|小姑子|大舅哥|小舅子)/u, 'inlaws'],
  [/(?:师生|导师|老师|学生|师徒|导学)/u, 'mentor'],
  [/(?:上下级|同事|领导|下属|职场|上司|总监|主管|经理|老板|助理)/u, 'workplace'],
  [/(?:合伙|创业|商业合作|共事|投资|股东|生意搭子)/u, 'career'],
  [/(?:亲子|育儿|子女|孩子|教育|养育|儿子|女儿|闺女|娃)/u, 'children'],
  [/(?:父母|长辈|孝养|照护|我爸|我妈|老爸|老妈|父亲|母亲)/u, 'parents'],
  [/(?:同胞|手足|兄弟姐妹|亲姐|亲哥|亲弟|亲妹|我哥|我姐|我弟|我妹|姐弟|姐妹|兄弟)/u, 'siblings'],
  [/(?:暧昧|热恋|恋爱|暗恋|追求|心动|脱单|初识|男女朋友|男朋友|女朋友)/u, 'romance'],
  [/(?:友人|知己|(?<!男|女)朋友|闺蜜|同学|合住|好哥们|哥们|发小|死党|铁哥们|室友|友情|友谊)/u, 'friendship'],
  [/(?:合婚|夫妻|婚姻|结婚|领证|配偶|伴侣|老公|老婆|未婚夫|未婚妻|已婚|相亲|婚恋|冷战)/u, 'marriage'],
];

const ROMANCE_SANITIZE_RE = /(?:婚恋|伴侣|夫妻|恋爱|暧昧|性吸引|配偶|婚姻|桃花|复合|情侣|浪漫|爱慕|婚姻点)/gu;

function sanitizeNonRomantic(text: string): string {
  return text.replace(ROMANCE_SANITIZE_RE, '互动');
}

export function resolveAstrolabeSynastryRelationship(
  relationship: string | undefined,
  question: string,
): AstrolabeSynastryTopicKey | 'general' {
  if (relationship && relationship !== 'general' && VALID_KEYS.has(relationship)) {
    return relationship as AstrolabeSynastryTopicKey;
  }
  const cleaned = stripNegatedClauses(stripQuestionBackground(question));
  if (!cleaned.trim() || isGenericOverviewOnly(cleaned)) return 'general';
  for (const [pattern, key] of QUESTION_REL_RULES) {
    if (pattern.test(cleaned)) return key;
  }
  const parsed = parseQuestionContext(question).synastryRelationship;
  if (parsed && parsed !== 'general' && VALID_KEYS.has(parsed)) {
    return parsed as AstrolabeSynastryTopicKey;
  }
  return 'general';
}

function summarizeOverlays(
  data: AstrolabeSynastryData,
  visitor: 'person1' | 'person2',
  targetHouses: readonly number[],
  prioritySet: ReadonlySet<string>,
): string {
  if (!data.settings.includeHouseOverlays) return '未启用落宫';
  const houseSet = new Set(targetHouses);
  const hits = data.overlays
    .filter((o) => o.visitor === visitor && houseSet.has(o.house) && (prioritySet.has(o.point) || CORE_OVERLAY_POINTS.has(o.point)))
    .sort((a, b) => Number(prioritySet.has(b.point)) - Number(prioritySet.has(a.point))
      || targetHouses.indexOf(a.house) - targetHouses.indexOf(b.house))
    .slice(0, 5)
    .map((o) => `${o.pointName}→${o.house}宫`);
  return hits.join('、') || '无重点星落入';
}

function buildRoleStructureNote(
  rel: AstrolabeSynastryTopicKey,
  data: AstrolabeSynastryData,
  label1: string,
  label2: string,
  spec: SynastryTopicSpec,
): string {
  const houseSet = new Set(spec.houses);
  if (rel === 'career' || rel === 'workplace') {
    const p1Auth = data.overlays.filter((o) => o.visitor === 'person1' && (o.house === 10 || o.house === 6) && CORE_OVERLAY_POINTS.has(o.point));
    const p2Auth = data.overlays.filter((o) => o.visitor === 'person2' && (o.house === 10 || o.house === 6) && CORE_OVERLAY_POINTS.has(o.point));
    const p1Res = data.overlays.filter((o) => o.visitor === 'person1' && (o.house === 2 || o.house === 11) && CORE_OVERLAY_POINTS.has(o.point));
    const p2Res = data.overlays.filter((o) => o.visitor === 'person2' && (o.house === 2 || o.house === 11) && CORE_OVERLAY_POINTS.has(o.point));
    const fmt = (arr: typeof p1Auth) => arr.slice(0, 2).map((o) => `${o.pointName}${o.house}宫`).join('/') || '无';
    const roleTag = rel === 'career' ? '权责与利益分工' : '权责与协作节奏';
    return `${roleTag}：${label1}入${label2}事功[10/6](${fmt(p1Auth)})·财盟[2/11](${fmt(p1Res)})；${label2}入${label1}事功(${fmt(p2Auth)})·财盟(${fmt(p2Res)})`;
  }
  const p1Hits = data.overlays.filter((o) => o.visitor === 'person1' && houseSet.has(o.house) && CORE_OVERLAY_POINTS.has(o.point)).length;
  const p2Hits = data.overlays.filter((o) => o.visitor === 'person2' && houseSet.has(o.house) && CORE_OVERLAY_POINTS.has(o.point)).length;
  const polarity = p1Hits === p2Hits ? '双向落宫均衡' : p1Hits > p2Hits ? `${label1}入${label2}专宫更密(${p1Hits}:${p2Hits})` : `${label2}入${label1}专宫更密(${p2Hits}:${p1Hits})`;
  return `${spec.label}互动权重：${polarity}`;
}

/** 生成西洋双人合盘 10+ 类关系专轴计算块；纯 general 且无关系意图返回空串。 */
export function buildAstrolabeSynastryTopicBlock(
  data: AstrolabeSynastryData,
  relationship?: string,
  question = '',
  referenceTime = data.input.referenceTime,
): string {
  let rel = resolveAstrolabeSynastryRelationship(relationship, question);
  if (rel === 'general') return '';

  // 未成年保护：若任一方实龄 < 16 岁或含明确未成年线索，婚恋/旧爱/婚配均降格为亲缘/同伴互动
  const isMinor = resolveNatalMinor([data.input.person1, data.input.person2], referenceTime, question);
  if (isMinor && (rel === 'romance' || rel === 'ex' || rel === 'marriage')) {
    rel = 'children';
  }

  const spec = ASTROLABE_SYNASTRY_SPECS[rel];
  const { person1: name1, person2: name2 } = promptSynastryNames(data.input);
  const label1 = name1 === name2 ? `第一人${name1}` : name1;
  const label2 = name1 === name2 ? `第二人${name2}` : name2;

  const priorityPlanets = new Set(spec.planets);
  if (rel === 'children') {
    priorityPlanets.delete('venus');
  }

  const ov1 = summarizeOverlays(data, 'person1', spec.houses, priorityPlanets);
  const ov2 = summarizeOverlays(data, 'person2', spec.houses, priorityPlanets);

  const isLoveAxis = !spec.nonRomantic;
  const r7_1 = isLoveAxis && data.charts.person1.houses[6] ? classicalRulers[data.charts.person1.houses[6].signIndex].id : '';
  const r7_2 = isLoveAxis && data.charts.person2.houses[6] ? classicalRulers[data.charts.person2.houses[6].signIndex].id : '';
  const aspectFilter = (a: AstrolabeSynastryData['aspects'][number]) => {
    const hit1 = priorityPlanets.has(a.person1Point) || (r7_1 !== '' && a.person1Point === r7_1);
    const hit2 = priorityPlanets.has(a.person2Point) || (r7_2 !== '' && a.person2Point === r7_2);
    return hit1 && hit2;
  };
  const focusAspects = data.aspects
    .filter(aspectFilter)
    .sort((a, b) => a.deviation - b.deviation)
    .slice(0, 4)
    .map((a) => `${label1}${a.person1Name}${a.label}${label2}${a.person2Name}(${formatOrb(a.deviation, 1)}°)`);

  const focusReceptions = data.receptions
    .filter((r) => (priorityPlanets.has(r.person1Point) || r.person1Point === r7_1)
      && (priorityPlanets.has(r.person2Point) || r.person2Point === r7_2))
    .slice(0, 3)
    .map((r) => r.type === 'mutual'
      ? `${label1}${r.person1Name}与${label2}${r.person2Name}互容`
      : `${r.receiver === 'person1' ? label1 + r.person1Name : label2 + r.person2Name}接纳${r.receiver === 'person1' ? label2 + r.person2Name : label1 + r.person1Name}(${r.aspect})`);

  const compParts: string[] = [];
  if (data.composite) {
    for (const cid of spec.compositeIds) {
      const pt = data.composite.points.find((p) => p.id === cid);
      if (pt) compParts.push(`${pt.name}${pt.house}宫(${pt.sign})`);
    }
    const compAsp = data.composite.aspects
      .filter((a) => spec.compositeIds.includes(a.point1) && spec.compositeIds.includes(a.point2))
      .slice(0, 2)
      .map((a) => `${a.point1Name}${a.label}${a.point2Name}(${formatOrb(a.deviation, 1)}°)`);
    if (compAsp.length) compParts.push(`盘内${compAsp.join('、')}`);
  }

  const transitHits = data.transits
    ? [
        ...data.transits.toPerson1.filter((t) => priorityPlanets.has(t.natalPoint) && t.deviation <= 2)
          .slice(0, 1).map((t) => `行运${t.transitName}${t.label}${label1}${t.natalName}`),
        ...data.transits.toPerson2.filter((t) => priorityPlanets.has(t.natalPoint) && t.deviation <= 2)
          .slice(0, 1).map((t) => `行运${t.transitName}${t.label}${label2}${t.natalName}`),
      ]
    : [];

  const line1 = `专轴宫位[${spec.houses.join('/')}宫]：${label1}入${label2}(${ov1})；${label2}入${label1}(${ov2})。`;
  const line2 = `专轴相位(${spec.planetsLabel})：${focusAspects.join('、') || '所选核心星暂无紧相位'}${focusReceptions.length ? `；接纳互容：${focusReceptions.join('、')}` : ''}。`;
  const roleNote = buildRoleStructureNote(rel, data, label1, label2, spec);
  const line3Parts = [
    roleNote,
    compParts.length ? `组合盘[${compParts.join('、')}]` : '',
    transitHits.length ? `行运触发[${transitHits.join('、')}]` : '',
  ].filter(Boolean);

  const raw = [
    `【星盘关系专轴·${spec.label}】`,
    line1,
    line2,
    `${line3Parts.join('；')}。`,
  ].join('\n');

  const out = spec.nonRomantic ? sanitizeNonRomantic(raw) : raw;
  return isMinor ? sanitizeMinorRomanceWording(out) : out;
}
