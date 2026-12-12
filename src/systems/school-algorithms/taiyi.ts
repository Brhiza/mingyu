import type { generateTaiyi } from '../taiyi/chart';
import { evaluateSchoolRules, signals } from './shared';

type TaiyiChart = ReturnType<typeof generateTaiyi>;
export function evaluateTaiyiSchoolAlgorithms(
  data: Pick<TaiyiChart, 'scope' | 'taiyiPalace' | 'adjudication' | 'conditions'>
    & Partial<Pick<TaiyiChart, 'countNatures' | 'lordGeneral' | 'lordAssistant' | 'guestGeneral' | 'guestAssistant'>>,
  schools: readonly ('zhuke' | 'gongwei' | 'jisuan')[] | undefined,
) {
  if (!schools?.length) return [];
  const { threeGates, fiveGenerals, yinYangHarmony } = data.conditions;
  const { host, guest, set, outcome, reason, initiative, formations, shared } = data.adjudication;
  const profiles = [['主算', host], ['客算', guest], ['定算', set]] as const;
  const formationText = formations.map((f) => `${f.left}${f.eyePosition ?? f.leftPalace}与${f.right}${f.targetPosition ?? f.rightPalace}成${f.classification}`);
  const sideDesc = (label: string, p: typeof host, nature?: string) =>
    `${label}${p.count}(${p.length}${p.parity ?? ''}${nature ? `·${nature}` : ''}·${p.missingThreePowers.length ? p.missingThreePowers.join('/') : '三才俱足'})`;
  const zhukeDetail = `主客算析：${sideDesc('主算', host, data.countNatures?.lord)} vs ${sideDesc('客算', guest, data.countNatures?.guest)}｜定算${set.count}(${set.length})；${shared.equalCountGuan ? '主客同算齐关；' : ''}长算取缓深入、短算取急浅为`;
  const generalCenter = data.lordGeneral !== undefined && data.guestGeneral !== undefined
    ? `四将落宫：主大将${data.lordGeneral}宫/参${data.lordAssistant}宫，客大将${data.guestGeneral}宫/参${data.guestAssistant}宫`
    : '';
  return evaluateSchoolRules('taiyi', schools, 'jisuan', {
    zhuke: () => ({
      counts: profiles.map(([label, profile]) => `${label}${profile.count}（${profile.length}）`).join('、'),
      outcome, reason, initiative, relation: fiveGenerals.hostGuestElementRelation.relation, shared, formationText,
      hostClear: host.clear && host.harmonized, guestClear: guest.clear && guest.harmonized,
      extra: signals(zhukeDetail, generalCenter),
    }),
    gongwei: () => ({
      data,
      scopeLabel: data.scope === 'year' ? '年' : data.scope === 'month' ? '月' : data.scope === 'day' ? '日' : '时',
      threeGates, fiveGenerals, formationText,
      roles: threeGates.roles.map((r) => `${r.role}${r.palace}宫临${r.gate ?? '无门'}`).join('、'),
      launch: fiveGenerals.launched ? '发' : '不发', formations: formationText.join('、') || '将目未见所列格局',
      blocked: (fiveGenerals.blockedInCenterPalace ?? []).map((item) => item.role + '入中宫'),
      extra: signals(generalCenter),
    }),
    jisuan: () => {
      const describe = (pair: (typeof yinYangHarmony.pairFacts)[number]) =>
        `${pair.role}（${pair.polarity}/${pair.countPolarity}）${pair.matched ? '相和' : '失和'}`;
      const pairs = yinYangHarmony.pairFacts;
      const missing = profiles.flatMap(([label, profile]) => profile.missingThreePowers.map((power) => label + power));
      return {
        threeGates, initiative, yinYangHarmony, pairs: pairs.map(describe).join('、'), missing,
        missingPowers: missing.join('、') || '三算均无所列三才缺项',
        matched: pairs.filter((pair) => pair.matched).map(describe), unmatched: pairs.filter((pair) => !pair.matched).map(describe),
      };
    },
  });
}
