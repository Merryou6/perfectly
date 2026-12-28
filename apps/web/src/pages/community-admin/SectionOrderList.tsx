import { GripVertical } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import type { ManagedSection } from "@perfectly/contracts";
import "./section-order.css";

type Gesture = { pointerId: number; from: number; startY: number; listTop: number; y: number; moved: boolean };
type Drop = { from: number; to: number; offset: number; height: number; slotTop: number };

export function SectionOrderList({ sections, disabled, onMove, children }: {
  sections: ManagedSection[];
  disabled: boolean;
  onMove: (from: number, to: number) => void;
  children: (section: ManagedSection) => ReactNode;
}) {
  const list = useRef<HTMLOListElement>(null);
  const gesture = useRef<Gesture>();
  const frame = useRef(0);
  const [drop, setDrop] = useState<Drop>();
  const positions = useRef<Map<HTMLElement, number>>();
  const animations = useRef(new WeakMap<HTMLElement, Animation>());
  const sortable = sections.length > 1;

  const cancelAnimations = () => {
    if (!list.current) return;
    for (const row of list.current.children) animations.current.get(row as HTMLElement)?.cancel();
  };

  useEffect(() => {
    const query = matchMedia("(prefers-reduced-motion: reduce)");
    const stop = () => { if (query.matches) cancelAnimations(); };
    query.addEventListener?.("change", stop);
    return () => {
      query.removeEventListener?.("change", stop);
      cancelAnimationFrame(frame.current);
    };
  }, []);

  const rememberPositions = () => {
    if (!list.current) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      cancelAnimations();
      positions.current = undefined;
      return;
    }
    const top = list.current.getBoundingClientRect().top + list.current.clientTop;
    positions.current = new Map(Array.from(list.current.children, child => {
      const row = child as HTMLElement;
      return [row, row.getBoundingClientRect().top - top];
    }));
  };

  useLayoutEffect(() => {
    const previous = positions.current;
    if (!previous) return;
    positions.current = undefined;
    for (const [row, top] of previous) {
      if (row.parentElement !== list.current) continue;
      animations.current.get(row)?.cancel();
      const delta = top - row.offsetTop;
      if (Math.abs(delta) < 1) continue;
      animations.current.set(row, row.animate([
        { transform: `translateY(${delta}px)` }, { transform: "translateY(0)" },
      ], { duration: 180, easing: "cubic-bezier(.2,.75,.28,1)" }));
    }
  });

  const locateDrop = (active: Gesture): Drop | undefined => {
    const container = list.current;
    if (!container) return;
    const { from, startY, listTop, y } = active;
    const rows = Array.from(container.children) as HTMLElement[];
    const source = rows[from];
    if (!source) return;
    // Use layout positions so a row's preview transform never changes its drop threshold.
    const height = source.offsetHeight;
    const movement = y - startY + listTop - container.getBoundingClientRect().top;
    const center = source.offsetTop + height / 2 + movement;
    const to = rows.filter((row, index) => index !== from && center >= row.offsetTop + row.offsetHeight / 2).length;
    const target = rows[to];
    const end = container.clientHeight - source.offsetTop - height;
    return {
      from, to, height,
      offset: Math.min(end, Math.max(-source.offsetTop, movement)),
      slotTop: target.offsetTop + (to > from ? target.offsetHeight - height : 0),
    };
  };

  const scrollWhileDragging = () => {
    frame.current = 0;
    const active = gesture.current;
    if (!active) return;
    setDrop(locateDrop(active));
    const scroller = list.current?.closest(".admin-body");
    if (!scroller) return;
    const { top, bottom } = scroller.getBoundingClientRect();
    const direction = active.y < top + 36 ? -1 : active.y > bottom - 36 ? 1 : 0;
    if (!direction) return;
    const before = scroller.scrollTop;
    scroller.scrollTop += direction * 12;
    if (scroller.scrollTop === before) return;
    frame.current = requestAnimationFrame(scrollWhileDragging);
  };

  const finish = (to?: number) => {
    const active = gesture.current;
    if (!active) return;
    gesture.current = undefined;
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    if (!active.moved) return;
    if (drop || (to !== undefined && to !== active.from)) rememberPositions();
    setDrop(undefined);
    if (to !== undefined && to !== active.from) onMove(active.from, to);
  };

  const track = (event: PointerEvent<HTMLButtonElement>) => {
    const active = gesture.current;
    if (!active || active.pointerId !== event.pointerId) return;
    active.y = event.clientY;
    if (!active.moved && Math.abs(active.y - active.startY) < 4) return;
    active.moved = true;
    if (!frame.current) frame.current = requestAnimationFrame(scrollWhileDragging);
  };

  const offsetFor = (index: number) => {
    if (!drop) return 0;
    if (index === drop.from) return drop.offset;
    if (index > drop.from && index <= drop.to) return -drop.height;
    if (index >= drop.to && index < drop.from) return drop.height;
    return 0;
  };

  return <ol className="section-order__list" ref={list} aria-label="分区顺序" aria-describedby="section-order-help" data-sortable={sortable}
    data-reordering={Boolean(drop) || undefined} data-slot={drop && drop.from !== drop.to ? true : undefined}
    style={drop ? { "--section-slot-top": `${drop.slotTop}px`, "--section-slot-height": `${drop.height}px` } as CSSProperties : undefined}>
    {sections.map((section, index) => <li key={section.id} className="section-order__row"
      data-dragging={drop?.from === index || undefined}
      style={drop ? { transform: `translateY(${offsetFor(index)}px)` } : undefined}>
      {sortable && <button type="button" className="section-order__grip" disabled={disabled}
        aria-label={"调整分区顺序 " + section.name} aria-keyshortcuts="ArrowUp ArrowDown"
        title="拖动或按上下方向键调整顺序"
        onPointerDown={event => {
          if (!list.current || !event.isPrimary || event.button !== 0) return;
          for (const row of list.current.children) animations.current.get(row as HTMLElement)?.cancel();
          event.currentTarget.setPointerCapture(event.pointerId);
          gesture.current = { pointerId: event.pointerId, from: index, startY: event.clientY,
            y: event.clientY, listTop: list.current.getBoundingClientRect().top, moved: false };
        }}
        onPointerMove={track}
        onPointerUp={event => {
          const active = gesture.current;
          if (!active || active.pointerId !== event.pointerId) return;
          active.y = event.clientY;
          finish(locateDrop(active)?.to);
        }}
        onLostPointerCapture={() => finish()}
        onKeyDown={event => {
          if (event.key === "Escape" && gesture.current) { event.preventDefault(); finish(); return; }
          if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
          event.preventDefault();
          if (gesture.current) return;
          const to = index + (event.key === "ArrowUp" ? -1 : 1);
          if (to < 0 || to >= sections.length) return;
          const handle = event.currentTarget;
          rememberPositions();
          onMove(index, to);
          requestAnimationFrame(() => {
            handle.focus({ preventScroll: true });
            handle.scrollIntoView({ block: "nearest" });
          });
        }}><GripVertical size={19} aria-hidden="true" /></button>}
      {children(section)}
    </li>)}
  </ol>;
}
