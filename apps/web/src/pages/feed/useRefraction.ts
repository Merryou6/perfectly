import { useEffect, type RefObject } from "react";
import { useMediaQuery } from "@/decoration/Surface";

type LensRole = "topbar" | "sidebar" | "card" | "post";

interface LensProfile {
  bevelMax: number;
  bevelWidthRatio: number;
  bevelHeightRatio: number;
  depth: (height: number) => number;
  dispersion: number;
  quantize: boolean;
}

const PROFILES: Record<LensRole, LensProfile> = {
  topbar: {
    bevelMax: 36,
    bevelWidthRatio: 0.22,
    bevelHeightRatio: 0.46,
    depth: (h) => Math.min(124, h * 1.24),
    dispersion: 7.0,
    quantize: false,
  },
  sidebar: {
    bevelMax: 36,
    bevelWidthRatio: 0.22,
    bevelHeightRatio: 0.42,
    depth: (h) => Math.min(112, h * 1.12),
    dispersion: 4.4,
    quantize: false,
  },
  card: {
    bevelMax: 32,
    bevelWidthRatio: 0.2,
    bevelHeightRatio: 0.4,
    depth: (h) => Math.min(90, h * 1.08),
    dispersion: 4.2,
    quantize: true,
  },
  post: {
    bevelMax: 32,
    bevelWidthRatio: 0.16,
    bevelHeightRatio: 0.36,
    depth: (h) => Math.min(98, h * 0.94),
    dispersion: 5.2,
    quantize: true,
  },
};

const PERSISTENT_SELECTOR = ".app-header__topbar, .feed-sidebar";
const CARD_SELECTOR = [
  ".feed-default .dc-intro",
  ".feed-default .dc-block-shortcuts",
  ".feed-default .dc-block-announcements",
  ".feed-default .dc-block-sections",
  ".feed-default .feed-discussion__head",
  ".feed-default .feed-discussion > .dc-actions",
  ".feed-default .post-list > .post-card",
  ".feed-default .dc-media-entry > .post-card",
  ".feed-default .dc-block-post-list .page-state",
].join(", ");
const ALL_TARGETS_SELECTOR = `${PERSISTENT_SELECTOR}, ${CARD_SELECTOR}`;
const HOVER_GLINT_SELECTOR = [
  ".feed-default .post-card",
  ".feed-default .dc-intro",
  ".feed-default .dc-block-announcements",
  ".feed-default .dc-block-shortcuts",
  ".feed-default .dc-block-sections",
  ".feed-default .feed-discussion__head",
].join(", ");

function lensRole(el: HTMLElement): LensRole {
  if (el.classList.contains("app-header__topbar")) return "topbar";
  if (el.classList.contains("feed-sidebar")) return "sidebar";
  if (el.classList.contains("post-card")) return "post";
  return "card";
}

