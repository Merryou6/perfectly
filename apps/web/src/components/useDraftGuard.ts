import { useCallback, useEffect, useRef } from "react";
import { confirmAction } from "@/services/navigation";
import { guardHashHistory } from "./draftHistory";

export function useDraftGuard(dirty: boolean, subject: string) {
  const leaving = useRef(false);
  const asking = useRef(false);

  const leave = useCallback(async (proceed: () => void) => {
    if (asking.current) return;
    if (dirty) {
      asking.current = true;
      const discard = await confirmAction({
        title: "放弃未保存的" + subject + "？", content: "离开后，本次输入和附件选择将丢失。",
        confirmText: "放弃更改", cancelText: "继续编辑",
      });
      asking.current = false;
      if (!discard) return;
    }
    leaving.current = true;
    proceed();
  }, [dirty, subject]);

  useEffect(() => {
    if (!dirty) return;
    leaving.current = false;
    const unload = (event: BeforeUnloadEvent) => {
      if (leaving.current) return;
      event.preventDefault();
      event.returnValue = true;
    };
    const navigation = window.navigation;
    const traverse = (event: NavigateEvent) => {
      const { navigationType, destination } = event;
      if (leaving.current || navigationType !== "traverse" || !destination.sameDocument || !event.cancelable) return;
      event.preventDefault();
      void leave(() => navigation.traverseTo(destination.key));
    };
    window.addEventListener("beforeunload", unload);
    navigation?.addEventListener("navigate", traverse);
    const unguard = !navigation ? guardHashHistory(leave, leaving) : undefined;
    return () => {
      window.removeEventListener("beforeunload", unload);
      navigation?.removeEventListener("navigate", traverse);
      unguard?.();
    };
  }, [dirty, leave]);

  return leave;
}
