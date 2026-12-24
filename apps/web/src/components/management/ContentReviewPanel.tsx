import { DropdownSelect } from "@/components/DropdownSelect";
import { useState } from "react";
import { useDidHide, useDidShow } from "@tarojs/taro";
import type {
  ModerationAuditEntry, ModerationContentStatus, ModerationItem, ModerationItemDetail,
  ModerationQuery, ModerationTargetType, ModerationVerdict, SectionSummary,
} from "@perfectly/contracts";
import { AdminForm, AdminPager, AdminRead, useAdminRead } from "@/components/management/AdminUi";
import { LiveAttachment } from "@/components/media/LivePostMedia";
import { MediaAttachment } from "@/components/media/MediaAttachment";
import { moderationApi } from "@/services/moderation";
import { confirmAction } from "@/services/navigation";
import { fullDate } from "@/utils/date";
import { PollDeadlinePicker } from "@/components/special-posts/PollDeadlinePicker";

const types: Record<ModerationTargetType, string> = { POST: "帖子", COMMENT: "评论", CHANNEL_MESSAGE: "频道消息", FILE: "文件", COMMENT_ATTACHMENT: "评论附件" };
const statuses: Record<ModerationContentStatus, string> = {
  PENDING: "待审核", PUBLISHED: "已发布", HIDDEN: "已隐藏", REJECTED: "已驳回", DELETED: "已删除",
};
const verdicts: Record<ModerationAuditEntry["verdict"], string> = {
  PASS: "通过", REJECT: "驳回", HIDE: "隐藏", DELETE: "删除", RESTORE: "恢复",
  PENDING: "转人工", BLOCK: "拦截", REVISE: "要求修改",
};
const sources = { RULE: "规则", AI: "模型审核", FALLBACK: "降级审核", MANUAL: "人工复核" };

export function ContentReviewPanel({ communityId, sections }: { communityId?: number; sections?: SectionSummary[] }) {
  const [draft, setDraft] = useState<ModerationQuery>({ status: "PENDING" });
  const [query, setQuery] = useState<ModerationQuery>({ status: "PENDING", page: 1 });
  const [selected, setSelected] = useState<ModerationItem>();
  const result = useAdminRead((signal) => moderationApi.list({ ...query, communityId }, signal), [query, communityId]);
  const apply = (change: Partial<ModerationQuery>) => setDraft({ ...draft, ...change });
  return <>
    <form className="management-form" aria-label="内容筛选" onSubmit={(event) => {
      event.preventDefault(); setSelected(undefined); setQuery({ ...draft, page: 1 });
    }}>
      <fieldset>
        <label className="management-field">作者<input className="text-input" maxLength={64} value={draft.author ?? ""}
          onChange={(event) => apply({ author: event.target.value })} /></label>
        {sections ? <label className="management-field">所属分区
          <DropdownSelect
            label="所属分区"
            value={draft.sectionId ?? ""}
            options={[
              { value: "", label: "全部分区" },
              ...(sections.map(({ id, name }) => ({ value: id, label: name }))),
            ]}
            onChange={(nextValue) => apply({ sectionId: Number(nextValue) || undefined })}
          />
        </label> : null}
        <label className="management-field">内容类型
          <DropdownSelect
            label="内容类型"
            value={draft.type ?? ""}
            options={[
              { value: "", label: "全部类型" },
              ...(Object.entries(types).filter(([type]) => !__MOCK_MODE__ || ["POST", "COMMENT", "FILE"].includes(type)).map(([type, label]) => ({ value: type, label }))),
            ]}
            onChange={(nextValue) => apply({ type: nextValue as ModerationTargetType || undefined })}
          />
        </label>
        <label className="management-field">内容状态
          <DropdownSelect
            label="内容状态"
            value={draft.status ?? ""}
            options={[
              { value: "", label: "全部状态" },
              ...(Object.entries(statuses).filter(([status]) => __MOCK_MODE__ || status !== "REJECTED").map(([status, label]) => ({ value: status, label }))),
            ]}
            onChange={(nextValue) => apply({ status: nextValue as ModerationContentStatus || undefined })}
          />
        </label>
        <PollDeadlinePicker label="发布起日（北京时间）" title="选择发布起日" hint="可留空" mode="date"
          value={draft.dateFrom ?? ""} onChange={(dateFrom) => apply({ dateFrom: dateFrom || undefined })} disabled={false} />
        <PollDeadlinePicker label="发布止日（北京时间）" title="选择发布止日" hint="可留空" mode="date"
          value={draft.dateTo ?? ""} onChange={(dateTo) => apply({ dateTo: dateTo || undefined })} disabled={false} />
        <button type="submit" className="primary-button">查询内容</button>
      </fieldset>
    </form>
    <AdminRead result={result}>{(data) => <>
      {data.items.length ? <ul className="management-list" aria-label="审核内容列表">
        {data.items.map((item) => <li key={`${item.type}:${item.id}`} className="management-item-heading">
          <div>
            <strong>{item.title || item.body?.slice(0, 45) || "附件内容"}</strong>
            <p>{types[item.type]} #{item.id} · {item.author.displayName} · {statuses[item.status]} · {fullDate(item.createdAt)}</p>
          </div>
          <button type="button" className="secondary-button" onClick={() => setSelected(item)}>查看{types[item.type]} {item.id}</button>
        </li>)}
      </ul> : <p role="status">暂无符合条件的内容</p>}
      <AdminPager result={data} onPage={(page) => { setSelected(undefined); setQuery({ ...query, page }); }} />
    </>}</AdminRead>
    {selected ? <ContentDetail key={`${selected.type}:${selected.id}`} selected={selected} onSaved={() => {
      if ((query.page ?? 1) > 1 && query.status && result.data?.items.length === 1) setQuery({ ...query, page: query.page! - 1 });
      else result.retry();
    }} /> : null}
  </>;
}

