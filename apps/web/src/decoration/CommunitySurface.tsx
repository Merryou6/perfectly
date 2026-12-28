import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { useDidShow, useDidHide } from "@tarojs/taro";
import type { DecorationAppearance } from "@perfectly/contracts";
import { classicDecoration } from "@perfectly/contracts/decoration-policy";
import { useAuthStore } from "@/store/auth";
import { isBuiltinWallpaper, useWallpaperStore } from "@/store/wallpaper";
import { decorationApi } from "@/services/decoration";
import { isSharedWallpaperScene, Surface, useMediaQuery } from "./Surface";

export function usePublishedAppearance(id?: number, section?: number, revision = 0) {
  const token = useAuthStore((state) => state.token);
  const [current, set] = useState<{ token: string; appearance: DecorationAppearance }>();
  useEffect(() => {
    if (!id || !token) return;
    const abort = new AbortController();
    void decorationApi(id).appearance(section, abort.signal).then((appearance) => {
      if (!abort.signal.aborted) set({ token, appearance });
    }, () => {
      if (!abort.signal.aborted) set(undefined);
    });
    return () => abort.abort();
  }, [id, token, revision, section]);
  return current?.token === token && current.appearance.communityId === id ? current.appearance : undefined;
}

export function postTemplateProps(appearance?: Pick<DecorationAppearance, "postDefaults" | "sectionOverrides">, section?: number) {
  const rules = { ...appearance?.postDefaults, ...(section && appearance?.sectionOverrides[section] || {}) };
  const style = {
    "--dc-article-width": rules.width ? rules.width + "px" : undefined,
    "--dc-media-height": rules.mediaHeight ? rules.mediaHeight + "px" : undefined,
  } as CSSProperties;
  return { "data-detail": rules.detail ?? "modern", "data-density": rules.density, "data-author": rules.showAuthor, style };
}

const defaults = classicDecoration();

export function CommunitySurface({ children, id, section, detail = false }: {
  children: ReactNode;
  id?: number;
  section?: number;
  detail?: boolean;
}) {
  const [visible, setVisible] = useState(true);
  useDidShow(() => setVisible(true));
  useDidHide(() => setVisible(false));
  const mobile = useMediaQuery("(max-width:640px)");
  const solid = useMediaQuery("(prefers-reduced-transparency: reduce), (forced-colors: active)");
  const wallpaper = useWallpaperStore((state) => state.wallpaper);
  const setCommunityWallpaper = useWallpaperStore((state) => state.setCommunityWallpaper);
  const appearance = usePublishedAppearance(visible ? id : undefined, section);
  // Published community decorations retain their own artwork and material choices,
  // and enable Liquid Glass automatically when theme.glass > 0 or under legacy default in non-plain mode.
  const custom = Boolean(appearance && appearance.versionId !== null);
  const legacyLiquid = custom && wallpaper !== "plain" && !solid && appearance?.theme.glass === 0 && appearance?.theme.opacity === 100;
  const customLiquid = custom && !solid && ((appearance?.theme.glass ?? 0) > 0 || legacyLiquid);
  const publishedBuiltin = custom && isBuiltinWallpaper(appearance?.background.media?.builtin)
    ? appearance!.background.media!.builtin
    : null;
  const sharedWallpaper = Boolean(
    visible && customLiquid && publishedBuiltin && wallpaper !== "plain" && appearance && isSharedWallpaperScene(appearance.background),
  );
  useEffect(() => {
    if (!visible) return;
    setCommunityWallpaper(sharedWallpaper ? publishedBuiltin : null);
    return () => setCommunityWallpaper(null);
  }, [visible, sharedWallpaper, publishedBuiltin, setCommunityWallpaper]);
  const glass = !custom && wallpaper !== "plain" && !solid;
  const resolved = appearance ?? defaults;
  const surfaceAppearance = glass
    ? { ...resolved, theme: { ...resolved.theme, mode: "LIGHT" as const } }
    : resolved;
  const routeClass = custom
    ? customLiquid
      ? "dc-route dc-route--custom dc-route--liquid"
      : "dc-route dc-route--custom"
    : "dc-route dc-route--glass";
  return (
    <Surface
      appearance={surfaceAppearance}
      active={visible && custom}
      mobile={mobile}
      sharedWallpaper={sharedWallpaper}
      legacyLiquidGlass={legacyLiquid}
      extraClass={routeClass}
    >
      <div {...(detail ? postTemplateProps(appearance, section) : {})}>{children}</div>
    </Surface>
  );
}
