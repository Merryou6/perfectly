import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";

interface DropdownOption<T> {
  value: T;
  label: string;
  disabled?: boolean;
}

interface DropdownSelectProps<T extends readonly DropdownOption<string | number>[]> {
  label: string;
  options: T;
  value: string | number | undefined;
  onChange: (value: T[number]["value"]) => void;
  id?: string;
  className?: string;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  align?: "left" | "right";
}

export function DropdownSelect<const T extends readonly DropdownOption<string | number>[]>({
  label, options, value, onChange, id, className, placeholder = "请选择", disabled, required, align = "left",
}: DropdownSelectProps<T>) {
  const listId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [portal, setPortal] = useState<HTMLElement>();
  const [darkPortal, setDarkPortal] = useState(false);
  const [cursor, setCursor] = useState<number | null>(null);
  const [placement, setPlacement] = useState<{ above: boolean; style: CSSProperties }>();
  const selected = value === undefined ? -1 : options.findIndex((option) => String(option.value) === String(value));
  const enabledOptions = options.flatMap((option, index) => option.disabled ? [] : [index]);
  const unavailable = disabled || enabledOptions.length === 0;
  const expanded = cursor !== null && !unavailable;
  const first = enabledOptions[0];
  const last = enabledOptions[enabledOptions.length - 1];
  const initial = enabledOptions.includes(selected) ? selected : first;
  const active = cursor !== null && enabledOptions.includes(cursor) ? cursor : initial;

  useLayoutEffect(() => {
    if (expanded) {
      setPortal(trigger.current?.closest("dialog") ?? document.body);
      setDarkPortal(Boolean(trigger.current?.closest('[data-admin-mode="dark"], .dc-surface[data-theme-mode="dark"]')));
    }
  }, [expanded]);

  useLayoutEffect(() => {
    if (!expanded) return;

    function positionList() {
      if (!trigger.current || !list.current) return;
      const gap = 8;
      const bounds = trigger.current.getBoundingClientRect();
      const viewport = window.visualViewport;
      const viewportWidth = viewport?.width ?? document.documentElement.clientWidth;
      const viewportTop = viewport?.offsetTop ?? 0;
      const viewportBottom = viewportTop + (viewport?.height ?? document.documentElement.clientHeight);
      if (bounds.bottom <= viewportTop || bounds.top >= viewportBottom) {
        setCursor(null);
        return;
      }
      const width = Math.min(Math.max(bounds.width, 176), viewportWidth - gap * 2);
      const alignedLeft = align === "right" ? bounds.right - width : bounds.left;
      const left = Math.max(gap, Math.min(alignedLeft, viewportWidth - width - gap));
      const spaceAbove = bounds.top - viewportTop - gap * 2;
      const spaceBelow = viewportBottom - bounds.bottom - gap * 2;
      const above = spaceBelow < Math.min(list.current.scrollHeight + 2, 264) && spaceAbove > spaceBelow;
      setPlacement({ above, style: {
        width, left,
        top: above ? undefined : bounds.bottom + gap,
        bottom: above ? document.documentElement.clientHeight - bounds.top + gap : undefined,
        maxHeight: Math.max(0, Math.min(264, above ? spaceAbove : spaceBelow)),
      } });
    }

    function positionOnScroll(event: Event) {
      if (event.target !== list.current) positionList();
    }

    function dismissOutside(event: PointerEvent) {
      const target = event.target as Node;
      if (!trigger.current?.contains(target) && !list.current?.contains(target)) setCursor(null);
    }

    positionList();
    window.addEventListener("resize", positionList);
    window.visualViewport?.addEventListener("resize", positionList);
    window.visualViewport?.addEventListener("scroll", positionList);
    window.addEventListener("scroll", positionOnScroll, true);
    document.addEventListener("pointerdown", dismissOutside, true);
    return () => {
      window.removeEventListener("resize", positionList);
      window.visualViewport?.removeEventListener("resize", positionList);
      window.visualViewport?.removeEventListener("scroll", positionList);
      window.removeEventListener("scroll", positionOnScroll, true);
      document.removeEventListener("pointerdown", dismissOutside, true);
    };
  }, [expanded, options.length, align, portal]);

  useEffect(() => {
    if (unavailable) setCursor(null);
  }, [unavailable]);

  useEffect(() => {
    const panel = list.current;
    const option = panel?.children[active] as HTMLElement | undefined;
    if (!expanded || !panel || !option) return;
    const optionBottom = option.offsetTop + option.offsetHeight;
    if (option.offsetTop < panel.scrollTop) panel.scrollTop = option.offsetTop;
    else if (optionBottom > panel.scrollTop + panel.clientHeight) panel.scrollTop = optionBottom - panel.clientHeight;
  }, [expanded, active, placement]);

  function choose(index: number) {
    const option = options[index];
    setCursor(null);
    if (option && !option.disabled && index !== selected && !trigger.current?.matches(":disabled")) onChange(option.value);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.nativeEvent.isComposing) return;
    const position = enabledOptions.indexOf(active);
    switch (event.key) {
      case "ArrowDown":
        setCursor(expanded ? enabledOptions[position + 1] ?? active : initial);
        break;
      case "ArrowUp":
        setCursor(expanded ? enabledOptions[position - 1] ?? active : selected === -1 ? last : initial);
        break;
      case "Home":
      case "End":
        if (!expanded) return;
        setCursor(event.key === "Home" ? first : last);
        break;
      case "Enter":
      case " ":
        if (expanded) choose(active);
        else setCursor(initial);
        break;
      case "Escape":
        if (!expanded) return;
        setCursor(null);
        event.stopPropagation();
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  return <span className={className ? `dropdown-select ${className}` : "dropdown-select"}>
    <button
      ref={trigger}
      id={id}
      className="dropdown-select__trigger"
      type="button"
      role="combobox"
      aria-label={label}
      aria-required={required}
      aria-expanded={expanded}
      aria-controls={listId}
      aria-activedescendant={expanded ? `${listId}-${active}` : undefined}
      disabled={unavailable}
      value={value ?? ""}
      onBlur={() => setCursor(null)}
      onClick={() => setCursor(expanded ? null : initial)}
      onKeyDown={handleKeyDown}
    >
      <span className="dropdown-select__value">{options[selected]?.label ?? placeholder}</span>
      <ChevronDown className="dropdown-select__chevron" size={16} aria-hidden="true" />
    </button>
    {portal && createPortal(<div
      ref={list}
      id={listId}
      className="dropdown-select__list"
      role="listbox"
      aria-label={label}
      aria-hidden={!expanded}
      data-open={expanded && Boolean(placement)}
      data-above={placement?.above}
      data-dark-portal={darkPortal ? "1" : undefined}
      style={placement?.style}
      onMouseDown={(event) => event.preventDefault()}
    >
      {options.map((option, index) => <div
        key={option.value}
        id={`${listId}-${index}`}
        className="dropdown-select__option"
        role="option"
        aria-selected={index === selected}
        aria-disabled={option.disabled}
        data-value={option.value}
        data-active={expanded && index === active}
        onPointerMove={(event) => {
          if (event.pointerType === "mouse" && !option.disabled && index !== active) setCursor(index);
        }}
        onClick={() => choose(index)}
      >
        <span>{option.label}</span>
        {index === selected && <Check size={16} aria-hidden="true" />}
      </div>)}
    </div>, portal)}
  </span>;
}
