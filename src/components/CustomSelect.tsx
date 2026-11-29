import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, ChevronRight } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
  triggerLabel?: string;
  labelClassName?: string;
  description?: string;
  icon?: ReactNode;
  iconPosition?: 'start' | 'end';
  iconOnly?: boolean;
  group?: string;
  disabled?: boolean;
  children?: SelectOption[];
  resetSelection?: boolean;
  selectedWhenEmpty?: boolean;
}

type Props = {
  label: string;
  options: SelectOption[];
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  layout?: 'list' | 'grid' | 'columns';
  popoverMinWidth?: number;
  headingControl?: ReactNode;
} & ({ multiple: true; value: string[]; onChange: (value: string[]) => void }
  | { multiple?: false; value: string; onChange: (value: string) => void });

type VisibleOption = { option: SelectOption; parentValue?: string };

/** A shared, portalled select: no clipping inside sidebars or modal scroll areas. */
export default function CustomSelect(props: Props) {
  const { label, options, placeholder = label, className = '', disabled, layout = 'list', popoverMinWidth } = props;
  const iconOnly = options.length > 0 && options.every(option => option.iconOnly);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [expandedOptions, setExpandedOptions] = useState<string[]>([]);
  const [position, setPosition] = useState<CSSProperties>({ visibility: 'hidden' });
  const search = useRef({ text: '', time: 0 });
  const allOptions = options.flatMap(option => [option, ...(option.children || [])]);
  const isSelected = (value: string) => {
    const option = allOptions.find(item => item.value === value);
    if (props.multiple && option?.selectedWhenEmpty && props.value.length === 0) return true;
    return props.multiple ? props.value.includes(value) : props.value === value;
  };
  const selected = allOptions.filter(option => isSelected(option.value));
  const visibleOptions: VisibleOption[] = options.flatMap(option => [
    { option },
    ...(option.children && expandedOptions.includes(option.value)
      ? option.children.map(child => ({ option: child, parentValue: option.value })) : []),
  ]);

  const close = (restoreFocus = true) => {
    setOpen(false);
    if (restoreFocus) trigger.current?.focus();
  };
  const show = (fromEnd = false) => {
    if (disabled) return;
    const selectedGroup = options.find(option => option.children?.some(child => isSelected(child.value)));
    const nextExpanded = selectedGroup && !expandedOptions.includes(selectedGroup.value)
      ? [...expandedOptions, selectedGroup.value] : expandedOptions;
    setExpandedOptions(nextExpanded);
    const entries: VisibleOption[] = options.flatMap(option => [
      { option },
      ...(option.children && nextExpanded.includes(option.value)
        ? option.children.map(child => ({ option: child, parentValue: option.value })) : []),
    ]);
    const index = entries.findIndex(entry => isSelected(entry.option.value) && !entry.option.disabled);
    const available = entries.map((entry, at) => entry.option.disabled ? -1 : at).filter(at => at >= 0);
    setActive(index >= 0 ? index : (fromEnd ? available.at(-1) : available[0]) ?? -1);
    setPosition({ visibility: 'hidden' });
    setOpen(true);
  };
  const choose = (option: SelectOption) => {
    if (option.disabled) return;
    if (props.multiple === true) {
      if (option.resetSelection) { props.onChange([]); return; }
      if (props.value.includes(option.value)) {
        props.onChange(props.value.filter(value => value !== option.value));
      } else {
        const parent = options.find(item => item.children?.some(child => child.value === option.value));
        const nestedValues = new Set([
          ...(option.children || []).map(child => child.value),
          ...(parent ? [parent.value] : []),
        ]);
        props.onChange([...props.value.filter(value => !nestedValues.has(value)), option.value]);
      }
    } else {
      props.onChange(option.value);
      close();
    }
  };

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      if (!trigger.current || !popup.current) return;
      const rect = trigger.current.getBoundingClientRect();
      if (!rect.width || !rect.height) { setOpen(false); return; }
      const gap = 6, margin = 10;
      const below = window.innerHeight - rect.bottom - gap - margin;
      const above = rect.top - gap - margin;
      const upwards = below < 260 && above > below;
      const maxHeight = Math.max(80, Math.min(layout === 'columns' ? 500 : 420, upwards ? above : below));
      const defaultWidth = iconOnly ? 216 : layout === 'grid' ? 300 : 232;
      const width = Math.min(window.innerWidth - margin * 2, layout === 'columns' ? popup.current.scrollWidth + 2 : Math.max(rect.width, popoverMinWidth ?? defaultWidth));
      const height = Math.min(popup.current.scrollHeight, maxHeight);
      setPosition({ width, maxHeight, left: Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin)), top: upwards ? Math.max(margin, rect.top - height - gap) : rect.bottom + gap });
    };
    place();
    window.addEventListener('resize', place);
    const scroll = (event: Event) => { if (!popup.current?.contains(event.target as Node)) place(); };
    window.addEventListener('scroll', scroll, true);
    const observer = new ResizeObserver(place);
    if (trigger.current) observer.observe(trigger.current);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', scroll, true); observer.disconnect(); };
  }, [open, layout, expandedOptions, iconOnly, popoverMinWidth]);

  useLayoutEffect(() => {
    // The initial measurement pass is hidden; focus only after it becomes visible.
    if (open && position.visibility !== 'hidden') list.current?.focus();
  }, [open, position.visibility]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!popup.current?.contains(event.target as Node) && !trigger.current?.contains(event.target as Node)) close(false);
    };
    // Another select can be opened with a keyboard without dispatching a pointer.
    const focus = (event: FocusEvent) => {
      if (!popup.current?.contains(event.target as Node) && event.target !== trigger.current) setOpen(false);
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', focus);
    return () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('focusin', focus); };
  }, [open]);

  useEffect(() => {
    if (open && active >= 0) document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active, id]);

  const handleKeys = (event: KeyboardEvent<HTMLElement>) => {
    if (event.nativeEvent.isComposing) return;
    // Consume popup keys before a surrounding builder or dialog sees them.
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return; }
    if (event.key === 'Tab') {
      event.stopPropagation();
      const controls = popup.current?.querySelectorAll<HTMLElement>('button:not(:disabled), [tabindex="0"]');
      // Keep header controls reachable; restore the opener only when leaving.
      if (event.target === (event.shiftKey ? controls?.[0] : controls?.[controls.length - 1])) close();
      return;
    }
    if (event.target !== list.current) { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); return; }
    if (['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      event.preventDefault(); event.stopPropagation();
      const current = visibleOptions[active];
      if (event.key === 'ArrowRight' && current?.option.children && !expandedOptions.includes(current.option.value)) {
        setExpandedOptions([...expandedOptions, current.option.value]);
        setActive(active + 1);
        return;
      }
      if (event.key === 'ArrowLeft') {
        if (current?.parentValue) {
          setExpandedOptions(expandedOptions.filter(value => value !== current.parentValue));
          setActive(visibleOptions.findIndex(entry => entry.option.value === current.parentValue));
        } else if (current?.option.children && expandedOptions.includes(current.option.value)) {
          setExpandedOptions(expandedOptions.filter(value => value !== current.option.value));
        }
        return;
      }
      const enabled = visibleOptions.map((entry, index) => entry.option.disabled ? -1 : index).filter(index => index >= 0);
      const at = enabled.indexOf(active);
      const next = event.key === 'Home' ? enabled[0] : event.key === 'End' ? enabled.at(-1) : enabled[(at + (['ArrowUp', 'ArrowLeft'].includes(event.key) ? -1 : 1) + enabled.length) % enabled.length];
      setActive(next ?? -1);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault(); event.stopPropagation();
      if (visibleOptions[active]) choose(visibleOptions[active].option);
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.stopPropagation();
      const now = Date.now();
      search.current = { text: (now - search.current.time > 700 ? '' : search.current.text) + event.key.toLocaleLowerCase(), time: now };
      const index = visibleOptions.findIndex(entry => !entry.option.disabled && entry.option.label.toLocaleLowerCase().startsWith(search.current.text));
      if (index >= 0) setActive(index);
    }
  };

  return <>
    <button ref={trigger} type="button" role="combobox" aria-label={label} aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? id : undefined} disabled={disabled} data-value={Array.isArray(props.value) ? props.value.join(',') : props.value}
      className={`custom-select-trigger ${props.multiple && props.value.length ? 'has-selection' : ''} ${className}`}
      title={`${label}：${selected.map(option => option.label).join('、') || '全部'}`}
      onClick={() => open ? close() : show()} onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) { event.preventDefault(); event.stopPropagation(); show(event.key === 'ArrowUp'); }
        else if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); close(); }
      }}>
      <span className="custom-select-value">
        {props.multiple && selected.length > 0 ? <>
          {selected.every(option => option.icon) ? <span className="custom-select-selection-icons" aria-hidden="true">
            {selected.map(option => <span key={option.value} className="custom-select-icon">{option.icon}</span>)}
          </span> : <span className="truncate">{selected.map(option => option.label).join('、')}</span>}
          <span className="sr-only">{selected.map(option => option.label).join('、')}</span>
        </> : <>
          {selected[0]?.icon && <span className="custom-select-icon" aria-hidden="true">{selected[0].icon}</span>}
          <span className="truncate">{selected[0]?.iconOnly ? <span className="sr-only">{selected[0].label}</span> : selected[0]?.triggerLabel ?? selected[0]?.label ?? placeholder}</span>
        </>}
      </span>
      <ChevronDown aria-hidden="true" className={`h-3.5 w-3.5 shrink-0 ${open ? 'rotate-180' : ''}`} />
    </button>
    {open && createPortal(<div ref={popup} className={`custom-select-popover glass-panel custom-scrollbar ${props.multiple ? 'is-multiple' : ''} ${layout === 'columns' ? 'custom-select-compact-columns' : ''} ${iconOnly ? 'custom-select-icon-menu' : ''}`} style={position} onKeyDown={handleKeys} onClick={event => event.stopPropagation()}>
      {props.multiple && <div className={`custom-select-heading${props.headingControl ? ' has-control' : ''}`}><span>可多选</span>{props.headingControl}<button type="button" onClick={() => { props.onChange([]); list.current?.focus(); }}>清除选择</button></div>}
      <div ref={list} id={id} tabIndex={0} role="listbox" aria-label={`${label}选项`} aria-multiselectable={props.multiple || undefined} aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined} className={`custom-select-options custom-select-${layout}`}>
        {(layout === 'columns' ? [...new Set(options.map(option => option.group))] : [undefined]).map(group => <div key={group || 'options'} className={layout === 'columns' ? 'custom-select-column' : 'contents'}>
        {layout === 'columns' && <div className="custom-select-group">{group}</div>}
        {options.filter(option => layout !== 'columns' || option.group === group).map((option, optionIndex) => {
          const renderOption = (item: SelectOption, parentValue?: string) => {
            const index = visibleOptions.findIndex(entry => entry.option.value === item.value);
            const hasChildren = !parentValue && !!item.children?.length;
            const expanded = expandedOptions.includes(item.value);
            const chosen = isSelected(item.value);
            return <div key={item.value} className={`custom-select-option-wrap ${hasChildren ? `has-children ${chosen ? 'is-group-selected' : ''}` : ''}`}>
              <div className={hasChildren ? 'custom-select-nested-option-row' : ''}>
                <div id={`${id}-${index}`} role="option" aria-label={item.description ? `${item.label}，${item.description}` : item.label} aria-selected={chosen} aria-disabled={item.disabled || undefined} data-value={item.value}
                  className={`custom-select-option ${index === active ? 'is-active' : ''} ${item.iconOnly ? 'is-icon-only' : ''} ${hasChildren ? 'custom-select-option-parent' : ''} ${parentValue ? 'custom-select-option-child' : ''}`} title={item.label}
                  onPointerMove={() => { if (!item.disabled) setActive(index); }} onMouseDown={event => event.preventDefault()} onClick={() => { choose(item); if (props.multiple) list.current?.focus(); }}>
                  {item.icon && item.iconPosition !== 'end' && <span className="custom-select-icon" aria-hidden="true">{item.icon}</span>}
                  {item.iconOnly ? <span className="sr-only">{item.label}</span> : item.description ? <span className={`custom-select-option-copy ${item.labelClassName || ''}`}><span>{item.label}</span><small>{item.description}</small></span> : <span className={`min-w-0 flex-1 truncate ${item.labelClassName || ''}`}>{item.label}</span>}
                  {item.icon && item.iconPosition === 'end' && <span className="custom-select-icon" aria-hidden="true">{item.icon}</span>}
                  {!item.iconOnly && <Check aria-hidden="true" className={`custom-select-check h-3.5 w-3.5 shrink-0 ${chosen ? '' : 'invisible'}`} />}
                </div>
                {hasChildren && <button type="button" className="custom-select-expand" aria-label={`${expanded ? '收起' : '展开'}${item.label}`} aria-expanded={expanded}
                  onMouseDown={event => event.preventDefault()} onClick={() => {
                    setExpandedOptions(expanded ? expandedOptions.filter(value => value !== item.value) : [...expandedOptions, item.value]);
                    list.current?.focus();
                  }}>{expanded ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}</button>}
              </div>
              {hasChildren && expanded && <div className="custom-select-nested-options">{item.children!.map(child => renderOption(child, item.value))}</div>}
            </div>;
          };
          return <div key={option.value} className="custom-select-option-section">
            {layout !== 'columns' && option.group && options[optionIndex - 1]?.group !== option.group && <div className="custom-select-group">{option.group}</div>}
            {renderOption(option)}
          </div>;
        })}</div>)}
        {!options.length && <div className="px-3 py-4 text-sm text-kards-text-muted">暂无可选项</div>}
      </div>
    </div>, document.body)}
  </>;
}
