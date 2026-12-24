import { useCallback, useRef, useState } from "react";

function focusHeading(heading: HTMLHeadingElement) {
  heading.focus({ preventScroll: true });
  heading.scrollIntoView({ block: "start" });
}

export function useDetailSelection() {
  const [selected, setSelected] = useState<number>();
  const heading = useRef<HTMLHeadingElement | null>(null);
  const headingRef = useCallback((node: HTMLHeadingElement | null) => {
    heading.current = node;
    if (node) focusHeading(node);
  }, []);
  const select = (id?: number) => {
    if (id === selected && heading.current) focusHeading(heading.current);
    else setSelected(id);
  };
  return { selected, select, headingRef };
}
