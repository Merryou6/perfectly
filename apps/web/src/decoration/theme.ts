import type { CSSProperties } from "react";
import type { DecorationTheme, DecorationToken } from "@perfectly/contracts";
import { blend, contrast, readable } from "./palette";

export const tokenNames: Record<DecorationToken,string> = {
  heading: "标题", text: "正文", muted: "次要文字", link: "链接", surface: "面板", raised: "浮层", divider: "分隔线", border: "边框",
  hover: "悬停", pressed: "按压", focus: "焦点", selected: "选中背景", selectedText: "选中文字", buttonText: "按钮文字",
  pinned: "置顶", featured: "精华", author: "楼主", admin: "管理员", tag: "标签",
};
export function themeColors(theme: DecorationTheme, systemDark: boolean) {
  const dark = theme.mode === "SYSTEM" ? systemDark : theme.mode === "DARK";
  const overrides = dark ? theme.dark : theme.light;
  const base = dark ? "#16181b" : "#ffffff";
  const adjust = (color: string) => (contrast(color,"#ffffff") > 4.5) === dark ? color : blend(base,color,0.1);
  const panel = overrides.surface ?? adjust(theme.panel);
  const background = blend(adjust(theme.background), theme.secondary, theme.tint / 500);
  const accent = readable(blend(theme.primary, theme.text, Math.max(0, 100 - theme.intensity) / 400), panel, 3);
  const ink = readable(theme.text,panel);
  const selected = overrides.selected ?? blend(panel, accent, 0.13);
  const automatic: Record<DecorationToken,string> = {
    heading: ink, text: ink, muted: readable(blend(ink, panel, 0.4),panel), link: readable(accent,panel), surface: panel,
    raised: blend(panel,base,0.35), divider: blend(panel,ink,0.15), border: blend(panel,ink,0.32), hover: blend(panel,accent,0.06),
    pressed: blend(panel,accent,0.19), focus: readable(accent,panel,3), selected, selectedText: readable(accent,selected),
    buttonText: readable("#ffffff",accent), pinned: theme.secondary, featured: theme.secondary, author: accent, admin: theme.secondary,
    tag: readable(theme.secondary,panel),
  };
  const tokens = { ...automatic, ...overrides };
  const problems: { token: DecorationToken; from: string; to: string; ratio: number }[] = [];
  function guard(token: DecorationToken, bg: string, min = 4.5) {
    const from = tokens[token];
    if (contrast(from,bg) >= min) return;
    const to = readable(from,bg,min);
    if (overrides[token]) problems.push({token,from,to,ratio:contrast(from,bg)});
    tokens[token] = to;
  }
  guard("buttonText",accent); guard("selectedText",selected); guard("focus", panel,3);
  for (const field of ["text","heading","muted","link","tag","author","admin","pinned","featured"] as const) guard(field,panel);
  return { dark, tokens, accent, background, problems };
}
export function themeStyles(theme: DecorationTheme, systemDark: boolean): CSSProperties {
  const { tokens:c, accent, background, dark } = themeColors(theme,systemDark);
  const radius = { round: "9px", square: "2px", pill: "999px" };
  return {
    ...Object.fromEntries(Object.entries(c).map(([k,v]) => ["--dc-"+k,v])),
    "--bg": background, "--bg-elevated": c.surface, "--bg-hover": c.hover, "--bg-inset": c.hover,
    "--fill": c.hover, "--fill-2": c.hover, "--fill-press": c.pressed, "--label": c.heading, "--label-body":c.text,
    "--label-2":c.muted, "--label-3":c.muted, "--sep":c.divider, "--sep-strong":c.border, "--accent":accent,
    "--accent-text":c.link, "--accent-tint":c.selected, "--accent-tint-2":c.pressed, "--on-accent":c.buttonText,
    "--accent-hover":blend(accent,c.buttonText === "#ffffff" ? "#000000" : "#ffffff",0.09),
    "--ink":c.heading, "--muted":c.muted, "--line":c.divider, "--paper":c.surface, "--canvas":background,
    "--green":accent,"--green-soft":c.selected,"--green-600":c.link,"--av":c.selected,"--av-ink":c.selectedText,
    "--r-card":theme.radius+"px", "--r-group":theme.radius+"px", "--r-ctl":radius[theme.button], "--r-field":radius[theme.button],
    "--dc-tag-radius":radius[theme.tag], "--dc-width":theme.width+"px", "--dc-gap":theme.gap+"px",
    "--dc-border":theme.border+"px", "--dc-shadow":"0 5px 19px rgb(0 0 0 / "+ theme.shadow+"%)",
    "--dc-opacity":Math.max(theme.opacity,88)+"%", "--dc-glass":theme.glass+"px",
    "--dc-pad":({ compact: "10px",normal:"16px",relaxed:"24px" })[theme.density],
    "--font-sans":theme.font === "serif" ? '"Songti SC", "SimSun", serif' : theme.font === "sans" ? '"Segoe UI", "Microsoft YaHei", sans-serif' : 'system-ui, sans-serif',
    colorScheme: dark ? "dark" : "light", fontFamily: "var(--font-sans)", fontWeight:theme.weight,
    fontSize:theme.fontSize+"px", lineHeight:theme.lineHeight, color: c.text,
  } as CSSProperties;
}
export function navigationStyles(theme?: DecorationTheme): CSSProperties {
  if (!theme) return {};
  const light = blend("#ffffff",theme.primary,0.055);
  const accent = readable(theme.primary,light);
  return { "--dc-nav-bg": light, "--dc-nav-ink": blend("#111111",accent,0.28), "--dc-nav-accent":accent,
    "--dc-nav-selected":blend("#ffffff",accent,0.12), "--dc-nav-mark":blend("#ffffff",accent,0.19) } as CSSProperties;
}
