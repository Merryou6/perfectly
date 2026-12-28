import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { AssetRef, DecorationAppearance, DecorationBackground, DecorationAssetSource } from "@perfectly/contracts";
import { useCommunityFileUrl } from "@/components/media/useCommunityFileUrl";
import { isBuiltinWallpaper } from "@/store/wallpaper";
import lakeWallpaper from "@/pages/feed/wallpapers/lake.jpg";
import tideWallpaper from "@/pages/feed/wallpapers/tide.svg";
import duneWallpaper from "@/pages/feed/wallpapers/dune.svg";
import ribbonWallpaper from "@/pages/feed/wallpapers/ribbon.svg";
import { themeColors, themeStyles } from "./theme";
import "./surface.css";

function fadeMask(fade:DecorationBackground["fade"]) {
  switch (fade) {
    case "top": return "linear-gradient(transparent, black 45%)";
    case "bottom": return "linear-gradient(black 55%, transparent)";
    case "sides": return "linear-gradient(90deg, transparent, black 25% 75%, transparent)";
    case "radial": return "radial-gradient(ellipse farthest-corner, black 40%, transparent)";
  }
}

export function useMediaQuery(query: string) {
  const [matches,setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query);
    const change = () => setMatches(m.matches);
    m.addEventListener("change",change);
    change();
    return () => m.removeEventListener("change",change);
  },[query]);
  return matches;
}
export function useMotion(active = true) {
  const [visible,setVisible] = useState(!document.hidden);
  useEffect(() => {
    const change = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange",change);
    return () => document.removeEventListener("visibilitychange",change);
  },[]);
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  return active && visible && !reduced;
}
function artwork(art: string) {
  const color = art === "map" ? "#327768" : "#59616b";
  const body = art === "map" ?
    '<rect width="960" height="260" fill="#e3eee2"/><path stroke="#b3dccf" fill="none" stroke-width="38" d="M-12 75 Q190 225 410 150 T974 94"/>' +
    Array.from({length:20},(_,i)=>'<path d="M'+i*75+' 0l-120 260 M0 '+i*47+'l960 -120" stroke="#fff" fill="none" stroke-width="6"/>').join("")+
    '<path stroke="'+color+'" fill="none" stroke-dasharray="10 5" stroke-width="5" d="M315 295L410 115 571 94 660 197 786 108 869 64 982 150"/><g fill="#bb5722" stroke="white" stroke-width="4"><circle cx="571" cy="94" r="12"/><circle cx="660" cy="197" r="12"/><circle cx="869" cy="64" r="12"/></g>' :
    art === "sakura" ? '<path d="M965 8Q791 10 594 125Q720 72 754 0M825 36q-51 93-172 109" fill="none" stroke="#683d51" stroke-width="6"/>'+Array.from({length:62},(_,i)=>{
      const x = 590 + i*53 % 380, y = 116 - (x-590)*0.31+Math.sin(i)*42;
      return '<g transform="translate('+x+' '+y+') scale('+(0.45+i%7*0.14)+')">'+Array.from({length:5},(_,j)=>'<ellipse cx="0" cy="10" rx="8" ry="11" transform="rotate('+j*72+')" fill="'+["#eb8caf","#fec4d3","#fbced7"][i%3]+'"/>').join('')+'<circle r="4" fill="#ffe9be"/></g>';
    }).join('') : art === "film" ? '<rect width="960" height="260" fill="#292921"/><circle cx="761" cy="121" r="66" fill="#e7ad65"/><path d="M340 216l315-85 146 43 160-76v148H0" fill="#766556"/><path d="M0 230l480-65 127 46 353-70v119H0" fill="#3f4438"/>'+Array.from({length:39},(_,i)=>'<path stroke="#ddd4c4" stroke-width="13" d="M'+i*25+' 10v10 m0 220v10"/>').join('') : art === "tactical" ? '<rect width="960" height="260" fill="#111822"/>'+Array.from({length:50},(_,i)=>'<path stroke="'+(i===40?'#e99040':'#40516b')+'" stroke-width="'+(i%5?2:7)+'" d="M'+i*25+' 0l-180 260"/>').join('') : '<path stroke="'+color+'" opacity="0.18" stroke-width="1" d="'+Array.from({length:36},(_,i)=>'M0 '+i*14+'Q780 10 960 '+i*20).join(' ')+'"/>';
  return 'data:image/svg+xml;charset=UTF-8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 260" width="960" height="260">'+body+'</svg>');
}
const images: Record<string, string> = {
  ...Object.fromEntries(["map","classic","paper","tactical","film","sakura"].map(k=>[k,artwork(k)])),
  lake: lakeWallpaper,
  tide: tideWallpaper,
  dune: duneWallpaper,
  ribbon: ribbonWallpaper,
};
export function useAsset(asset?: DecorationAssetSource | null, manage = false, attempt = 0) {
  const url = useCommunityFileUrl(asset?.fileId, manage, attempt);
  return asset?.builtin ? images[asset.builtin] : url;
}
export function Picture({ asset, mobile, manage = false, animate = true, poster, samplePoster, decorative = false }: {
  asset?: AssetRef | null; mobile: boolean; manage?: boolean; animate?: boolean; poster?: AssetRef | null; samplePoster?:boolean; decorative?: boolean;
}) {
  const actual = mobile && asset?.mobile !== undefined ? asset.mobile : asset;
  const cover = !actual ? undefined : mobile && poster?.mobile !== undefined ? poster.mobile : poster;
  const [renewed,retry] = useState<string>();
  const [posterRetry,renewPoster] = useState<string>();
  const [missing,hidePoster] = useState<string>();
  const url = useAsset(actual,manage,actual?.fileId && renewed===actual.fileId ? 1 : 0);
  const posterUrl = useAsset(actual?.fileId && actual.kind==="VIDEO" ? cover : undefined,manage,cover?.fileId && posterRetry===cover.fileId ? 1 : 0);
  const fallback = posterUrl === missing ? null : posterUrl;
  const [failed,setFailed] = useState<string>();
  const ref = useRef<HTMLVideoElement>(null);
  const video = actual?.fileId && actual.kind === "VIDEO";
  const source = url && url !== failed && (!video || animate) ? url : video ? fallback : null;
  const unavailable = () => {
    if(source && source===url){
      if(actual?.fileId && renewed!==actual.fileId) retry(actual.fileId);
      else setFailed(source);
    } else if(source) {
      if(cover?.fileId && posterRetry!==cover.fileId) renewPoster(cover.fileId);
      else hidePoster(source);
    }
  };
  useEffect(() => {
    const el = ref.current;
    if (!el || !url || source !== url) return;
    let active = true;
    el.muted = true;
    void el.play().catch(error => {
      if (!active) return;
      if (error.name === "NotAllowedError") setFailed(url);
      else if (error.name !== "AbortError") unavailable();
    });
    return () => { active = false; el.pause(); el.removeAttribute("src"); el.load(); };
  },[url,source]);
  if (!source || !asset || !actual || source === failed) return null;
  const position = "calc("+(asset.x ?? 50)+"% + "+(asset.offsetX ?? 0)+"px) calc("+(asset.y ?? 50)+"% + "+(asset.offsetY ?? 0)+"px)";
  const style: CSSProperties = { objectFit: asset.fit === "original" ? "none" : asset.fit === "contain" ? "contain" : "cover", objectPosition:position,
    transform: asset.fit === "scale" ? "scale("+(asset.scale ?? 100)/100+")" : undefined };
  if (video && source === url) return <>{samplePoster && fallback && <img key={fallback} style={style} className="dc-picture dc-video-poster" src={fallback} alt=""/>}<video ref={ref} className="dc-picture" muted loop playsInline poster={samplePoster ? undefined : fallback ?? undefined} src={url!} style={style} tabIndex={-1} onError={unavailable} /></>;
  if (asset.fit === "tile") return <div className="dc-picture" style={{backgroundImage:'url("'+source+'")',backgroundPosition:position}}><img key={source} hidden alt="" src={source} onError={unavailable}/></div>;
  return <img key={source} className="dc-picture" style={style} alt={decorative ? "" : asset.alt ?? ""} src={source} onError={unavailable} loading="lazy" />;
}
function Particles({ bg }: { bg: DecorationBackground }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const {density,strength,speed,effect} = bg;
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const resize = () => {
      // The decoration may span a long feed. Keep the backing canvas bounded.
      const width=canvas.clientWidth, height=canvas.clientHeight;
      const scale=Math.min(1,4096/Math.max(1,width,height),Math.sqrt(2073600/Math.max(1,width*height)));
      canvas.width=Math.max(1,Math.round(width*scale)); canvas.height=Math.max(1,Math.round(height*scale));
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas); resize();
    let frame = 0;
    const draw = (ms: number) => {
      const t = ms * speed * 0.001;
      ctx.clearRect(0,0,canvas.width,canvas.height);
      ctx.fillStyle = effect === "snow" ? "white" : effect === "sakura" ? "#e9759c" : "#cca85a";
      ctx.globalAlpha = strength/100;
      for (let i=0;i<Math.min(100,density);i++) {
        const x = (i*253.17)%canvas.width + Math.sin(i+t)*20;
        const y = ((i*129.65+t*(18+i%38))%(canvas.height+10))-5;
        ctx.beginPath(); ctx.ellipse(x,y,1+i%3,effect === "sakura" ? 6 : 2, t+i,0,2*Math.PI); ctx.fill();
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(frame); observer.disconnect(); };
  },[density,strength,speed,effect]);
  return <canvas ref={ref} />;
}
export function isSharedWallpaperScene(bg: DecorationBackground, media?: AssetRef | null) {
  const effectiveMedia = media ?? bg.media;
  if (!effectiveMedia || !isBuiltinWallpaper(effectiveMedia.builtin) || effectiveMedia.mobile !== undefined) return false;
  if (effectiveMedia.fit && effectiveMedia.fit !== "cover") return false;
  if ((effectiveMedia.x ?? 50) !== 50 || (effectiveMedia.y ?? 50) !== 50 || (effectiveMedia.offsetX ?? 0) !== 0 || (effectiveMedia.offsetY ?? 0) !== 0) return false;
  return bg.fill === "solid" && bg.scroll === "fixed" && (!bg.fade || bg.fade === "none") &&
    bg.maskOpacity === 0 && bg.presence === 100 && bg.blur === 0 && bg.brightness === 100 && bg.saturation === 100 &&
    bg.effect === "none" && Object.values(bg.layers).every(layer => !layer);
}

