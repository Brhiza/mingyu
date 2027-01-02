import * as React from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../lib/utils';
import {
  findEdgeEnabledOptionIndex,
  findNextEnabledOptionIndex,
  groupSelectOptions,
  parseSelectChildrenOptions,
} from './select-options';
import { computeDropdownPosition, type DropdownPositionResult, type SelectOptionItem } from './select-utils';
import { SelectPopup } from './SelectPopup';

export type { SelectOptionItem };

export interface SelectChangeEvent {
  target: { value: string; name?: string };
  currentTarget: { value: string; name?: string };
}

export interface SelectProps {
  value?: string | number;
  defaultValue?: string | number;
  onChange?: (event: SelectChangeEvent) => void;
  onValueChange?: (value: string) => void;
  options?: ReadonlyArray<SelectOptionItem>;
  children?: React.ReactNode;
  disabled?: boolean;
  id?: string;
  name?: string;
  className?: string;
  style?: React.CSSProperties;
  placeholder?: string;
  size?: 'sm' | 'md';
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: React.AriaAttributes['aria-invalid'];
  ariaLabel?: string;
  'data-testid'?: string;
  title?: string;
}

export const Select = React.forwardRef<HTMLButtonElement, SelectProps>(
  (
    {
      value,
      defaultValue,
      onChange,
      onValueChange,
      options: optionsProp,
      children,
      disabled = false,
      id,
      name,
      className,
      style,
      placeholder = '请选择',
      size = 'md',
      ariaLabel,
      'aria-label': ariaLabelProp,
      'aria-labelledby': ariaLabelledBy,
      'aria-describedby': ariaDescribedBy,
      'aria-invalid': ariaInvalid,
      'data-testid': dataTestId,
      title,
    },
    forwardedRef,
  ) => {
    const parsedOptions = React.useMemo(
      () => (optionsProp ? [...optionsProp] : parseSelectChildrenOptions(children)),
      [optionsProp, children],
    );

    const isControlled = value !== undefined;
    const [uncontrolledValue, setUncontrolledValue] = React.useState<string>(() => {
      if (defaultValue !== undefined) return String(defaultValue);
      return parsedOptions.find((o) => !o.disabled)?.value ?? '';
    });

    const currentValue = isControlled ? String(value) : uncontrolledValue;
    const selectedOption = parsedOptions.find((o) => o.value === currentValue);
    const displayLabel = selectedOption?.label ?? (currentValue || placeholder);

    const [open, setOpen] = React.useState(false);
    const [isPhoneSheet, setIsPhoneSheet] = React.useState(false);
    const [highlightedIdx, setHighlightedIdx] = React.useState<number>(-1);
    const [menuPos, setMenuPos] = React.useState<DropdownPositionResult | null>(null);

    const triggerRef = React.useRef<HTMLButtonElement | null>(null);
    const popupRef = React.useRef<HTMLDivElement | null>(null);
    const menuRef = React.useRef<HTMLDivElement | null>(null);
    const listboxId = React.useId();
    const accessibleLabel = ariaLabelProp ?? ariaLabel;
    const optionId = (index: number) => `${listboxId}-option-${index}`;
    const highlightedOption = parsedOptions[highlightedIdx];
    const highlightedId = highlightedOption && !highlightedOption.disabled
      ? optionId(highlightedIdx)
      : undefined;
    const showMenu = open && !disabled && parsedOptions.length > 0;

    const closeAndFocus = React.useCallback(() => {
      setOpen(false);
      triggerRef.current?.focus();
    }, []);

    const setMergedRef = React.useCallback(
      (node: HTMLButtonElement | null) => {
        triggerRef.current = node;
        if (typeof forwardedRef === 'function') forwardedRef(node);
        else if (forwardedRef) forwardedRef.current = node;
      },
      [forwardedRef],
    );

    const updatePosition = React.useCallback(() => {
      const el = triggerRef.current;
      if (!el) return;
      if (typeof window !== 'undefined' && window.innerWidth <= 679) {
        setIsPhoneSheet(true);
        setMenuPos(null);
        return;
      }
      setIsPhoneSheet(false);
      const rect = el.getBoundingClientRect();
      setMenuPos(computeDropdownPosition(
        { top: rect.top, bottom: rect.bottom, left: rect.left, width: rect.width },
        { width: window.innerWidth, height: window.innerHeight },
        Math.min(320, Math.max(120, parsedOptions.length * 36 + 16)),
      ));
    }, [parsedOptions.length]);

    const commitSelect = React.useCallback(
      (opt: SelectOptionItem) => {
        if (opt.disabled) return;
        if (!isControlled) setUncontrolledValue(opt.value);
        if (opt.value !== currentValue) {
          const selection = { value: opt.value, name };
          onChange?.({ target: selection, currentTarget: { ...selection } });
          onValueChange?.(opt.value);
        }
        closeAndFocus();
      },
      [closeAndFocus, currentValue, isControlled, name, onChange, onValueChange],
    );

    const openMenu = React.useCallback(() => {
      if (disabled || parsedOptions.length === 0) return;
      updatePosition();
      const idx = parsedOptions.findIndex((o) => o.value === currentValue && !o.disabled);
      setHighlightedIdx(idx >= 0 ? idx : parsedOptions.findIndex((o) => !o.disabled));
      setOpen(true);
    }, [currentValue, disabled, parsedOptions, updatePosition]);

    React.useEffect(() => {
      if (!showMenu) return;
      const handlePointerDown = (e: PointerEvent) => {
        const target = e.target as Node | null;
        if (target && (triggerRef.current?.contains(target) || popupRef.current?.contains(target))) return;
        setOpen(false);
      };
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          closeAndFocus();
        }
      };
      const handleScroll = (e: Event) => {
        const target = e.target as Node | null;
        if (target && menuRef.current?.contains(target)) return;
        updatePosition();
      };
      document.addEventListener('pointerdown', handlePointerDown, true);
      document.addEventListener('keydown', handleKeyDown);
      window.addEventListener('resize', updatePosition);
      window.addEventListener('scroll', handleScroll, true);
      return () => {
        document.removeEventListener('pointerdown', handlePointerDown, true);
        document.removeEventListener('keydown', handleKeyDown);
        window.removeEventListener('resize', updatePosition);
        window.removeEventListener('scroll', handleScroll, true);
      };
    }, [closeAndFocus, showMenu, updatePosition]);

    React.useLayoutEffect(() => {
      const menuEl = menuRef.current;
      const activeBtn = highlightedId && document.getElementById(highlightedId);
      if (!showMenu || !menuEl || !activeBtn) return;
      const top = activeBtn.offsetTop;
      const bottom = top + activeBtn.offsetHeight;
      if (top < menuEl.scrollTop) menuEl.scrollTop = Math.max(0, top - 6);
      else if (bottom > menuEl.scrollTop + menuEl.clientHeight) {
        menuEl.scrollTop = bottom - menuEl.clientHeight + 6;
      }
    }, [showMenu, isPhoneSheet, highlightedId]);

    const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
      if (disabled) return;
      if (e.key === 'Tab') {
        setOpen(false);
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!open) openMenu();
        else {
          const nextIdx = findNextEnabledOptionIndex(parsedOptions, highlightedIdx, e.key === 'ArrowDown' ? 1 : -1);
          if (nextIdx >= 0) setHighlightedIdx(nextIdx);
        }
      } else if (e.key === 'Home' && open) {
        e.preventDefault();
        setHighlightedIdx(findEdgeEnabledOptionIndex(parsedOptions, 'first'));
      } else if (e.key === 'End' && open) {
        e.preventDefault();
        const lastIdx = findEdgeEnabledOptionIndex(parsedOptions, 'last');
        if (lastIdx >= 0) setHighlightedIdx(lastIdx);
      } else if ((e.key === 'Enter' || e.key === ' ') && open) {
        e.preventDefault();
        const item = parsedOptions[highlightedIdx];
        if (item && !item.disabled) commitSelect(item);
      }
    };

    const groupedOptions = React.useMemo(() => groupSelectOptions(parsedOptions), [parsedOptions]);
    const accessibleTitle = accessibleLabel ?? title ?? placeholder;

    return (
      <>
        <button
          ref={setMergedRef}
          type="button"
          id={id}
          disabled={disabled}
          role="combobox"
          aria-haspopup="listbox"
          aria-expanded={showMenu}
          aria-controls={showMenu ? listboxId : undefined}
          aria-activedescendant={showMenu ? highlightedId : undefined}
          aria-label={accessibleLabel}
          aria-labelledby={ariaLabelledBy}
          aria-describedby={ariaDescribedBy}
          aria-invalid={ariaInvalid}
          data-testid={dataTestId}
          title={title}
          style={style}
          onClick={(e) => {
            e.stopPropagation();
            if (open) setOpen(false);
            else openMenu();
          }}
          onKeyDown={handleTriggerKeyDown}
          className={cn(
            'ui-custom-select-trigger',
            size === 'sm' && 'is-sm',
            open && 'is-open',
            className,
          )}
        >
          <span className={cn('ui-custom-select-value', !selectedOption && 'is-placeholder')}>
            {displayLabel}
          </span>
          <ChevronDown className="ui-custom-select-chevron" aria-hidden="true" />
        </button>

        {showMenu ? (
          <SelectPopup
            isPhoneSheet={isPhoneSheet}
            menuPos={menuPos}
            popupRef={popupRef}
            menuRef={menuRef}
            listboxProps={{
              id: listboxId,
              role: 'listbox',
              'aria-label': accessibleTitle,
              'aria-labelledby': ariaLabelledBy,
            }}
            accessibleTitle={accessibleTitle}
            options={parsedOptions}
            groupedOptions={groupedOptions}
            currentValue={currentValue}
            highlightedIdx={highlightedIdx}
            optionId={optionId}
            onSelect={commitSelect}
            onHighlight={setHighlightedIdx}
            onClose={closeAndFocus}
          />
        ) : null}
      </>
    );
  },
);
Select.displayName = 'Select';
