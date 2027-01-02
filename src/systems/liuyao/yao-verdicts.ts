import { isKe, isSheng } from '../calendar';
import { KE_BY_MAP, LIUCHONG_MAP } from '../ganzhi-foundation';
import { getBranchWuxing, isLiuhe, isLiuchong } from './relations';
import { classifyLiuyaoVoidStatus, evaluateLiuyaoMonthBreakStatus, isEffectiveLiuyaoMover, sourceStageLimit } from './line-strength';
import { assessSchoolMove } from './school-focus';
import { hasReturnSupport } from './change-labels';
import { indexLiuyaoLines } from './line-index';
import { selectLiuyaoUsefulLine } from './useful-line';
import type { LiuyaoData } from './types';
import type { analyzeLiuyaoEvidence } from './evidence';

const SIX_GOD_RELATIVE_MEANINGS: Record<string, Record<string, string>> = {
  青龙: { 父母: '文书喜契', 官鬼: '正职升迁', 妻财: '正财喜利', 子孙: '喜庆福禄', 兄弟: '礼义助力' },
  朱雀: { 父母: '文书讼词', 官鬼: '官非口舌', 妻财: '口舌求财', 子孙: '言谈声誉', 兄弟: '口角争执' },
  勾陈: { 父母: '田土旧契', 官鬼: '羁绊缠讼', 妻财: '田宅稳财', 子孙: '迟缓守成', 兄弟: '拖累牵绊' },
  螣蛇: { 父母: '虚惊伪契', 官鬼: '惊恐怪疾', 妻财: '巧取疑财', 子孙: '虚惊自解', 兄弟: '虚诈相猜' },
  白虎: { 父母: '严厉劳伤', 官鬼: '刑伤暴疾', 妻财: '横财险利', 子孙: '刚断解厄', 兄弟: '争斗破耗' },
  玄武: { 父母: '隐秘文契', 官鬼: '盗贼阴私', 妻财: '暗财私利', 子孙: '暗中解忧', 兄弟: '阴谋漏失' },
};

function formatSixGodCombination(yao: { position: number; sixGod: string; sixRelative: string }): string {
  const meaning = SIX_GOD_RELATIVE_MEANINGS[yao.sixGod]?.[yao.sixRelative];
  return meaning ? `${yao.position}${yao.sixGod}${yao.sixRelative}(${meaning})` : '';
}

function formatUsefulRole(label: string): string {
  return label.includes('用神') || label.includes('主') ? label : `用神${label}`;
}

