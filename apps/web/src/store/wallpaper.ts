import { create } from "zustand";

export const WALLPAPER_CHOICES = {
  lake: "晓湖",
  tide: "潮汐",
  dune: "沙丘",
  ribbon: "流光",
  plain: "纯色",
} as const;

export type Wallpaper = keyof typeof WALLPAPER_CHOICES;
export type BuiltinWallpaper = Exclude<Wallpaper, "plain">;

export function isBuiltinWallpaper(value: unknown): value is BuiltinWallpaper {
  return value === "lake" || value === "tide" || value === "dune" || value === "ribbon";
}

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
  communityWallpaper: BuiltinWallpaper | null;
  setWallpaper: (next: Wallpaper) => void;
  setCommunityWallpaper: (next: BuiltinWallpaper | null) => void;
}

export const useWallpaperStore = create<WallpaperStore>((set) => ({
  wallpaper: readInitialWallpaper(),
  communityWallpaper: null,
  setWallpaper: (next) => {
    set({ wallpaper: next });
    try {
      localStorage.setItem(PREFERENCE_KEY, next);
    } catch {
      /* Session only. */
    }
  },
  setCommunityWallpaper: (next) =>
    set((state) => (state.communityWallpaper === next ? state : { communityWallpaper: next })),
}));
