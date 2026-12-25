import type { ReactNode } from "react";
import { ChartNoAxesColumn, Gift, MessageCircleQuestionMark, Star, Target } from "lucide-react";
import type { Post } from "@perfectly/contracts";
import { ScorePreviewRows } from "./ScoreCards";
import "./SpecialPreview.css";

/** Compact feed preview of a special post: what the activity asks and when it closes. */
export function SpecialPreview({ post }: { post: Post }) {
  const config = post.typeConfig;
  const closesAt = config && "closesAt" in config ? config.closesAt : null;

  const topic = config && "topic" in config ? config.topic : undefined;
  if (post.postType === "SCORE") {
    return <Frame kind="score" icon={<Star size={14} aria-hidden="true" />} label="多对象打分" topic={topic} closesAt={closesAt}>
      {post.scorePreview?.targets.length ? <ScorePreviewRows preview={post.scorePreview} /> : null}
    </Frame>;
  }

  if (post.postType === "POLL" && config && "options" in config && "mode" in config) {
    return <Frame kind="poll" icon={<ChartNoAxesColumn size={14} aria-hidden="true" />}
      label={config.mode === "MULTIPLE" ? "投票 · 多选" : "投票"} topic={config.topic} closesAt={closesAt}>
      <Choices labels={config.options.map(({ label }) => label)} />
    </Frame>;
  }
  if (post.postType === "PREDICTION" && config && "options" in config) {
    return <Frame kind="prediction" icon={<Target size={14} aria-hidden="true" />} label="竞猜" topic={config.topic} closesAt={closesAt}>
      <Choices labels={config.options.map(({ label }) => label)} versus />
    </Frame>;
  }
  if (post.postType === "LOTTERY" && config && "prize" in config) {
    return <Frame kind="lottery" icon={<Gift size={14} aria-hidden="true" />} label="抽奖" topic={config.topic} closesAt={closesAt}
      deadlineLabel="报名截止">
      <p className="special-preview__prize">
        <span>奖品</span><strong>{config.prize}</strong><em>{config.winnerCount} 个名额</em>
      </p>
    </Frame>;
  }
  const fallback = fallbacks[post.postType];
  return fallback ? <Frame kind={fallback.kind} icon={fallback.icon} label={fallback.label} topic={topic} closesAt={closesAt} /> : null;
}

const fallbacks: Record<string, { kind: string; label: string; icon: ReactNode }> = {
  POLL: { kind: "poll", label: "投票", icon: <ChartNoAxesColumn size={14} aria-hidden="true" /> },
  PREDICTION: { kind: "prediction", label: "竞猜", icon: <Target size={14} aria-hidden="true" /> },
  LOTTERY: { kind: "lottery", label: "抽奖", icon: <Gift size={14} aria-hidden="true" /> },
  QA: { kind: "qa", label: "问答", icon: <MessageCircleQuestionMark size={14} aria-hidden="true" /> },
};

function Frame({ kind, icon, label, topic, closesAt, deadlineLabel = "截止", children }: {
  kind: string; icon: ReactNode; label: string; topic?: string; closesAt: string | null; deadlineLabel?: string; children?: ReactNode;
}) {
  const deadline = closesAt ? deadlineText(closesAt, deadlineLabel) : null;
  return <span className={`special-preview special-preview--${kind}`}>
    <span className="special-preview__head">
      <span className="special-preview__type">{icon}{label}</span>
      {deadline ? <time className="special-preview__deadline" dateTime={closesAt!}>{deadline}</time> : null}
    </span>
    {topic ? <span className="special-preview__topic">{topic}</span> : null}
    {children}
  </span>;
}

function Choices({ labels, versus = false }: { labels: string[]; versus?: boolean }) {
  const shown = labels.slice(0, 4);
  return <span className={`special-preview__choices${versus && shown.length === 2 ? " special-preview__choices--versus" : ""}`}>
    {shown.map((label, index) => <span className="special-preview__choice" key={`${index}-${label}`}>{label}</span>)}
    {labels.length > shown.length ? <span className="special-preview__more">另有 {labels.length - shown.length} 项</span> : null}
  </span>;
}

function deadlineText(closesAt: string, label: string) {
  const end = Date.parse(closesAt);
  if (!Number.isFinite(end)) return null;
  const left = end - Date.now();
  if (left <= 0) return "已截止";
  const hours = Math.floor(left / 3_600_000);
  if (hours < 1) return `${Math.max(1, Math.ceil(left / 60_000))} 分钟后${label}`;
  if (hours < 48) return `${hours} 小时后${label}`;
  return `${Math.floor(hours / 24)} 天后${label}`;
}
