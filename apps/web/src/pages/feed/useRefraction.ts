import { useEffect, type RefObject } from "react";
import { useMediaQuery } from "@/decoration/Surface";

type LensRole = "topbar" | "sidebar" | "hero" | "card" | "post";

interface LensProfile {
  bevelMax: number;
  bevelWidthRatio: number;
  bevelHeightRatio: number;
  depth: (height: number) => number;
  dispersion: number;
  quantizeStep: number;
  maxCanvasW: number;
  maxCanvasH: number;
}

// Narrow floating topbars and stationary hero cards keep 3-channel RGB dispersion;
// scrolling cards and panels use fast single-pass optical refraction with quantized
// filter reuse and static attachment (zero scroll-time DOM/layer mutations).
const PROFILES: Record<LensRole, LensProfile> = {
  topbar: {
    bevelMax: 36,
    bevelWidthRatio: 0.22,
    bevelHeightRatio: 0.46,
    depth: (h) => Math.min(124, h * 1.24),
    dispersion: 7.0,
    quantizeStep: 0,
    maxCanvasW: 480,
    maxCanvasH: 64,
  },
  sidebar: {
    bevelMax: 34,
    bevelWidthRatio: 0.22,
    bevelHeightRatio: 0.42,
    depth: (h) => Math.min(110, h * 1.1),
    dispersion: 0,
    quantizeStep: 0,
    maxCanvasW: 160,
    maxCanvasH: 320,
  },
  hero: {
    bevelMax: 36,
    bevelWidthRatio: 0.2,
    bevelHeightRatio: 0.34,
    depth: (h) => Math.min(108, h * 0.96),
    dispersion: 5.8,
    quantizeStep: 24,
    maxCanvasW: 240,
    maxCanvasH: 240,
  },
  card: {
    bevelMax: 32,
    bevelWidthRatio: 0.2,
    bevelHeightRatio: 0.4,
    depth: (h) => Math.min(90, h * 1.08),
    dispersion: 0,
    quantizeStep: 48,
    maxCanvasW: 256,
    maxCanvasH: 180,
  },
  post: {
    bevelMax: 32,
    bevelWidthRatio: 0.16,
    bevelHeightRatio: 0.36,
    depth: (h) => Math.min(98, h * 0.94),
    dispersion: 0,
    quantizeStep: 48,
    maxCanvasW: 256,
    maxCanvasH: 160,
  },
};

