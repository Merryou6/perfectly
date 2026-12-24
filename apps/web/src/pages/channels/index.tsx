import { useCommunityPresence } from "@/services/presence";
import { useState } from "react";
import { useDidHide, useDidShow, useRouter } from "@tarojs/taro";
import { ManagementFrame } from "@/components/management/AdminUi";
import { PageState } from "@/components/PageState";
import { SessionState } from "@/components/SessionState";
import { channelsApi, liveChannelsApi } from "@/services/channels";
import { useSignedInRoute } from "@/services/navigation";
import { useAuthStore } from "@/store/auth";
import { ChannelWorkspace } from "./ChannelWorkspace";
import { ChannelRoom } from "./ChannelRoom";
import { LiveRoom } from "./LiveChannels";
import { VoiceRoom } from "./VoiceRoom";
import "./index.css";

export default function ChannelsPage() {
  const { params } = useRouter();
  const signedIn = useSignedInRoute("/pages/channels/index", params);
  const token = useAuthStore((state) => state.token);
  const communityId = Number(params.communityId);
  useCommunityPresence(signedIn ? communityId : undefined);
  const [visible, setVisible] = useState(true);
  useDidHide(() => setVisible(false));
  useDidShow(() => setVisible(true));
  if (!signedIn || !Number.isSafeInteger(communityId) || communityId < 1) {
    return <ManagementFrame title="社区频道">{signedIn
      ? <PageState kind="error" title="社区不存在" /> : <SessionState allowSwitch />}</ManagementFrame>;
  }
  if (!visible) return null;
  const key = `${communityId}:${token}`;
  return __MOCK_MODE__
    ? <ChannelWorkspace key={key} communityId={communityId} api={channelsApi}
      renderRoom={(channel) => <ChannelRoom key={channel.id} initialChannel={channel} />}
      renderVoice={(channel, _canManage, lifecycle) => <VoiceRoom channelId={channel.id} lifecycle={lifecycle} />} />
    : <ChannelWorkspace key={key} communityId={communityId} api={liveChannelsApi}
      renderRoom={(channel, canManage) => <LiveRoom key={channel.id} communityId={communityId} channel={channel} canManage={canManage} />}
      renderVoice={(channel, canManage, lifecycle) => <LiveRoom communityId={communityId} channel={channel} canManage={canManage} voiceLifecycle={lifecycle} />} />;
}
