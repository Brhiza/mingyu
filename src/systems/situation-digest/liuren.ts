import { EARTHLY_BRANCHES, HEAVENLY_STEMS, getBranchWuxing, getStemWuxing, isKe, isSheng } from '../calendar';
import { getYearSixtyCycle } from '../ganzhi-foundation';
import { parseQuestionContext } from '../question-context';
import type { DigestRecord } from './types';

function getBeijingYear(timestamp?: number): number {
  const ts = typeof timestamp === 'number' && Number.isFinite(timestamp) ? timestamp : Date.now();
  return new Date(ts + 8 * 3_600_000).getUTCFullYear();
}

function getBranchOffset(branch: string, steps: number): string {
  const idx = EARTHLY_BRANCHES.indexOf(branch);
  if (idx < 0) return branch;
  return EARTHLY_BRANCHES[((idx + steps) % 12 + 12) % 12]!;
}

function getStemOffset(stem: string, steps: number): string {
  const idx = HEAVENLY_STEMS.indexOf(stem);
  if (idx < 0) return stem;
  return HEAVENLY_STEMS[((idx + steps) % 10 + 10) % 10]!;
}

/**
 * 计算大六壬 / 金口诀求测人「本命」与「当年行年」地支及盘面乘神落位。
 */
export function buildLiurenLifeYearSection(
  question: string,
  chartTimestamp: number,
  plate: ReadonlyArray<{ groundBranch?: string; heavenBranch?: string; branch?: string; god?: string; general?: string }>,
  voidBranches: readonly string[] = [],
): string {
  const ctx = parseQuestionContext(question);
  if (!ctx.birthYear) return '';

  const birthCycle = getYearSixtyCycle(ctx.birthYear);
  const birthBranch = birthCycle.slice(1, 2);
  const currentYear = getBeijingYear(chartTimestamp);
  const nominalAge = Math.max(1, currentYear - ctx.birthYear + 1);

  const calcMaleXingnian = () => {
    const s = getStemOffset('丙', nominalAge - 1);
    const b = getBranchOffset('寅', nominalAge - 1);
    return `${s}${b}`;
  };
  const calcFemaleXingnian = () => {
    const s = getStemOffset('壬', -(nominalAge - 1));
    const b = getBranchOffset('申', -(nominalAge - 1));
    return `${s}${b}`;
  };

  const describePlateHit = (label: string, targetBranch: string) => {
    const asGround = plate.find(
      (item) => (item.groundBranch ?? item.branch) === targetBranch,
    );
    const asHeaven = plate.find(
      (item) => (item.heavenBranch ?? item.branch) === targetBranch,
    );
    const notes: string[] = [];
    if (asGround) {
      const god = asGround.god ?? asGround.general ?? '';
      const above = asGround.heavenBranch ? `天盘${asGround.heavenBranch}` : '';
      notes.push(`地盘${targetBranch}上见${above}${god ? `乘${god}` : ''}`);
    }
    if (asHeaven) {
      const god = asHeaven.god ?? asHeaven.general ?? '';
      const under = asHeaven.groundBranch ? `临${asHeaven.groundBranch}` : '';
      notes.push(`天盘${targetBranch}${god ? `乘${god}` : ''}${under}`);
    }
    if (voidBranches.includes(targetBranch)) {
      notes.push('落旬空');
    }
    return `${label}（${targetBranch}）：${notes.join('；') || '待结合四课三传参看'}`;
  };

  const lines = [
    `本命年柱：${birthCycle}（虚岁${nominalAge}岁）`,
    describePlateHit('本命落位', birthBranch),
  ];

  if (ctx.gender === '男') {
    const xn = calcMaleXingnian();
    lines.push(`男命行年（1岁丙寅顺行）：${xn}`);
    lines.push(describePlateHit('行年落位', xn.slice(1, 2)));
  } else if (ctx.gender === '女') {
    const xn = calcFemaleXingnian();
    lines.push(`女命行年（1岁壬申逆行）：${xn}`);
    lines.push(describePlateHit('行年落位', xn.slice(1, 2)));
  } else {
    const mxn = calcMaleXingnian();
    const fxn = calcFemaleXingnian();
    lines.push(`行年参考：男命在${mxn}（${mxn.slice(1, 2)}），女命在${fxn}（${fxn.slice(1, 2)}）（补选性别可精准锁定）`);
  }

  return `【本命与行年】\n${lines.join('\n')}`;
}