export function DecorationBackdrop({ appearance, active = true }: {
  appearance: Pick<DecorationAppearance, "theme" | "background" | "template">;
  active?: boolean;
}) {
  const dark = useMediaQuery("(prefers-color-scheme: dark)");
  const mobile = useMediaQuery("(max-width:640px)");
  const forcedColors = useMediaQuery("(forced-colors: active)");
  const animate = useMotion(active && !forcedColors);
  if (!active || forcedColors) return null;
  const { theme, background: bg } = appearance;
  const { background: themeBg } = themeColors(theme, dark);
  const colors = bg.colors.join(",");
  const background = bg.fill === "solid" ? themeBg : bg.fill === "linear" ? "linear-gradient(" + bg.angle + "deg," + colors + ")" : "radial-gradient(" + colors + ")";
  const props = { mobile, animate, decorative: true };
  return (
    <div aria-hidden="true" className="dc-admin-backdrop" style={{ background }}>
      <div
        className="dc-back"
        style={{
          maskImage: fadeMask(bg.fade),
          opacity: bg.presence / 100,
          filter: "blur(" + bg.blur + "px) brightness(" + bg.brightness + "%) saturate(" + bg.saturation + "%)",
        }}
      >
        <Picture {...props} asset={bg.media} samplePoster poster={bg.poster} />
      </div>
      <div className="dc-mask" style={{ background: bg.mask, opacity: bg.maskOpacity / 100 }} />
      {Object.entries(bg.layers).map(([name, asset]) => (
        <div key={name} className={"dc-layer dc-layer-" + name}>
          <Picture {...props} asset={asset} />
        </div>
      ))}
    </div>
  );
}

