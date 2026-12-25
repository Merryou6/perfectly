import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import { Check, Send } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { PublishCommunityAnnouncementInput } from "@perfectly/contracts";
import { useAdminWrite } from "@/components/management/AdminUi";
import { communityAnnouncementsApi } from "@/services/community-announcements";
import { characterCount } from "@/utils/account";
import { CommunityAnnouncements } from "../feed/CommunityAnnouncements";
import "./publish-announcement.css";

const titleLimit = 60;
const textLimit = 255;

export function PublishAnnouncementPanel({ id, onDirty, onViewHome }: {
  id: number;
  onDirty: (dirty: boolean) => void;
  onViewHome: () => void;
}) {
  const titleHintId = useId();
  const textHintId = useId();
  const titleId = useId();
  const bodyId = useId();
  const [revision, refresh] = useState(0);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const attempt = useRef<PublishCommunityAnnouncementInput>();
  const write = useAdminWrite();
  const heading = title.trim();
  const content = body.trim();
  const text = [heading, content].filter(Boolean).join("\n\n");
  const length = characterCount(text);
  const titleTooLong = characterCount(heading) > titleLimit;
  const textTooLong = length > textLimit;
  const canPublish = Boolean(heading) && !titleTooLong && !textTooLong;

  useEffect(() => onDirty(Boolean(text)), [onDirty, text]);

  const publish = () => write.run(async () => {
    const previous = attempt.current;
    const input = previous?.text === text ? previous : { text, clientRequestId: bytesToHex(randomBytes(16)) };
    attempt.current = input;
    await communityAnnouncementsApi.publish(id, input);
    attempt.current = undefined;
    refresh(value => value + 1);
    setTitle("");
    setBody("");
  });

  return <><form aria-label="撰写公告" className="announcement-compose" onSubmit={(event) => {
    event.preventDefault();
    if (canPublish) void publish();
  }}>
    <fieldset disabled={write.pending}>
      <div className="announcement-compose__fields">
        <div className="management-field">
          <label htmlFor={titleId}>标题</label>
          <input id={titleId} className="text-input" value={title} required aria-invalid={titleTooLong || undefined}
            aria-describedby={titleHintId} onChange={(event) => { setTitle(event.target.value); write.clearError(); }} />
        </div>
        <p id={titleHintId} className="announcement-compose__hint" data-invalid={titleTooLong || undefined}>标题最多 {titleLimit} 个字符</p>
        <div className="management-field">
          <label htmlFor={bodyId}>正文（选填）</label>
          <textarea id={bodyId} className="text-input" value={body} rows={6} aria-invalid={textTooLong || undefined}
            aria-describedby={textHintId} onChange={(event) => { setBody(event.target.value); write.clearError(); }} />
        </div>
        <p id={textHintId} className="announcement-compose__hint" data-invalid={textTooLong || undefined}>
          标题和正文共 {length} / {textLimit} 个字符
        </p>
      </div>
      <aside className="announcement-compose__preview" aria-label="公告预览">
        <h3>公告预览</h3>
        {heading ? <article>
          <h4>{heading}</h4>
          {content ? <p>{content}</p> : null}
        </article> : <p>填写标题后可预览公告。</p>}
      </aside>
      <div className="announcement-compose__actions">
        <small>发布后会显示在社区首页。</small>
        <button type="submit" className="primary-button" disabled={!canPublish}>
          <Send size={15} aria-hidden="true" />{write.pending ? "正在发布" : "发布公告"}
        </button>
      </div>
    </fieldset>
    {write.error ? <p className="form-error" role="alert">{write.error}</p> : null}
    {write.saved && !text ? <div className="announcement-compose__success">
      <span role="status"><Check size={16} aria-hidden="true" />公告已发布</span>
      <button type="button" className="text-button" onClick={onViewHome}>查看社区首页</button>
    </div> : null}
  </form>
    <CommunityAnnouncements id={id} refreshKey={revision} recent />
  </>;
}
