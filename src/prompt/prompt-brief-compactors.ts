import { promptSectionId, type PromptSectionId } from './prompt-section-ids';
import { compactSynthesisSections } from './prompt-brief-synthesis';
import { formatCappedList } from '../systems/shared/list-format';

// Only count rendered aspect rows. Positions, headings, wide-orb notes and angle contacts are separate evidence.
function compactTightestAspects(body: string, limit: number, total?: number): string {
  const lines = body.split('\n');
  const matches = lines.flatMap((line, index) => {
    const match = /^- (.+（偏差(<?\d+(?:\.\d+)?)°[^）]*）)$/u.exec(line);
    return match ? [{ index, orb: match[2].startsWith('<') ? 0 : Number(match[2]), text: match[1] }] : [];
  });
  // Short lists already fit on one line. Leave them and their supplemental notes intact.
  if (!matches.length) return body;
  const sourceCount = total ?? Number(body.match(/^（共(\d+)条，列核心\d+条）$/mu)?.[1] ?? matches.length);
  const shown = matches.sort((a, b) => a.orb - b.orb || a.index - b.index).slice(0, limit);
  const note = sourceCount > shown.length ? `（节选 ${shown.length}/${sourceCount} 条）` : '';
  const rows = new Set(matches.map(m => m.index));
  const notes = lines.filter((line, i) => !rows.has(i) && !/^（共\d+条，列核心\d+条）$/u.test(line));
  return [shown.map(m => m.text).join('；') + note, ...notes].join('\n');
}

const MINOR_ASTRO_POINT_RE = /^(?:凯龙星|真莉莉丝|南交点|精神点|谷神星|智神星|婚神星|灶神星|下降|天底)/;

/** 在精简档过滤次要虚点与对称对轴，同时保留单行或双人前缀（如 甲：/乙：）。 */
function stripMinorAstroPoints(body: string): string {
  return body.split('\n').map((line) => {
    const prefixMatch = /^([甲乙][：:])\s*/.exec(line);
    const prefix = prefixMatch ? prefixMatch[1]! : '';
    const content = prefix ? line.slice(prefixMatch![0].length) : line;
    const kept = content.split('；').map((item) => item.trim()).filter(Boolean)
      .filter((item) => !MINOR_ASTRO_POINT_RE.test(item));
    return kept.length ? `${prefix}${kept.join('；')}` : line;
  }).join('\n');
}

