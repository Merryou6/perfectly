import { useEffect } from "react";
import { useMediaQuery } from "@/decoration/Surface";
import { useWallpaperStore } from "@/store/wallpaper";
import { useSiteRefraction } from "@/pages/feed/useRefraction";
import "@/styles/liquid-glass.css";

export function LiquidGlassHost() {
  const wallpaper = useWallpaperStore((state) => state.wallpaper);
  const communityWallpaper = useWallpaperStore((state) => state.communityWallpaper);
  const solid = useMediaQuery("(prefers-reduced-transparency: reduce), (forced-colors: active)");
  const resolved = wallpaper === "plain" ? "plain" : (communityWallpaper ?? wallpaper);
  const showWallpaper = resolved !== "plain" && !solid;
  const activeWallpaper = showWallpaper ? resolved : "plain";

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
