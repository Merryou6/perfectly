import { useLayoutEffect, useRef, useState } from "react";
import type { DecorationView } from "@perfectly/contracts";
import { themeColors } from "@perfectly/contracts/decoration-colors";
import { defaultGlass, glassColors, glassVariables, interpolateGlass, sampleEdges, type Scene } from "./navigation";
import { useMediaQuery } from "./Surface";
import "./navigation.css";

export function pageTheme(view:DecorationView, discussion=false) {
  return discussion || !view.page.colors ? view.theme : {...view.theme,...view.page.colors};
}

export function useNavigationGlass(view:DecorationView|null|undefined, options:{
  session?:string; pending?:boolean; discussion?:boolean; previewWidth?:number; mobile:boolean;
}) {
  const {session,pending,discussion,previewWidth,mobile}=options;
  const ref=useRef<HTMLDivElement>(null);
  const systemDark=useMediaQuery("(prefers-color-scheme: dark)");
  const forced=useMediaQuery("(forced-colors: active)");
  const reduced=useMediaQuery("(prefers-reduced-motion: reduce)");
  const [corrected,setCorrected]=useState(false);
  const previous=useRef(defaultGlass);
  const owner=useRef(session);
  const edges=useRef<string[]>();
  const render=useRef<(animate:boolean)=>void>();
  const theme=view && pageTheme(view,discussion);
  const background=view?.background;
  const asset=discussion ? background?.media : view?.page.background??background?.media;
  const source=mobile && asset?.mobile!==undefined ? asset.mobile : asset;
  // Ignore edits unrelated to the sampled layers, particularly slider changes.
  const sceneKey=!forced && view && theme && background ? JSON.stringify({
    community:view.communityId,version:view.versionId,page:view.page.pageKey,mobile,discussion,
    base:themeColors(theme,systemDark).background,asset:source ? asset : null,poster:background.poster,
    fill:background.fill,colors:background.colors,angle:background.angle,mask:background.mask,
    maskOpacity:background.maskOpacity,brightness:background.brightness,saturation:background.saturation,
    presence:background.presence,blur:background.blur,fade:background.fade,
  }) : "";
  useLayoutEffect(()=>{
    const root=ref.current!;
    let frame=0;
    const paint=(glass:typeof defaultGlass)=>{
      previous.current=glass;
      const {values,corrected}=glassVariables(glass);
      for(const [key,value] of Object.entries(values))root.style.setProperty(key,value);
      if(previewWidth)setCorrected(corrected);
    };
    if(owner.current!==session || (!sceneKey && !pending)) {
      owner.current=session;
      edges.current=undefined;
      paint(defaultGlass);
    }
    render.current=(animate)=>{
      if(!edges.current || !theme)return;
      const next=glassColors(edges.current,theme);
      cancelAnimationFrame(frame);
      if(!animate || previewWidth || reduced){paint(next);return;}
      const start=performance.now();
      const from=previous.current;
      const draw=(now:number)=>{
        const progress=Math.min(1,Math.max(0,(now-start)/220));
        paint(interpolateGlass(from,next,progress));
        if(progress<1)frame=requestAnimationFrame(draw);
      };
      frame=requestAnimationFrame(draw);
    };
    if(sceneKey && !pending)render.current(!previewWidth);
    return ()=>cancelAnimationFrame(frame);
  },[sceneKey,session,pending,theme?.primary,theme?.navigationTintPercent,previewWidth,reduced]);

  useLayoutEffect(()=>{
    const root=ref.current!;
    if(!sceneKey || pending) return;
    const scene:Scene=JSON.parse(sceneKey);
    const surface=root.querySelector<HTMLElement>(".dc-surface");
    if(!surface)return;
    const back=surface.querySelector<HTMLElement>(".dc-back");
    let active=true;
    let lastWidth=0;
    const sample=()=>{
      if(!active || !surface.isConnected)return;
      lastWidth=surface.clientWidth;
      const nav=root.querySelector<HTMLElement>(".feed-sidebar,.dc-preview-side");
      const horizontal=(previewWidth??window.innerWidth)<=900;
      const top=root.querySelector<HTMLElement>(".dc-glass-top");
      const offset=previewWidth ? (top?.offsetHeight??56)+(horizontal?nav?.offsetHeight??0:0) :
        horizontal ? nav?.offsetHeight??0 : parseFloat(getComputedStyle(root).getPropertyValue("--topbar-h"))||56;
      const height=Math.max(1,(previewWidth ? 812 : window.innerHeight)-offset);
      const image=back?.querySelector("img");
      edges.current=sampleEdges(scene,lastWidth,height,image);
      render.current?.(true);
    };
    sample();
    const resize=new ResizeObserver(()=>{if(lastWidth!==surface.clientWidth)sample();});
    resize.observe(surface);
    const observer=new MutationObserver(sample);
    if(back) {
      observer.observe(back,{childList:true,subtree:true,attributes:true,attributeFilter:["src"]});
      back.addEventListener("load",sample,true);
      back.addEventListener("error",sample,true);
    }
    window.addEventListener("resize",sample);
    return ()=>{
      active=false;
      resize.disconnect();observer.disconnect();
      back?.removeEventListener("load",sample,true);
      back?.removeEventListener("error",sample,true);
      window.removeEventListener("resize",sample);
    };
  },[sceneKey,session,previewWidth,pending]);
  return {ref,corrected};
}