const compactSections: ReadonlyMap<string, (body: string, header?: string) => string> = new Map<string, (body: string, header?: string) => string>([
  ['【占事专轴】', (body) => body.split('\n')[0]?.trim() || body],
  ['【体用与阶段】', (body) =>
    body
      .replace(/\n?(?:《梅花易数·万物属类》本局涉卦类象：|本局涉卦八卦万物属类类象：)[\s\S]*$/, '')
      .replace(/^(?:演变|错卦（旁通）|旁通与反观|阶段总势|月令体用衡定|- 月令旺衰与体用制衡)[：:].*\n?/gm, ''),
  ],
  ['【卦盘】', (body) =>
    body.replace(/^常用神煞：[^\n]*\n?/gm, ''),
  ],
  ['【占卜资料】', (body) =>
    body
      .replace(/^掌诀[：:][^\n]*\n?/gm, '')
      .replace(/；关键词：[^；\n]+(?=；核心牌义[：:])/g, ''),
  ],
  ['【指定时刻岁运】', (body) => {
    const kept = body.split('\n').map((line) => line.trim()).filter(Boolean)
      .filter((line) => !line.startsWith('未由所列岁运补全'));
    const source = kept.length > 0 ? kept : body.split('\n').filter((line) => line.trim());
    return formatCappedList(source, 4, { sep: '\n', unit: '条' });
  }],
  ['【用神裁定与落位】', (body) =>
    body
      .replace(/^用神落位（[^\n]*\n?/gm, '')
      .replace(/（十神：[^）\n]+）/g, '')
      .replace(/（备选：[^\n]+$/gm, ''),
  ],
  ['【格局组合与互制关系】', (body) =>
    body.replace(/（[^（）\n]*成立\/维持条件：[^）\n]*）/g, ''),
  ],
  ['【本命十二宫】', (body) =>
    body.split('\n').map((line) => line
      .replace(/；杂曜([^；\n]*)/g, (_, list: string) => {
        const keep = list.split('、').filter((s) => /^(?:截空|截路|空亡|旬空|天马|天刑)$/.test(s));
        return keep.length ? `；杂曜${keep.join('、')}` : '';
      })
      .replace(/；四圈［[^］]*］/g, '')).join('\n'),
  ],
  ['【年度运气资料】', (body) =>
    body.split('\n')
      .filter((line) => !line.trim().startsWith('年度五行作用：'))
      .map((line) => line
        .replace(/（(?:大寒|春分|芒种|处暑|立冬)[^）]*）/g, '')
        .replace(/，\d{4}-\d{2}-\d{2}[^）]*/g, ''))
      .join('\n'),
  ],
  ['【多维综合评分与关键因子】', (body) => {
    const lines = body.split('\n');
    const kept: string[] = [];
    let factorCount = 0;
    for (const line of lines) {
      if (line.startsWith('- ')) {
        if (++factorCount <= 4) kept.push(line);
      } else {
        kept.push(line);
      }
    }
    return kept.join('\n');
  }],
  ['【候选姓名】', (body) => {
    const blocks = body.trim().split(/\n+(?=\d+\. )/u);
    if (blocks.length <= 5) return body;
    const kept = new Set(blocks.filter(block => /^\d+\. 〔专轴优选〕/u.test(block)));
    for (const block of blocks) {
      if (kept.size >= 5) break;
      kept.add(block);
    }
    const note = `（节选 ${kept.size}/${blocks.length} 组，保留原编号，其他候选与重复三才释义省略）`;
    return [note, ...blocks.filter(block => kept.has(block)).map(block => block.replace(/释义同前/gu, '释义略'))].join('\n');
  }],
  ['【符阵结构与抽符明细】', (body) =>
    body.split('\n').filter((line) => !/^\s{2}(?:属性|附注)：/.test(line)).join('\n'),
  ],
  ...['三副牌面', '三轮牌面', '单副牌面', '双牌牌面'].map(title =>
    [`【${title}】`, (body: string) => body.replace(/（(?:文|武)·[^）]+）/g, '')] as const),
  ['【八星配对】', (body) =>
    body.replace(/；序列第\d+至\d+位，原字「[^」]*」；/g, '；'),
  ],
  ['【逐日及时辰】', (body) =>
    body
      .replace(/\n?时辰(?:初筛)?：[^\n]*/g, '')
      .replace(/^值日神煞：[^\n]*\n?/gm, '')
      .trim(),
  ],
  ['【九宫】', (body) =>
    body.split('\n')
      .filter((line) => !line.startsWith('九星旺相休囚废与八门迫制和义') && !/^中五宫（[^）]*）：天盘干无干/.test(line))
      .map((line) => {
        const compacted = line.replace(/（(?:正[东南西北]|东南|西南|东北|西北)，五行([木火土金水])）/g, '($1)');
        const idx = compacted.indexOf('干克应：');
        if (idx < 0) return compacted;
        const tailStart = compacted.indexOf('；', idx);
        const segment = tailStart >= 0 ? compacted.slice(idx, tailStart) : compacted.slice(idx);
        const compact = segment.replace(/（([^）：\n]+)：[^）\n]*）/g, '（$1）');
        return compacted.slice(0, idx) + compact + (tailStart >= 0 ? compacted.slice(tailStart) : '');
      }).join('\n'),
  ],
  ['【本命相位】', (body) => compactTightestAspects(body, 10)],
  ['【跨盘相位】', (body) => compactTightestAspects(body, 10)],
  ['【十一星】', (body) =>
    body.split('\n').map((line) =>
      line
        .replace(/：黄经[^，\n]+，/, '：')
        .replace(/(\d+\.\d)\d*°/g, '$1°'),
    ).join('\n'),
  ],
  ['【十干化曜】', (body) =>
    body.split('\n').map((line) =>
      line
        .replace(/落[^，；\n]+宫([^，；\n]+)，([七五][强弱])/g, '落$1·$2')
        .replace(/；对命主为([^，；]+)，对度主为([^；\n]+)/g, '（命$1/度$2）'),
    ).join('\n'),
  ],
  ['【七政四余本命】', (body) =>
    body.split('\n')
      .filter((line) => !/^生年（[^）]+）十干化曜[：:]/.test(line.trim()))
      .map((line) => {
        if (!line.startsWith('十二宫主飞宫：')) return line;
        const parts = line.slice('十二宫主飞宫：'.length).replace(/。$/, '').split('；')
          .filter((p) => /^(?:命宫|财帛|田宅|妻妾|疾厄|官禄|迁移)/.test(p.trim()));
        return parts.length ? `核心宫主飞宫：${parts.join('；')}。` : line;
      }).join('\n'),
  ],
  ['【星体与计算点】', stripMinorAstroPoints],
  ['【双方本命计算点】', stripMinorAstroPoints],
  ['【局势要点】', (body) =>
    body.split('\n')
      .map((line) => line
        .replace(/；作用仍须结合双方原局月令及现实互动核验。?/g, '。')
        .replace(/（炎火销金急用壬水救驾。）。?/g, '。'))
      .join('\n'),
  ],
  ['【命格枢纽与灵魂星】', (body) => {
    let aspectCount = 0;
    return body.split('\n').filter((line) => {
      if (!line.includes('相位照') && !line.includes('位眼照') && !line.includes('空宫受照')) return true;
      return ++aspectCount <= 3;
    }).join('\n');
  }],
  ['【Vimshottari 120年大运时间线】', (body) => {
    const lines = body.split('\n');
    const currentIdx = lines.findIndex((line) => line.includes('〔当前大运〕'));
    if (currentIdx < 0) return formatCappedList(lines.filter((l) => l.trim()), 6, { sep: '\n', unit: '条' });
    const meta = lines.filter((line) => !/^- \d{4}-\d{2}/.test(line));
    const timeline = lines.filter((line) => /^- \d{4}-\d{2}/.test(line));
    const curInTimeline = timeline.findIndex((line) => line.includes('〔当前大运〕'));
    const start = Math.max(0, curInTimeline - 1);
    return [...meta, ...timeline.slice(start, start + 4)].join('\n');
  }],
  ['【土星与木星过境】', (body) =>
    formatCappedList(body.split('\n').filter((l) => l.trim()), 3, { sep: '\n', unit: '条' }),
  ],
  ['【七曜六力与同九分同座】', (body) =>
    body.replace(/\nD1↔D9升降：[^\n]*/g, ''),
  ],
  ['【方位格局与理气制衡关系】', (body) => {
    const multiple = body.includes('组候选共同安全吉位');
    return body.split('\n').filter(line =>
      /^- (?:八方交叉定性|三要素落位|当下九运用途仲裁表)[：:]/.test(line.trim())
      || (multiple && (line.includes('组候选共同安全吉位') || /^命卦.+ × .+山.+宅（八宅/u.test(line))),
    ).join('\n');
  }],
  ['【古典格局实证】', (body) => {
    const lines = body.split('\n').filter((line) => line.trim()).map((line) =>
      line.replace(/｜反证 ([^\n]+)/g, (_m, detail: string) => {
        const firstClause = detail.split(/[；;。]/u)[0]?.trim() ?? '';
        const concise = firstClause.length > 28 ? `${firstClause.slice(0, 28)}…` : firstClause;
        return concise ? `｜反证：${concise}` : '｜反证详见全盘';
      }),
    );
    return formatCappedList(lines, 4, { sep: '\n', unit: '格' });
  }],
  ['【本命、九分盘、十分盘与月宿】', (body) =>
    body.split('\n')
      .filter((line) => !/^-\s*(?:甲|乙)?(?:本命)?第7宫主/.test(line))
      .map((line) =>
        line.startsWith('- 十分盘参看')
          ? line
          : line
            .replace(/（平常落座）/g, '')
            .replace(/，宿主[^｜\n]+/g, '')
            .replace(/｜十分盘[^\n]+/g, '')
            .replace(/｜D9[^\n]+/g, '')
            .replace(/；D9照临：[^。\n]+/g, '')
            .replace(/（[^（）\n]+）\d足(?:\([^)\n]+\))?/g, '')
            .replace(/（(?:入庙|自垣|强友|友|中|敌|大敌|落陷)[^）\n]*）/g, ''),
      ).join('\n'),
  ],
  ['【双人八部合婚】', (body) =>
    body
      .replace(/，判定依据：[^\n。]+。?/g, '。')
      .replace(/^月亮星座宫主相同[^\n]*\n?/gm, ''),
  ],
  ['【当前大限参考】', (body: string, header?: string) => {
    const anchorMatch = /【当前(?:大|运)限参考（(\d{4})年）】/.exec(header ?? '')
      ?? /公历参考年(\d{4})/.exec(body)
      ?? /(\d{4})年/.exec(body);
    const anchorYear = anchorMatch ? Number(anchorMatch[1]) : undefined;
    const lines = body.split('\n');
    const kept: string[] = [];
    let inAnnualBlock = false;
    const annualLines: string[] = [];
    const flushAnnual = () => {
      if (!annualLines.length) return;
      const picked = (anchorYear !== undefined
        ? annualLines.find((line) => new RegExp(`^-\\s*${anchorYear}(?!\\d)`).test(line.trim()))
          ?? annualLines.find((line) => line.includes(String(anchorYear)))
        : undefined) ?? annualLines[0]!;
      kept.push(picked);
      annualLines.length = 0;
    };
    const resonanceLines: string[] = [];
    let inResonance = false;
    const flushResonance = () => {
      if (!resonanceLines.length) return;
      const limit = 4;
      if (resonanceLines.length <= limit) {
        kept.push(...resonanceLines);
      } else {
        const score = (line: string) => {
          let s = 0;
          if (anchorYear !== undefined) {
            if (line.includes(String(anchorYear))) s += 10;
            else if (line.includes(String(anchorYear + 1))) s += 6;
          }
          if (/红鸾|天喜/.test(line)) s += 5;
          if (/正面锚点|流夫同支/.test(line)) s += 3;
          if (/忌落/.test(line)) s += 2;
          return s;
        };
        const chosen = resonanceLines
          .map((line, index) => ({ line, index, score: score(line) }))
          .sort((a, b) => b.score - a.score || a.index - b.index)
          .slice(0, limit)
          .sort((a, b) => a.index - b.index)
          .map((item) => item.line);
        kept.push(...chosen, `  （节选 ${chosen.length}/${resonanceLines.length} 条）`);
      }
      resonanceLines.length = 0;
    };
    const shortenRange = (line: string) =>
      line.replace(/\[北京(\d{4}-\d{2}-\d{2})\s+\d{2}:\d{2}:\d{2}～(\d{4}-\d{2}-\d{2})\s+\d{2}:\d{2}:\d{2}\)/g, '[$1～$2)');
    for (const rawLine of lines) {
      const line = shortenRange(rawLine);
      const trimmed = line.trim();
      if (/^[甲乙][：:]/.test(trimmed)) {
        flushAnnual();
        flushResonance();
        inResonance = false;
        inAnnualBlock = false;
        kept.push(line);
      } else if (trimmed === '参考流年：') {
        flushAnnual();
        flushResonance();
        inResonance = false;
        inAnnualBlock = true;
        kept.push(line);
      } else if (trimmed === '双方流运共振：') {
        flushAnnual();
        flushResonance();
        inAnnualBlock = false;
        inResonance = true;
        kept.push(line);
      } else if (inResonance && trimmed.startsWith('- ')) {
        resonanceLines.push(line);
      } else if (inAnnualBlock && /^- \d{4}/.test(trimmed)) {
        annualLines.push(line);
      } else {
        flushAnnual();
        flushResonance();
        inAnnualBlock = false;
        inResonance = false;
        kept.push(line);
      }
    }
    flushAnnual();
    flushResonance();
    return kept.join('\n');
  }],
  ['【阶段运限】', (body) => compactQimenStagesForBrief(body)],
  ['【古典七星明细】', (body) =>
    body.split('\n')
      .map((line) => line
        .replace(/（绝对值超过固定阈值[\d.]+°）/g, '')
        .replace(/尊贵分=/g, '分=')
        .replace(/第(\d+)宫\(([角续果])宫\)/g, '$1宫($2)')
        .replace(/［含与[^］]+庙旺强互容缓和(?:游走|弱势)折损］/g, '［互容缓和］')
        .replace(/\s*｜\s*/g, '｜'))
      .join('\n')],
  ['【古典卜卦占星（William Lilly 断法框架）】', (body) =>
    body
      .replace(/北京时间 (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) 至 北京时间 \1 (\d{2}:\d{2}:\d{2})/g, '北京时间 $1 $2–$3')
      .replace(/（依Lilly 5°规则兼参第(\d+)宫）/g, '（兼参$1宫）')],
  ['【能量中心与通道分布】', (body) => {
    const lines = body.split('\n');
    const kept: string[] = [];
    let skipPending = false;
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith('- 黑红双色闸门：') || trimmed.startsWith('- 子回路：')) continue;
      if (trimmed.startsWith('- 悬空与待接通配对：')) {
        skipPending = true;
        continue;
      }
      if (skipPending) {
        if (line.startsWith('  - ') || /^\s+·\s/.test(line)) continue;
        skipPending = false;
      }
      kept.push(
        line
          .replace(/（未定义·含休眠闸门[^）]*）/g, '')
          .replace(/［跨中心磁吸指向：[^］]*］/g, ''),
      );
    }
    return kept.join('\n');
  }],
  ['【核心机械架构】', (body) =>
    body.split('\n')
      .filter((line) => {
        const t = line.trim();
        return !t.startsWith('- 权威压制顺位：')
          && !t.startsWith('- 情绪波谱：')
          && !t.startsWith('- 二分连通与桥接拓扑：')
          && !t.startsWith('- 简单二分（')
          && !t.startsWith('- 二分短路风险（')
          && !t.startsWith('- 精密边界与排盘基准');
      })
      .map((line) => line.replace(/ —— 切忌在情绪波峰或谷底[^\n]*/, ''))
      .join('\n'),
  ],
  ['【双方用神互补与盘面制衡】', (body) =>
    body.split('\n')
      .map((line) => line
        .replace(/；合与刑害同柱：[^；。\n]+/, '')
        .replace(/（[^（）\n]*处）［[^］]+］（[^）]+）/g, ''))
      .join('\n'),
  ],
  ['【相位格局与能量制衡关系】', body => body.split('\n').filter(line => line.startsWith('量化契合度评估：')).join('\n')],
  ['【组合中点盘】', (body) => {
    const heading = /^组合盘内部相位（前 \d+\/(\d+) 条）：\n/mu.exec(body);
    if (!heading) return body;
    // 中点星位是组合盘的独立证据。只压相位明细，避免无相位时只剩上升。
    const summary = body.slice(0, heading.index).trimEnd();
    const aspects = compactTightestAspects(body.slice(heading.index + heading[0].length), 4, Number(heading[1]));
    return [summary, `组合盘内部相位：${aspects}`].join('\n');
  }],
  ['【时空盘（Davison）】', (body) => {
    const heading = /^紧密相位（[^）\n]*）：\n/mu.exec(body);
    if (!heading) return body;
    const summary = body.slice(0, heading.index).trimEnd();
    const totalMatch = /全量(\d+)条/.exec(heading[0]);
    const restLines = body.slice(heading.index + heading[0].length).split('\n');
    const matches = restLines.flatMap((line, index) => {
      const match = /^- (.+?\((\d+(?:\.\d+)?)°\))$/u.exec(line.trim());
      return match ? [{ index, orb: Number(match[2]), text: match[1] }] : [];
    });
    if (!matches.length) return body;
    const sourceCount = totalMatch ? Number(totalMatch[1]) : matches.length;
    const shown = [...matches].sort((a, b) => a.orb - b.orb || a.index - b.index).slice(0, 4);
    const note = sourceCount > shown.length ? `（节选 ${shown.length}/${sourceCount} 条）` : '';
    const rows = new Set(matches.map((m) => m.index));
    const extras = restLines.filter((line, i) => line.trim() && !rows.has(i));
    return [summary, `紧密相位：${shown.map((m) => m.text).join('；')}${note}`, ...extras].join('\n');
  }],
  ['【跨分支核心差异对照】', (body) =>
    body.split('\n').map((line) => {
      const cleaned = line
        .replace(/西洋星盘本命：[^。\n]+。\s*/g, '')
        .replace(/(星体与计算点：)(.+)$/, (_m, prefix: string, points: string) =>
          `${prefix}${stripMinorAstroPoints(points)}`);
      return cleaned;
    }).join('\n')],
  ['【连续指标】', (body) =>
    body.split('\n')
      .filter((line) => !/^(?:下降点黄经|天底黄经)：/.test(line.trim()))
      .map((line) => line
        .replace(/（圆周 360°）/g, '')
        .replace(/(\d+\.\d+)° 至 \1°/g, (_m, v: string) => `${Number(v).toFixed(2)}°`)
        .replace(/° 至 /g, '°–'))
      .join('\n')],
]);

