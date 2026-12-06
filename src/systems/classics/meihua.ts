import data from './data/meihua.json';
import { createClassicMatcher, findNamedClassic, lookupClassic } from './selectors';
import { dedupeExcerpts, type ClassicExcerpt } from './types';
import { selectYilinClassic } from './yilin';
import { selectZhouyiWingClassics, type ZhouyiEdition } from '../zhouyi-text';

const classic = createClassicMatcher('meihua');
const relations = Object.entries(data.meihuaRelations);
interface MeihuaClassicsInput {
  trigrams?: string[]; relation?: string; changedRelation?: string; tiSeasonState?: string;
  supportPartyCount?: number; drainPartyCount?: number; schools?: readonly string[];
  originalHexagram?: string; changedHexagram?: string; zhouyiEdition?: ZhouyiEdition; yilinEntries?: readonly string[];
}

export function selectMeihuaClassics({
  trigrams, relation, changedRelation, tiSeasonState, supportPartyCount, drainPartyCount,
  schools, originalHexagram, changedHexagram, zhouyiEdition, yilinEntries,
}: MeihuaClassicsInput = {}): ClassicExcerpt[] {
  const results: ClassicExcerpt[] = [];
  const schoolLabel = schools?.length ? schools.join(' / ') : '《梅花易数》体用生克通论';
  const weak = ['休', '囚', '死'].includes(tiSeasonState ?? '');
  const normalizeRelation = (value?: string) => (value === '比和' ? '体用比和' : value);
  const mainRelation = normalizeRelation(relation);
  const finalRelation = normalizeRelation(changedRelation);
  for (const [stageLabel, text] of [['主卦', mainRelation], ['变卦', finalRelation]] as const) {
    if (!text || (stageLabel === '变卦' && mainRelation && text.includes(mainRelation))) continue;
    const entry = findNamedClassic(text, relations);
    if (!entry) continue;
    const key = relations.find(([, row]) => row === entry)![0];
    const notes = [
      weak ? `当前体卦月令${tiSeasonState}（休囚死），须防体弱难承泄克`
        : tiSeasonState && ['用克体', '体生用'].includes(key)
          ? `当前体卦月令${tiSeasonState}（旺相），具一定抗克承泄能力，不可单凭本句径断大凶` : '',
      stageLabel === '主卦' && finalRelation && !finalRelation.includes(key)
        ? `变卦体用转为「${finalRelation}」，须以主互变三阶段全程走势综合权衡` : '',
    ].filter(Boolean);
    results.push(classic('relation', { entry, stageLabel, schoolLabel, counterCondition: notes.join('；') || undefined }));
  }
  const sup = supportPartyCount ?? 0;
  const drn = drainPartyCount ?? 0;
  if (sup >= 2 || drn >= 2) {
    const counter = drn > sup && ['旺', '相'].includes(tiSeasonState ?? '') ? 'strongBody'
      : sup > drn && weak ? 'weakBody' : 'supportAndDrain';
    results.push(classic(counter, { schoolLabel, sup, drn, conditionDetail: tiSeasonState ? `（体卦月令${tiSeasonState}）` : '' }));
  }
  for (const raw of trigrams ?? []) {
    const entry = raw && lookupClassic(data.meihuaTrigrams, raw.slice(0, 1), raw);
    if (entry) results.push(classic('trigram', { entry, schoolLabel }));
  }
  const yilin = selectYilinClassic({ baseHexagram: originalHexagram, targetHexagram: changedHexagram, entries: yilinEntries });
  if (yilin) results.push(yilin);
  return dedupeExcerpts(results.concat(selectZhouyiWingClassics({
    trigrams, originalHexagram, changedHexagram, edition: zhouyiEdition,
  })));
}