export function summarizeYaoVerdicts(
  data: LiuyaoData,
  evidence: ReturnType<typeof analyzeLiuyaoEvidence>,
  question?: string,
): string {
  const monthBranch = data.ganzhi.month[1] ?? '';
  const dayBranch = data.ganzhi.day[1] ?? '';
  const { isWorld: shiYao, isResponse: yingYao, byPosition } = indexLiuyaoLines(data.yaosDetail);
  const selectedCandidate = evidence.selectionFact.selectedCandidateKey
    ? evidence.candidates.find((c) => c.key === evidence.selectionFact.selectedCandidateKey)
    : undefined;
  const focusRoles = new Map<number, string[]>();
  const addRole = (pos: number, role: string) => {
    const existing = focusRoles.get(pos);
    if (existing) {
      if (!existing.includes(role)) existing.push(role);
    } else {
      focusRoles.set(pos, [role]);
    }
  };

  let primaryLabel: string | undefined;
  let primaryElem: string | undefined;
  let primaryPosition: number | undefined;
  let dualUsefulNote: string | undefined;
  let primaryHiddenMatches: NonNullable<LiuyaoData['hiddenSpirits']> = [];

  if (selectedCandidate) {
    primaryLabel = formatUsefulRole(selectedCandidate.label);
    const benGuaRefs = selectedCandidate.references.filter((ref) => ref.source === '本卦');
    if (benGuaRefs.length >= 2) {
      const chosen = selectLiuyaoUsefulLine(data.yaosDetail, selectedCandidate);
      primaryPosition = chosen?.position;
      primaryElem = chosen?.wuxing;
      if (chosen) {
        dualUsefulNote = `用神两现(${benGuaRefs.map((r) => r.position).join('·')}爻取${chosen.position}为主)`;
      }
    }
    for (const ref of benGuaRefs) {
      const roleTag = primaryPosition && ref.position !== primaryPosition ? `${primaryLabel}(次)` : primaryLabel;
      addRole(ref.position, roleTag);
      primaryElem ??= byPosition.get(ref.position)?.wuxing;
      primaryPosition ??= ref.position;
    }
    if (!primaryElem) {
      primaryHiddenMatches = (data.hiddenSpirits ?? []).filter((h) => h.sixRelative === selectedCandidate.relative);
      primaryElem = primaryHiddenMatches[0]?.wuxing;
    }
  }

  if (shiYao) addRole(shiYao.position, '世爻');
  const isReceivableQuery = evidence.topic === 'caifu' && /回款|讨债|应收|借款|对方|尾款|欠款|催收|要回来|报销款|货款|账款|合同|验收/u.test(question ?? '');
  const includeCaifuYing = evidence.topic === 'caifu' && Boolean(
    yingYao && (isReceivableQuery || yingYao.sixRelative === '兄弟'),
  );
  const yingRole = isReceivableQuery ? '应爻(对方/票据)' : '应爻';
  if (yingYao && (
    evidence.topic === 'travel'
    || evidence.topic === 'ganqing'
    || evidence.topic === 'litigation'
    || includeCaifuYing
    || yingYao.isChanging
    || yingYao.isHiddenMove
  )) {
    addRole(yingYao.position, yingRole);
  }
  if (isReceivableQuery) {
    const docParents = data.yaosDetail.filter((y) => y.sixRelative === '父母');
    for (const parent of docParents) addRole(parent.position, '父母(合同/验收)');
  }

  if (primaryElem) {
    const addRoleGroup = (roleName: string, matchFn: (el: string) => boolean) => {
      for (const y of data.yaosDetail.filter((line) => matchFn(line.wuxing))) {
        addRole(y.position, roleName);
      }
    };
    addRoleGroup('原神', (el) => isSheng(el, primaryElem!));
    addRoleGroup('忌神', (el) => isKe(el, primaryElem!));
    addRoleGroup('仇神', (el) => isKe(primaryElem!, el));
  }

  for (const yao of data.yaosDetail) {
    if ((yao.isChanging || yao.isHiddenMove) && !focusRoles.has(yao.position)) {
      addRole(yao.position, yao.isChanging ? '动爻' : '暗动');
    }
  }

  const isStaticHiddenUseGod = data.changingYaos.every((y) => !y.isChanging)
    && data.yaosDetail.every((y) => !y.isHiddenMove)
    && primaryHiddenMatches.length > 0;
  const primaryTarget = primaryPosition ? byPosition.get(primaryPosition) : primaryHiddenMatches[0];

  const axisVerdicts = [...focusRoles.entries()].map(([pos, roles]) => {
    const yao = byPosition.get(pos)!;
    const tags: string[] = [];
    let blocked = false;
    const waiting: string[] = [];

    if (yao.isMonthBreak) {
      const mb = evaluateLiuyaoMonthBreakStatus({ yao, dayBranch, activeYaos: data.yaosDetail });
      tags.push(mb.hasRescue ? '月破有救' : '月破无救');
      if (!mb.hasRescue) blocked = true;
      else waiting.push('出月/合实破');
    }
    if (yao.isDayBreak) {
      tags.push('日破失力');
      blocked = true;
    } else if (yao.isHiddenMove) {
      tags.push('暗动');
    }

    if (yao.isVoid) {
      const v = classifyLiuyaoVoidStatus({ yao, monthBranch, dayBranch, activeYaos: data.yaosDetail });
      tags.push(v.status);
      if (v.status === '真空') blocked = true;
      else {
        const clash = LIUCHONG_MAP[yao.najiaDizhi as keyof typeof LIUCHONG_MAP];
        const clashKe = clash && isKe(getBranchWuxing(clash), yao.wuxing) && ['休', '囚', '死'].includes(yao.seasonState ?? '');
        waiting.push(clashKe ? '出空填实（冲空兼克）' : '填实/冲空');
      }
    }
    if (yao.isRiMu) { tags.push('入日墓'); waiting.push('冲日墓'); }
    if (yao.isDongMu) { tags.push('入动墓'); waiting.push('冲动墓'); }
    if (yao.isRiJue) { tags.push('日绝'); waiting.push('得生扶'); }

    if (yao.isChanging) {
      const rels = yao.changeRelations ?? [];
      if (yao.changeDirection) tags.push(yao.changeDirection);
      if (hasReturnSupport(yao)) {
        const chBranch = yao.changedYao?.dizhi;
        const chDamagedBy: string[] = [];
        if (chBranch) {
          for (const other of data.yaosDetail) {
            if (other.position === yao.position || !isEffectiveLiuyaoMover(other) || other.isVoid || other.isMonthBreak) continue;
            if (isLiuchong(chBranch, other.najiaDizhi)) chDamagedBy.push(`${other.position}${other.najiaDizhi}冲`);
            else if (isLiuhe(chBranch, other.najiaDizhi)) chDamagedBy.push(`${other.position}${other.najiaDizhi}合`);
          }
        }
        tags.push(chDamagedBy.length ? `回头生(受${chDamagedBy.join('/')}制)` : '回头生');
      }
      if (rels.includes('回头克')) { tags.push('回头克'); blocked = true; }
      if (rels.includes('回头冲')) { tags.push('回头冲'); waiting.push('解冲'); }
      if (yao.isHuaMu) { tags.push('化墓'); waiting.push('冲化墓'); }
      if (yao.isHuaJue) { tags.push('化绝'); blocked = true; }
      if (assessSchoolMove(yao, monthBranch).broken) { tags.push('化破'); waiting.push('变爻解破'); }
      if (rels.includes('化空') || yao.changedYao?.isVoid) { tags.push('化空'); waiting.push('变爻填实'); }
      if (yao.changeDirection === '化退神') blocked = true;
    }

    const staticHiddenYuan = isStaticHiddenUseGod && !yao.isChanging && !yao.isHiddenMove && roles.includes('原神');
    if (staticHiddenYuan) {
      tags.push('静不越飞');
      if (isLiuhe(yao.najiaDizhi, dayBranch)) tags.push('日合受绊');
    }

    const strong = yao.seasonState === '旺' || yao.seasonState === '相';
    const delayedVerdict = waiting.length ? '待' + waiting.join('、') + '再核' : '';
    const isActive = Boolean(yao.isChanging || yao.isHiddenMove);
    const sourceLimit = isActive && primaryTarget && roles.includes('原神')
      ? sourceStageLimit(yao, primaryTarget, monthBranch) : '';
    if (sourceLimit) tags.push(sourceLimit);
    const isAxisProtected = roles.some((r) => r.includes('用神')) || roles.includes('世爻') || roles.includes('原神');
    const isJiRole = roles.includes('忌神') && !isAxisProtected;
    const isChouRole = !isJiRole && roles.includes('仇神') && !isAxisProtected;
    const verdict = isJiRole
      ? (blocked
          ? (isActive ? '忌动受制' : '忌静受制')
          : delayedVerdict
            ? '忌' + delayedVerdict
            : isActive
              ? '忌动施压/克制有力'
              : strong
                ? '忌静旺待引'
                : '忌静潜伏')
      : isChouRole
        ? (blocked
            ? (isActive ? '仇动受制' : '仇静受制')
            : delayedVerdict
              ? '仇' + delayedVerdict
              : isActive
                ? '仇动生忌'
                : strong
                  ? '仇静旺'
                  : '仇静潜伏')
        : blocked
          ? '失用受阻'
          : sourceLimit ? '原神不计生用'
          : delayedVerdict
            ? delayedVerdict
            : staticHiddenYuan
              ? '静守待动'
              : strong
                ? '有力可用'
                : isActive
                  ? '动而休囚'
                  : '平势静守';
    return `${roles.join('/')}(${pos}${yao.sixRelative}${yao.najiaDizhi}${yao.wuxing}·${yao.seasonState})→${verdict}${tags.length ? `[${tags.join('·')}]` : ''}`;
  });

  for (const h of primaryHiddenMatches) {
    const fly = byPosition.get(h.position);
    const hidden = evidence.hiddenSpiritVerdicts.find(v => v.position === h.position && v.sixRelative === h.sixRelative);
    const flags = [
      h.isVoid ? '伏空' : '',
      hidden?.supportLimit || (hidden?.flyingSupports ? '飞生伏' : isKe(h.underYao.wuxing, h.wuxing) ? '飞克伏' : isKe(h.wuxing, h.underYao.wuxing) ? '伏克飞' : ''),
      fly?.isDayBreak ? '飞神日破' : fly?.isDayClash ? '飞神受日冲' : '',
    ].filter(Boolean);
    axisVerdicts.unshift(`${primaryLabel ?? '用神'}(伏神${h.position}爻${h.sixRelative}${h.najiaDizhi}${h.wuxing})→${hidden?.verdict ?? '伏藏待出'}${flags.length ? `[${flags.join('·')}]` : ''}`);
  }

  const targetElem = primaryElem;
  const sanheItems = [
    ...(data.sanheWithDay ? [{ origin: '日合', formation: data.sanheWithDay }] : []),
    ...(data.sanheWithMonth ? [{ origin: '月合', formation: data.sanheWithMonth }] : []),
    ...data.sanheInHexagramAll.map(formation => ({ origin: '卦内', formation })),
  ];

  const relToTarget = (elem: string) => {
    if (!targetElem || !elem) return '';
    const jiElem = (KE_BY_MAP as Record<string, string>)[targetElem];
    return elem === targetElem
      ? '助主轴'
      : isSheng(elem, targetElem)
        ? '生主轴'
        : isKe(elem, targetElem)
          ? '克主轴'
          : isSheng(targetElem, elem)
            ? '泄主轴'
            : jiElem && isSheng(elem, jiElem)
              ? `仇神生忌${jiElem}`
              : '耗主轴';
  };

  const sanheNotes = sanheItems.map(({ origin, formation: { group, pendingConditions } }) => {
    const state = pendingConditions?.length
      ? `三支齐，${pendingConditions.map(set => set.join('、')).join('或')}后成局` : '已成局';
    const rel = relToTarget(group[0] ?? '');
    return `${origin}${group}(${state}${rel ? `·${rel}` : ''})`;
  });

  for (const pending of data.pendingSanhe) {
    const rel = relToTarget(pending.group[0] ?? '').replace(/轴$/, '');
    sanheNotes.push(`待${pending.missingBranch}合${pending.group}(${pending.positions.join('·')}虚一待用${rel ? `·${rel}` : ''})`);
  }

  const godComboPositions: number[] = [];
  if (primaryPosition) godComboPositions.push(primaryPosition);
  if (shiYao && !godComboPositions.includes(shiYao.position)) godComboPositions.push(shiYao.position);
  if (!godComboPositions.length) {
    const firstActive = data.yaosDetail.find((y) => y.isChanging || y.isHiddenMove);
    if (firstActive) godComboPositions.push(firstActive.position);
  }
  const godCombos = godComboPositions
    .slice(0, 2)
    .map((pos) => byPosition.get(pos))
    .filter((y): y is NonNullable<typeof y> => Boolean(y))
    .map(formatSixGodCombination)
    .filter(Boolean);

  if (dualUsefulNote) axisVerdicts.unshift(dualUsefulNote);

  return [
    axisVerdicts.length ? `爻力裁定：${axisVerdicts.join('；')}` : '',
    sanheNotes.length ? `三合：${sanheNotes.join('；')}` : '',
    godCombos.length ? `六神：${godCombos.join('；')}` : '',
  ].filter(Boolean).join('\n');
}