function compactQimenStagesForBrief(body: string): string {
  // 保留全部阶段与大运干支（避免摘要替代全量大运），仅压缩重复的秒级时区偏移（精确交运时刻仍见流年落宫）。
  return body
    .replace(/(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}/g, '$1')
    .trim();
}

function keyedTokenDiff(
  currentItems: string[],
  baselineItems: string[],
  keyFn: (item: string) => string,
): { changed: string[]; removed: string[]; identical: boolean } {
  const baseMap = new Map(baselineItems.map((item) => [keyFn(item), item]));
  const curKeys = new Set(currentItems.map(keyFn));
  const changed = currentItems.filter((item) => baseMap.get(keyFn(item)) !== item);
  const removed = baselineItems.filter((item) => !curKeys.has(keyFn(item))).map(keyFn);
  return { changed, removed, identical: changed.length === 0 && removed.length === 0 };
}

function astroPointKey(item: string): string {
  const m = /^(太阳|月亮|水星|金星|火星|木星|土星|天王星|海王星|冥王星|凯龙星|北交点|南交点|真莉莉丝|福点|精神点|谷神星|智神星|婚神星|灶神星|上升|下降|天顶|天底)/.exec(item);
  return m ? m[1]! : item.split(/[，\d]/)[0] ?? item;
}

