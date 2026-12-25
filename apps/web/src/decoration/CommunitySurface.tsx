import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { useDidShow, useDidHide } from "@tarojs/taro";
import type { DecorationAppearance } from "@perfectly/contracts";
import { classicDecoration } from "@perfectly/contracts/decoration-policy";
import { useAuthStore } from "@/store/auth";
import { decorationApi } from "@/services/decoration";
import { Surface, useMediaQuery } from "./Surface";

export function usePublishedAppearance(id?: number, section?:number, revision=0) {
  const token=useAuthStore(state=>state.token);
  const [current,set]=useState<{token:string;appearance:DecorationAppearance}>();
  useEffect(()=>{
    if (!id || !token) return;
    const abort=new AbortController();
    void decorationApi(id).appearance(section,abort.signal).then(appearance=>{
      if (!abort.signal.aborted)set({token,appearance});
    },()=>{if(!abort.signal.aborted)set(undefined);});
    return ()=>abort.abort();
  },[id,token,revision,section]);
  return current?.token===token&&current.appearance.communityId===id ? current.appearance : undefined;
}
export function postTemplateProps(appearance?: Pick<DecorationAppearance,"postDefaults"|"sectionOverrides">, section?: number) {
  const rules = { ...appearance?.postDefaults, ...(section && appearance?.sectionOverrides[section] || {}) };
  const style = {
    "--dc-article-width": rules.width ? rules.width + "px" : undefined,
    "--dc-media-height": rules.mediaHeight ? rules.mediaHeight + "px" : undefined,
  } as CSSProperties;
  return { "data-detail": rules.detail ?? "modern", "data-density": rules.density, "data-author": rules.showAuthor, style };
}
const defaults=classicDecoration();
export function CommunitySurface({children,id,section,detail=false}:{children:ReactNode;id?:number;section?:number;detail?:boolean}) {
  const [visible,setVisible]=useState(true);
  useDidShow(()=>setVisible(true));useDidHide(()=>setVisible(false));
  const mobile=useMediaQuery("(max-width:640px)");
  const appearance=usePublishedAppearance(visible?id:undefined,section);
  return <Surface appearance={appearance??defaults} active={visible && !!appearance} mobile={mobile} extraClass="dc-route">
    <div {...(detail ? postTemplateProps(appearance, section) : {})}>{children}</div>
  </Surface>;
}
