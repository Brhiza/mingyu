import type { evaluateTaiyiAdjudication } from '../taiyi/adjudication';
import type { generateTaiyi } from '../taiyi/chart';
import { evaluateSchoolRules, signals } from './shared';

type TaiyiChart = ReturnType<typeof generateTaiyi>;
export function evaluateTaiyiSchoolAlgorithms(
  data: Pick<TaiyiChart, 'scope' | 'taiyiPalace' | 'adjudication' | 'conditions'>
    & Partial<Pick<TaiyiChart, 'countNatures' | 'lordGeneral' | 'lordAssistant' | 'guestGeneral' | 'guestAssistant'
      | 'accumulatedLabel' | 'accumulatedValue' | 'yinYang' | 'bureau' | 'sixteenGods'
      | 'wenChangPosition' | 'shiJiPosition' | 'jiShenPosition'>>,
  schools: readonly ('zhuke' | 'gongwei' | 'jisuan')[] | undefined,
) {
  if (!schools?.length) return [];
  const { threeGates, fiveGenerals, yinYangHarmony } = data.conditions;
  const { host, guest, set, outcome, reason, initiative, formations, shared } = data.adjudication;
  const eyes = fiveGenerals.hostGuestElementRelation;
  const positions = `文昌${eyes.hostPosition}${eyes.hostElement ?? '未明'}、始击${eyes.guestPosition}${eyes.guestElement ?? '未明'}`;
  const contact = eyes.complete && eyes.dayNayinSummary
    ? `${positions}，${eyes.relation}；${eyes.dayNayinSummary}（另参，不作四将同宫关）`
    : `${positions}；非日计不取日纳音主客相关`;
  const profiles = [['主算', host], ['客算', guest], ['定算', set]] as const;
  const formationText = formations.map((f) => `${f.left}${f.eyePosition ?? f.leftPalace}与${f.right}${f.targetPosition ?? f.rightPalace}成${f.classification}`);
  const sideDesc = (label: string, p: ReturnType<typeof evaluateTaiyiAdjudication>['set'], nature?: string) =>
    `${label}${p.count}(${p.length}${p.parity ?? ''}${nature ? `·${nature}` : ''}·${p.missingThreePowers.length ? p.missingThreePowers.join('/') : '三才俱足'})`;
  const zhukeDetail = `主客算析：${sideDesc('主算', host, data.countNatures?.lord)} vs ${sideDesc('客算', guest, data.countNatures?.guest)}｜${sideDesc('定算', set, data.countNatures?.set)}；${shared.equalCountGuan ? '主客同算齐关；' : ''}长算取缓深入、短算取急浅为要`;
  const generalCenter = data.lordGeneral !== undefined && data.guestGeneral !== undefined
    ? `四将落宫：主大将${data.lordGeneral}宫/参${data.lordAssistant}宫，客大将${data.guestGeneral}宫/参${data.guestAssistant}宫`
    : '';
  return evaluateSchoolRules('taiyi', schools, 'jisuan', {
    zhuke: () => ({
      counts: profiles.map(([label, profile]) => `${label}${profile.count}（${profile.length}）`).join('、'),
      outcome, reason, initiative, relation: contact, shared, formationText,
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
      const eyes = [['文昌', data.wenChangPosition], ['始击', data.shiJiPosition], ['计神', data.jiShenPosition]]
        .flatMap(([role, position]) => {
          const deity = data.sixteenGods?.find(({ branch }) => position === branch);
          return deity ? [`${role}在${position}（${deity.god}）`] : [];
        });
      return {
        extra: signals(
          data.accumulatedLabel && data.accumulatedValue !== undefined && data.bureau && data.yinYang
            && `${data.accumulatedLabel}${data.accumulatedValue}，${data.yinYang}第${data.bureau}局`,
          eyes.length && '十六神定位：' + eyes.join('、'),
        ),
        threeGates, initiative, yinYangHarmony, pairs: pairs.map(describe).join('、'), missing,
        missingPowers: missing.join('、') || '三算均无所列三才缺项',
        matched: pairs.filter((pair) => pair.matched).map(describe), unmatched: pairs.filter((pair) => !pair.matched).map(describe),
      };
    },
  });
}
