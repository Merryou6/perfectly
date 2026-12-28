import { Check, Image as Picture } from "lucide-react";
import { useWallpaperStore, WALLPAPER_CHOICES, type Wallpaper } from "@/store/wallpaper";
import "./wallpaper.css";

export function useWallpaper() {
  const wallpaper = useWallpaperStore((state) => state.wallpaper);
  const select = useWallpaperStore((state) => state.setWallpaper);
  const picker = (
    <div className="wallpaper-picker" role="group" aria-label="社区壁纸">
      <span>
        <Picture size={15} aria-hidden="true" />
        壁纸
      </span>
      {(Object.keys(WALLPAPER_CHOICES) as Wallpaper[]).map((key) => (
        <button
          key={key}
          type="button"
          data-swatch={key}
          aria-label={WALLPAPER_CHOICES[key]}
          title={WALLPAPER_CHOICES[key]}
          aria-pressed={wallpaper === key}
          onClick={() => select(key)}
        >
          {wallpaper === key && <Check size={14} strokeWidth={3} aria-hidden="true" />}
        </button>
      ))}
    </div>
  );
  return { wallpaper, picker };
}
