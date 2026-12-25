import { create } from "zustand";

export const WALLPAPER_CHOICES = {
  lake: "晓湖",
  tide: "潮汐",
  dune: "沙丘",
  ribbon: "流光",
  plain: "纯色",
} as const;

export type Wallpaper = keyof typeof WALLPAPER_CHOICES;

const PREFERENCE_KEY = "perfectly.feed.wallpaper.v1";

function readInitialWallpaper(): Wallpaper {
  try {
    const saved = localStorage.getItem(PREFERENCE_KEY);
    if (saved && Object.prototype.hasOwnProperty.call(WALLPAPER_CHOICES, saved)) {
      return saved as Wallpaper;
    }
  } catch {
    /* Private browsing may disable storage. */
  }
  return "lake";
}

interface WallpaperStore {
  wallpaper: Wallpaper;
  setWallpaper: (next: Wallpaper) => void;
}

export const useWallpaperStore = create<WallpaperStore>((set) => ({
  wallpaper: readInitialWallpaper(),
  setWallpaper: (next) => {
    set({ wallpaper: next });
    try {
      localStorage.setItem(PREFERENCE_KEY, next);
    } catch {
      /* Session only. */
    }
  },
}));
