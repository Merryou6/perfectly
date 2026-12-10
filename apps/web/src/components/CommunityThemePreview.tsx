import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { themeApi, type LiveTheme } from "@/services/customization";
import "./community-theme.css";

export function useLiveTheme(id: number | undefined, revision: number) {
  const [current, setCurrent] = useState<{ id: number; theme: LiveTheme }>();
  useEffect(() => {
    if (__MOCK_MODE__ || id === undefined) return;
    const controller = new AbortController();
    void themeApi.get(id, controller.signal).then((theme) => {
      if (!controller.signal.aborted) setCurrent({ id, theme });
    }, () => { if (!controller.signal.aborted) setCurrent(undefined); });
    return () => controller.abort();
  }, [id, revision]);
  return current?.id === id ? current?.theme : undefined;
}

export function themeAppearance(theme?: LiveTheme) {
  const route = theme?.backgroundUrl;
  const image = route && /^\/api\/v1\/files\/[a-f\d-]+\/content$/i.test(route)
    ? __API_BASE__.replace(/\/$/, "") + route.slice("/api/v1".length) : null;
  return {
    className: theme ? "community-theme" : "",
    "data-theme-mode": theme?.mode.toLowerCase(),
    style: theme ? {
      "--community-theme-accent": theme.accentColor,
      ...(image ? { "--community-theme-image": `url("${image}")` } : {}),
    } as CSSProperties : undefined,
  };
}

export function CommunityThemePreview({ theme, children }: { theme: LiveTheme; children: ReactNode }) {
  return <div {...themeAppearance(theme)}>{children}</div>;
}
