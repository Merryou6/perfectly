import { CommunitySurface } from "@/decoration/CommunitySurface";
import { useCommunityPresence } from "@/services/presence";
import { useState } from "react";
import Taro, { useDidShow, useRouter } from "@tarojs/taro";
import { AdminRead, ManagementFrame, useAdminRead } from "@/components/management/AdminUi";
import { PageState } from "@/components/PageState";
import { Avatar } from "@/components/Avatar";
import { communitiesApi } from "@/services/api";
import { customizationApi, customizationAvailable } from "@/services/customization";
import { openMemberProfile } from "@/services/navigation";
import { useAuthStore } from "@/store/auth";
import { fullDate } from "@/utils/date";
import { CustomizationAdmin } from "./CustomizationAdmin";
import { formatFieldValue, ProfileValues, periods } from "./FieldForms";
import "./index.css";

export default function CustomizationPage() {
  const { params } = useRouter();
  const communityId = Number(params.communityId);
  const target = params.userId === undefined ? undefined : Number(params.userId);
  const manage = params.manage === "1";
  const mine = params.mine === "1";
  const token = useAuthStore((state) => state.token);
  const userId = useAuthStore((state) => state.user?.id);
  const valid = Number.isSafeInteger(communityId) && communityId > 0;
  return <ManagementFrame title={manage ? "自定义字段与排行榜管理" : mine ? "我的社区资料" : target !== undefined ? "社区资料卡片" : "社区排行榜"}>
    {!valid ? <PageState kind="error" title="社区不存在" />
      : target !== undefined && (!Number.isSafeInteger(target) || target < 1) ? <PageState kind="error" title="成员编号无效" />
      : !customizationAvailable ? <PageState kind="error" title="自定义资料服务尚未接入" />
      : manage ? <CustomizationAdmin key={`${communityId}:${token}`} id={communityId} />
        : <CommunityData key={`${communityId}:${token}:${target}:${mine}`} id={communityId} userId={userId} target={target} mine={mine} />}
  </ManagementFrame>;
}

function CommunityData({ id, userId, target, mine }: { id: number; userId?: number; target?: number; mine: boolean }) {
  const [revision, setRevision] = useState(0);
  useDidShow(() => setRevision((current) => current + 1));
  const scope = useAdminRead(async () => {
    const membership = userId ? await communitiesApi.viewer(id) : null;
    return membership?.membership?.status === "APPROVED";
  }, [id, userId, revision]);
  useCommunityPresence(scope.data ? id : undefined);
  return <CommunitySurface id={scope.data ? id : undefined}>
    {mine ? null : target !== undefined ? <ProfileCard id={id} target={target} revision={revision} /> : <Rankings id={id} revision={revision} member={scope.data === true} />}
    <AdminRead result={scope}>{(member) => member && userId && (target === undefined || target === userId)
      ? <section className="management-panel community-profile-form">
        {!mine && <h2>我的社区资料</h2>}
        <ProfileValues id={id} target={userId} onSaved={() => setRevision((value) => value + 1)} />
      </section> : mine ? <PageState kind="error" title="加入社区后可编辑社区资料" /> : null}</AdminRead>
  </CommunitySurface>;
}

function ProfileCard({ id, target, revision }: { id: number; target: number; revision: number }) {
  const card = useAdminRead((signal) => customizationApi.profileCard(id, target, signal), [id, target, revision]);
  return <AdminRead result={card}>{(profile) => <section className="management-panel">
    <div className="community-profile-identity">
      <Avatar name={profile.user.displayName} src={profile.user.avatarUrl} fileId={profile.user.avatarFileId} />
      <h2>{profile.user.displayName}</h2>
      <button type="button" className="secondary-button" onClick={() => openMemberProfile(profile.user.id)}>查看个人主页</button>
    </div>
    {profile.fields.length ? <dl className="profile-field-list">{profile.fields.map((field) => <div key={field.id}>
      <dt>{field.name}</dt><dd>{formatFieldValue(field.value)}</dd>
    </div>)}</dl> : <p role="status">暂无可见的社区资料</p>}
  </section>}</AdminRead>;
}

function Rankings({ id, revision, member }: { id: number; revision: number; member: boolean }) {
  const { params } = useRouter();
  const [showAll, setShowAll] = useState(false);
  const target = showAll || params.leaderboardId === undefined ? undefined : Number(params.leaderboardId);
  const boards = useAdminRead((signal) => customizationApi.leaderboards(id, signal, member), [id, revision, member]);
  return <AdminRead result={boards}>{(items) => {
    const visible = target === undefined ? items : items.filter(item => item.leaderboard.id === target);
    if (!visible.length) {
      if (target !== undefined) return <PageState kind="empty" title="该排行榜暂不可用" action={items.length ? {
        label: "查看全部排行榜", run: () => setShowAll(true),
      } : undefined} />;
      return <PageState kind="empty" title={member ? "当前没有可用排行榜" : "当前没有公开排行榜"} />;
    }
    return visible.map(({ leaderboard, entries, calculatedAt }) => <section className="management-panel" key={leaderboard.id}>
      <h2>{leaderboard.name}</h2>
      {leaderboard.description ? <p>{leaderboard.description}</p> : null}
      <p className="muted">{periods[leaderboard.period]} · {fullDate(calculatedAt)}</p>
      {entries.length ? <div className="ranking-table-wrap"><table className="ranking-table"><thead><tr><th scope="col">名次</th><th scope="col">成员</th><th scope="col">数值</th></tr></thead>
        <tbody>{entries.map((entry) => <tr key={entry.user.id}>
          <td>{entry.rank}</td><td><button type="button" className="text-button" onClick={() =>
            void Taro.navigateTo({ url: `/pages/customization/index?communityId=${id}&userId=${entry.user.id}` })}>{entry.user.displayName}</button></td>
          <td>{entry.value}</td>
        </tr>)}</tbody>
      </table></div> : <p role="status">当前周期暂无有效数据</p>}
    </section>);
  }}</AdminRead>;
}
