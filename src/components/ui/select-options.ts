import * as React from 'react';
import type { SelectOptionItem } from './select-utils';

export interface GroupedSelectOptionsBlock {
  group?: string;
  items: Array<{ option: SelectOptionItem; flatIdx: number }>;
}

export function getOptionTextContent(node: React.ReactNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(getOptionTextContent).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return getOptionTextContent(node.props.children);
  }
  return '';
}

export function parseSelectChildrenOptions(
  children: React.ReactNode,
  currentGroup?: string,
  groupDisabled = false,
): SelectOptionItem[] {
  const result: SelectOptionItem[] = [];
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement<{ label?: string; value?: string | number; disabled?: boolean; children?: React.ReactNode }>(child)) return;
    const { label, value, disabled, children: childNodes } = child.props;
    if (child.type === React.Fragment) {
      result.push(...parseSelectChildrenOptions(childNodes, currentGroup, groupDisabled));
    } else if (child.type === 'optgroup') {
      result.push(...parseSelectChildrenOptions(childNodes, label, groupDisabled || disabled));
    } else if (child.type === 'option') {
      const text = getOptionTextContent(childNodes);
      const key = value !== undefined ? String(value) : text;
      result.push({ value: key, label: text || key, disabled: groupDisabled || Boolean(disabled), group: currentGroup });
    }
  });
  return result;
}

export function groupSelectOptions(options: readonly SelectOptionItem[]): GroupedSelectOptionsBlock[] {
  const blocks: GroupedSelectOptionsBlock[] = [];
  options.forEach((option, flatIdx) => {
    if (blocks.length === 0 || option.group !== blocks.at(-1)?.group) {
      blocks.push({ group: option.group, items: [] });
    }
    blocks[blocks.length - 1]!.items.push({ option, flatIdx });
  });
  return blocks;
}

export function findNextEnabledOptionIndex(
  options: readonly SelectOptionItem[],
  currentIdx: number,
  delta: number,
): number {
  if (options.length === 0) return -1;
  let idx = currentIdx;
  for (let step = 0; step < options.length; step += 1) {
    idx = (idx + delta + options.length) % options.length;
    if (!options[idx]?.disabled) return idx;
  }
  return -1;
}

export function findEdgeEnabledOptionIndex(
  options: readonly SelectOptionItem[],
  edge: 'first' | 'last',
): number {
  if (edge === 'first') {
    return options.findIndex((o) => !o.disabled);
  }
  for (let index = options.length - 1; index >= 0; index--) {
    if (!options[index]?.disabled) return index;
  }
  return -1;
}