export function digestLiuren(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const rule = typeof rec.transmissionRule === 'string' ? rec.transmissionRule : '';
  const pat = typeof rec.transmissionPattern === 'string' ? rec.transmissionPattern : '';
  const ev = rec.evidenceAnalysis as { counterEvidenceFacts?: Array<{ promptText?: string }> } | undefined;
  lines.push(
    `课传主线：${rule || '大六壬四课三传'}${pat ? `（传态${pat}）` : ''}，干支及天将顺逆并看。`,
  );
  const trans = Array.isArray(rec.threeTransmissions)
    ? (rec.threeTransmissions as Array<{ stage?: string; branch?: string; wuxing?: string; seasonState?: string; isVoid?: boolean }>)
    : [];
  if (trans.length === 3) {
    const [chu, zhong, mo] = trans;
    const elem = (t: typeof chu) => t.wuxing || (t.branch ? getBranchWuxing(t.branch) : '');
    const cEl = elem(chu), zEl = elem(zhong), mEl = elem(mo);
    const dayStem = (rec.ganzhi as { day?: string } | undefined)?.day?.[0] ?? '';
    const stemEl = dayStem ? getStemWuxing(dayStem) : '';
    const strong = (t: typeof chu) => (t.seasonState === '旺' || t.seasonState === '相') && !t.isVoid;
    const forward =
      cEl && zEl && mEl && (isSheng(cEl, zEl) || cEl === zEl) && (isSheng(zEl, mEl) || zEl === mEl);
    const moHarmsGan = Boolean(mEl && stemEl && isKe(mEl, stemEl));
    const chuHarmsGan = Boolean(cEl && stemEl && isKe(cEl, stemEl));
    let trend: string;
    if (chu.isVoid || zhong.isVoid || mo.isVoid) {
      const voidNames = trans.filter((t) => t.isVoid).map((t) => t.stage).join('、');
      trend = `空亡待填（${voidNames}落空）`;
    } else if (forward && strong(chu) && strong(mo) && !moHarmsGan) {
      trend = '顺生递进';
    } else if ((!strong(chu) || chuHarmsGan) && strong(mo)) {
      trend = '先阻后通';
    } else if (strong(chu) && (!strong(mo) || moHarmsGan)) {
      trend = '先顺后折';
    } else if (pat === '伏吟' || pat === '反吟') {
      trend = `${pat}滞缓/反复`;
    } else {
      trend = '递传互制';
    }
    lines.push(`三传制衡：${trans.map((t) => `${t.branch ?? ''}${t.isVoid ? '(空)' : ''}`).join('→')}呈「${trend}」。`);
  }
  if (ev?.counterEvidenceFacts?.length) {
    lines.push(`反证提醒：${ev.counterEvidenceFacts[0]?.promptText ?? ''}`);
  }
  return lines;
}

export function digestJinkoujue(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const pos = rec.positions as {
    renYuan?: { stem?: string; element?: string };
    guiShen?: { god?: string; branch?: string; element?: string };
    jiangShen?: { stem?: string; branch?: string; element?: string };
    diFen?: { branch?: string; element?: string };
  } | undefined;
  const yyUse = rec.yinYangUse as { usePosition?: string } | undefined;
  const ev = rec.evidenceAnalysis as {
    counterEvidenceFacts?: Array<{ promptText?: string }>;
  } | undefined;
  const moves = Array.isArray(rec.movements)
    ? (rec.movements as Array<{ name?: string }>).map((m) => m.name).filter(Boolean)
    : [];
  if (pos?.renYuan && pos?.guiShen && pos?.jiangShen && pos?.diFen) {
    lines.push(
      `四位与发用：人元${pos.renYuan.stem ?? ''} / 贵神${pos.guiShen.god ?? ''}(${pos.guiShen.branch ?? ''}) / 将神${pos.jiangShen.stem ?? ''}${pos.jiangShen.branch ?? ''} / 地分${pos.diFen.branch ?? ''}${yyUse?.usePosition ? `；以${yyUse.usePosition}发用` : ''}。`,
    );
  }
  if (moves.length) {
    lines.push(`触发动象：${moves.join('、')}。`);
  }
  if (ev?.counterEvidenceFacts?.[0]?.promptText) {
    lines.push(`反证提醒：${ev.counterEvidenceFacts[0].promptText.replace('，力量条件偏弱', '')}`);
  }
  return lines;
}

export function digestXiaoliuren(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const seq = rec.sequence as { month?: { name?: string }; day?: { name?: string } } | undefined;
  const primary = rec.primary as { name?: string } | undefined;
  const ev = rec.evidenceAnalysis as { sanGongAnalysis?: { combinationSummary?: string; tiYongRelation?: string } } | undefined;
  if (primary?.name) {
    lines.push(
      `三宫落点：${seq?.month?.name ?? ''} → ${seq?.day?.name ?? ''} → 主占「${primary.name}」。`,
    );
  }
  if (ev?.sanGongAnalysis?.tiYongRelation) {
    lines.push(`体用定性：${ev.sanGongAnalysis.tiYongRelation}。`);
  }
  return lines;
}
