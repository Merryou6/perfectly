import { useState } from "react";
import { Check, Image as Picture } from "lucide-react";
import "./wallpaper.css";

const choices = { lake: "晓湖", tide: "潮汐", dune: "沙丘", ribbon: "流光", plain: "纯色" };
type Wallpaper = keyof typeof choices;
const preference = "perfectly.feed.wallpaper.v1";

export function useWallpaper() {
  const [wallpaper, select] = useState<Wallpaper>(() => {
    try {
      const saved = localStorage.getItem(preference);
      if (saved && Object.prototype.hasOwnProperty.call(choices, saved)) return saved as Wallpaper;
    } catch { /* Private browsing may disable storage. */ }
    return "lake";
  });
  const picker = <div className="wallpaper-picker" role="group" aria-label="社区壁纸">
    <span><Picture size={15} aria-hidden="true" />壁纸</span>
    {(Object.keys(choices) as Wallpaper[]).map(key =>
      <button key={key} type="button" data-swatch={key} aria-label={choices[key]} title={choices[key]}
        aria-pressed={wallpaper === key} onClick={() => {
          select(key);
          try { localStorage.setItem(preference, key); } catch { /* Session only. */ }
        }}>
        {wallpaper === key && <Check size={14} strokeWidth={3} aria-hidden="true" />}
      </button>)}
  </div>;
  return { wallpaper, picker };
}
