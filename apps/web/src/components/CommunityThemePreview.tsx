import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { themeApi, type LiveTheme } from "@/services/customization";
import { useCommunityFileUrl } from "./media/useCommunityFileUrl";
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

export function useThemeAppearance(theme?: LiveTheme, manage = false) {
  const image = useCommunityFileUrl(theme?.backgroundFileId ?? undefined, manage);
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
  return <div {...useThemeAppearance(theme, true)}>{children}</div>;
}
