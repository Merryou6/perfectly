import { useLayoutEffect, useRef } from "react";

export function useMessageScroll(messages: readonly unknown[]) {
  const list = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const anchor = useRef<{ element: Element; top: number }>();
  const scrollLatest = () => {
    const node = list.current;
    if (node && following.current) node.scrollTop = node.scrollHeight;
  };

  useLayoutEffect(() => {
    const node = list.current;
    if (!node) return;
    const onScroll = () => {
      if (node.clientHeight) following.current = node.scrollHeight - node.scrollTop - node.clientHeight < 32;
    };
    node.addEventListener("scroll", onScroll);
    // 图片解码、附件栏开合和软键盘都会改变消息区的可见高度。
    const observer = new ResizeObserver(scrollLatest);
    observer.observe(node);
    if (node.firstElementChild) observer.observe(node.firstElementChild);
    return () => { observer.disconnect(); node.removeEventListener("scroll", onScroll); };
  }, []);

  useLayoutEffect(() => {
    const saved = anchor.current;
    anchor.current = undefined;
    if (saved?.element.isConnected && list.current) {
      list.current.scrollTop += saved.element.getBoundingClientRect().top - saved.top;
    } else scrollLatest();
  }, [messages]);

  return {
    list,
    beforePrepend() {
      const element = list.current?.firstElementChild?.firstElementChild;
      if (element) {
        following.current = false;
        anchor.current = { element, top: element.getBoundingClientRect().top };
      }
    },
    onSent() { following.current = true; scrollLatest(); },
  };
}
