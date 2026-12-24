import { useEffect, useRef, useState, type FormEvent } from "react";
import type { FriendRelationship, FriendshipStatus, FriendView, PublicUserProfile } from "@perfectly/contracts";
import { Avatar } from "@/components/Avatar";
import { PageState } from "@/components/PageState";
import { confirmAction, openPublicProfile } from "@/services/navigation";
import { socialApi } from "@/services/social";
import { fullDate } from "@/utils/date";
import { ListPage, useSocialList } from "./ListPage";

const statusNames: Record<FriendshipStatus, string> = {
  PENDING: "待处理", ACCEPTED: "已接受", REJECTED: "已拒绝", REMOVED: "已解除",
};

function useFriendAction() {
  const request = useRef<AbortController>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => request.current?.abort(), []);

  async function run(action: (signal: AbortSignal) => Promise<void>) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError("");
    try {
      await action(controller.signal);
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "操作失败，请重试");
    } finally {
      if (request.current === controller) {
        request.current = undefined;
        if (!controller.signal.aborted) setPending(false);
      }
    }
  }
  return { pending, error, run };
}

function confirmRemove(name: string) {
  return confirmAction({ title: "解除好友关系", content: `确定解除和 ${name} 的好友关系吗？`, confirmText: "解除" });
}

export function Friends({ view }: { view: FriendView }) {
  const list = useSocialList((page, signal) => socialApi.friends(view, { page, pageSize: 20 }, signal));
  const action = useFriendAction();
  const [username, setUsername] = useState("");

  function findUser(event: FormEvent) {
    event.preventDefault();
    if (!username.trim()) return;
    void action.run(async (signal) => openPublicProfile((await socialApi.findUser(username.trim(), signal)).user.id));
  }

  return (
    <>
      {view === "friends" ? (
        <form className="social-search" onSubmit={findUser}>
          <label className="field-label">查找用户
            <input className="text-input" value={username} maxLength={32} required placeholder="输入完整用户名"
              onChange={(event) => setUsername(event.target.value)} />
          </label>
          <button type="submit" className="secondary-button" disabled={action.pending || !username.trim()}>查找</button>
        </form>
      ) : null}
      {action.error ? <p className="form-error" role="alert">{action.error}</p> : null}
      <ListPage list={list} busy={action.pending} label={view === "friends" ? "好友列表" : "好友申请列表"}
        empty={view === "friends" ? "还没有好友" : "还没有好友申请"}>
        {(row) => <FriendRow row={row} showStatus={view !== "friends"} disabled={action.pending || list.loading}
          review={(decision) => void action.run(async (signal) => {
            await socialApi.review(row.id, { decision }, signal);
            await list.refresh();
          })}
          remove={() => void action.run(async (signal) => {
            if (!await confirmRemove(row.user.displayName) || signal.aborted) return;
            await socialApi.remove(row.user.id, signal);
            await list.refresh();
          })} />}
      </ListPage>
    </>
  );
}

function FriendRow({ row, showStatus, disabled, review, remove }: {
  row: FriendRelationship; showStatus: boolean; disabled: boolean;
  review: (decision: "ACCEPT" | "REJECT") => void; remove: () => void;
}) {
  return (
    <div className="social-row">
      <div className="social-user">
        <Avatar name={row.user.displayName} src={row.user.avatarUrl} fileId={row.user.avatarFileId} />
        <div>
          <button type="button" className="text-button" onClick={() => openPublicProfile(row.user.id)}>{row.user.displayName}</button>
          <p className="muted">@{row.user.username}</p>
        </div>
      </div>
      {showStatus ? <p className="social-row__meta">{statusNames[row.status]} · <time dateTime={row.updatedAt}>{fullDate(row.updatedAt)}</time></p> : null}
      {!showStatus && row.status === "ACCEPTED" ? (
        <button type="button" className="secondary-button social-danger-hover" disabled={disabled} onClick={remove}>解除好友</button>
      ) : null}
      {row.status === "PENDING" && row.direction === "INCOMING" ? <div className="social-actions">
        <button type="button" className="primary-button" disabled={disabled} onClick={() => review("ACCEPT")}>接受</button>
        <button type="button" className="secondary-button" disabled={disabled} onClick={() => review("REJECT")}>拒绝</button>
      </div> : null}
    </div>
  );
}

export function PublicProfile({ userId }: { userId: number }) {
  const [profile, setProfile] = useState<PublicUserProfile>();
  const [failure, setFailure] = useState("");
  const [attempt, setAttempt] = useState(0);
  const action = useFriendAction();

  useEffect(() => {
    if (!Number.isSafeInteger(userId) || userId < 1) {
      setFailure("用户不存在");
      return;
    }
    const controller = new AbortController();
    setFailure("");
    void socialApi.profile(userId, controller.signal).then(setProfile, (err: Error) => {
      if (!controller.signal.aborted) setFailure(err.message);
    });
    return () => controller.abort();
  }, [userId, attempt]);

  if (failure) return <PageState kind="error" title="资料暂时无法打开" message={failure} retry={() => setAttempt(attempt + 1)} />;
  if (!profile) return <PageState kind="loading" message="正在读取公开资料" />;
  const { user, relationship, isSelf } = profile;
  const save = (next: FriendRelationship) => setProfile({ ...profile, relationship: next });
  return (
    <section className="social-profile" aria-label="公开资料">
      <div className="social-user">
        <Avatar name={user.displayName} src={user.avatarUrl} fileId={user.avatarFileId} size="large" />
        <div><h2>{user.displayName}</h2><p className="muted">@{user.username}</p></div>
      </div>
      {isSelf ? <p className="muted">这是你的公开资料</p> : null}
      {relationship ? <p className="social-profile__status" data-status={relationship.status} role="status">{relationship.status === "ACCEPTED" ? "已是好友" : statusNames[relationship.status]}</p> : null}
      {relationship?.status === "PENDING" ? <p className="muted">
        {relationship.direction === "INCOMING" ? "对方申请添加你为好友" : "已发送好友申请，等待对方回应"}
      </p> : null}
      <div className="social-actions">
        {!isSelf && (!relationship || relationship.status === "REJECTED" || relationship.status === "REMOVED") ? (
          <button type="button" className="primary-button" disabled={action.pending} onClick={() => void action.run(async (signal) => {
            save(await socialApi.requestFriend({ userId }, signal));
          })}>发送好友申请</button>
        ) : null}
        {relationship?.status === "PENDING" && relationship.direction === "INCOMING" ?
          (["ACCEPT", "REJECT"] as const).map((decision) => <button type="button" key={decision} className="secondary-button"
            disabled={action.pending} onClick={() => void action.run(async (signal) => {
              save(await socialApi.review(relationship.id, { decision }, signal));
            })}>{decision === "ACCEPT" ? "接受" : "拒绝"}</button>) : null}
        {relationship?.status === "ACCEPTED" ? (
          <button type="button" className="secondary-button social-danger-hover" disabled={action.pending} onClick={() => void action.run(async (signal) => {
            if (await confirmRemove(user.displayName) && !signal.aborted) save(await socialApi.remove(userId, signal));
          })}>解除好友</button>
        ) : null}
      </div>
      {action.error ? <p className="form-error" role="alert">{action.error}</p> : null}
    </section>
  );
}
