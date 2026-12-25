import type { DecorationTheme } from "@perfectly/contracts";
import { blend, contrast, readable } from "@perfectly/contracts/decoration-colors";

const neutral = "#f8fafc";
const neutralAccent = "#245da8";

function inkOn(background: string) {
  if (contrast("#101824",background) >= 4.5) return "#101824";
  return contrast("#ffffff",background) >= 4.5 ? "#ffffff" : "#000000";
}

export function navigationColors(theme?: Pick<DecorationTheme,"navigationTintPercent" | "primary">) {
  const ratio = theme ? (theme.navigationTintPercent ?? 42)/100 : 0;
  const primary = theme?.primary ?? neutralAccent;
  const surface = blend(neutral,primary,ratio);
  const ink = inkOn(surface);
  const sameTone = ink === "#ffffff" ? "#000000" : "#ffffff";
  const nearExtreme = contrast(surface,sameTone) < 1.15;
  const controlBase = nearExtreme ? ink : sameTone;
  const fill = blend(surface,controlBase,nearExtreme ? .06 : .22);
  const hover = blend(surface,controlBase,nearExtreme ? .12 : .38);
  const selected = blend(surface,controlBase,nearExtreme ? .17 : .46);
  const mark = blend(surface,controlBase,nearExtreme ? .21 : .55);
  const accent = readable(blend(neutralAccent,primary,ratio),surface);
  return {
    "--dc-nav-surface":surface,
    "--dc-nav-line":blend(surface,ink,.23),
    "--dc-nav-ink":ink,
    "--dc-nav-muted":readable(blend(ink,surface,.23),surface),
    "--dc-nav-accent":accent,
    "--dc-nav-on-accent":inkOn(accent),
    "--dc-nav-fill":fill,
    "--dc-nav-hover":hover,
    "--dc-nav-selected":selected,
    "--dc-nav-selected-ink":inkOn(selected),
    "--dc-nav-mark":mark,
  };
}