// A neutral center preserves the text and photos underneath. Only the rounded
// outer bevel pulls pixels inward along the edge normal, like curved glass.
function bevelMap(width: number, height: number, radius: number, profile: LensProfile) {
  const canvas = document.createElement("canvas");
  const w = (canvas.width = Math.min(480, Math.max(16, Math.ceil(width / 2))));
  const h = (canvas.height = Math.min(320, Math.max(16, Math.ceil(height / 2))));
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const pixels = ctx.createImageData(w, h);
  const r = Math.min(radius, width / 2, height / 2);
  const bevel = Math.min(profile.bevelMax, width * profile.bevelWidthRatio, height * profile.bevelHeightRatio);
  for (let y = 0; y < h; y++) {
    const py = ((y + 0.5) * height) / h - height / 2;
    for (let x = 0; x < w; x++) {
      const px = ((x + 0.5) * width) / w - width / 2;
      const u = Math.abs(px) - width / 2 + r;
      const v = Math.abs(py) - height / 2 + r;
      const dx = Math.max(0, u);
      const dy = Math.max(0, v);
      const length = Math.hypot(dx, dy);
      const distance = Math.max(0, r - length - Math.min(0, Math.max(u, v)));
      // A steep outer curve rolls smoothly into the flat center with zero seam.
      const t = Math.min(1, distance / bevel);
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

// Preserve the flat center (zero offset) and separate RGB channels only along the curved bevel rim.
function makeLens(id: string, map: string, depth: number, dispersion: number) {
  const filter = primitive("filter", {
    id,
    "color-interpolation-filters": "sRGB",
    x: "0",
    y: "0",
    width: "100%",
    height: "100%",
  });
  filter.append(primitive("feImage", { href: map, preserveAspectRatio: "none", result: "bevel" }));
  const sample = (scale: number) =>
    primitive("feDisplacementMap", {
      in: "SourceGraphic",
      in2: "bevel",
      scale: scale.toFixed(1),
      xChannelSelector: "R",
      yChannelSelector: "G",
    });
  if (dispersion <= 0) {
    filter.append(sample(depth));
    return filter;
  }
  const channels = {
    red: "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0 1",
    green: "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 0 1",
    blue: "0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 0 1",
  };
  for (const [color, values] of Object.entries(channels)) {
    const offset = color === "red" ? dispersion : color === "blue" ? -dispersion : 0;
    filter.append(sample(depth + offset), primitive("feColorMatrix", { values, result: color }));
  }
  const add = (a: string, b: string, result: string) =>
    primitive("feComposite", { in: a, in2: b, operator: "arithmetic", k2: "1", k3: "1", result });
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
    const panels = shell.querySelectorAll<HTMLElement>(PERSISTENT_SELECTOR);
    let activeCard: HTMLElement | null = null;
    let frame = 0;

    const setGlint = (el: HTMLElement, clientX: number, clientY: number) => {
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = ((clientX - rect.left) / rect.width) * 100;
      const y = ((clientY - rect.top) / rect.height) * 100;
      el.style.setProperty("--glint-x", Math.max(4, Math.min(96, x)).toFixed(1) + "%");
      el.style.setProperty("--glint-y", Math.max(3, Math.min(97, y)).toFixed(1) + "%");
    };

    const clearGlint = (el: HTMLElement | null) => {
      if (!el) return;
      el.style.removeProperty("--glint-x");
      el.style.removeProperty("--glint-y");
    };

    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const hovered = e.target instanceof Element ? e.target.closest<HTMLElement>(HOVER_GLINT_SELECTOR) : null;
      const { clientX, clientY } = e;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        panels.forEach((panel) => setGlint(panel, clientX, clientY));
        if (activeCard && activeCard !== hovered) clearGlint(activeCard);
        activeCard = hovered;
        if (activeCard) setGlint(activeCard, clientX, clientY);
      });
    };

    const leave = () => {
      cancelAnimationFrame(frame);
      clearGlint(activeCard);
      activeCard = null;
    };

    shell.addEventListener("pointermove", move, { passive: true });
    shell.addEventListener("pointerleave", leave, { passive: true });
    return () => {
      shell.removeEventListener("pointermove", move);
      shell.removeEventListener("pointerleave", leave);
      cancelAnimationFrame(frame);
      panels.forEach((panel) => clearGlint(panel));
      clearGlint(activeCard);
    };
  }, [root, active, desktop, still]);

  useEffect(() => {
    const shell = root.current;
    if (
      !shell ||
      !active ||
      !desktop ||
      !window.ResizeObserver ||
      !/Chrom(e|ium)\//.test(navigator.userAgent) ||
      !CSS.supports("backdrop-filter", "url(#lens)")
    ) {
      return;
    }

    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    svg.setAttribute("aria-hidden", "true");
    svg.style.position = "absolute";
    svg.style.pointerEvents = "none";
    document.body.append(svg);

    // Quantized filter cache: cards with matching width/height buckets share one SVG filter & bevel map.
    const cache = new Map<string, string>();
    const tracked = new Set<HTMLElement>();
    const near = new Set<HTMLElement>();
    let mutationFrame = 0;

    const clearLens = (el: HTMLElement) => {
      if (el.dataset.lens) {
        delete el.dataset.lens;
        el.style.removeProperty("--lens");
      }
    };

    const applyLens = (el: HTMLElement) => {
      if (!el.isConnected) return;
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      if (!w || !h || w * h > 2400000) {
        clearLens(el);
        return;
      }
      const role = lensRole(el);
      const profile = PROFILES[role];
      const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
      const qw = profile.quantize ? Math.max(24, Math.round(w / 24) * 24) : Math.round(w);
      const qh = profile.quantize
        ? h < 120
          ? Math.max(16, Math.round(h / 8) * 8)
          : Math.max(24, Math.round(h / 24) * 24)
        : Math.round(h);
      const qr = profile.quantize ? Math.round(radius / 2) * 2 : Math.round(radius);
      const key = `${role}:${qw}x${qh}:${qr}`;

      let id = cache.get(key);
      if (!id) {
        const map = bevelMap(qw, qh, qr, profile);
        if (!map) return;
        id = "feed-lens-" + ++serial;
        svg.append(makeLens(id, map, profile.depth(qh), profile.dispersion));
        cache.set(key, id);
      }
      if (el.dataset.lens !== id) {
        el.style.setProperty("--lens", "url(#" + id + ")");
        el.dataset.lens = id;
      }
    };

    const resizeObserver = new ResizeObserver((entries) => {
      for (const { target } of entries) {
        const el = target as HTMLElement;
        if (near.has(el)) applyLens(el);
      }
    });

    const intersectionObserver =
      typeof IntersectionObserver === "function"
        ? new IntersectionObserver(
            (entries) => {
              for (const entry of entries) {
                const el = entry.target as HTMLElement;
                if (entry.isIntersecting) {
                  near.add(el);
                  applyLens(el);
                } else {
                  near.delete(el);
                  clearLens(el);
                }
              }
            },
            // Pre-attach cached SVG filters well before cards scroll into view to prevent pop-in or flicker.
            { rootMargin: "420px 0px" },
          )
        : null;

    const syncTargets = () => {
      const current = new Set(shell.querySelectorAll<HTMLElement>(ALL_TARGETS_SELECTOR));
      for (const el of Array.from(tracked)) {
        if (!current.has(el) || !el.isConnected) {
          resizeObserver.unobserve(el);
          intersectionObserver?.unobserve(el);
          tracked.delete(el);
          near.delete(el);
          clearLens(el);
        }
      }
      current.forEach((el) => {
        if (tracked.has(el)) return;
        tracked.add(el);
        resizeObserver.observe(el);
        const role = lensRole(el);
        if (role === "topbar" || role === "sidebar" || !intersectionObserver) {
          near.add(el);
          applyLens(el);
        } else {
          intersectionObserver.observe(el);
        }
      });
    };

    syncTargets();

    const feedMain = shell.querySelector(".feed-main") ?? shell;
    const mutationObserver = new MutationObserver(() => {
      if (mutationFrame) return;
      mutationFrame = requestAnimationFrame(() => {
        mutationFrame = 0;
        syncTargets();
      });
    });
    mutationObserver.observe(feedMain, { childList: true, subtree: true });

    return () => {
      cancelAnimationFrame(mutationFrame);
      mutationObserver.disconnect();
      resizeObserver.disconnect();
      intersectionObserver?.disconnect();
      tracked.forEach((el) => clearLens(el));
      tracked.clear();
      near.clear();
      cache.clear();
      svg.remove();
    };
  }, [root, active, desktop, layout]);
}