const FEED_PERSISTENT_SELECTOR = ".app-header__topbar, .feed-sidebar";
const FEED_CARD_SELECTOR = [
  ".feed-default .dc-intro",
  ".feed-default .dc-block-shortcuts",
  ".feed-default .dc-block-announcements",
  ".feed-default .dc-block-sections",
  ".feed-default .feed-discussion__head",
  ".feed-default .feed-discussion > .dc-actions",
  ".feed-default .post-list > .post-card",
  ".feed-default .dc-media-entry > .post-card",
  ".feed-default .dc-block-post-list .page-state",
  '.dc-surface[data-liquid-glass="1"] .dc-intro:not(:has(> .dc-block-cover:is([data-material="solid"], [data-material="transparent"], [data-material="glass"])))',
  '.dc-surface[data-liquid-glass="1"] .dc-page > .dc-actions',
  '.dc-surface[data-liquid-glass="1"] .dc-block:not([data-material="solid"], [data-material="transparent"], [data-material="glass"], .dc-block-post-list, .dc-block-gallery, .dc-block-videos, .dc-block-post, .dc-block-divider, .dc-block-cover)',
  '.dc-surface[data-liquid-glass="1"] :is(.dc-block-post-list, .dc-block-gallery, .dc-block-videos, .dc-block-post):is(:not([data-material]), [data-material="inherit"]) .post-list > .post-card',
  '.dc-surface[data-liquid-glass="1"] :is(.dc-block-post-list, .dc-block-gallery, .dc-block-videos, .dc-block-post):is(:not([data-material]), [data-material="inherit"]) .dc-media-entry',
  '.dc-surface[data-liquid-glass="1"] :is(.dc-block-post-list, .dc-block-gallery, .dc-block-videos, .dc-block-post):is(:not([data-material]), [data-material="inherit"]) .page-state',
].join(", ");
const FEED_ALL_TARGETS_SELECTOR = `${FEED_PERSISTENT_SELECTOR}, ${FEED_CARD_SELECTOR}`;
const FEED_HOVER_GLINT_SELECTOR = [
  ".feed-default .post-card",
  ".feed-default .dc-intro",
  ".feed-default .dc-block-announcements",
  ".feed-default .dc-block-shortcuts",
  ".feed-default .dc-block-sections",
  ".feed-default .feed-discussion__head",
  '.dc-surface[data-liquid-glass="1"] :is(.dc-block-post-list, .dc-block-gallery, .dc-block-videos, .dc-block-post):is(:not([data-material]), [data-material="inherit"]) .post-list > .post-card',
  '.dc-surface[data-liquid-glass="1"] :is(.dc-block-post-list, .dc-block-gallery, .dc-block-videos, .dc-block-post):is(:not([data-material]), [data-material="inherit"]) .dc-media-entry',
  '.dc-surface[data-liquid-glass="1"] .dc-intro',
  '.dc-surface[data-liquid-glass="1"] .dc-block:not([data-material="solid"], [data-material="transparent"], .dc-block-post-list, .dc-block-gallery, .dc-block-videos, .dc-block-post, .dc-block-divider)',
].join(", ");

const SITE_TOPBAR_SELECTOR = [
  ".detail-topbar",
  ".publish-topbar",
  ".publish-footer",
  ".drive-page__header",
  ".admin-bar",
  ".social-tabs",
  ".management-tabs",
].join(", ");

const SITE_SIDEBAR_SELECTOR = [
  ".community-rail",
  ".channel-sidebar",
  ".drive-sidebar",
  ".admin-rail",
].join(", ");

const SITE_POST_SELECTOR = [
  ".post-results__list > li",
  ".member-posts__pinned",
  ".comment-list:not(.comment-list--replies) > .comment-list__item",
  ".own-comments > li",
  ".admin-page .management-list > li",
].join(", ");

const SITE_CARD_SELECTOR = [
  ".auth-form-wrap",
  ".detail-article",
  ".live-special-panel",
  ".special-panel",
  ".comment-editor",
  ".publish-sheet",
  ".publish-side-card",
  ".community-join",
  ".post-search-form",
  ".member-hero",
  ".profile-panel",
  ".profile-editor__form",
  ".social-panel",
  ".management-panel:not(.admin-page):not(.review-article):not(:has(> .own-comments)):not(.management-panel .management-panel)",
  ".channel-pane",
  ".drive-content",
  ".review-queue",
  ".review-reading",
  ".admin-page .statistics-filters",
  ".admin-page .statistics-report > header",
  ".admin-page .statistics-summary > div",
  ".admin-page .statistics-chart",
  ".admin-page .statistics-table",
  ".admin-page .management-form:not(.management-list .management-form)",
  ".admin-page .policy-header",
  ".admin-page .policy-flow",
  ".admin-page .policy-surface",
  ".admin-page .announcement-compose",
  ".admin-page .community-announcements",
  ".admin-page .section-order__list",
  ".admin-page .hook-workspace > section",
  ".page-state",
].join(", ");

const SITE_ALL_TARGETS_SELECTOR = [
  SITE_TOPBAR_SELECTOR,
  SITE_SIDEBAR_SELECTOR,
  SITE_POST_SELECTOR,
  SITE_CARD_SELECTOR,
].join(", ");

