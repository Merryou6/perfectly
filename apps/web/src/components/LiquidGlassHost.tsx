import { useEffect } from "react";
import { useMediaQuery } from "@/decoration/Surface";
import { useWallpaperStore } from "@/store/wallpaper";
import { useSiteRefraction } from "@/pages/feed/useRefraction";
import "@/styles/liquid-glass.css";

export function LiquidGlassHost() {
  const wallpaper = useWallpaperStore((state) => state.wallpaper);
  const solid = useMediaQuery("(prefers-reduced-transparency: reduce), (forced-colors: active)");
  const showWallpaper = wallpaper !== "plain" && !solid;
  const activeWallpaper = showWallpaper ? wallpaper : "plain";

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.siteWallpaper = activeWallpaper;
    return () => {
      delete root.dataset.siteWallpaper;
    };
  }, [activeWallpaper]);

  useSiteRefraction(showWallpaper);

  if (!showWallpaper) return null;
  return <div className="site-wallpaper" data-wallpaper={activeWallpaper} aria-hidden="true" />;
}
