import { formatOrb } from '../astronomy/circle-math';
import copy from './astrolabe-interpretation.json';
import astrolabeDataTables from './astrolabe-tables.json';
import { indexBy, kvLines, fillTemplate } from '../shared/declarative';
import { evaluateAspectContact } from '../astrology/aspects';
import { WESTERN_PLANETS } from '../astrology/constants';
import { natalAspectRules } from '../astrology/natal-aspects';
import type { AstrolabeClassicalDignities, AstrolabeIndependentData } from '../astrolabe';

const MAIN_PLANET_SET = new Set<string>(WESTERN_PLANETS);
const SOFT_TYPES = new Set(['trine', 'sextile']);
const HARD_TYPES = new Set(['square', 'opposition']);
const PERSONAL_PLANET_IDS = new Set(copy.personalPlanets);
const pairKey = (first: string, second: string) => first < second ? `${first}:${second}` : `${second}:${first}`;

export function buildAstrolabePatternRelations(
  data: AstrolabeIndependentData,
  receptions: AstrolabeClassicalDignities['receptions'],
  names: Record<string, string>,
  byId: ReadonlyMap<string, AstrolabeIndependentData['points'][number]>,
  compact = false,
  ascRulerId?: string,
): string {
  const softPairs = new Set<string>();
  const hardAspects: AstrolabeIndependentData['aspects'] = [];
  type Contact = { other: string; aspect: AstrolabeIndependentData['aspects'][number] };
  const softByBody = new Map<string, Contact[]>();
  const hardByBody = new Map<string, Contact[]>();
  for (const aspect of data.aspects) {
    const { first, second, type } = aspect;
    if (!MAIN_PLANET_SET.has(first) || !MAIN_PLANET_SET.has(second)) continue;
    const soft = SOFT_TYPES.has(type);
    if (!soft && !HARD_TYPES.has(type)) continue;
    if (soft) softPairs.add(pairKey(first, second));
    else hardAspects.push(aspect);
    const index = soft ? softByBody : hardByBody;
    for (const [body, other] of first === second ? [[first, second]] : [[first, second], [second, first]]) {
      const contacts = index.get(body) ?? [];
      contacts.push({ other, aspect });
      index.set(body, contacts);
    }
  }
  const softAspectRules = natalAspectRules.filter(([t]) => t === 'sextile' || t === 'trine');
  const mainList = data.points.filter((p) => MAIN_PLANET_SET.has(p.id));
  for (let i = 0; i < mainList.length; i++) {
    for (let j = i + 1; j < mainList.length; j++) {
      const a = mainList[i]!;
      const b = mainList[j]!;
      const key = pairKey(a.id, b.id);
      if (softPairs.has(key)) continue;
      if (!['sun', 'moon', ascRulerId].includes(a.id) && !['sun', 'moon', ascRulerId].includes(b.id)) continue;
      for (const [type, label, ang] of softAspectRules) {
        const maxOrb = type === 'sextile' ? 5.0 : 8.0;
        const c = evaluateAspectContact(a.longitude, b.longitude, ang, maxOrb);
        if (c.deviation <= maxOrb) {
          softPairs.add(key);
          const syntheticAspect: AstrolabeIndependentData['aspects'][number] = {
            first: a.id, second: b.id, type, name: `${label}(宽容许)`,
            angle: ang, separation: c.separation, deviation: c.deviation, allowedOrb: maxOrb, strength: 0, applying: null,
          };
          for (const [body, other] of [[a.id, b.id], [b.id, a.id]]) {
            const list = softByBody.get(body) ?? [];
            list.push({ other, aspect: syntheticAspect });
            softByBody.set(body, list);
          }
          break;
        }
      }
    }
  }

  const outlets = (body: string, exclude: ReadonlySet<string>, soft = true) =>
    ((soft ? softByBody : hardByBody).get(body) ?? []).flatMap(({ other, aspect }) =>
      exclude.has(other) ? [] : [`${names[other]}（${aspect.name}${soft ? `，偏差${formatOrb(aspect.deviation, 2)}°` : ''}）`]);
  const receptionsByPair = indexBy(receptions, ({ first, second }) => pairKey(first, second));
  const hasReceptionBetween = (first: string, second: string) => {
    const reception = receptionsByPair.get(pairKey(first, second));
    if (!reception) return null;
    if (reception.mutual) return '双方互溶缓冲';
    const [{ host, guest }] = reception.directions;
    return `${names[host]}接纳${names[guest]}`;
  };

  // 1. 相位格局的张力与出口（按同类型+同焦点去重/合并出口，避免多个 T 三角重复输出相同泄压句）
  const geometricPatterns = data.patterns.filter((p) => !['stellium_sign', 'stellium_house'].includes(p.type));
  const groupedApexOutlets = new Map<string, { type: 't_square' | 'yod'; apex: { id: string; name: string }; memberGroups: string[] }>();
  const patNotes: string[] = [];
  for (const pattern of geometricPatterns) {
    const memberIds = new Set(pattern.members.map((m) => m.id));
    const { type, apex, label } = pattern;
    const members = pattern.members.map((m) => m.name).join('、');
    const templates = copy.patterns;
    if ((type === 't_square' || type === 'yod') && apex) {
      const key = `${type}:${apex.id}`;
      const entry = groupedApexOutlets.get(key) ?? { type, apex, memberGroups: [] };
      entry.memberGroups.push(members);
      groupedApexOutlets.set(key, entry);
      continue;
    }
    if (type === 'grand_cross' || type === 'grand_trine') {
      const { template, fallback } = templates[type];
      const outside = pattern.members.flatMap(({ id, name }) => outlets(id, memberIds, type === 'grand_cross').map((item) => `${name}→${item}`));
      patNotes.push(fillTemplate(template, { members, outlets: outside.slice(0, 6).join('、') || fallback }));
      continue;
    }
    if (type === 'kite') {
      const opp = pattern.aspects.find((a) => a.type === 'opposition');
      const axis = opp ? `对冲中轴${names[opp.first]}–${names[opp.second]}` : '对冲中轴';
      patNotes.push(fillTemplate(templates.kite, { members, axis }));
      continue;
    }
    patNotes.push(type === 'mystic_rectangle' ? fillTemplate(templates.mystic_rectangle, { members }) : `${label}（${members}）`);
  }
  for (const { type, apex, memberGroups } of groupedApexOutlets.values()) {
    const { template, fallback } = copy.patterns[type];
    const allMemberIds = new Set(geometricPatterns.filter((p) => p.type === type && p.apex?.id === apex.id).flatMap((p) => p.members.map((m) => m.id)));
    patNotes.push(fillTemplate(template, {
      members: memberGroups.join(' / '),
      apex: apex.name,
      house: byId.get(apex.id)?.house ?? '?',
      outlets: outlets(apex.id, allMemberIds).join('、') || fallback,
    }));
  }
  const personalCount = ({ first, second }: AstrolabeIndependentData['aspects'][number]) => Number(PERSONAL_PLANET_IDS.has(first)) + Number(PERSONAL_PLANET_IDS.has(second));
  const strongestHardAspects = hardAspects.sort((a, b) => personalCount(b) - personalCount(a) || a.deviation - b.deviation).slice(0, 6);

  const hardNotes = strongestHardAspects.map((ha) => {
    const mediators = WESTERN_PLANETS.filter((cid) => {
      if (cid === ha.first || cid === ha.second) return false;
      return softPairs.has(pairKey(cid, ha.first)) && softPairs.has(pairKey(cid, ha.second));
    });
    const rec = hasReceptionBetween(ha.first, ha.second);
    const excludePair = new Set([ha.first, ha.second]);
    const singleOutlets = mediators.length
      ? []
      : [...outlets(ha.first, excludePair).slice(0, 2).map((o) => `${names[ha.first]}→${o}`), ...outlets(ha.second, excludePair).slice(0, 2).map((o) => `${names[ha.second]}→${o}`)];
    const bufferText = [
      mediators.length ? `第三方调解星（拱/六合双联）：${mediators.map((id) => names[id]).join('、')}` : '',
      rec ?? '',
      !mediators.length && singleOutlets.length ? `单边和谐出口：${singleOutlets.join('、')}` : '',
    ].filter(Boolean).join('；') || '无直接和谐出口或接纳缓冲';
    return `${names[ha.first]}${ha.name}${names[ha.second]}（偏差${formatOrb(ha.deviation, 2)}°）→${bufferText}`;
  });
  const elemParts = kvLines([
    ['主导元素', data.distributions.elements.filter(({ members }) => members.length >= 4)
      .map(({ label, members }) => compact ? `${label}(${members.length}星)` : `${label}（${members.length}星：${members.map(({ name }) => name).join('、')}）`).join('；')],
    ['缺失/薄弱元素', data.distributions.elements.filter(({ members }) => members.length <= 1).map(({ label, members }) => {
      return compact
        ? `${label}(${members.length}星)`
        : `${label}（${members.length}星${members.length ? `：${members[0].name}` : ''}）`;
    }).join('；')],
    ['主导模式', data.distributions.modalities.filter(({ members }) => members.length >= 5)
      .map(({ label, members }) => `${label}(${members.length}星)`).join('、')],
    ['缺失模式', data.distributions.modalities.filter(({ members }) => members.length === 0)
      .map(({ label }) => `${label}(0星)`).join('、')],
  ]);
  return [
    patNotes.length ? `相位格局制衡：${patNotes.join('；')}。` : astrolabeDataTables.noGeometricPatterns,
    hardNotes.length ? `核心困难相位与出口：${hardNotes.join('；')}。` : astrolabeDataTables.noHardAspects,
    `元素与模式制衡：${elemParts.join('；') || '四元素与三模式分布相对均衡，无极端缺失或过载'}。`,
  ].join('\n');
}
