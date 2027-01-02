import * as React from 'react';
import * as ReactDOM from 'react-dom';
import { Check } from 'lucide-react';
import { cn } from '../../lib/utils';
import { useDialogFocusTrap } from './dialog';
import type { GroupedSelectOptionsBlock } from './select-options';
import type { DropdownPositionResult, SelectOptionItem } from './select-utils';

function SelectPhoneSheet({
  popupRef,
  menuRef,
  listboxProps,
  accessibleTitle,
  onClose,
  children,
}: {
  popupRef: React.MutableRefObject<HTMLDivElement | null>;
  menuRef: React.MutableRefObject<HTMLDivElement | null>;
  listboxProps: SelectPopupProps['listboxProps'];
  accessibleTitle: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const sheetRef = React.useRef<HTMLDivElement | null>(null);
  useDialogFocusTrap(sheetRef);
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
        <div ref={menuRef} {...listboxProps} className="ui-custom-select-sheet-list">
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
  groupedOptions,
  currentValue,
  highlightedIdx,
  optionId,
  onSelect,
  onHighlight,
  onClose,
}: SelectPopupProps) {
  if ((!isPhoneSheet && !menuPos) || typeof document === 'undefined') return null;

  const renderOptions = () => groupedOptions.map(({ group, items }, index) => {
    const options = items.map(({ option, flatIdx }) => {
      const isSelected = option.value === currentValue;
      return (
        <button
          key={flatIdx}
          id={optionId(flatIdx)}
          type="button"
          role="option"
          tabIndex={-1}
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
        {options}
      </div>
    ) : <React.Fragment key={index}>{options}</React.Fragment>;
  });

  const content = isPhoneSheet ? (
    <SelectPhoneSheet
      popupRef={popupRef}
      menuRef={menuRef}
      listboxProps={listboxProps}
      accessibleTitle={accessibleTitle}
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
