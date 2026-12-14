/** 术语中的“后天”不是问期。只清理时间判据用的副本，保留原问题和术数取象。 */
export function relativeDayText(text: string) {
  return text.replace(/後天/gu, '后天')
    .replace(/先天?[、与和及\s]*后天|(?<!大)后天(?:的)?\s*(?:八卦|卦(?:位|数|序|宫|象)|洛书|方位|五行|数理|宫位|受困|无力|环境|努力|养成|培养|性格|因素)/gu, phrase => ' '.repeat(phrase.length));
}

/** 输入已剔除背景和否定子句。最长词优先，多日分列，同日不重计。 */
export function futureDayReferences(text: string) {
  return relativeDayOffsets(text).filter((offset): offset is 1 | 2 | 3 => offset > 0).map(offset => ({
    offset, label: offset === 1 ? '明日' : offset === 2 ? '后天' : '大后天',
  }));
}

export function* relativeDayMentions(text: string) {
  for (const hit of relativeDayText(text).matchAll(/大前天|前天|昨天|昨日|今天|今日|大后天|后天|明天|明日|(?<![下每本])次日/gu)) {
    const word = hit[0];
    const offset = word === '大前天' ? -3 : word === '前天' ? -2 : word.startsWith('昨') ? -1 :
      word.startsWith('今') ? 0 : word === '大后天' ? 3 : word === '后天' ? 2 : 1;
    yield { offset, index: hit.index, end: hit.index + word.length };
  }
}

/** 明示的相对日只列所问日，连续区间补全中间日，不附加流日背景。 */
export function relativeDayOffsets(text: string): number[] {
  const offsets = new Set<number>();
  let stop = -1, previous = 0;
  for (const { offset, index, end } of relativeDayMentions(text)) {
    if (stop >= 0 && /^\s*(?:到|至|[-–—~～])\s*$/u.test(text.slice(stop, index))) {
      for (let day = previous + 1; day < offset; day++) offsets.add(day);
    }
    offsets.add(offset);
    previous = offset;
    stop = end;
  }
  return [...offsets].sort((a, b) => a - b);
}
