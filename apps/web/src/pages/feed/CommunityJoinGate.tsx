import { Clock3, LoaderCircle, LockKeyhole, LogIn, UserPlus } from "lucide-react";
import type { CommunitySummary } from "@perfectly/contracts";
import type { useCommunityMembership } from "./useCommunityMembership";
import "./community-join.css";

export function CommunityJoinGate({ community, signedIn, membership, onLogin }: {
  community: CommunitySummary;
  signedIn: boolean;
  membership: ReturnType<typeof useCommunityMembership>;
  onLogin?: () => void;
}) {
  const request = membership.viewer?.joinRequest;
  const status = membership.viewer?.membership?.status;
  const reviewing = request?.status === "PENDING" || status === "PENDING";
  const rejected = request?.status === "REJECTED" || status === "REJECTED";
  const loading = signedIn && !membership.viewer && !membership.error;
  const submitting = membership.pending === "join";
  const joiningAvailable = community.status === "NORMAL";
  const Icon = loading || submitting ? LoaderCircle : reviewing ? Clock3 : signedIn ? UserPlus : LogIn;
  const label = loading ? "正在确认成员身份" : submitting ? "正在提交" : reviewing ? "审核中"
    : rejected && joiningAvailable ? "重新申请" : !joiningAvailable ? "暂不接受加入"
      : !signedIn ? "登录后加入" : community.joinApprovalRequired ? "申请加入" : "加入社区";
  const message = rejected ? "上次加入申请未通过。" : reviewing ? "申请已提交，审核通过后可查看社区内容。"
    : status === "LEFT" ? membership.viewer?.membership?.exitReason === "REMOVED" ? "你已被移出社区。" : "你已退出社区。"
    : !joiningAvailable ? "该社区目前暂停接收新成员。" : community.joinApprovalRequired
      ? "申请经管理员通过后，即可查看社区内容。" : "加入后即可查看社区内容。";

  return <section className="community-join" aria-labelledby="community-join-title">
    <div className="community-join__body">
      <div className="community-join__place">
        <span className="community-join__symbol"><LockKeyhole size={20} aria-hidden="true" /></span>
        <div>
          <p className="community-join__name">{community.name}</p>
          {community.description && <p className="community-join__description">{community.description}</p>}
        </div>
      </div>
      <div className="community-join__prompt">
        <h1 id="community-join-title">你还没有加入社区</h1>
        <p className="community-join__message" role="status">{message}{rejected && request?.resolution?.reason ? <span>{request.resolution.reason}</span> : null}</p>
        {membership.error
          ? <button type="button" className="secondary-button" onClick={() => void membership.load()}>重试成员状态</button>
          : <button type="button" className="primary-button community-join__button" disabled={loading || submitting || reviewing || !joiningAvailable}
            onClick={() => { if (!signedIn && onLogin) onLogin(); else void membership.change("join"); }}>
            <Icon size={17} aria-hidden="true" className={loading || submitting ? "community-join__spinner" : undefined} />
            {label}
          </button>}
        {(membership.error || membership.actionError) && <p className="form-error" role="alert">{membership.error || membership.actionError}</p>}
      </div>
    </div>
  </section>;
}