function ContentDetail({ selected, onSaved }: { selected: ModerationItem; onSaved: () => void }) {
  const [visible, setVisible] = useState(true);
  useDidShow(() => setVisible(true));
  useDidHide(() => setVisible(false));
  const result = useAdminRead((signal) => moderationApi.detail(selected.type, selected.id, signal), [selected.type, selected.id]);
  return <AdminRead result={result}>{(item) => <section className="management-panel" aria-label="审核详情">
    <h3>{item.title || `${types[item.type]} #${item.id}`}</h3>
    <p>{statuses[item.status]} · @{item.author.username} · 社区 #{item.communityId}{item.sectionId == null ? "" : " / 分区 #" + item.sectionId} · {fullDate(item.createdAt)}</p>
    {item.body ? <p className="management-content">{item.body}</p> : null}
    <ReviewMedia item={item} visible={visible} />
    <ReviewHistory item={item} />
    <h3>处置记录</h3>
    <AuditList items={item.audit} />
    {item.allowed.length ? <ReviewForm key={item.revision} item={item} save={async (verdict, reason) => {
      result.setData(await moderationApi.review(item.type, item.id, { verdict, reason, revision: item.revision }));
      onSaved();
    }} /> : null}
    <button type="button" className="secondary-button" onClick={result.retry}>重新读取内容</button>
  </section>}</AdminRead>;
}

export function AuditList({ items }: { items: ModerationAuditEntry[] }) {
  return items.length ? <ul className="management-list">{items.map((item) => <li key={item.id}>
    <strong>{sources[item.source]} · {verdicts[item.verdict]}</strong>
    <p>{item.actor?.displayName ?? "系统"} · {fullDate(item.createdAt)}</p>
    <p>{item.reason}</p>
    {item.matches.length ? <p>命中：{item.matches.map((match) => `${match.scope === "PLATFORM" ? "平台" : "社区"} / ${match.term} / ${match.action}`).join("；")}</p> : null}
  </li>)}</ul> : <p>暂无处置记录</p>;
}

