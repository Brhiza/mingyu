import { isKe, isSheng } from '../calendar';
import { KE_BY_MAP, LIUCHONG_MAP } from '../ganzhi-foundation';
import { getBranchWuxing, isLiuhe, isLiuchong } from './relations';
import { parseQuestionContext } from '../question-context';
import { classifyLiuyaoVoidStatus, evaluateLiuyaoMonthBreakStatus } from './line-strength';
import { indexLiuyaoLines } from './line-index';
import { collectLiuyaoPendingSanhe } from './sanhe';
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

const LIUYAO_TOPIC_GOD_MAP: Record<string, { label: string; relative?: string }> = {
  shiye: { label: '事业用神', relative: '官鬼' },
  caifu: { label: '财运用神', relative: '妻财' },
  guaishen: { label: '健康病神', relative: '官鬼' },
  academic: { label: '学业用神', relative: '父母' },
  lost: { label: '失物用神', relative: '妻财' },
  litigation: { label: '官非用神', relative: '官鬼' },
  house: { label: '家宅用神', relative: '父母' },
  travel: { label: '出行自身' },
};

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
  const parsed = question ? parseQuestionContext(question) : undefined;
  const topicFallback = parsed
    ? parsed.inferredTopic === 'ganqing'
      ? {
          label: parsed.gender === '男' ? '感情用神(男)' : parsed.gender === '女' ? '感情用神(女)' : '感情主参',
          relative: parsed.gender === '女' ? '官鬼' : '妻财',
        }
      : LIUYAO_TOPIC_GOD_MAP[parsed.inferredTopic]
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
  } else if (topicFallback?.relative) {
    primaryLabel = topicFallback.label;
    const matches = data.yaosDetail.filter((y) => y.sixRelative === topicFallback.relative);
    if (matches.length >= 2) {
      const chosen = selectLiuyaoUsefulLine(data.yaosDetail, null, topicFallback.relative);
      primaryPosition = chosen?.position;
      primaryElem = chosen?.wuxing;
      if (chosen) {
        dualUsefulNote = `用神两现(${matches.map((y) => y.position).join('·')}爻取${chosen.position}为主)`;
      }
    }
    for (const y of matches) {
      const roleTag = primaryPosition && y.position !== primaryPosition ? `${primaryLabel}(次)` : primaryLabel;
      addRole(y.position, roleTag);
      primaryElem ??= y.wuxing;
      primaryPosition ??= y.position;
    }
    if (!primaryElem) {
      primaryHiddenMatches = (data.hiddenSpirits ?? []).filter((h) => h.sixRelative === topicFallback.relative);
      primaryElem = primaryHiddenMatches[0]?.wuxing;
    }
  }

  if (shiYao) addRole(shiYao.position, '世爻');
  const isReceivableQuery = parsed?.inferredTopic === 'caifu' && /回款|讨债|应收|借款|对方|尾款|欠款|催收|要回来|报销款|货款|账款|合同|验收/u.test(question ?? '');
  const includeCaifuYing = parsed?.inferredTopic === 'caifu' && Boolean(
    yingYao && (isReceivableQuery || yingYao.sixRelative === '兄弟'),
  );
  const yingRole = isReceivableQuery ? '应爻(对方/票据)' : '应爻';
  if (yingYao && (
    parsed?.inferredTopic === 'travel'
    || parsed?.inferredTopic === 'ganqing'
    || parsed?.inferredTopic === 'litigation'
    || includeCaifuYing
    || yingYao.isChanging
    || yingYao.isHiddenMove
  )) {
    addRole(yingYao.position, yingRole);
  }
  if (isReceivableQuery) {
    const docParents = data.yaosDetail.filter((y) => y.sixRelative === '父母');
    const keyParent = docParents.find((y) => y.isChanging || y.isHiddenMove || y.isWorld || y.isResponse)
      ?? docParents.find((y) => y.seasonState === '旺' || y.seasonState === '相')
      ?? docParents[0];
    if (keyParent) addRole(keyParent.position, '父母(合同/验收)');
  }

  if (primaryElem) {
    const addRoleGroup = (roleName: string, matchFn: (el: string) => boolean) => {
      const matching = data.yaosDetail.filter((y) => matchFn(y.wuxing));
      const priority = matching.filter((y) => y.isChanging || y.isHiddenMove);
      const chosen = priority.length
        ? priority
        : roleName === '忌神'
          ? matching.filter((y) => y.isWorld || y.isResponse || y.seasonState === '旺' || y.seasonState === '相')
          : [];
      for (const y of chosen.length ? chosen : matching.slice(0, 1)) {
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

  const axisVerdicts = [...focusRoles.entries()].map(([pos, roles]) => {
    const yao = byPosition.get(pos)!;
    const tags: string[] = [];
    let blocked = false;
    let selfDelayed = false;
    let huaDelayed = false;

    if (yao.isMonthBreak) {
      const mb = evaluateLiuyaoMonthBreakStatus({ yao, dayBranch, activeYaos: data.yaosDetail });
      tags.push(mb.hasRescue ? '月破有救' : '月破无救');
      if (!mb.hasRescue) blocked = true;
      else selfDelayed = true;
    } else if (yao.isDayBreak) {
      tags.push('日破失力');
      blocked = true;
    } else if (yao.isHiddenMove) {
      tags.push('暗动有力');
    }

    if (yao.isVoid) {
      const v = classifyLiuyaoVoidStatus({ yao, monthBranch, dayBranch, activeYaos: data.yaosDetail });
      tags.push(v.status);
      if (v.status === '真空') blocked = true;
      else selfDelayed = true;
    }

    if (yao.isChanging) {
      const rels = yao.changeRelations ?? [];
      if (yao.changeDirection) tags.push(yao.changeDirection);
      if (rels.includes('回头生')) {
        const chBranch = yao.changedYao?.dizhi;
        const chDamagedBy: string[] = [];
        if (chBranch) {
          for (const other of data.yaosDetail) {
            if (other.position === yao.position || (!other.isChanging && !other.isHiddenMove)) continue;
            if (isLiuchong(chBranch, other.najiaDizhi)) chDamagedBy.push(`${other.position}${other.najiaDizhi}冲`);
            else if (isLiuhe(chBranch, other.najiaDizhi)) chDamagedBy.push(`${other.position}${other.najiaDizhi}合`);
          }
        }
        tags.push(chDamagedBy.length ? `回头生(受${chDamagedBy.slice(0, 2).join('/')}制)` : '回头生');
      }
      if (rels.includes('回头克')) { tags.push('回头克'); blocked = true; }
      if (yao.isHuaMu) { tags.push('化墓'); huaDelayed = true; }
      if (yao.changedLifeStage === '绝' && !rels.includes('回头生')) { tags.push('化绝'); blocked = true; }
      if (rels.includes('化空') || yao.changedYao?.isVoid) { tags.push('化空'); huaDelayed = true; }
      if (yao.changeDirection === '化退神') blocked = true;
    }

    const staticHiddenYuan = isStaticHiddenUseGod && !yao.isChanging && !yao.isHiddenMove && roles.includes('原神');
    if (staticHiddenYuan) {
      tags.push('静不越飞');
      if (isLiuhe(yao.najiaDizhi, dayBranch)) tags.push('日合受绊');
    }

    const delayedTomb = yao.isRiMu || yao.isDongMu || yao.isHuaMu;
    const delayedBreak = yao.isMonthBreak;
    const delayedVoid = yao.isVoid && !blocked;
    const voidClashBr = LIUCHONG_MAP[yao.najiaDizhi as keyof typeof LIUCHONG_MAP];
    const voidClashKeWeak = Boolean(voidClashBr && isKe(getBranchWuxing(voidClashBr), yao.wuxing) && ['休', '囚', '死'].includes(yao.seasonState ?? ''));
    const delayed = selfDelayed || huaDelayed;
    const strong = yao.seasonState === '旺' || yao.seasonState === '相';
    const delayedVerdict = [delayedTomb, delayedBreak, delayedVoid].filter(Boolean).length === 1
      ? delayedTomb ? '待冲墓可用' : delayedBreak ? '待出月/合实破可用' : voidClashKeWeak ? '待出空填实（冲空兼克·凶冲）' : '待填实/冲空可用'
      : huaDelayed && !selfDelayed
        ? (strong ? '旺而化空/墓待引' : '化空/墓待引')
        : '待冲填/出月可用';
    const isActive = Boolean(yao.isChanging || yao.isHiddenMove);
    const isAxisProtected = roles.some((r) => r.includes('用神')) || roles.includes('世爻') || roles.includes('原神');
    const isJiRole = roles.includes('忌神') && !isAxisProtected;
    const isChouRole = !isJiRole && roles.includes('仇神') && !isAxisProtected;
    const verdict = isJiRole
      ? (blocked
          ? (isActive ? '忌动受制' : '忌静受制')
          : selfDelayed
            ? '忌衰/空破待引'
            : huaDelayed
              ? (strong ? '忌旺化空待引' : '忌衰化空待引')
              : isActive
                ? '忌动施压/克制有力'
                : strong
                  ? '忌静旺待引'
                  : '忌静潜伏')
      : isChouRole
        ? (blocked
            ? (isActive ? '仇动受制' : '仇静受制')
            : selfDelayed
              ? '仇衰/空破待引'
              : huaDelayed
                ? (strong ? '仇旺化空待引' : '仇衰化空待引')
                : isActive
                  ? '仇动生忌'
                  : strong
                    ? '仇静旺'
                    : '仇静潜伏')
        : blocked
          ? '失用受阻'
          : delayed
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

  for (const h of primaryHiddenMatches.slice(0, 1)) {
    const fly = byPosition.get(h.position);
    const flags = [
      h.isVoid ? '伏空' : '',
      isSheng(h.underYao.wuxing, h.wuxing) ? '飞生伏' : isKe(h.underYao.wuxing, h.wuxing) ? '飞克伏' : isKe(h.wuxing, h.underYao.wuxing) ? '伏克飞' : '',
      fly?.isDayBreak || fly?.isDayClash ? '飞破可出' : '',
    ].filter(Boolean);
    axisVerdicts.unshift(`${primaryLabel ?? '用神'}(伏神${h.position}爻${h.sixRelative}${h.najiaDizhi}${h.wuxing})→伏藏待出${flags.length ? `[${flags.join('·')}]` : ''}`);
  }

  const targetElem = primaryElem ?? shiYao?.wuxing;
  const sanheItems = [
    data.sanheWithDay && { label: `日合${data.sanheWithDay.group}`, group: data.sanheWithDay.group, desc: data.sanheWithDay.description },
    data.sanheWithMonth && { label: `月合${data.sanheWithMonth.group}`, group: data.sanheWithMonth.group, desc: data.sanheWithMonth.description },
    ...(data.sanheInHexagramAll?.length
      ? data.sanheInHexagramAll.map((item) => ({ label: `卦内${item.group}`, group: item.group, desc: item.description }))
      : data.sanheInHexagram ? [{ label: `卦内${data.sanheInHexagram.group}`, group: data.sanheInHexagram.group, desc: data.sanheInHexagram.description }] : []),
  ].filter((item): item is { label: string; group: string; desc: string } => Boolean(item));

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

  const sanheNotes = sanheItems.map(({ label, group, desc }) => {
    const elem = group[0] ?? '';
    const state = desc.includes('齐，待') ? '三支齐待冲填成局' : desc.includes('待') ? '待补支成局' : '已成局';
    const rel = relToTarget(elem);
    return `${label}(${state}${rel ? `·${rel}` : ''})`;
  });

  const existingGroups = new Set(sanheItems.map((item) => item.group));
  const activeForPending = data.yaosDetail.filter((y) => y.isChanging || y.isHiddenMove);
  for (const pending of collectLiuyaoPendingSanhe(activeForPending, monthBranch, dayBranch)) {
    if (existingGroups.has(pending.group)) continue;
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