const SITE_HOVER_GLINT_SELECTOR = [
  ".auth-form-wrap",
  ".detail-topbar",
  ".detail-article",
  ".live-special-panel",
  ".special-panel",
  ".comment-editor",
  ".comment-list:not(.comment-list--replies) > .comment-list__item",
  ".publish-topbar",
  ".publish-sheet",
  ".publish-side-card",
  ".community-join",
  ".publish-footer",
  ".post-search-form",
  ".post-results__list > li",
  ".member-hero",
  ".member-posts__pinned",
  ".profile-panel",
  ".profile-editor__form",
  ".social-panel",
  ".management-panel:not(.admin-page):not(.review-article):not(:has(> .own-comments)):not(.management-panel .management-panel)",
  ".own-comments > li",
  ".admin-bar",
  ".admin-page .management-list > li",
  ".admin-page .statistics-filters",
  ".admin-page .statistics-report > header",
  ".admin-page .statistics-summary > div",
  ".admin-page .statistics-chart",
  ".admin-page .statistics-table",
  ".admin-page .management-form:not(.management-list .management-form)",
  ".admin-page .policy-header",
  ".admin-page .policy-flow",
  ".admin-page .policy-surface",
  ".admin-page .announcement-compose",
  ".admin-page .community-announcements",
  ".admin-page .section-order__list",
  ".admin-page .hook-workspace > section",
].join(", ");

function feedRole(el: HTMLElement): LensRole {
  if (el.classList.contains("app-header__topbar")) return "topbar";
  if (el.classList.contains("feed-sidebar")) return "sidebar";
  if (el.classList.contains("post-card") || el.classList.contains("dc-media-entry")) return "post";
  return "card";
}

function siteRole(el: HTMLElement): LensRole {
  if (el.classList.contains("auth-form-wrap")) return "hero";
  if (el.matches(SITE_TOPBAR_SELECTOR)) return "topbar";
  if (el.matches(SITE_SIDEBAR_SELECTOR)) return "sidebar";
  if (el.matches(SITE_POST_SELECTOR)) return "post";
  return "card";
}

