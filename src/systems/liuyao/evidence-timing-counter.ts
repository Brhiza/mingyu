import { matchRules } from '../shared/declarative';
import { LIUCHONG_MAP } from '../ganzhi-foundation';
import tables from './data/evidence-data.json';
import type { LiuyaoChart } from './chart';
import type { LiuyaoYaoDetail } from './types';
import { getBranchWuxing, isKe, isSheng } from './relations';
import { evidenceText } from './evidence-text';
import { getChangeRelations } from './line-evidence';
import { formatHexagramRelations } from './evidence-format';
import type {
  LiuyaoLineFact,
  LiuyaoHiddenSpiritFact,
  LiuyaoHexagramStructureFact,
  LiuyaoUsefulGodCandidate,
  LiuyaoCounterEvidenceFact,
  LiuyaoCounterSummaryFact,
  LiuyaoTimingFact,
  LiuyaoTimingSummaryFact,
} from './evidence-types';

/** 构造六爻应期触发与边界事实。 */
export function buildLiuyaoTimingAndSummary(params: {
  data: LiuyaoChart;
  lineFacts: LiuyaoLineFact[];
  hiddenSpiritFacts: LiuyaoHiddenSpiritFact[];
  structureFacts: LiuyaoHexagramStructureFact[];
}) {
  const { data, lineFacts, hiddenSpiritFacts, structureFacts } = params;
  const timingFacts: LiuyaoTimingFact[] = [];
  const addTimingFact = (
    id: string, type: LiuyaoTimingFact['type'], owners: readonly { key: string }[],
    promptText: string, sources: string[],
  ) => timingFacts.push({
    key: `liuyao:timing:${id}`, type, sourceStatus: '由盘面生成',
    ownerFactKeys: owners.map((item) => item.key), promptText, sources,
    limitation: tables.factText.timing.limitation as LiuyaoTimingFact['limitation'],
  });

  const movingLines = lineFacts.filter((item) => item.activity === '明动');
  if (movingLines.length) {
    const movingText = movingLines.map(({ position, sixRelative, najia, changedYao }) =>
      `第${position}爻${sixRelative}${najia.branch}发动${changedYao ? `化${changedYao.sixRelative}${changedYao.branch}` : ''}`,
    );
    addTimingFact(
      `changing-line:${movingLines.map((item) => item.position).join('-')}`,
      '动爻触发', movingLines, `动爻触发：${movingText.join('、')}`, ['当前逐爻明动与变爻事实'],
    );
  }

  const voidLineFacts = lineFacts.filter((item) => item.isVoid || item.changedYao?.isVoid);
  const voidHiddenFacts = hiddenSpiritFacts.filter((item) => item.isVoid);
  const voidOwners = [...voidLineFacts, ...voidHiddenFacts];
  if (voidOwners.length) {
    const voidLocations = [
      ...voidLineFacts.flatMap(({ isVoid, position, najia, changedYao }) => [
        ...(isVoid ? [`第${position}爻${najia.branch}`] : []),
        ...(changedYao?.isVoid ? [`第${position}爻变爻${changedYao.branch}`] : []),
      ]),
      ...voidHiddenFacts.map(({ position, najia }) => `第${position}爻伏神${najia.branch}`),
    ];
    const voidOwnersInfo = voidOwners.map((item) => {
      const br = item.najia.branch;
      const wuxing = item.najia.wuxing;
      const clashBranch = LIUCHONG_MAP[br as keyof typeof LIUCHONG_MAP] ?? '';
      const clashEl = clashBranch ? getBranchWuxing(clashBranch) : '';
      const clashControl = Boolean(wuxing && clashEl && isKe(clashEl, wuxing));
      return { br, clashControl };
    });
    const clashCtrlBranches = [...new Set(voidOwnersInfo.filter((x) => x.clashControl).map((x) => x.br))];
    const allVoidClashControl = voidOwnersInfo.length > 0 && voidOwnersInfo.every((x) => x.clashControl);
    const voidHintText = allVoidClashControl
      ? '待出空填实，忌冲空兼克'
      : clashCtrlBranches.length
        ? `${clashCtrlBranches.join('、')}忌冲空兼克、待出空填实；余空待出空或冲实`
        : '待出空或冲实';
    addTimingFact(
      'void', '空亡填实', voidOwners,
      `旬空${data.voidBranches.join('、')}命中${voidLocations.join('、')}（${voidHintText}）`,
      ['日柱旬空地支', '本卦、变爻与伏神空亡标记'],
    );
  }
  if (hiddenSpiritFacts.length) {
    addTimingFact(
      'hidden-spirit', '伏神透出', hiddenSpiritFacts, '伏神待透出、飞神受冲或得月日生扶触发',
      ['伏神与飞神配对事实', '伏神透出及得助触发口径'],
    );
  }
  const fanfuFacts = structureFacts.filter((item) => item.kind === '反吟伏吟');
  if (fanfuFacts.length) {
    addTimingFact('fanfu', '反吟伏吟节奏', fanfuFacts, '反吟伏吟取反复、停滞节奏', ['当前反吟伏吟结构事实']);
  }
  if (!movingLines.length) {
    addTimingFact('static', '静卦边界', lineFacts, '静卦以世应用神与月日旺衰为主要依据', ['当前六爻动静状态']);
  }

  const timingSummaryFact: LiuyaoTimingSummaryFact = {
    key: 'liuyao:timing-summary',
    status: timingFacts.some((item) => !['静卦边界', '期限边界'].includes(item.type))
      ? '已提供触发条件'
      : '仅有边界',
    factKeys: timingFacts.map((item) => item.key),
    promptText: `应期状态：已记录${timingFacts.length}项触发与边界条件，未给期限时不换算唯一日期`,
    ...evidenceText('timingSummary'),
  };
  return { timingFacts, timingSummaryFact };
}

