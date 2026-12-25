import { useLayoutEffect, useRef } from "react";
import type { DecorationView } from "@perfectly/contracts";
import { navigationColors } from "./navigation";
import "./navigation.css";

export function pageTheme(view:DecorationView, discussion=false) {
  return discussion || !view.page.colors ? view.theme : {...view.theme,...view.page.colors};
}

export function useNavigationTint(view:DecorationView|null|undefined, options:{
  session?:string; pending?:boolean; discussion?:boolean;
}) {
  const {session,pending,discussion} = options;
  const ref = useRef<HTMLDivElement>(null);
  const owner = useRef(session);
  const theme = view ? pageTheme(view,discussion) : undefined;
  const primary = theme?.primary;
  const navigationTintPercent = theme?.navigationTintPercent;
  useLayoutEffect(() => {
    if (pending && owner.current === session) return;
    owner.current = session;
    const colors = navigationColors(primary ? {primary,navigationTintPercent} : undefined);
    for (const [name,value] of Object.entries(colors)) ref.current?.style.setProperty(name,value);
  },[primary,navigationTintPercent,session,pending]);
  return ref;
}
