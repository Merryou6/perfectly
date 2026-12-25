import { useEffect, useRef, useState } from "react";
import { subscribeChannel } from "@/services/channels";
import { joinVoice, type VoicePeer } from "@/services/voice";
import { confirmAction } from "@/services/navigation";
import { ApiError } from "@/services/transport";
import { useAuthStore } from "@/store/auth";
import { RoomAudio } from "./ChannelAudio";
import { VoiceMembers, type VoiceLifecycle } from "./VoiceMembers";

export function VoiceRoom({ channelId, lifecycle }: { channelId: number; lifecycle: VoiceLifecycle }) {
  const user = useAuthStore((state) => state.user);
  const [error, setError] = useState("");
  useEffect(() => { lifecycle.onInputError(error); }, [error]);
  const [micEnabled, setMicEnabled] = useState(false);
  const [peers, setPeers] = useState<VoicePeer[]>([]);
  const [canRemove, setCanRemove] = useState(false);
  const [removing, setRemoving] = useState<string>();
  const room = useRef<Awaited<ReturnType<typeof joinVoice>>>();
  const settings = useRef(lifecycle.settings);
  settings.current = lifecycle.settings;

  useEffect(() => {
    const controller = new AbortController();
    let canceled = false;
    const disconnect = (message: string) => {
      if (canceled) return;
      controller.abort();
      lifecycle.onDisconnected(message);
    };
    void joinVoice(channelId, controller, {
      onPeers: setPeers,
      onPermission: setCanRemove,
      onError: disconnect,
      getSettings: () => settings.current,
      onMicrophone: setMicEnabled,
      onMicrophoneError: setError,
      onSpeaking: lifecycle.onSpeaking,
    }).then((connection) => {
      if (controller.signal.aborted) return;
      room.current = connection;
      connection.setMuted(settings.current.microphoneMuted);
      connection.updateInput(settings.current);
      lifecycle.onJoined();
      subscribeChannel(channelId, 0, controller.signal, {
        onEvents: async ({ channel }) => {
          if (channel.status === "CLOSED") disconnect("频道已关闭");
          else if (!channel.actions.enter) disconnect("频道访问权限已撤销");
        },
        onError: (err) => {
          if (err instanceof ApiError && [401, 403, 404].includes(err.statusCode)) {
            disconnect(err.message);
            return false;
          }
          return true;
        },
      });
    }).catch((err) => disconnect(err instanceof Error ? err.message : "无法加入语音"));
    return () => {
      canceled = true;
      room.current = undefined;
      controller.abort();
    };
  }, [channelId]);

  useEffect(() => { room.current?.setMuted(lifecycle.settings.microphoneMuted); }, [lifecycle.settings.microphoneMuted, lifecycle.settings.inputDevice]);
  useEffect(() => { room.current?.updateInput(lifecycle.settings); }, [lifecycle.settings]);

  async function remove(peer: VoicePeer) {
    const current = room.current;
    if (!current || removing) return;
    setRemoving(peer.peerId);
    try {
      if (await confirmAction({ title: "移出语音", content: `将 ${peer.user.displayName} 移出语音频道？`, confirmText: "移出" })
        && room.current === current) await current.remove(peer.peerId);
    } catch (err) {
      if (room.current === current) setError(err instanceof Error ? err.message : "移出失败");
    } finally {
      if (room.current === current) setRemoving(undefined);
    }
  }

  return <VoiceMembers members={[
    { id: "self", name: user?.displayName ?? "你", avatarUrl: user?.avatarUrl, avatarFileId: user?.avatarFileId,
      status: micEnabled ? "麦克风开启" : "已静音" },
    ...peers.map((peer) => ({
      id: peer.peerId, name: peer.user.displayName, avatarUrl: peer.user.avatarUrl, avatarFileId: peer.user.avatarFileId,
      status: peer.muted ? "已静音" : peer.stream ? "麦克风开启" : "音轨连接中",
      audio: peer.stream ? <RoomAudio name={peer.user.displayName} stream={peer.stream}
        volume={lifecycle.settings.listeningVolume} muted={lifecycle.settings.listeningMuted} /> : null,
      action: canRemove ? <button type="button" className="text-button" disabled={Boolean(removing)}
        onClick={() => void remove(peer)}>移出 {peer.user.displayName}</button> : null,
    })),
  ]}>
    {error ? <p className="form-error" role="alert">{error}</p> : null}
  </VoiceMembers>;
}
