import type { CSSProperties } from "react";
import type { DecorationBlock, DecorationTheme, DecorationToken } from "@perfectly/contracts";
import { classicDecoration, decorationRanges } from "@perfectly/contracts/decoration-policy";
import { blend, themeColors } from '@perfectly/contracts/decoration-colors';
export { themeColors };

const defaults = classicDecoration().theme;

export const tokenNames: Record<DecorationToken,string> = {
  heading: "标题", text: "正文", muted: "次要文字", link: "链接", surface: "面板", raised: "浮层", divider: "分隔线", border: "边框",
  hover: "悬停", pressed: "按压", focus: "焦点", selected: "选中背景", selectedText: "选中文字", buttonText: "按钮文字",
  pinned: "置顶", featured: "精华", author: "楼主", admin: "管理员", tag: "标签",
};
export function blockGlass(theme: DecorationTheme, block: DecorationBlock) {
  const legacyDefault = theme.opacity === 100 && theme.glass === 0;
  return {
    opacity: block.glassOpacity ?? (legacyDefault ? 52 : theme.opacity),
    blur: block.glassBlur ?? (legacyDefault ? 16 : Math.min(theme.glass, decorationRanges.glassBlur[1])),
  };
}

export function themeStyles(theme: DecorationTheme, systemDark: boolean): CSSProperties {
  const { tokens:c, accent, background, dark } = themeColors(theme,systemDark);
  const neutral = !dark && theme.background === defaults.background &&
    theme.tint === defaults.tint && theme.secondary === defaults.secondary;
  const canvas = neutral ? "var(--feed-canvas, " + background + ")" : background;
  const divider = neutral && !theme.light.divider && c.surface === defaults.panel
    ? "var(--feed-line, " + c.divider + ")" : c.divider;
  const shadow = "0 5px 19px rgb(0 0 0 / " + theme.shadow + "%)";
  const radius = { round: "9px", square: "2px", pill: "999px" };
  return {
    ...Object.fromEntries(Object.entries(c).map(([k,v]) => ["--dc-"+k,v])),
    "--bg": canvas, "--bg-elevated": c.surface, "--bg-hover": c.hover, "--bg-inset": c.hover,
    "--fill": c.hover, "--fill-2": c.hover, "--fill-press": c.pressed, "--label": c.heading, "--label-body":c.text,
    "--label-2":c.muted, "--label-3":c.muted, "--sep":divider, "--sep-strong":c.border, "--accent":accent,
    "--accent-text":c.link, "--accent-tint":c.selected, "--accent-tint-2":c.pressed, "--on-accent":c.buttonText,
    "--accent-hover":blend(accent,c.buttonText === "#ffffff" ? "#000000" : "#ffffff",0.09),
    "--ink":c.heading, "--muted":c.muted, "--line":c.divider, "--paper":c.surface, "--canvas":canvas,
    "--green":accent,"--green-soft":c.selected,"--green-600":c.link,"--av":c.selected,"--av-ink":c.selectedText,
    "--r-card":theme.radius+"px", "--r-group":theme.radius+"px", "--r-ctl":radius[theme.button], "--r-field":radius[theme.button],
    "--dc-tag-radius":radius[theme.tag], "--dc-width":theme.width+"px", "--dc-gap":theme.gap+"px",
    "--dc-border":theme.border+"px", "--dc-shadow":theme.shadow === defaults.shadow ? "var(--feed-shadow, " + shadow + ")" : shadow,
    "--dc-pad":({ compact: "10px",normal:"16px",relaxed:"24px" })[theme.density],
    "--dc-theme-glass":Math.min(theme.glass, decorationRanges.glassBlur[1])+"px",
    "--dc-theme-opacity":Math.min(92, Math.max(12, theme.opacity === 100 && theme.glass > 0 ? (dark ? 48 : 34) : theme.opacity))+"%",
    "--font-sans":theme.font === "serif" ? '"Songti SC", "SimSun", serif' : theme.font === "sans" ? '"Segoe UI", "Microsoft YaHei", sans-serif' : 'system-ui, sans-serif',
    colorScheme: dark ? "dark" : "light", fontFamily: "var(--font-sans)", fontWeight:theme.weight,
    fontSize:theme.fontSize+"px", lineHeight:theme.lineHeight, color: c.text,
  } as CSSProperties;
}
