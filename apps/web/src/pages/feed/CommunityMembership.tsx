import { Check, Clock3, LoaderCircle } from "lucide-react";
import type { CommunityViewerState } from "@perfectly/contracts";

interface Props {
  signedIn: boolean;
  requiresApproval: boolean;
  viewer: CommunityViewerState | null;
  pending: "join" | "leave" | null;
  error: string;
  actionError: string;
  retry: () => void;
  join: () => void;
  leave: () => void;
}

export function CommunityMembership(props: Props) {
  const { viewer, pending, error, actionError, signedIn, requiresApproval, retry, join, leave } = props;
  const member = viewer?.membership;
  const request = viewer?.joinRequest;
  const isMember = member?.status === "APPROVED";
  const isPending = request?.status === "PENDING" || member?.status === "PENDING";
  const isRejected = member?.status !== "LEFT" && (request?.status === "REJECTED" || member?.status === "REJECTED");
  const formerMember = member?.status === "LEFT" ? member.exitReason === "REMOVED" ? "已被移除" : "已退出" : "";

  if (signedIn && !viewer) {
    return error ? (
      <div className="community-membership-feedback" role="alert">
        {error}
        <button type="button" className="secondary-button" onClick={retry}>重试成员状态</button>
      </div>
    ) : <span className="community-membership-feedback" role="status">正在读取成员状态</span>;
  }

  return (
    <div className="community-membership-group">
      {isMember ? (
        <>
          <span className="community-membership" role="status"><Check size={15} aria-hidden="true" />已加入</span>
          {viewer?.leave?.allowed ? (
            <button type="button" className="secondary-button" disabled={Boolean(pending)} onClick={leave}>
              {pending === "leave" ? "正在退出" : "退出社区"}
            </button>
          ) : null}
        </>
      ) : isPending ? (
        <span className="community-membership" role="status"><Clock3 size={15} aria-hidden="true" />审核中</span>
      ) : (
        <>
          {isRejected || formerMember ? (
            <span className="community-membership" role="status">{isRejected ? "申请未通过" : formerMember}</span>
          ) : null}
          <button type="button" className="primary-button" disabled={Boolean(pending)} onClick={join}>
            {pending === "join" ? <LoaderCircle className="spin" size={16} aria-hidden="true" /> : null}
            {pending === "join" ? "正在提交" : requiresApproval ? "申请加入" : "加入社区"}
          </button>
        </>
      )}
      {viewer?.leave?.reason ? <span className="community-membership-feedback">{viewer.leave.reason}</span> : null}
      {member?.postingRestricted ? <span className="community-membership-feedback">你在此社区已被限制发帖</span> : null}
      {isRejected && request?.resolution?.reason ? <span className="community-membership-feedback">{request.resolution.reason}</span> : null}
      {actionError ? <span className="community-membership-feedback form-error" role="alert">{actionError}</span> : null}
    </div>
  );
}
