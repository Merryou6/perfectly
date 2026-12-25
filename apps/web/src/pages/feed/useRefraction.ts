import { useEffect, type RefObject } from "react";
import { useMediaQuery } from "@/decoration/Surface";

// A neutral center preserves the page underneath. Only the bevel samples
// pixels further inside the rounded rectangle, following the edge normal.
function bevelMap(width: number, height: number, radius: number) {
  const canvas = document.createElement("canvas");
  const w = canvas.width = Math.ceil(width / 2);
  const h = canvas.height = Math.ceil(height / 2);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const pixels = ctx.createImageData(w, h);
  const r = Math.min(radius, width / 2, height / 2);
  const bevel = Math.min(36, width * .22, height * .42);
  for (let y = 0; y < h; y++) {
    const py = (y + .5) * height / h - height / 2;
    for (let x = 0; x < w; x++) {
      const px = (x + .5) * width / w - width / 2;
      const u = Math.abs(px) - width / 2 + r;
      const v = Math.abs(py) - height / 2 + r;
      const dx = Math.max(0, u), dy = Math.max(0, v);
      const length = Math.hypot(dx, dy);
      const distance = r - length - Math.min(0, Math.max(u, v));
      // A steep outer curve rolls into the flat center without a hard seam.
      const t = Math.min(1, Math.abs(distance) / bevel);
      const strength = 125 * (1 - Math.sqrt(t * (2 - t)));
      const i = (y * w + x) * 4;
      pixels.data[i] = 128 - strength * Math.sign(px) * (length ? dx / length : Number(u > v));
      pixels.data[i + 1] = 128 - strength * Math.sign(py) * (length ? dy / length : Number(v >= u));
      pixels.data[i + 3] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas.toDataURL();
}

const ns = "http://www.w3.org/2000/svg";
function primitive<K extends keyof SVGElementTagNameMap>(tag: K, props: Record<string, string>) {
  const node = document.createElementNS(ns, tag);
  for (const [key, value] of Object.entries(props)) node.setAttribute(key, value);
  return node;
}

// Limit three-channel dispersion to the narrow header to reduce compositing cost.
// Preserve the center and separate the three color channels only along the rim.
function makeLens(id: string, map: string, depth: number, disperse: boolean) {
  const filter = primitive("filter", {
    id, "color-interpolation-filters": "sRGB", x: "0", y: "0", width: "100%", height: "100%"
  });
  filter.append(primitive("feImage", {href: map, preserveAspectRatio: "none", result: "bevel"}));
  const sample = (scale: number) => primitive("feDisplacementMap", {
    in: "SourceGraphic", in2: "bevel", scale: String(scale), xChannelSelector: "R", yChannelSelector: "G"
  });
  if (!disperse) {
    filter.append(sample(depth));
    return filter;
  }
  const channels = {
    red:   "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0 1",
    green: "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 0 1",
    blue:  "0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 0 1",
  };
  for (const [color, values] of Object.entries(channels)) {
    const offset = color === "red" ? 2.4 : color === "blue" ? -2.4 : 0;
    filter.append(sample(depth + offset), primitive("feColorMatrix", {values, result: color}));
  }
  const add = (a: string, b: string, result: string) => primitive("feComposite", {
    in: a, in2: b, operator: "arithmetic", k2: "1", k3: "1", result
  });
  filter.append(add("red", "green", "rg"), add("rg", "blue", "rgb"));
  return filter;
}

let serial = 0;
export function useRefraction(root: RefObject<HTMLDivElement>, active: boolean, layout: string) {
  const desktop = useMediaQuery("(min-width: 901px) and (pointer: fine)");
  const still = useMediaQuery("(prefers-reduced-motion: reduce)");
  useEffect(() => {
    const shell = root.current;
    if (!shell || !active || !desktop || still) return;
    const panels = shell.querySelectorAll<HTMLElement>(".app-header__topbar, .feed-sidebar");
    let frame = 0;
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        panels.forEach(panel => {
          const rect = panel.getBoundingClientRect();
          const x = (e.clientX - rect.left) / rect.width;
          const y = (e.clientY - rect.top) / rect.height;
          panel.style.setProperty("--glint-x", Math.max(4, Math.min(96, x * 100)) + "%");
          panel.style.setProperty("--glint-y", Math.max(3, Math.min(97, y * 100)) + "%");
        });
      });
    };
    shell.addEventListener("pointermove", move, {passive: true});
    return () => {
      shell.removeEventListener("pointermove", move);
      cancelAnimationFrame(frame);
      panels.forEach(panel => {
        panel.style.removeProperty("--glint-x");
        panel.style.removeProperty("--glint-y");
      });
    };
  }, [root, active, desktop, still]);

  useEffect(() => {
    const shell = root.current;
    if (!shell || !active || !desktop || !window.ResizeObserver ||
        !/Chrom(e|ium)\//.test(navigator.userAgent) || !CSS.supports("backdrop-filter", "url(#lens)")) return;
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    svg.setAttribute("aria-hidden", "true");
    svg.style.position = "absolute";
    document.body.append(svg);
    // Keep long scrolling lists on the CSS path to bound texture memory.
    const targets = shell.querySelectorAll<HTMLElement>(
      ".app-header__topbar, .feed-sidebar, .feed-default :is(.dc-intro, .dc-block-shortcuts, .dc-block-announcements, .dc-block-sections)"
    );
    const observer = new ResizeObserver(entries => {
      for (const { target } of entries) {
        const el = target as HTMLElement;
        const w = el.offsetWidth, h = el.offsetHeight;
        if (!w || !h || w * h > 2400000) continue;
        const map = bevelMap(w, h, parseFloat(getComputedStyle(el).borderTopLeftRadius));
        if (!map) continue;
        const id = "feed-lens-" + ++serial;
        const persistent = el.matches(".app-header__topbar, .feed-sidebar");
        const depth = Math.min(persistent ? 110 : 76, h * 1.1);
        const filter = makeLens(id, map, depth, el.classList.contains("app-header__topbar"));
        const previous = el.dataset.lens;
        svg.append(filter);
        el.style.setProperty("--lens", "url(#" + id + ")");
        el.dataset.lens = id;
        if (previous) svg.querySelector("#" + previous)?.remove();
      }
    });
    targets.forEach(el => observer.observe(el));
    return () => {
      observer.disconnect();
      targets.forEach(el => {
        delete el.dataset.lens;
        el.style.removeProperty("--lens");
      });
      svg.remove();
    };
  }, [root, active, desktop, layout]);
}