function ReviewForm({ item, save }: { item: ModerationItemDetail; save: (verdict: ModerationVerdict, reason: string) => Promise<void> }) {
  const [verdict, setVerdict] = useState(item.allowed[0]);
  const [reason, setReason] = useState("");
  return <AdminForm label="提交处置" save={async () => {
    if (verdict !== "PASS" && !await confirmAction({
      title: verdicts[verdict] + types[item.type],
      content: `社区 #${item.communityId} · ${item.title || types[item.type]} #${item.id}（@${item.author.username}）。确认后更新用户可见状态并记录原因。`,
      confirmText: "确认处置",
    })) return false;
    await save(verdict, reason);
  }}>
    <label className="management-field">处置结论
      <DropdownSelect
        label="处置结论"
        value={verdict}
        options={item.allowed.map((option) => ({ value: option, label: verdicts[option] }))}
        onChange={(nextValue) => setVerdict(nextValue as ModerationVerdict)}
      />
    </label>
    <label className="management-field">处置原因<input className="text-input" required value={reason} maxLength={255}
      onChange={(event) => setReason(event.target.value)} /></label>
  </AdminForm>;
}

export function ReviewMedia({ item, visible }: { item: ModerationItemDetail; visible: boolean }) {
  return <>
    {item.attachments.length ? <div className="post-attachments" aria-label="待审媒体">
      {item.attachments.map(({ file, altText }) => <div key={file.id}>
        <p>{file.name} · {file.mimeType} · {file.size} B · {file.availability}</p>
        <MediaAttachment file={file} altText={altText} active={visible} moderation={{ type: item.type, id: item.id }} />
      </div>)}
    </div> : null}
    {visible && item.liveAttachments?.length ? <div className="post-attachments" aria-label="待审媒体">
      {item.liveAttachments.map((file) => <div key={file.id}>
        <p>{file.name} · {file.mimeType} · {file.size} B</p>
        <LiveAttachment file={file} />
      </div>)}
    </div> : null}
  </>;
}

const modelStates = { SUCCESS: "模型审核完成", TIMEOUT: "模型超时", ERROR: "调用失败", INVALID_OUTPUT: "返回格式有误", FALLBACK: "已用备用策略" };
export const riskLabels = { HIGH: "高风险", MEDIUM: "中风险", LOW: "低风险" };
export const recommendationLabels = { PASS: "通过", REVIEW: "转人工", REJECT: "驳回" };

export function ReviewHistory({ item }: { item: ModerationItemDetail }) {
  return <>
    <h3>模型调用记录</h3>
    {item.reviews.length ? <ul className="management-list">{item.reviews.map((review) => <li key={review.id}>
      <strong>{modelStates[review.status]} · {review.risk ? riskLabels[review.risk] : "无风险结果"}</strong>
      <p>{fullDate(review.createdAt)}</p>
      <details><summary>技术详情</summary>
        <p>{review.provider} / {review.modelName} {review.modelVersion} · {review.latencyMs} ms</p>
        <p>{review.status} · {review.risk ?? "—"} · {review.recommendation ?? "—"}</p>
      </details>
      {review.labels.length ? <p>标签：{review.labels.join("、")}</p> : null}
      {review.recommendation ? <p>建议：{recommendationLabels[review.recommendation]}</p> : null}
      {review.rationale ? <p>{review.fallbackReason ? "规则说明" : "模型理由"}：{review.rationale}</p> : null}
      {review.matchedRules?.length ? <ul aria-label="命中的审核规则">{review.matchedRules.map(rule => <li key={rule.id}>{rule.id} · {rule.text}</li>)}</ul> : null}
      {review.fallbackReason ? <p>启用备用策略的原因：{review.fallbackReason}</p> : null}
    </li>)}</ul> : <p>暂无模型记录</p>}
  </>;
}

export { types as reviewTypes, statuses as reviewStatuses, verdicts as reviewVerdicts };
