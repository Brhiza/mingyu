import * as React from 'react';
import * as ReactDOM from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '../../lib/utils';
import { computeDropdownPosition, type SelectOptionItem } from './select-utils';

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

function getTextContent(node: React.ReactNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(getTextContent).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return getTextContent(node.props.children);
  }
  return '';
}

function parseChildrenOptions(
  children: React.ReactNode,
  currentGroup?: string,
  groupDisabled = false,
): SelectOptionItem[] {
  const result: SelectOptionItem[] = [];
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement<{ label?: string; value?: string | number; disabled?: boolean; children?: React.ReactNode }>(child)) return;
    const { label, value, disabled, children } = child.props;
    if (child.type === React.Fragment) {
      result.push(...parseChildrenOptions(children, currentGroup, groupDisabled));
    } else if (child.type === 'optgroup') {
      result.push(...parseChildrenOptions(children, label, groupDisabled || disabled));
    } else if (child.type === 'option') {
      const text = getTextContent(children);
      const key = value !== undefined ? String(value) : text;
      result.push({ value: key, label: text || key, disabled: groupDisabled || Boolean(disabled), group: currentGroup });
    }
  });
  return result;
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
      () => (optionsProp ? [...optionsProp] : parseChildrenOptions(children)),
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
    const [menuPos, setMenuPos] = React.useState<ReturnType<typeof computeDropdownPosition> | null>(null);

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
      const pos = computeDropdownPosition(
        { top: rect.top, bottom: rect.bottom, left: rect.left, width: rect.width },
        { width: window.innerWidth, height: window.innerHeight },
        Math.min(320, Math.max(120, parsedOptions.length * 36 + 16)),
      );
      setMenuPos(pos);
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

    const moveHighlight = (delta: number) => {
      if (parsedOptions.length === 0) return;
      let idx = highlightedIdx;
      for (let step = 0; step < parsedOptions.length; step += 1) {
        idx = (idx + delta + parsedOptions.length) % parsedOptions.length;
        if (!parsedOptions[idx]?.disabled) {
          setHighlightedIdx(idx);
          return;
        }
      }
    };

    const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
      if (disabled) return;
      if (e.key === 'Tab') {
        setOpen(false);
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!open) openMenu();
        else moveHighlight(e.key === 'ArrowDown' ? 1 : -1);
      } else if (e.key === 'Home' && open) {
        e.preventDefault();
        setHighlightedIdx(parsedOptions.findIndex((o) => !o.disabled));
      } else if (e.key === 'End' && open) {
        e.preventDefault();
        for (let index = parsedOptions.length - 1; index >= 0; index--) {
          if (!parsedOptions[index]?.disabled) {
            setHighlightedIdx(index);
            break;
          }
        }
      } else if ((e.key === 'Enter' || e.key === ' ') && open) {
        e.preventDefault();
        const item = parsedOptions[highlightedIdx];
        if (item && !item.disabled) commitSelect(item);
      }
    };

    const groupedRender = React.useMemo(() => {
      const blocks: Array<{ group?: string; items: Array<{ option: SelectOptionItem; flatIdx: number }> }> = [];
      parsedOptions.forEach((option, flatIdx) => {
        if (blocks.length === 0 || option.group !== blocks.at(-1)?.group) {
          blocks.push({ group: option.group, items: [] });
        }
        blocks[blocks.length - 1]!.items.push({ option, flatIdx });
      });
      return blocks;
    }, [parsedOptions]);

    const listboxProps = {
      id: listboxId,
      role: 'listbox',
      'aria-label': accessibleLabel ?? title ?? placeholder,
      'aria-labelledby': ariaLabelledBy,
    };
    const renderOptions = () => groupedRender.map(({ group, items }, index) => {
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
              if (!isPhoneSheet && !option.disabled) setHighlightedIdx(flatIdx);
            }}
            onClick={() => commitSelect(option)}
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

        {showMenu && (isPhoneSheet || menuPos) && typeof document !== 'undefined'
          ? ReactDOM.createPortal(
              isPhoneSheet ? (
                <div
                  ref={popupRef}
                  data-ui-select-menu="true"
                  className="ui-custom-select-sheet-backdrop"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    if (e.target === e.currentTarget) closeAndFocus();
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="ui-custom-select-sheet ws-sheet-up">
                    <div className="ui-custom-select-sheet-handle" aria-hidden="true" />
                    <div className="ui-custom-select-sheet-head">
                      <strong>{accessibleLabel ?? title ?? placeholder}</strong>
                      <button
                        type="button"
                        onClick={closeAndFocus}
                        className="ui-custom-select-sheet-close"
                      >
                        关闭
                      </button>
                    </div>
                    <div ref={menuRef} {...listboxProps} className="ui-custom-select-sheet-list">
                      {renderOptions()}
                    </div>
                  </div>
                </div>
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
              ) : null,
              document.body,
            )
          : null}
      </>
    );
  },
);
Select.displayName = 'Select';
