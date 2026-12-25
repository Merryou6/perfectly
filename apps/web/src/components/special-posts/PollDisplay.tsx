import type { ReactNode } from "react";
import { ChartNoAxesColumn, Check, Gift, MessageCircleQuestionMark, Star, Target } from "lucide-react";
import type { PredictionConfig } from "@perfectly/contracts";

export type ActivityKind = "poll" | "prediction" | "score" | "qa" | "lottery";

const kinds: Record<ActivityKind, { type: string; Icon: typeof Star }> = {
  poll: { type: "投票", Icon: ChartNoAxesColumn },
  prediction: { type: "竞猜", Icon: Target },
  score: { type: "多对象打分", Icon: Star },
  qa: { type: "问答", Icon: MessageCircleQuestionMark },
  lottery: { type: "抽奖", Icon: Gift },
};

/** Shared header for every special-post panel: type and status, topic, rules, and the time box. */
export function ActivityHeading({ kind, topic, status, rules, timing, open = true }: {
  kind: ActivityKind; topic?: string; status: string; rules?: ReactNode; timing?: ReactNode; open?: boolean;
}) {
  const { type, Icon } = kinds[kind];
  return <header className={`poll-heading activity-heading activity-heading--${kind}`} data-open={open}>
    <div className="poll-heading__main">
      <p className="poll-heading__status"><span className="activity-heading__icon"><Icon size={14} aria-hidden="true" /></span>{type} · {status}</p>
      <h2>{topic || type}</h2>
      {rules ? <p className="poll-heading__rules">{rules}</p> : null}
    </div>
    {timing && <div className="poll-heading__timing">{timing}</div>}
  </header>;
}

export function PollHeading({ topic, status, rules, timing, prediction = false }: {
  topic?: string; status: string; rules: string; timing?: ReactNode; prediction?: boolean;
}) {
  return <ActivityHeading kind={prediction ? "prediction" : "poll"} topic={topic} status={status} rules={rules} timing={timing}
    open={status === "进行中" || status === "未开始"} />;
}

/** Countdown shown in the header time box. */
export function ActivityTimer({ label, children }: { label: string; children: ReactNode }) {
  return <p className="live-special__timer" role="timer" aria-label="活动倒计时">
    <span className="live-special__timer-label">{label}</span>
    <span className="live-special__timer-value">{children}</span>
  </p>;
}

export function predictionRules(allowChange: boolean, visibility: PredictionConfig["resultsVisibility"]) {
  const visibilityLabel = {
    ALWAYS: "实时显示参与统计",
    AFTER_CLOSE: "截止后公开统计",
    AFTER_PARTICIPATION: "参与后可见统计，截止后公开",
  }[visibility];
  return `单选 · ${allowChange ? "截止前可修改" : "提交后不可修改"} · ${visibilityLabel}`;
}

export function PollOption({ label, multiple = false, selected, mine, disabled, onChange, count, participants, prediction = false, correct, name = "poll-option" }: {
  label: string; multiple?: boolean; selected: boolean; mine: boolean; disabled?: boolean;
  onChange: (checked: boolean) => void; count?: number; participants?: number;
  prediction?: boolean; correct?: boolean; name?: string;
}) {
  const percentage = participants && count !== undefined ? Math.round(count / participants * 100) : 0;
  return <label className="poll-option" data-selected={selected} data-correct={correct}>
    <span className="poll-option__row">
      <input type={multiple ? "checkbox" : "radio"} name={name} aria-label={label} checked={selected} disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.checked)} />
      <span className="poll-option__choice">
        <span className="poll-option__label">{label}</span>
        {correct && <span className="poll-option__correct"><Check size={12} aria-hidden="true" /> 正确答案</span>}
      </span>
      {mine && <span className="poll-option__mine"><Check size={13} aria-hidden="true" /> {prediction ? "我的预测" : "已投"}</span>}
      {count !== undefined && <span className="poll-option__result"><strong>{percentage}%</strong><span>{count} {prediction ? "人" : "票"}</span></span>}
    </span>
    {count !== undefined && <span className="poll-option__track" aria-hidden="true">
      <span style={{ width: `${percentage}%` }} />
    </span>}
  </label>;
}
