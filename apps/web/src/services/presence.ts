import Taro, { useDidHide, useDidShow } from "@tarojs/taro";
import { useEffect, useState } from "react";
import type { CommunitySignal, PresenceTicket } from "@perfectly/contracts";
import { useAuthStore } from "@/store/auth";
import { request } from "./request";
import "./presence.css";

function subscribe(id: number) {
  const controller = new AbortController();
  let socket: WebSocket | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const seen = new Set<string>();
  const queue: CommunitySignal[] = [];
  const banner = document.createElement("div");
  banner.className = "community-broadcast";
  banner.setAttribute("role", "status");
  function next() {
    const item = queue.shift();
    if (!item) { timer = undefined; return; }
    if (item.type === "hook.alert") void Taro.showToast({ title: item.text, icon: "none", duration: 3000 });
    else { banner.textContent = item.text; document.body.appendChild(banner); }
    timer = setTimeout(() => { banner.remove(); next(); }, 3000);
  }
  function receive(item: CommunitySignal) {
    if (controller.signal.aborted || item.communityId !== id || !["community.broadcast", "hook.alert"].includes(item.type)
      || typeof item.text !== "string" || !item.id || seen.has(item.id)) return;
    seen.add(item.id);
    if (seen.size > 500) seen.delete([...seen][0]);
    queue.push(item);
    if (!timer) next();
  }
  async function open() {
    try {
      const ticket = await request<PresenceTicket & { welcome?: CommunitySignal }>({ path: "/communities/" + id + "/presence-ticket",
        method: "POST", auth: true, signal: controller.signal });
      if (controller.signal.aborted) return;
      if (__MOCK_MODE__) { if (ticket.welcome) receive(ticket.welcome); return; }
      const base = new URL(__API_BASE__, window.location.origin);
      const url = new URL("/ws/communities/" + id + "/presence", base.origin);
      url.protocol = base.protocol === "https:" ? "wss:" : "ws:";
      url.searchParams.set("ticket", ticket.ticket);
      socket = new WebSocket(url);
      socket.onmessage = message => {
        try { receive(JSON.parse(message.data)); } catch { /* Ignore malformed frames. */ }
      };
      socket.onclose = () => { if (!controller.signal.aborted) retry = setTimeout(open, 3000); };
    } catch { /* A refused subscription must not block the page. */ }
  }
  void open();
  return () => {
    controller.abort(); clearTimeout(retry); clearTimeout(timer); banner.remove(); socket?.close();
  };
}
let connection: { id: number; token: string; stop: () => void; owner: symbol } | undefined;
export function useCommunityPresence(id?: number) {
  const token = useAuthStore(state => state.token);
  const [visible, setVisible] = useState(true);
  useDidShow(() => setVisible(true));
  useDidHide(() => setVisible(false));
  useEffect(() => {
    if (!id || !token || !visible || !Number.isSafeInteger(id) || id < 1) return;
    const owner = Symbol();
    if (connection?.id !== id || connection.token !== token) {
      connection?.stop();
      connection = { id, token, owner, stop: subscribe(id) };
    } else connection.owner = owner;
    return () => {
      if (connection?.owner === owner) { connection.stop(); connection = undefined; }
    };
  }, [id, token, visible]);
}
