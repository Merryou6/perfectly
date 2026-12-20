import { useState } from "react";
import Taro, { useDidShow, useRouter } from "@tarojs/taro";
import { AdminRead, ManagementFrame, useAdminRead } from "@/components/management/AdminUi";
import { PageState } from "@/components/PageState";
import { communitiesApi } from "@/services/api";
import { customizationApi, customizationAvailable } from "@/services/customization";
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
  const token = useAuthStore((state) => state.token);
  const userId = useAuthStore((state) => state.user?.id);
  const valid = Number.isSafeInteger(communityId) && communityId > 0;
  return <ManagementFrame title={manage ? "自定义字段与排行榜管理" : target ? "社区资料卡片" : "社区排行榜"}>
    {!customizationAvailable || !valid || (target !== undefined && (!Number.isSafeInteger(target) || target < 1))
      ? <PageState kind="error" title={valid ? "自定义资料服务尚未接入" : "社区不存在"} />
      : manage ? <CustomizationAdmin key={`${communityId}:${token}`} id={communityId} />
        : <CommunityData key={`${communityId}:${token}:${target}`} id={communityId} userId={userId} target={target} />}
  </ManagementFrame>;
}

function CommunityData({ id, userId, target }: { id: number; userId?: number; target?: number }) {
  const [revision, setRevision] = useState(0);
  useDidShow(() => setRevision((current) => current + 1));
  const scope = useAdminRead(async () => {
    const membership = userId ? await communitiesApi.viewer(id) : null;
    return membership?.membership?.status === "APPROVED";
  }, [id, userId, revision]);
  return <>
    {target !== undefined ? <ProfileCard id={id} target={target} revision={revision} /> : <Rankings id={id} revision={revision} member={scope.data === true} />}
    <AdminRead result={scope}>{(member) => member && userId && (target === undefined || target === userId)
      ? <section className="management-panel">
        <h2>我的社区资料</h2>
        <ProfileValues id={id} target={userId} onSaved={() => setRevision((value) => value + 1)} />
      </section> : null}</AdminRead>
  </>;
}

function ProfileCard({ id, target, revision }: { id: number; target: number; revision: number }) {
  const card = useAdminRead((signal) => customizationApi.profileCard(id, target, signal), [id, target, revision]);
  return <AdminRead result={card}>{({ user, fields }) => <section className="management-panel">
    <h2>{user.displayName}</h2>
    {fields.length ? <dl className="profile-field-list">{fields.map((field) => <div key={field.id}>
      <dt>{field.name}</dt><dd>{formatFieldValue(field.value)}</dd>
    </div>)}</dl> : <p role="status">暂无可展示的社区资料</p>}
  </section>}</AdminRead>;
}

function Rankings({ id, revision, member }: { id: number; revision: number; member: boolean }) {
  const boards = useAdminRead((signal) => customizationApi.leaderboards(id, signal, member), [id, revision, member]);
  return <AdminRead result={boards}>{(items) => items.length ? <>
    {items.map(({ leaderboard, entries, calculatedAt }) => <section className="management-panel" key={leaderboard.id}>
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
    </section>)}
  </> : <PageState kind="empty" title={member ? "当前没有可用排行榜" : "当前没有公开排行榜"} />}</AdminRead>;
}
