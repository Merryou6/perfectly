import { useState } from "react";
import Taro from "@tarojs/taro";
import { AdminPager, AdminRead, ManagementFrame, useAdminRead } from "@/components/management/AdminUi";
import { PageState } from "@/components/PageState";
import { SessionState } from "@/components/SessionState";
import { interactionsApi, postExtensionsAvailable } from "@/services/api";
import { MY_COMMENTS_PATH, useSignedInRoute } from "@/services/navigation";
import { useAuthStore } from "@/store/auth";
import { fullDate } from "@/utils/date";

export default function MyCommentsPage() {
  const signedIn = useSignedInRoute(MY_COMMENTS_PATH, {}, !postExtensionsAvailable);
  const token = useAuthStore((state) => state.token);
  return <ManagementFrame title="我的评论">
    {!postExtensionsAvailable ? <PageState kind="error" title="本人评论尚未接入" />
      : signedIn ? <OwnComments key={token} /> : <SessionState allowSwitch />}
  </ManagementFrame>;
}

function OwnComments() {
  const [page, setPage] = useState(1);
  const result = useAdminRead((signal) => interactionsApi.mine({ page }, signal), [page]);
  return <section className="management-panel" aria-label="评论状态">
    <AdminRead result={result}>{(data) => <>
      {data.items.length ? <ul className="management-list">{data.items.map((item) => <li key={item.id}>
        <strong>{item.postTitle || `帖子 #${item.postId}`}</strong>
        <p>{fullDate(item.createdAt)} · {item.moderation.reason}</p>
        {item.body ? <p className="management-content">{item.body}</p> : null}
        {item.publicPost ? <button type="button" className="secondary-button"
          onClick={() => void Taro.navigateTo({ url: `/pages/post-detail/index?id=${item.postId}` })}>打开帖子</button> : null}
      </li>)}</ul> : <p role="status">还没有评论</p>}
      <AdminPager result={data} onPage={setPage} />
    </>}</AdminRead>
  </section>;
}
