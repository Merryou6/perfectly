import { usePublishedAppearance } from "@/decoration/CommunitySurface";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { themeApi, type LiveTheme } from "@/services/customization";
import { useCommunityFileUrl } from "./media/useCommunityFileUrl";
import "./community-theme.css";

export function useLiveTheme(id: number | undefined, revision: number) {
  const appearance=usePublishedAppearance(id,undefined,revision);
  return appearance ? {accentColor:appearance.theme.primary,mode:appearance.theme.mode,backgroundFileId:appearance.background.media?.fileId??null,backgroundUrl:null} : undefined;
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
