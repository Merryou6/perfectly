import { useEffect, useRef, useState } from "react";
import Taro from "@tarojs/taro";
import type { NotificationKind, NotificationTarget, SiteNotification } from "@perfectly/contracts";
import { communityManagementPath } from "@/services/management";
import { HOME_PATH, MY_COMMENTS_PATH, SOCIAL_PATH } from "@/services/navigation";
import { socialApi } from "@/services/social";
import { fullDate } from "@/utils/date";
import { ListPage, useSocialList } from "./ListPage";

const kindNames: Record<NotificationKind, string> = {
  FRIEND_REQUEST: "好友申请",
  FRIEND_RESULT: "好友申请",
  JOIN_REQUEST: "社区申请",
  JOIN_RESULT: "社区申请",
  REPLY: "评论回复",
  MODERATION_RESULT: "内容审核",
  LOTTERY_RESULT: "抽奖结果",
  COMMUNITY_HOOK: "社区通知",
};

function destination(target: NotificationTarget) {
  switch (target.type) {
    case "USER": return `${SOCIAL_PATH}?userId=${target.userId}`;
    case "COMMUNITY": return `${HOME_PATH}?communityId=${target.communityId}`;
    case "JOIN_REQUEST": return `${communityManagementPath}?communityId=${target.communityId}&tab=requests`;
    case "POST": return `/pages/post-detail/index?id=${target.postId}${target.commentId === undefined ? "" : "&comments=1"}`;
    case "OWN_POST": return `/pages/post-detail/index?id=${target.postId}&mine=1`;
    case "OWN_COMMENT": return MY_COMMENTS_PATH;
  }
}

export function Notifications() {
  const [unreadCount, setUnreadCount] = useState<number>();
  const [running, setRunning] = useState<number>();
  const [error, setError] = useState<{ id: number; message: string }>();
  const [expired, setExpired] = useState(new Set<number>());
  const operation = useRef<AbortController>();
  const list = useSocialList(async (page, signal) => {
    const result = await socialApi.notifications({ page, pageSize: 20 }, signal);
    if (!signal.aborted) setUnreadCount(result.unreadCount);
    return result;
  });
  useEffect(() => () => operation.current?.abort(), []);

  async function act(row: SiteNotification, action: "read" | "open") {
    if (operation.current || list.loading) return;
    const controller = new AbortController();
    operation.current = controller;
    setRunning(row.id);
    setError(undefined);
    try {
      if (action === "read") {
        const { notification, unreadCount } = await socialApi.read(row.id, controller.signal);
        list.setItems((items) => items.map((item) => item.id === notification.id ? notification : item));
        setUnreadCount(unreadCount);
      } else {
        const target = await socialApi.target(row.id, controller.signal);
        if (!target) {
          setExpired((current) => new Set([...current, row.id]));
          return;
        }
        await Taro.navigateTo({ url: destination(target) });
      }
    } catch (err) {
      if (!controller.signal.aborted) setError({ id: row.id, message: err instanceof Error ? err.message : "操作失败，请重试" });
    } finally {
      operation.current = undefined;
      if (!controller.signal.aborted) setRunning(undefined);
    }
  }

  return (
    <>
      {unreadCount !== undefined ? <p className="social-unread" data-has-unread={unreadCount > 0 ? "true" : "false"} role="status">{unreadCount} 条未读</p> : null}
      <ListPage list={list} busy={running !== undefined} empty="还没有通知" label="站内通知">
        {(row) => (
          <article className={`social-notification${row.readAt ? "" : " social-notification--unread"}`} aria-busy={running === row.id}>
            <div className="social-row">
              <div className="social-notification__lead">
                {!row.readAt ? <span className="social-notification__dot" aria-hidden="true" /> : null}
                <div>
                  <p className="muted social-notification__meta">{kindNames[row.kind]} · {row.readAt ? "已读" : "未读"}</p>
                  <h2>{row.title}</h2>
                </div>
              </div>
              <time dateTime={row.createdAt}>{fullDate(row.createdAt)}</time>
            </div>
            <p className="social-notification__body">{row.message}</p>
            {expired.has(row.id) ? <p className="social-notification__meta" role="status">关联内容已失效</p> : null}
            {error?.id === row.id ? <p className="form-error" role="alert">{error.message}</p> : null}
            <div className="social-actions">
              {!row.readAt ? <button type="button" className="secondary-button" disabled={running !== undefined || list.loading}
                onClick={() => void act(row, "read")}>标记已读</button> : null}
              {row.hasTarget && !expired.has(row.id) ? <button type="button" className="text-button" disabled={running !== undefined || list.loading}
                onClick={() => void act(row, "open")}>打开关联对象</button> : null}
            </div>
          </article>
        )}
      </ListPage>
    </>
  );
}
