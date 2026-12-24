import { DropdownSelect } from "@/components/DropdownSelect";
import type { CommentWriteResult, ScoreValue } from "@perfectly/contracts";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ShieldCheck, Trophy, Users } from "lucide-react";
import { confirmAction, openLogin, openPublicProfile } from "@/services/navigation";
import { liveSpecialApi, type LiveSpecialState } from "@/services/live-special";
import { useAuthStore } from "@/store/auth";
import { fullDate } from "@/utils/date";
import { activityRemaining, refreshAtBoundary } from "./activity-clock";
import { PageState } from "@/components/PageState";
import { ActivityHeading, ActivityTimer, PollHeading, PollOption, predictionRules } from "@/components/special-posts/PollDisplay";
import { ScoreCards } from "@/components/special-posts/ScoreCards";
import { PredictionComment, type AttachedCommentContext } from "./CommentEditor";

const names = { POLL: "投票", RATING: "多对象打分", LOTTERY: "抽奖", PREDICTION: "竞猜", QNA: "问答" };
const statuses = { OPEN: "进行中", CLOSED: "已结束", SCHEDULED: "未开始", CANCELLED: "已取消" };

export function LiveSpecialPanel({ postId, onComment, attachedComment, onAttachedComment }: {
  postId: number; onComment: () => void; attachedComment: AttachedCommentContext; onAttachedComment: (result: CommentWriteResult) => void;
}) {
  const user = useAuthStore((state) => state.user);
  const token = useAuthStore((state) => state.token);
  const sameSession = () => token === useAuthStore.getState().token;
  const [attempt, retry] = useState(0);
  const [state, setState] = useState<LiveSpecialState>();
  const [selected, setSelected] = useState<number[]>([]);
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
  const isPoll = config.type === "POLL";
  const isPrediction = config.type === "PREDICTION";
  const isLottery = config.type === "LOTTERY";
  const isRating = config.type === "RATING";
  const isChoice = isPoll || isPrediction;
  const canResolve = state.canResolve && config.type !== "QNA";
  const choices = config.type === "POLL" ? config.maxChoices ?? 1 : 1;
  const options = config.options ?? [];
  const previousScores = isRating && state.myEntry && !Array.isArray(state.myEntry) ? state.myEntry : {};
  const participationWindowOpen = state.status === "OPEN" && remaining?.seconds !== 0;
  const canParticipate = Boolean(participationWindowOpen && state.canParticipate);
  const canSend = config.type === "LOTTERY" || (!isRating && selected.length > 0);
  const toggle = (id: number) => {
    if (choices === 1) { setSelected([id]); return; }
    setSelected((items) => items.includes(id) ? items.filter((item) => item !== id) : items.length < choices ? [...items, id] : items);
  };
  const mutate = async (operation: "participate" | "resolve" | "cancel", rating?: ScoreValue) => {
    if (pending.current || !sameSession()) return;
    const controller = new AbortController();
    pending.current = controller;
    setError(""); setFeedback(""); setSaving(true);
    try {
      if (operation === "participate") {
        const { activity, comment: saved } = await liveSpecialApi.participate(postId, {
          ...(rating ? { value: { [rating.targetId]: rating.score } } : config.type === "PREDICTION" ? { value: selected[0] }
            : config.type === "POLL" ? { value: selected } : {}),
          ...(includeComment && state.commentsEnabled && isPoll
            ? { includeComment: true, ...(comment.trim() ? { comment: comment.trim() } : {}) } : {}),
        }, controller.signal);
        if (controller.signal.aborted || !sameSession()) return;
        apply(activity); setComment(""); setIncludeComment(false);
        if (!rating) setFeedback("参与已保存");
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
  const previousChoices = Array.isArray(state.myEntry) ? state.myEntry : [];
  const myPrediction = isPrediction ? options.find(({ id }) => id === previousChoices[0]) : undefined;
  const lotteryNote = config.type === "LOTTERY" ? config.eligibility?.trim() : undefined;
  const timer = remaining && (state.status === "SCHEDULED" || state.status === "OPEN")
    ? remaining.seconds === 0 ? <p className="live-special__timer" role="timer" aria-label="活动倒计时">{boundaryError ? "活动状态待确认" : "正在更新活动状态…"}</p>
      : <ActivityTimer label={state.status === "SCHEDULED" ? "距开始" : isLottery ? "距报名截止" : "距截止"}>{remaining.label}</ActivityTimer>
    : null;
  const timing = (timer || state.startsAt || state.endsAt) ? <>
    {timer}
    {(isPrediction || state.status === "SCHEDULED") && state.startsAt && <time dateTime={state.startsAt}>{fullDate(state.startsAt)} 开始</time>}
    {state.endsAt && <time dateTime={state.endsAt}>{fullDate(state.endsAt)} 截止</time>}
  </> : null;
  const kind = isLottery ? "lottery" : isRating ? "score" : "qa";
  const otherRules = isRating ? `每颗星 2 分，满分 10 分 · ${config.allowChange === false ? "打分后不可修改" : "截止前可改分"}`
    : config.type === "QNA" ? (state.result?.commentId ? "已有采纳答案" : "在下方发表评论回答问题，提问者可采纳一个回答") : undefined;

  return <section className={`live-special-panel activity-panel${isChoice ? " poll-panel" : ""}${isLottery ? " lottery-panel" : ""}${config.type === "QNA" ? " qa-panel" : ""}`} aria-label={names[config.type]}>
    {isChoice ? <PollHeading topic={config.topic} prediction={isPrediction}
      status={isPrediction && state.result?.optionId != null ? "已公布" : statuses[state.status]}
      rules={isPrediction ? predictionRules(config.allowChange !== false, state.resultsVisibility)
        : `${choices === 1 ? "单选" : `最多可选 ${choices} 项`} · ${config.allowChange === false ? "提交后不可修改" : "截止前可修改"} · ${state.resultsVisibility === "AFTER_CLOSE" ? "结束后显示结果" : state.resultsVisibility === "AFTER_PARTICIPATION" ? "参与后可见，结束后公开" : "实时显示结果"}`}
      timing={timing} /> : <ActivityHeading kind={kind} topic={config.topic} status={statuses[state.status]}
      open={state.status === "OPEN" || state.status === "SCHEDULED"} rules={otherRules} timing={timing} />}
    {isLottery && config.prize ? <div className="lottery-prize"><span className="lottery-prize__eyebrow">本次奖品</span>
      <strong>{config.prize}</strong></div> : null}
    {isLottery ? <p className="lottery-rule"><ShieldCheck size={15} aria-hidden="true" />{config.memberOnly ? "仅社区成员可报名" : "登录后可报名"} · 每人可报名一次</p> : null}
    {state.membershipRequired ? <p className="detail-restriction">请先加入社区再报名。</p> : null}
    {config.description ? <p className="activity-note">{config.description}</p> : null}
    {lotteryNote && <p className="lottery-note"><span>活动说明：</span>{lotteryNote}</p>}
    {config.minParticipants && !isLottery ? <p className="muted">最低参与人数：{config.minParticipants}</p> : null}
    {boundaryError ? <div className="interaction-actions">
      <p className="form-error" role="alert">{boundaryError}</p>
      <button type="button" className="secondary-button" onClick={() => {
        setBoundaryError("");
        retryBoundary((value) => value + 1);
      }}>重试刷新活动状态</button>
    </div> : null}
    {state.status === "CLOSED" && !state.result && (config.type === "LOTTERY" || config.type === "PREDICTION")
      ? <p className="muted">{config.type === "LOTTERY" ? "已截止，等待开奖" : "已截止，等待公布答案"}</p> : null}
    {isLottery ? <dl className="lottery-facts">
      <div><dt><Users size={15} aria-hidden="true" />报名</dt><dd><strong>{state.statistics?.participants ?? 0}</strong> 人已报名</dd></div>
      <div><dt><Trophy size={15} aria-hidden="true" />名额</dt><dd><strong>{config.winnerCount ?? 1}</strong> 人中奖</dd></div>
      {config.minParticipants && config.minParticipants > (config.winnerCount ?? 1) ? <div><dt>开奖条件</dt><dd>满 <strong>{config.minParticipants}</strong> 人</dd></div> : null}
    </dl> : null}
    {!isChoice && !isRating && state.statistics && config.type !== "QNA" && !isLottery ? <p className="live-special__stat">{state.statistics.participants} 人参与</p> : null}
    {state.result?.insufficient ? <p className="muted">未达到最低参与人数，本轮未产生中奖者。</p>
      : winners ? <p className="live-special__stat">中奖 {winners.length} 人{me && state.myEntry ? (winners.includes(me) ? "，你已中奖" : "，你未中奖") : ""}</p> : null}
    {state.winnerProfiles?.length ? <ul className="live-special__winners" aria-label="中奖名单">{state.winnerProfiles.map((winner) => <li key={winner.id}>
      <button type="button" className="text-button" onClick={() => openPublicProfile(winner.id)}>{winner.displayName}</button>
    </li>)}</ul> : null}
    {isRating ? <>
      <ScoreCards postId={postId} context={attachedComment}
        preview={{ participants: state.statistics?.participants ?? 0, targets: options.map(({ id, label }) => {
          const result = state.statistics?.options?.find((item) => item.id === id);
          return { id, label, count: result?.count ?? 0, average: result?.average ?? null };
        }) }}
        myScores={Object.entries(previousScores).flatMap(([targetId, score]) => typeof score === "number" ? [{ targetId: Number(targetId), score }] : [])}
        commentedScores={state.commentedScores} canRate={canParticipate} busy={saving} allowChange={config.allowChange !== false}
        onRate={(rating) => { if (previousScores[rating.targetId] !== rating.score) void mutate("participate", rating); }} onComment={onAttachedComment} />
      {!user && participationWindowOpen && <div className="live-special__actions"><button type="button" className="secondary-button" onClick={openLogin}>登录后参与</button></div>}
    </> : config.type === "QNA" ? null : <form className={isChoice ? "poll-form" : "live-special__form"} onSubmit={submit}>
      <div className={isChoice ? "poll-options" : "live-special__options"} role={isChoice ? "group" : undefined}
        aria-label={isChoice ? (isPrediction ? "选择预测" : "选择投票选项") : undefined}>
      {options.map((item) => {
        const stats = state.statistics?.options?.find(({ id }) => id === item.id);
        const checked = selected.includes(item.id);
        const choiceDisabled = saving || !canParticipate || (choices > 1 && !checked && selected.length >= choices);
        if (isChoice) return <PollOption key={item.id} label={item.label} multiple={choices > 1} selected={checked} mine={previousChoices.includes(item.id)}
          prediction={isPrediction} correct={isPrediction && state.result?.optionId === item.id} name={isPrediction ? `activity-option-${postId}` : undefined}
          disabled={choiceDisabled} onChange={() => toggle(item.id)} count={stats?.count} participants={state.statistics?.participants} />;
        return <p className="live-special__option" key={item.id}><label>
          {" "}<span className="live-special__option-label">{item.label}</span>
        </label>{stats ? <span className="live-special__option-stat">{stats.count ?? 0} 人</span> : null}</p>;
      })}
      </div>
      {canParticipate && state.commentsEnabled && isPoll ? <div className="live-special__comment">
        <label><input type="checkbox" checked={includeComment} onChange={(event) => setIncludeComment(event.currentTarget.checked)} />同时发布一条附带结果的评论</label>
        {includeComment ? <label className="live-special__comment-field">附带评论（选填）
          <textarea className="text-area" value={comment} maxLength={1600} onChange={(event) => setComment(event.target.value)} />
        </label> : null}
      </div> : null}
      <div className={isChoice ? "poll-actions" : "live-special__actions"}>
      {isChoice && <p className="poll-actions__total">{state.statistics ? `${state.statistics.participants} 人${isPrediction ? "参与" : "投票"}` : "当前结果未公开"}</p>}
      {canParticipate ? <button type="submit" className={`primary-button${isLottery ? " activity-cta" : ""}`} disabled={saving || !canSend}>
        {isChoice ? `${state.myEntry ? "更新" : "提交"}${isPrediction ? "预测" : "投票"}` : "报名抽奖"}
      </button> : !user && participationWindowOpen ? (
        <button type="button" className="secondary-button" onClick={openLogin}>登录后参与</button>
      ) : null}
      </div>
    </form>}
    {user && myPrediction && attachedComment.permission.allowed && <PredictionComment postId={postId}
      option={{ optionId: myPrediction.id, label: myPrediction.label }} context={attachedComment} onSaved={onAttachedComment} />}
    {config.type === "LOTTERY" && state.myEntry ? <p className="live-special__entry">已报名</p> : null}
    {isPoll && (state.canResolve || state.canCancel) ? <div className="poll-management">
      {state.canResolve && <button type="button" className="secondary-button" disabled={saving} onClick={() => void mutate("resolve")}>结束投票</button>}
      {state.canCancel && <button type="button" className="text-button poll-management__cancel" disabled={saving} onClick={() => void mutate("cancel")}>取消投票</button>}
    </div> : null}
    {!isPoll && (canResolve || state.canCancel) ? <div className="interaction-actions live-special__resolve">
      {canResolve && config.type === "PREDICTION" ? <label className="live-special__select">正确答案
        <DropdownSelect
          label="正确答案"
          className="live-special__select__control"
          align="right"
          value={answer ?? ""}
          options={[
            { value: "", label: "请选择" },
            ...(options.map((item) => ({ value: item.id, label: item.label }))),
          ]}
          onChange={(value) => setAnswer(value === "" ? undefined : value)}
        />
      </label> : null}
      {canResolve && <button type="button" className="secondary-button" disabled={saving || (config.type === "PREDICTION" && !answer)}
        onClick={() => void mutate("resolve")}>{config.type === "LOTTERY" ? "开奖" : config.type === "PREDICTION" ? "公布答案" : "结束活动"}</button>}
      {state.canCancel && <button type="button" className="secondary-button live-special__cancel" disabled={saving}
        onClick={() => void mutate("cancel")}>取消活动</button>}
    </div> : null}
    {feedback ? <p className="interaction-feedback" role="status">{feedback}</p> : null}
    {error ? <p className="form-error" role="alert">{error}</p> : null}
  </section>;
}