// A neutral center preserves the text and photos underneath. Only the rounded
// outer bevel pulls pixels inward along the edge normal, like curved glass.
function bevelMap(width: number, height: number, radius: number, profile: LensProfile) {
  const canvas = document.createElement("canvas");
  const w = (canvas.width = Math.min(profile.maxCanvasW, Math.max(16, Math.ceil(width / 2))));
  const h = (canvas.height = Math.min(profile.maxCanvasH, Math.max(16, Math.ceil(height / 2))));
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

// Preserve SourceGraphic alpha (0 0 0 1 0) so transparent backdrops never turn black during transitions.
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
    red: "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0",
    green: "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0",
    blue: "0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0",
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

function supportsSvgBackdrop() {
  return (
    typeof window !== "undefined" &&
    Boolean(window.ResizeObserver) &&
    /Chrom(e|ium)\//.test(navigator.userAgent) &&
    CSS.supports("backdrop-filter", "url(#lens)")
  );
}

interface LensEngineOptions {
  observeRoot: HTMLElement;
  queryTargets: () => HTMLElement[];
  resolveRole: (el: HTMLElement) => LensRole;
  prefix: string;
  maxArea?: number;
  attributeFilter?: string[];
}

function mountLensEngine({
  observeRoot,
  queryTargets,
  resolveRole,
  prefix,
  maxArea = 2800000,
  attributeFilter = ["data-material"],
}: LensEngineOptions) {
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.setAttribute("aria-hidden", "true");
  svg.style.position = "absolute";
  svg.style.pointerEvents = "none";
  document.body.append(svg);

  // Quantized filter cache: cards with matching width/height buckets share one SVG filter & bevel map.
  // Lenses stay statically attached (never toggled during scroll) so Chromium's compositor never
  // destroys/re-rasterizes card layers or produces blank scroll tiles when scrolling up or down.
  const cache = new Map<string, string>();
  const tracked = new Set<HTMLElement>();
  let mutationFrame = 0;
  let resizeFrame = 0;
  const pendingResize = new Set<HTMLElement>();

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
    if (!w || !h || w * h > maxArea) {
      clearLens(el);
      return;
    }
    const role = resolveRole(el);
    const profile = PROFILES[role];
    const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
    const step = profile.quantizeStep;
    const qw = step > 0 ? Math.max(step, Math.round(w / step) * step) : Math.round(w);
    const qh =
      step > 0
        ? h < 140
          ? Math.max(16, Math.round(h / 16) * 16)
          : Math.max(step, Math.round(h / step) * step)
        : Math.round(h);
    const qr = step > 0 ? Math.round(radius / 4) * 4 : Math.round(radius);
    const key = `${role}:${qw}x${qh}:${qr}`;

    let id = cache.get(key);
    if (!id) {
      const map = bevelMap(qw, qh, qr, profile);
      if (!map) return;
      id = `${prefix}-${++serial}`;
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
      pendingResize.add(target as HTMLElement);
    }
    if (resizeFrame) return;
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0;
      pendingResize.forEach((el) => {
        if (tracked.has(el)) applyLens(el);
      });
      pendingResize.clear();
    });
  });

  const syncTargets = () => {
    const current = new Set(queryTargets());
    for (const el of Array.from(tracked)) {
      if (!current.has(el) || !el.isConnected) {
        resizeObserver.unobserve(el);
        tracked.delete(el);
        pendingResize.delete(el);
        clearLens(el);
      }
    }
    current.forEach((el) => {
      if (tracked.has(el)) return;
      tracked.add(el);
      applyLens(el);
      resizeObserver.observe(el);
    });
  };

  syncTargets();

  const mutationObserver = new MutationObserver(() => {
    if (mutationFrame) return;
    mutationFrame = requestAnimationFrame(() => {
      mutationFrame = 0;
      syncTargets();
    });
  });
  mutationObserver.observe(observeRoot, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter,
  });

  return () => {
    cancelAnimationFrame(mutationFrame);
    cancelAnimationFrame(resizeFrame);
    pendingResize.clear();
    mutationObserver.disconnect();
    resizeObserver.disconnect();
    tracked.forEach((el) => clearLens(el));
    tracked.clear();
    cache.clear();
    svg.remove();
  };
}

function setGlint(el: HTMLElement, clientX: number, clientY: number) {
  const rect = el.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const x = ((clientX - rect.left) / rect.width) * 100;
  const y = ((clientY - rect.top) / rect.height) * 100;
  el.style.setProperty("--glint-x", Math.max(4, Math.min(96, x)).toFixed(1) + "%");
  el.style.setProperty("--glint-y", Math.max(3, Math.min(97, y)).toFixed(1) + "%");
}

function clearGlint(el: HTMLElement | null) {
  if (!el) return;
  el.style.removeProperty("--glint-x");
  el.style.removeProperty("--glint-y");
}

export function useRefraction(root: RefObject<HTMLDivElement>, active: boolean, layout: string) {
  const desktop = useMediaQuery("(min-width: 901px) and (pointer: fine)");
  const still = useMediaQuery("(prefers-reduced-motion: reduce)");

  useEffect(() => {
    const shell = root.current;
    if (!shell || !active || !desktop || still) return;
    const panels = shell.querySelectorAll<HTMLElement>(FEED_PERSISTENT_SELECTOR);
    let activeCard: HTMLElement | null = null;
    let frame = 0;

    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const hovered = e.target instanceof Element ? e.target.closest<HTMLElement>(FEED_HOVER_GLINT_SELECTOR) : null;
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
    if (!shell || !active || !desktop || !supportsSvgBackdrop()) return;
    const feedMain = shell.querySelector<HTMLElement>(".feed-main") ?? shell;
    return mountLensEngine({
      observeRoot: feedMain,
      queryTargets: () => Array.from(shell.querySelectorAll<HTMLElement>(FEED_ALL_TARGETS_SELECTOR)),
      resolveRole: feedRole,
      prefix: "feed-lens",
      maxArea: 2400000,
    });
  }, [root, active, desktop, layout]);
}

