import { useEffect, useRef, useState, type FormEvent } from "react";
import { confirmAction, openLogin, openPublicProfile } from "@/services/navigation";
import { liveSpecialApi, type LiveSpecialState } from "@/services/live-special";
import { useAuthStore } from "@/store/auth";
import { fullDate } from "@/utils/date";
import { activityRemaining, refreshAtBoundary } from "./activity-clock";
import { PageState } from "@/components/PageState";

const names = { POLL: "投票", RATING: "多对象打分", LOTTERY: "抽奖", PREDICTION: "竞猜", QNA: "问答" };
const statuses = { OPEN: "进行中", CLOSED: "已结束", SCHEDULED: "未开始", CANCELLED: "已取消" };

export function LiveSpecialPanel({ postId, onComment }: { postId: number; onComment: () => void }) {
  const user = useAuthStore((state) => state.user);
  const token = useAuthStore((state) => state.token);
  const sameSession = () => token === useAuthStore.getState().token;
  const [attempt, retry] = useState(0);
  const [state, setState] = useState<LiveSpecialState>();
  const [selected, setSelected] = useState<number[]>([]);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [answer, setAnswer] = useState<number>();
  const [includeComment, setIncludeComment] = useState(false);
  const [clock, tick] = useState(Date.now);
  const [skew, setSkew] = useState(0);
  const [boundaryError, setBoundaryError] = useState("");
  const [boundaryAttempt, retryBoundary] = useState(0);
  const [comment, setComment] = useState("");
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const pending = useRef<AbortController>();
  const apply = (next: LiveSpecialState) => {
    setSkew(Date.parse(next.serverTime) - Date.now()); tick(Date.now());
    setState(next); setSelected(Array.isArray(next.myEntry) ? next.myEntry : []);
    const initial = next.config.type === "RATING" && next.myEntry && !Array.isArray(next.myEntry) ? next.myEntry : {};
    setScores(Object.fromEntries(Object.entries(initial).filter((entry): entry is [string, number] => typeof entry[1] === "number")));
  };
  useEffect(() => {
    const controller = new AbortController();
    void liveSpecialApi.get(postId, Boolean(user), controller.signal).then(apply, (err: Error) => {
      if (!controller.signal.aborted) setError(err.message);
    });
    return () => controller.abort();
  }, [postId, user?.id, attempt]);
  useEffect(() => () => pending.current?.abort(), [postId, user?.id]);
  const boundary = state?.status === "SCHEDULED" ? state.startsAt : state?.status === "OPEN" ? state.endsAt : null;
  const remaining = activityRemaining(boundary, clock + skew);
  useEffect(() => {
    if (!boundary) return;
    const timer = setInterval(() => tick(Date.now()), 500);
    return () => clearInterval(timer);
  }, [boundary]);
  useEffect(() => {
    setBoundaryError("");
    if (!boundary || remaining?.seconds !== 0 || saving) return;
    const controller = new AbortController();
    const request = async () => {
      const next = await liveSpecialApi.get(postId, Boolean(user), controller.signal);
      const nextBoundary = next.status === "SCHEDULED" ? next.startsAt : next.status === "OPEN" ? next.endsAt : null;
      return next.status !== state?.status || nextBoundary !== boundary ? next : null;
    };
    void refreshAtBoundary(request, controller.signal).then((next) => {
      if (controller.signal.aborted) return;
      if (next) apply(next);
      else setBoundaryError("暂时无法确认最新活动状态。");
    });
    return () => controller.abort();
  }, [postId, user?.id, boundary, state?.status, remaining?.seconds, saving, boundaryAttempt]);

  if (!state) return error ? <PageState kind="error" title="活动加载失败" message={error} retry={() => { setError(""); retry(attempt + 1); }} />
    : <PageState kind="loading" message="正在读取活动" />;
  const { config } = state;
  const isRating = config.type === "RATING";
  const isChoice = config.type === "POLL" || config.type === "PREDICTION";
  const choices = config.type === "POLL" ? config.maxChoices ?? 1 : 1;
  const options = config.options ?? [];
  const previousScores = isRating && state.myEntry && !Array.isArray(state.myEntry) ? state.myEntry : {};
  const changedScores = Object.fromEntries(Object.entries(scores).filter(([key, value]) => previousScores[key] !== value));
  const participationWindowOpen = state.status === "OPEN" && remaining?.seconds !== 0;
  const canParticipate = Boolean(participationWindowOpen && state.canParticipate);
  const canSend = config.type === "LOTTERY" || (isRating ? Object.keys(changedScores).length > 0 : selected.length > 0);
  const toggle = (id: number) => {
    if (choices === 1) { setSelected([id]); return; }
    setSelected((items) => items.includes(id) ? items.filter((item) => item !== id) : items.length < choices ? [...items, id] : items);
  };
  const mutate = async (operation: "participate" | "resolve" | "cancel") => {
    if (pending.current || !sameSession()) return;
    const controller = new AbortController();
    pending.current = controller;
    setError(""); setFeedback(""); setSaving(true);
    try {
      if (operation === "participate") {
        const { activity, comment: saved } = await liveSpecialApi.participate(postId, {
          ...(isRating ? { value: changedScores } : config.type === "PREDICTION" ? { value: selected[0] }
            : config.type === "POLL" ? { value: selected } : {}),
          ...(includeComment && state.commentsEnabled && (config.type === "POLL" || isRating)
            ? { includeComment: true, ...(comment.trim() ? { comment: comment.trim() } : {}) } : {}),
        }, controller.signal);
        if (controller.signal.aborted || !sameSession()) return;
        apply(activity); setComment(""); setIncludeComment(false); setFeedback("参与已保存");
        if (saved) onComment();
      } else {
        const confirmed = await confirmAction({ title: operation === "cancel" ? "取消活动" : "确认公布活动结果",
          content: "该操作会更新所有用户看到的活动状态，确定继续吗？", confirmText: "确认" });
        if (!confirmed || controller.signal.aborted || !sameSession()) return;
        const next = await liveSpecialApi.resolve(postId, config.type === "PREDICTION" ? { optionId: answer } : {}, controller.signal, operation === "cancel");
        if (controller.signal.aborted || !sameSession()) return;
        apply(next);
        setFeedback(operation === "cancel" ? "活动已取消" : "活动结果已更新");
      }
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "操作失败");
    } finally {
      if (pending.current === controller) { pending.current = undefined; setSaving(false); }
    }
  };
  const submit = (event: FormEvent) => { event.preventDefault(); if (canParticipate && canSend) void mutate("participate"); };
  const me = user?.id;
  const winners = state.result?.winners;
  const prediction = options.find((item) => item.id === state.result?.optionId);

  return <section className="post-rating live-special-panel" aria-label={names[config.type]}>
    <div className="live-special__head">
      <h2>{names[config.type]} · {statuses[state.status]}</h2>
      {remaining && (state.status === "SCHEDULED" || state.status === "OPEN") ? <p className="live-special__timer" role="timer" aria-label="活动倒计时">
        {remaining.seconds === 0 ? (boundaryError ? "活动状态待确认" : "正在更新活动状态…") : `${state.status === "SCHEDULED" ? "距开始" : "距截止"} ${remaining.label}`}
      </p> : null}
    </div>
    {config.topic ? <p className="live-special__topic">{config.topic}</p> : null}
    {config.prize ? <p>奖品：{config.prize} · 最多 {config.winnerCount} 人中奖</p> : null}
    {config.type === "LOTTERY" ? <p className="muted">{config.memberOnly ? "仅已加入社区的成员可报名" : "登录后可报名"} · 每人可报名一次</p> : null}
    {state.membershipRequired ? <p className="detail-restriction">请先加入社区再报名。</p> : null}
    {config.type === "POLL" ? <p className="muted">{choices === 1 ? "单选" : `最多可选 ${choices} 项`} · {config.allowChange === false ? "提交后不可修改" : "截止前可修改"}
      {" · "}{state.resultsVisibility === "AFTER_CLOSE" ? "结束后显示结果" : state.resultsVisibility === "AFTER_PARTICIPATION" ? "参与后可见，结束后公开" : "实时显示结果"}</p> : null}
    {config.description ? <p>{config.description}</p> : null}
    {config.eligibility ? <p className="muted">参与资格：{config.eligibility}</p> : null}
    {config.minParticipants ? <p className="muted">最低参与人数：{config.minParticipants}</p> : null}
    {state.startsAt ? <p className="muted live-special__meta">开始：{fullDate(state.startsAt)}</p> : null}
    {state.endsAt ? <p className="muted live-special__meta">截止：{fullDate(state.endsAt)}</p> : null}
    {boundaryError ? <div className="interaction-actions">
      <p className="form-error" role="alert">{boundaryError}</p>
      <button type="button" className="secondary-button" onClick={() => {
        setBoundaryError("");
        retryBoundary((value) => value + 1);
      }}>重试刷新活动状态</button>
    </div> : null}
    {state.status === "CLOSED" && !state.result && (config.type === "LOTTERY" || config.type === "PREDICTION")
      ? <p className="muted">{config.type === "LOTTERY" ? "已截止，等待开奖" : "已截止，等待公布答案"}</p> : null}
    {state.statistics && config.type !== "QNA" ? <p className="live-special__stat">{state.statistics.participants} 人参与</p> : null}
    {prediction ? <p className="rating-mine">正确答案：{prediction.label}</p> : null}
    {state.result?.insufficient ? <p className="muted">未达到最低参与人数，本轮未产生中奖者。</p>
      : winners ? <p className="live-special__stat">中奖 {winners.length} 人{me && state.myEntry ? (winners.includes(me) ? "，你已中奖" : "，你未中奖") : ""}</p> : null}
    {state.winnerProfiles?.length ? <ul className="live-special__winners" aria-label="中奖名单">{state.winnerProfiles.map((winner) => <li key={winner.id}>
      <button type="button" className="text-button" onClick={() => openPublicProfile(winner.id)}>{winner.displayName}</button>
    </li>)}</ul> : null}
    {config.type === "QNA" ? <p className="muted">{state.result?.commentId ? "已有采纳答案" : "在下方发表评论回答问题"}</p> : null}
    <form className="live-special__form" onSubmit={submit}>
      <div className="live-special__options">
      {options.map((item) => {
        const stats = state.statistics?.options?.find(({ id }) => id === item.id);
        const lockedScore = config.allowChange === false && typeof previousScores[item.id] === "number";
        return <p className="live-special__option" key={item.id}><label>
          {isChoice ? <input type={choices === 1 ? "radio" : "checkbox"} name={`activity-option-${postId}`}
            checked={selected.includes(item.id)} disabled={saving || !canParticipate || (choices > 1 && !selected.includes(item.id) && selected.length >= choices)}
            onChange={() => toggle(item.id)} /> : null}
          {" "}<span className="live-special__option-label">{item.label}</span>
          {isRating ? <> <select className="rating-select__native" aria-label={`给 ${item.label} 打分`} value={scores[item.id] ?? ""} disabled={saving || !canParticipate || lockedScore}
            onChange={(event) => setScores((current) => {
              if (event.target.value !== "") return { ...current, [item.id]: Number(event.target.value) };
              const next = { ...current }; delete next[item.id]; return next;
            })}>
            <option value="">未评分</option>
            {Array.from({ length: (config.max ?? 5) - (config.min ?? 1) + 1 }, (_, i) => i + (config.min ?? 1))
              .map((score) => <option key={score} value={score}>{score} 分</option>)}
          </select></> : null}
        </label>{stats ? <span className="live-special__option-stat">{` · ${stats.count ?? 0} 人${typeof stats.average === "number" ? `，平均 ${stats.average.toFixed(1)} 分` : ""}`}</span> : ""}</p>;
      })}
      </div>
      {canParticipate && state.commentsEnabled && (config.type === "POLL" || isRating) ? <div className="live-special__comment">
        <label><input type="checkbox" checked={includeComment} onChange={(event) => setIncludeComment(event.currentTarget.checked)} />同时发布一条附带结果的评论</label>
        {includeComment ? <label className="live-special__comment-field">附带评论（选填）
          <textarea className="text-area" value={comment} maxLength={1600} onChange={(event) => setComment(event.target.value)} />
        </label> : null}
      </div> : null}
      <div className="live-special__actions">
      {canParticipate ? <button type="submit" className="primary-button" disabled={saving || !canSend}>
        {config.type === "LOTTERY" ? "报名抽奖" : state.myEntry ? "更新参与" : "提交参与"}
      </button> : !user && participationWindowOpen && config.type !== "QNA" ? (
        <button type="button" className="secondary-button" onClick={openLogin}>登录后参与</button>
      ) : null}
      </div>
    </form>
    {config.type === "LOTTERY" && state.myEntry ? <p className="rating-mine">已报名</p> : null}
    {state.canResolve && config.type !== "QNA" ? <div className="interaction-actions live-special__resolve">
      {config.type === "PREDICTION" ? <label className="rating-select">正确答案
        <select className="rating-select__native" value={answer ?? ""} onChange={(event) => setAnswer(event.target.value ? Number(event.target.value) : undefined)}>
          <option value="">请选择</option>{options.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </label> : null}
      <button type="button" className="secondary-button" disabled={saving || (config.type === "PREDICTION" && !answer)}
        onClick={() => void mutate("resolve")}>{config.type === "LOTTERY" ? "开奖" : config.type === "PREDICTION" ? "公布答案" : "结束活动"}</button>
    </div> : null}
    {state.canCancel ? <button type="button" className="secondary-button" disabled={saving} onClick={() => void mutate("cancel")}>取消活动</button> : null}
    {feedback ? <p className="interaction-feedback" role="status">{feedback}</p> : null}
    {error ? <p className="form-error" role="alert">{error}</p> : null}
  </section>;
}
