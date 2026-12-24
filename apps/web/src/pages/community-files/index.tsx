import { useState } from "react";
import Taro, { useDidShow, useRouter } from "@tarojs/taro";
import { ArrowLeft } from "lucide-react";
import { useAdminRead } from "@/components/management/AdminUi";
import { DriveBrowser } from "@/components/media/DriveBrowser";
import { useCommunityPresence } from "@/services/presence";
import { CommunitySurface } from "@/decoration/CommunitySurface";
import { PageState } from "@/components/PageState";
import { communitiesApi } from "@/services/api";
import { HOME_PATH, openRouteLogin } from "@/services/navigation";
import { useAuthStore } from "@/store/auth";
import { CommunityJoinGate } from "../feed/CommunityJoinGate";
import { useCommunityMembership } from "../feed/useCommunityMembership";

export default function CommunityFilesPage() {
  const { params } = useRouter();
  const id = Number(params.communityId);
  const { user, token } = useAuthStore();
  const [revision, setRevision] = useState(0);
  const valid = Number.isSafeInteger(id) && id > 0;
  const community = useAdminRead(() => valid ? communitiesApi.get(id) : Promise.resolve(null), [id, token]);
  const membership = useCommunityMembership(community.data ?? null, user, token, revision, () => community.retry());
  const member = membership.viewer?.membership?.status === "APPROVED";
  useCommunityPresence(member ? id : undefined);
  useDidShow(() => setRevision(value => value + 1));
  const goBack = () => {
    const returnUrl = valid ? HOME_PATH + "?communityId=" + id : HOME_PATH;
    if (Taro.getCurrentPages().length > 1) void Taro.navigateBack({ fail: () => Taro.reLaunch({ url: returnUrl }) });
    else void Taro.reLaunch({ url: returnUrl });
  };
  return <CommunitySurface id={member ? id : undefined}><main className="drive-page">
    <header className="drive-page__header"><button type="button" className="text-button" onClick={goBack}><ArrowLeft size={17} />返回社区</button>
      <h1>{community.data && <span className="drive-page__community">{community.data.name} / </span>}社区云盘</h1></header>
    {!valid || community.error ? <PageState kind="error" title={community.error || "社区不存在"} retry={valid ? community.retry : undefined} />
      : !community.data ? <PageState kind="loading" message="正在读取社区" />
        : member ? <DriveBrowser key={id + ":" + token} communityId={id} initialFile={params.fileId} />
          : <CommunityJoinGate community={community.data} signedIn={Boolean(token)} membership={membership}
            onLogin={() => openRouteLogin("/pages/community-files/index", params)} />}
  </main></CommunitySurface>;
}