function isEligibleSiteTarget(el: HTMLElement) {
  if (el.closest(".feed-shell, .dc-editor, .dc-preview-shell")) return false;
  if (el.closest(".dc-route--custom:not(.dc-route--liquid)")) return false;
  if (el.classList.contains("management-panel") && (el.closest(".admin-frame") || el.parentElement?.closest(".management-panel"))) return false;
  if (el.classList.contains("comment-editor") && el.closest(".live-special-panel, .special-panel")) return false;
  const policyCard = el.closest(".policy-surface, .policy-header");
  if (policyCard && policyCard !== el) return false;
  if (el.classList.contains("management-form") && el.closest(".policy-surface, .hook-workspace, .management-list")) return false;
  if (el.classList.contains("page-state") && el.closest(".social-panel, .management-panel, .channel-pane, .drive-content, .admin-main, .review-queue, .review-reading, .publish-sheet")) return false;
  const page = el.closest(".taro_page");
  if (page) {
    if (!page.classList.contains("taro_page_show")) return false;
    const shown = document.querySelectorAll(".taro_router > .taro_page.taro_page_show");
    if (shown.length > 1 && page !== shown[shown.length - 1]) return false;
  }
  return true;
}

export function useDecorationPreviewRefraction(
  root: RefObject<HTMLDivElement>,
  active: boolean,
  layout: string,
) {
  const desktop = useMediaQuery("(min-width: 901px) and (pointer: fine)");

  useEffect(() => {
    const container = root.current;
    if (!container || !active || !desktop || !supportsSvgBackdrop()) return;
    return mountLensEngine({
      observeRoot: container,
      queryTargets: () => Array.from(container.querySelectorAll<HTMLElement>(FEED_CARD_SELECTOR)),
      resolveRole: feedRole,
      prefix: "dc-preview-lens",
      maxArea: 2400000,
    });
  }, [root, active, desktop, layout]);
}

export function useSiteRefraction(active: boolean) {
  const desktop = useMediaQuery("(min-width: 901px) and (pointer: fine)");
  const still = useMediaQuery("(prefers-reduced-motion: reduce)");

  useEffect(() => {
    if (!active || !desktop || !supportsSvgBackdrop()) {
      delete document.documentElement.dataset.svgRefraction;
      return;
    }
    document.documentElement.dataset.svgRefraction = "1";
    return () => {
      delete document.documentElement.dataset.svgRefraction;
    };
  }, [active, desktop]);

  useEffect(() => {
    if (!active || !desktop || still) return;
    let activeCard: HTMLElement | null = null;
    let frame = 0;

    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const target = e.target instanceof Element ? e.target.closest<HTMLElement>(SITE_HOVER_GLINT_SELECTOR) : null;
      const hovered = target && isEligibleSiteTarget(target) ? target : null;
      const { clientX, clientY } = e;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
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

    document.addEventListener("pointermove", move, { passive: true });
    document.addEventListener("pointerleave", leave, { passive: true });
    return () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerleave", leave);
      cancelAnimationFrame(frame);
      clearGlint(activeCard);
    };
  }, [active, desktop, still]);

  useEffect(() => {
    if (!active || !desktop || !supportsSvgBackdrop()) return;
    const router = document.querySelector<HTMLElement>(".taro_router") ?? document.body;
    return mountLensEngine({
      observeRoot: router,
      queryTargets: () =>
        Array.from(router.querySelectorAll<HTMLElement>(SITE_ALL_TARGETS_SELECTOR)).filter(isEligibleSiteTarget),
      resolveRole: siteRole,
      prefix: "site-lens",
      maxArea: 3200000,
      attributeFilter: ["class"],
    });
  }, [active, desktop]);
}
