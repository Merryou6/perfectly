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
  for (let y = 0; y < h; y++) {
    const py = (y + .5) * height / h - height / 2;
    for (let x = 0; x < w; x++) {
      const px = (x + .5) * width / w - width / 2;
      const u = Math.abs(px) - width / 2 + r;
      const v = Math.abs(py) - height / 2 + r;
      const dx = Math.max(0, u), dy = Math.max(0, v);
      const length = Math.hypot(dx, dy);
      const distance = r - length - Math.min(0, Math.max(u, v));
      const strength = 123 * Math.pow(Math.max(0, 1 - Math.abs(distance) / 12), 2);
      const i = (y * w + x) * 4;
      pixels.data[i] = 128 - strength * Math.sign(px) * (length ? dx / length : Number(u > v));
      pixels.data[i + 1] = 128 - strength * Math.sign(py) * (length ? dy / length : Number(v >= u));
      pixels.data[i + 3] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas.toDataURL();
}

let serial = 0;
export function useRefraction(root: RefObject<HTMLDivElement>, active: boolean, layout: string) {
  const desktop = useMediaQuery("(min-width: 901px) and (pointer: fine)");
  useEffect(() => {
    const shell = root.current;
    if (!shell || !active || !desktop || !window.ResizeObserver ||
        !/Chrom(e|ium)\//.test(navigator.userAgent) || !CSS.supports("backdrop-filter", "url(#lens)")) return;
    const ns = "http://www.w3.org/2000/svg";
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
        const filter = document.createElementNS(ns, "filter");
        filter.id = id;
        filter.setAttribute("color-interpolation-filters", "sRGB");
        for (const [key, value] of Object.entries({x:"0", y:"0", width:"100%", height:"100%"})) {
          filter.setAttribute(key, value);
        }
        const image = document.createElementNS(ns, "feImage");
        image.setAttribute("href", map);
        image.setAttribute("preserveAspectRatio", "none");
        image.setAttribute("result", "bevel");
        const warp = document.createElementNS(ns, "feDisplacementMap");
        for (const [key, value] of Object.entries({in:"SourceGraphic", in2:"bevel", scale:"56", xChannelSelector:"R", yChannelSelector:"G"})) {
          warp.setAttribute(key, value);
        }
        filter.append(image, warp);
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
