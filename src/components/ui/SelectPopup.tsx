import * as React from 'react';
import * as ReactDOM from 'react-dom';
import { Check } from 'lucide-react';
import { cn } from '../../lib/utils';
import { DialogBodyLock, useDialogFocusTrap } from './dialog';
import {
  findEdgeEnabledOptionIndex,
  findNextEnabledOptionIndex,
  type GroupedSelectOptionsBlock,
} from './select-options';
import type { DropdownPositionResult, SelectOptionItem } from './select-utils';

function SelectPhoneSheet({
  popupRef,
  menuRef,
  listboxProps,
  accessibleTitle,
  options,
  highlightedIdx,
  optionId,
  onSelect,
  onHighlight,
  onClose,
  children,
}: {
  popupRef: React.MutableRefObject<HTMLDivElement | null>;
  menuRef: React.MutableRefObject<HTMLDivElement | null>;
  listboxProps: SelectPopupProps['listboxProps'];
  accessibleTitle: string;
  options: readonly SelectOptionItem[];
  highlightedIdx: number;
  optionId: (index: number) => string;
  onSelect: (option: SelectOptionItem) => void;
  onHighlight: (index: number) => void;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const sheetRef = React.useRef<HTMLDivElement | null>(null);
  const highlightedRef = React.useRef(highlightedIdx);
  highlightedRef.current = highlightedIdx;
  useDialogFocusTrap(sheetRef);

  React.useLayoutEffect(() => {
    const idx = highlightedRef.current;
    const preferred = idx >= 0 && options[idx] && !options[idx].disabled
      ? document.getElementById(optionId(idx))
      : null;
    const fallbackSelected = menuRef.current?.querySelector<HTMLButtonElement>(
      '[role="option"][aria-selected="true"]:not([disabled])',
    );
    const fallbackFirst = menuRef.current?.querySelector<HTMLButtonElement>(
      '[role="option"]:not([disabled])',
    );
    (preferred ?? fallbackSelected ?? fallbackFirst ?? menuRef.current)?.focus({ preventScroll: true });
    // Run once when the phone sheet opens so later highlights are driven by user interaction.
  }, []);

  const moveHighlight = (nextIdx: number) => {
    if (nextIdx < 0) return;
    highlightedRef.current = nextIdx;
    onHighlight(nextIdx);
    document.getElementById(optionId(nextIdx))?.focus({ preventScroll: true });
  };

  const handleListboxKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      event.stopPropagation();
      moveHighlight(findNextEnabledOptionIndex(options, highlightedRef.current, 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      moveHighlight(findNextEnabledOptionIndex(options, highlightedRef.current, -1));
    } else if (event.key === 'Home') {
      event.preventDefault();
      event.stopPropagation();
      moveHighlight(findEdgeEnabledOptionIndex(options, 'first'));
    } else if (event.key === 'End') {
      event.preventDefault();
      event.stopPropagation();
      moveHighlight(findEdgeEnabledOptionIndex(options, 'last'));
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      event.stopPropagation();
      const item = options[highlightedRef.current];
      if (item && !item.disabled) onSelect(item);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
  };

  return (
    <div
      ref={popupRef}
      data-ui-select-menu="true"
      className="ui-custom-select-sheet-backdrop"
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <DialogBodyLock />
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={accessibleTitle}
        tabIndex={-1}
        className="ui-custom-select-sheet ws-sheet-up"
      >
        <div className="ui-custom-select-sheet-handle" aria-hidden="true" />
        <div className="ui-custom-select-sheet-head">
          <strong>{accessibleTitle}</strong>
          <button type="button" onClick={onClose} className="ui-custom-select-sheet-close">
            关闭
          </button>
        </div>
        <div
          ref={menuRef}
          {...listboxProps}
          tabIndex={-1}
          onKeyDown={handleListboxKeyDown}
          className="ui-custom-select-sheet-list"
        >
          {children}
        </div>
      </div>
    </div>
  );
}

export interface SelectPopupProps {
  isPhoneSheet: boolean;
  menuPos: DropdownPositionResult | null;
  popupRef: React.MutableRefObject<HTMLDivElement | null>;
  menuRef: React.MutableRefObject<HTMLDivElement | null>;
  listboxProps: {
    id: string;
    role: 'listbox';
    'aria-label': string;
    'aria-labelledby'?: string;
  };
  accessibleTitle: string;
  options: readonly SelectOptionItem[];
  groupedOptions: readonly GroupedSelectOptionsBlock[];
  currentValue: string;
  highlightedIdx: number;
  optionId: (index: number) => string;
  onSelect: (option: SelectOptionItem) => void;
  onHighlight: (index: number) => void;
  onClose: () => void;
}

/**
 * 下拉选择弹出层：桌面端使用视口自适应浮动菜单，窄屏端切换为底部抽屉选择表。
 */
export function SelectPopup({
  isPhoneSheet,
  menuPos,
  popupRef,
  menuRef,
  listboxProps,
  accessibleTitle,
  options,
  groupedOptions,
  currentValue,
  highlightedIdx,
  optionId,
  onSelect,
  onHighlight,
  onClose,
}: SelectPopupProps) {
  if ((!isPhoneSheet && !menuPos) || typeof document === 'undefined') return null;

  const phoneTabStopIdx = isPhoneSheet
    ? (highlightedIdx >= 0 && options[highlightedIdx] && !options[highlightedIdx].disabled
      ? highlightedIdx
      : findEdgeEnabledOptionIndex(options, 'first'))
    : -1;

  const renderOptions = () => groupedOptions.map(({ group, items }, index) => {
    const optionButtons = items.map(({ option, flatIdx }) => {
      const isSelected = option.value === currentValue;
      return (
        <button
          key={flatIdx}
          id={optionId(flatIdx)}
          type="button"
          role="option"
          tabIndex={isPhoneSheet ? (flatIdx === phoneTabStopIdx ? 0 : -1) : -1}
          aria-selected={isSelected}
          disabled={option.disabled}
          className={cn(
            'ui-custom-select-option',
            isPhoneSheet && 'is-sheet-option',
            isSelected && 'is-selected',
            flatIdx === highlightedIdx && !isSelected && 'is-highlighted',
          )}
          onMouseDown={(event) => event.preventDefault()}
          onMouseEnter={() => {
            if (!isPhoneSheet && !option.disabled) onHighlight(flatIdx);
          }}
          onFocus={() => {
            if (isPhoneSheet && !option.disabled) onHighlight(flatIdx);
          }}
          onClick={() => onSelect(option)}
        >
          <span className="ui-custom-select-option-label">{option.label}</span>
          {isSelected ? <Check className="ui-custom-select-check" aria-hidden="true" /> : null}
        </button>
      );
    });
    return group ? (
      <div key={index} role="group" aria-label={group}>
        <div className="ui-custom-select-group-label" aria-hidden="true">{group}</div>
        {optionButtons}
      </div>
    ) : <React.Fragment key={index}>{optionButtons}</React.Fragment>;
  });

  const content = isPhoneSheet ? (
    <SelectPhoneSheet
      popupRef={popupRef}
      menuRef={menuRef}
      listboxProps={listboxProps}
      accessibleTitle={accessibleTitle}
      options={options}
      highlightedIdx={highlightedIdx}
      optionId={optionId}
      onSelect={onSelect}
      onHighlight={onHighlight}
      onClose={onClose}
    >
      {renderOptions()}
    </SelectPhoneSheet>
  ) : menuPos ? (
    <div
      ref={(node) => {
        menuRef.current = node;
        popupRef.current = node;
      }}
      {...listboxProps}
      data-ui-select-menu="true"
      data-placement={menuPos.placement}
      className="ui-custom-select-menu"
      style={{
        position: 'fixed',
        top: menuPos.top !== undefined ? `${menuPos.top}px` : undefined,
        bottom: menuPos.bottom !== undefined ? `${menuPos.bottom}px` : undefined,
        left: `${menuPos.left}px`,
        minWidth: `${menuPos.minWidth}px`,
        maxWidth: `${menuPos.maxWidth}px`,
        maxHeight: `${menuPos.maxHeight}px`,
        pointerEvents: 'auto',
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {renderOptions()}
    </div>
  ) : null;

  return content ? ReactDOM.createPortal(content, document.body) : null;
}