export function compactBranchDiffForBrief(baseHeader: string, body: string, baseline: string): string {
  if (body === baseline) return '同分支1。';
  if (baseHeader === '【星体与计算点】') {
    const cur = body.split('；').map((s) => s.trim()).filter(Boolean);
    const base = baseline.split('；').map((s) => s.trim()).filter(Boolean);
    const { changed, removed, identical } = keyedTokenDiff(cur, base, astroPointKey);
    if (identical) return '同分支1。';
    const parts = [...changed];
    if (removed.length) parts.push(`未见：${removed.join('、')}`);
    return `${parts.join('；')}（其余同分支1）`;
  }
  if (baseHeader === '【西洋星盘本命】') {
    const cur = body.replace(/。$/, '').split('；').map((s) => s.trim()).filter(Boolean);
    const base = baseline.replace(/。$/, '').split('；').map((s) => s.trim()).filter(Boolean);
    const { changed, removed, identical } = keyedTokenDiff(cur, base, (s) => s.split(/[\s(（:：]/)[0] ?? s);
    if (identical) return '同分支1。';
    const parts = [...changed];
    if (removed.length) parts.push(`未见：${removed.join('、')}`);
    return `${parts.join('；')}（其余同分支1）。`;
  }
  if (baseHeader === '【本命相位】') {
    const curLines = body.split('\n').map((l) => l.trim()).filter(Boolean);
    const baseLines = baseline.split('\n').map((l) => l.trim()).filter(Boolean);
    const baseSet = new Set(baseLines);
    const curSet = new Set(curLines);
    const changed = curLines.flatMap((line) => {
      if (baseSet.has(line)) return [];
      const baseAngle = baseLines.find((b) => b.startsWith('四轴紧密相位：'));
      if (line.startsWith('四轴紧密相位：') && baseAngle) {
        const curA = line.slice('四轴紧密相位：'.length).split('；').filter(Boolean);
        const baseA = baseAngle.slice('四轴紧密相位：'.length).split('；').filter(Boolean);
        const diff = keyedTokenDiff(curA, baseA, (s) => s.split('(')[0] ?? s);
        if (diff.identical) return [];
        const parts = [...diff.changed, ...(diff.removed.length ? [`未见：${diff.removed.join('、')}`] : [])];
        return [`四轴紧密相位：${parts.join('；')}`];
      }
      return [line];
    });
    const hasDroppedTopLine = baseLines.some((b) => !curSet.has(b) && !(b.startsWith('四轴紧密相位：') && curLines.some((c) => c.startsWith('四轴紧密相位：'))));
    if (!changed.length && !hasDroppedTopLine) return '同分支1。';
    if (hasDroppedTopLine) return body;
    return `${changed.join('\n')}\n（其余相位同分支1）`;
  }
  if (baseHeader === '【小限与年运窗口】') {
    const curLines = body.split('\n').map((l) => l.trim()).filter(Boolean);
    const baseSet = new Set(baseline.split('\n').map((l) => l.trim()).filter(Boolean));
    const changed = curLines.filter((line) => !baseSet.has(line));
    if (!changed.length) return '同分支1。';
    if (changed.length >= curLines.length) return body;
    return `${changed.join('\n')}\n（其余同分支1）`;
  }
  return body;
}
export const briefSectionCompactors = new Map<PromptSectionId, (body: string, header?: string) => string>(
  [...compactSections, ...compactSynthesisSections].map(([header, trim]) => [promptSectionId(header), trim]),
);
