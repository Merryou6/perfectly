import { useState } from "react";
import Taro from "@tarojs/taro";
import { AdminPager, AdminRead, ManagementFrame, useAdminRead } from "@/components/management/AdminUi";
import { SessionState } from "@/components/SessionState";
import { interactionsApi } from "@/services/api";
import { MY_COMMENTS_PATH, useSignedInRoute } from "@/services/navigation";
import { useAuthStore } from "@/store/auth";
import { fullDate } from "@/utils/date";
import "./index.css";

export default function MyCommentsPage() {
  const signedIn = useSignedInRoute(MY_COMMENTS_PATH);
  const token = useAuthStore((state) => state.token);
  return <ManagementFrame title="我的评论">
    {signedIn ? <OwnComments key={token} /> : <SessionState allowSwitch />}
  </ManagementFrame>;
}

function OwnComments() {
  const [page, setPage] = useState(1);
  const result = useAdminRead((signal) => interactionsApi.mine({ page }, signal), [page]);
  return <section className="management-panel" aria-label="评论状态">
    <AdminRead result={result}>{(data) => <>
      {data.items.length ? <ul className="own-comments">{data.items.map((item) => <li key={item.id}>
        <p className="own-comments__meta"><time dateTime={item.createdAt}>{fullDate(item.createdAt)}</time> · {item.moderation.reason}</p>
        {item.body ? <p className="own-comments__body">{item.body}</p> : null}
        <div className="own-comments__source">
          <span>{item.postTitle || `帖子 #${item.postId}`}</span>
          {item.publicPost ? <button type="button" className="text-button"
            onClick={() => void Taro.navigateTo({ url: `/pages/post-detail/index?id=${item.postId}&comments=1` })}>打开帖子</button>
            : <span>原帖暂不可读</span>}
        </div>
      </li>)}</ul> : <p role="status">还没有评论</p>}
      {data.total > data.pageSize || page > 1 ? <AdminPager result={data} onPage={setPage} /> : null}
    </>}</AdminRead>
  </section>;
}