export function Surface({ appearance, mobile, children, media, preview, active = true, extraClass = "", sharedWallpaper = false, legacyLiquidGlass = false }: {
  appearance: Pick<DecorationAppearance,"theme"|"background"|"template">; mobile:boolean; children:ReactNode; media?: AssetRef | null; preview?:boolean; active?:boolean; extraClass?:string; sharedWallpaper?:boolean; legacyLiquidGlass?:boolean;
}) {
  const dark = useMediaQuery("(prefers-color-scheme: dark)");
  const forcedColors=useMediaQuery("(forced-colors: active)");
  const reducedTransparency = useMediaQuery("(prefers-reduced-transparency: reduce)");
  const animate = useMotion(active && !forcedColors);
  const {theme,background:bg,template} = appearance;
  const resolvedDark = themeColors(theme, dark).dark;
  const isLegacyDefaultGlass = legacyLiquidGlass && theme.glass === 0 && theme.opacity === 100;
  const liquidGlass = (theme.glass > 0 || isLegacyDefaultGlass) && !forcedColors && !reducedTransparency;
  const effectiveMedia = media ?? bg.media;
  const wallpaperKey = effectiveMedia && isBuiltinWallpaper(effectiveMedia.builtin) ? effectiveMedia.builtin : undefined;
  const reuseGlobalScene = sharedWallpaper && !preview && !!wallpaperKey && isSharedWallpaperScene(bg, media);
  const colors = bg.colors.join(",");
  const props = { mobile, manage:preview, animate, decorative:true };
  const background = reuseGlobalScene ? "transparent" : bg.fill === "solid" ? "var(--bg)" : bg.fill === "linear" ? "linear-gradient("+bg.angle+"deg,"+colors+")" : "radial-gradient("+colors+")";
  const resolvedStyle = isLegacyDefaultGlass
    ? { ...themeStyles(theme, dark), "--dc-theme-glass": "20px", "--dc-theme-opacity": resolvedDark ? "56%" : "38%", background } as CSSProperties
    : { ...themeStyles(theme, dark), background };
  const resolvedScroll = !animate
    ? (bg.scroll === "parallax" ? "fixed" : bg.scroll)
    : bg.scroll;
  const effectiveScroll = (isLegacyDefaultGlass || (liquidGlass && !!wallpaperKey)) && resolvedScroll === "scroll"
    ? "fixed"
    : resolvedScroll;
  return <div
    className={"dc-surface dc-"+template+(reuseGlobalScene ? " dc-surface--shared-wallpaper" : "")+" "+extraClass}
    style={resolvedStyle}
    data-mobile={mobile}
    data-liquid-glass={liquidGlass ? "1" : undefined}
    data-theme-mode={resolvedDark ? "dark" : "light"}
    data-dc-wallpaper={wallpaperKey}
  >
    {active && !forcedColors && !reuseGlobalScene && <div aria-hidden="true" className={"dc-scene dc-scroll-"+effectiveScroll}>
      <div className="dc-back" style={{maskImage:fadeMask(bg.fade),opacity:bg.presence/100,filter:"blur("+bg.blur+"px) brightness("+bg.brightness+"%) saturate("+bg.saturation+"%)"}}>
        <Picture {...props} asset={effectiveMedia} samplePoster poster={bg.poster}/></div>
      <div className="dc-mask" style={{background:bg.mask,opacity:bg.maskOpacity/100}} />
      {Object.entries(bg.layers).map(([name,asset])=><div key={name} className={"dc-layer dc-layer-"+name}><Picture {...props} asset={asset}/></div>)}
      {animate && (bg.effect === "gradient" ? <div className="dc-wash" style={{opacity:bg.strength/100,animationDuration:12/Math.max(0.1,bg.speed)+"s"}}/> : bg.effect !== "none" && <Particles bg={bg}/>)}
    </div>}
    <div className="dc-body">{children}</div>
  </div>;
}