/** 构造六爻候选限制与结构级反证事实。 */
export function buildLiuyaoCounterAndSummary(params: {
  data: LiuyaoChart;
  candidates: LiuyaoUsefulGodCandidate[];
  selectedCandidate: LiuyaoUsefulGodCandidate | null;
  activeYaos: LiuyaoYaoDetail[];
}) {
  const { data, candidates, selectedCandidate, activeYaos } = params;
  const counterEvidenceFacts: LiuyaoCounterEvidenceFact[] = candidates
    .filter((candidate) => candidate.constraints.length > 0)
    .flatMap((candidate, candidateIndex) => {
      if (candidate.references.length > 1) {
        const refFacts = candidate.references
          .filter((ref) => ref.constraints.length > 0)
          .map((ref, refIdx) => {
            const detail = ref.constraints.join('、');
            const label = `${candidate.label}(第${ref.position}爻${ref.branch})`;
            return {
              key: `liuyao:counter:${candidateIndex + 1}:${ref.position}:${refIdx + 1}`,
              ownerCandidateKey: candidate.key,
              candidateLabel: label,
              status: '已触发' as const,
              detail,
              referenceKeys: [ref.key],
              promptText: `${label}限制：${detail}`,
              ...evidenceText('counterEvidence'),
            };
          });
        if (refFacts.length > 0) return refFacts;
      }
      const detail = candidate.constraints.join('、');
      return [{
        key: `liuyao:counter:${candidateIndex + 1}`,
        ownerCandidateKey: candidate.key,
        candidateLabel: candidate.label,
        status: '已触发' as const,
        detail,
        referenceKeys: candidate.referenceKeys,
        promptText: `${candidate.label}限制：${detail}`,
        ...evidenceText('counterEvidence'),
      }];
    });

  // 1) 忌神明动/暗动克制用神（含贪生忘克通关与忌神自损救应核验）
  const focusCandidate = selectedCandidate ?? candidates[0] ?? null;
  const focusElem = focusCandidate?.references[0]?.wuxing ?? '';
  if (focusCandidate && focusElem) {
    const focusPositions = new Set(
      focusCandidate.references.filter((r) => r.source === '本卦').map((r) => r.position),
    );
    const activeTabooYaos = activeYaos.filter(
      (y) => !focusPositions.has(y.position) && isKe(y.wuxing, focusElem),
    );
    const activeSourceYaos = activeYaos.filter(
      (y) => !focusPositions.has(y.position) && isSheng(y.wuxing, focusElem),
    );
    if (activeTabooYaos.length) {
      const impaired = activeTabooYaos.map((yao) => {
        const relations = getChangeRelations(yao);
        return matchRules(yao, [
          { when: () => relations.includes('回头克'), produce: '化回头克' },
          { when: (line) => line.changeDirection === '化退神', produce: '化退神' },
          { when: (line) => relations.includes('化空') || Boolean(line.changedYao?.isVoid), produce: '化空' },
          { when: (line) => line.changedLifeStage === '绝' && !relations.includes('回头生'), produce: '化绝' },
          { when: (line) => Boolean(line.isMonthBreak), produce: '月破' },
          { when: (line) => line.isVoid, produce: '旬空' },
        ]);
      });
      const describeMove = (line: LiuyaoYaoDetail) =>
        `第${line.position}爻${line.sixRelative}${line.najiaDizhi}${line.wuxing}${line.isChanging ? '明动' : '暗动'}`;
      const tabooDesc = activeTabooYaos.map((line, index) => {
        const tags = impaired[index];
        return describeMove(line) + (tags.length ? `（自身见${tags.join('、')}，克力受限）` : '');
      }).join('、');
      const mitigationParts: string[] = [];
      if (activeSourceYaos.length) {
        mitigationParts.push(`原神${activeSourceYaos.map(describeMove).join('、')}同动形成贪生忘克通关，克制可转为连续相生`);
      }
      if (impaired.every((tags) => tags.length > 0)) {
        mitigationParts.push('发动忌神皆带空破退克等自损，直接克伤之力打折');
      }
      const detail = mitigationParts.length
        ? `忌神${tabooDesc}克制${focusCandidate.label}；但见救应：${mitigationParts.join('；')}`
        : `忌神${tabooDesc}克制${focusCandidate.label}，且盘面未见原神同动通关或忌神自损救应`;
      counterEvidenceFacts.push({
        key: 'liuyao:counter:taboo-active',
        ownerCandidateKey: focusCandidate.key,
        candidateLabel: `${focusCandidate.label}忌神动克`,
        status: '已触发',
        detail,
        referenceKeys: activeTabooYaos.map((y) => `liuyao:reference:line:${y.position}`),
        promptText: `${focusCandidate.label}忌神动克反证：${detail}`,
        ...evidenceText('counterEvidence', 'tabooActive'),
      });
    }
  }

  // 2) 整卦六冲、反吟、伏吟结构级反证约束
  const isSixClashWhole =
    data.hexagramRelations?.original === '六冲卦' ||
    data.hexagramRelations?.changed === '六冲卦' ||
    Boolean(data.hexagramRelations?.transition?.includes('变六冲'));
  if (isSixClashWhole) {
    const clashSummary = formatHexagramRelations(data.hexagramRelations);
    counterEvidenceFacts.push({
      key: 'liuyao:counter:structure:six-clash',
      ownerCandidateKey: focusCandidate?.key ?? 'liuyao:structure',
      candidateLabel: '整卦六冲约束',
      status: '已触发',
      detail: `${clashSummary}（传统口径下谋求久稳、合作婚姻等忌六冲主散；唯近病、脱困、解纷等例外）`,
      referenceKeys: focusCandidate?.referenceKeys ?? [],
      promptText: `整卦六冲反证：${clashSummary}（久谋图稳忌冲散，近病解纷等例外）`,
      ...evidenceText('counterEvidence', 'sixClash'),
    });
  }
  const fanfuLabels = data.fanfuRelations?.labels ?? [];
  if (fanfuLabels.length) {
    counterEvidenceFacts.push({
      key: 'liuyao:counter:structure:fanfu',
      ownerCandidateKey: focusCandidate?.key ?? 'liuyao:structure',
      candidateLabel: '反吟伏吟约束',
      status: '已触发',
      detail: `${fanfuLabels.join('、')}（传统口径主事态反复或呻吟停滞，须并用神旺衰辨轻重）`,
      referenceKeys: focusCandidate?.referenceKeys ?? [],
      promptText: `反吟伏吟反证：${fanfuLabels.join('、')}（主反复或停滞，须并用神旺衰核验）`,
      ...evidenceText('counterEvidence', 'fanfu'),
    });
  }

  const counterSummaryFact: LiuyaoCounterSummaryFact = {
    key: 'liuyao:counter-summary',
    status: counterEvidenceFacts.length ? '有明确反证' : '未见明确反证',
    factKeys: counterEvidenceFacts.map((item) => item.key),
    promptText: counterEvidenceFacts.length
      ? `当前${counterEvidenceFacts.length}项候选限制已逐项记录，须与支持证据同时核验`
      : '当前候选未见明确空破墓退限制，但仍须核实现实风险',
    ...evidenceText('counterSummary'),
  };
  return { counterEvidenceFacts, counterSummaryFact };
}
