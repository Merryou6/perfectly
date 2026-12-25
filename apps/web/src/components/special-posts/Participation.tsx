import { DropdownSelect } from "@/components/DropdownSelect";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { CircleCheck, ShieldCheck, Trophy, Users } from "lucide-react";
import type {
  CommentWriteResult, InteractionPermission, PollState, QaState, ScoreState, SpecialParticipationResult,
} from "@perfectly/contracts";
import { PageState } from "@/components/PageState";
import { openLogin } from "@/services/navigation";
import { PredictionComment, type AttachedCommentContext } from "@/pages/post-detail/CommentEditor";
import { lotteryApi, pollApi, predictionApi, qaApi, scoreApi } from "@/services/special-posts";
import { fullDate, relativeTime } from "@/utils/date";
import { activityRemaining } from "@/pages/post-detail/activity-clock";
import { Avatar } from "@/components/Avatar";
import { pollVisibilityLabels } from "./DraftFields";
import { ActivityHeading, ActivityTimer, PollHeading, PollOption, predictionRules } from "./PollDisplay";
import { ScoreCards } from "./ScoreCards";

export interface ParticipationProps {
  postId: number;
  attachedComment: AttachedCommentContext;
  onComment: (result: CommentWriteResult) => void;
}

type ParticipationState = PollState | ScoreState;
type Endpoint<State extends ParticipationState, Input> = {
  get: (id: number, signal: AbortSignal) => Promise<State>;
  submit: (id: number, data: Input, signal: AbortSignal) => Promise<SpecialParticipationResult<State>>;
};

function useParticipation<State extends ParticipationState, Input>(
  { postId, onComment }: ParticipationProps, endpoint: Endpoint<State, Input>,
) {
  const [state, setState] = useState<State>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const reading = useRef<AbortController>();
  const writing = useRef<AbortController>();

  const load = useCallback(async () => {
    if (writing.current) return;
    reading.current?.abort();
    const controller = new AbortController();
    reading.current = controller;
    setLoading(true);
    setError("");
    try {
      const result = await endpoint.get(postId, controller.signal);
      if (!controller.signal.aborted) setState(result);
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "互动信息暂时无法读取");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [postId, endpoint]);

  useEffect(() => {
    void load();
    return () => {
      reading.current?.abort();
      writing.current?.abort();
    };
  }, [load]);

  useEffect(() => {
    if (!state || state.closed || !state.config.closesAt) return;
    const remaining = Date.parse(state.config.closesAt) - Date.parse(state.serverTime);
    const timer = window.setTimeout(() => void load(), Math.min(Math.max(0, remaining) + 100, 2_000_000_000));
    return () => window.clearTimeout(timer);
  }, [state, load]);

  async function submit(input: Input) {
    if (loading || writing.current) return false;
    const controller = new AbortController();
    writing.current = controller;
    setBusy(true);
    setError("");
    setFeedback("");
    try {
      const result = await endpoint.submit(postId, input, controller.signal);
      if (controller.signal.aborted) return false;
      setState(result.state);
      if (result.comment) onComment(result.comment);
      setFeedback(result.comment?.comment?.status === "PENDING" ? "已提交，附带评论等待审核"
        : result.comment?.comment ? `已提交 · ${result.comment.comment.body}` : "已提交");
      return true;
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "提交失败，请重试");
      return false;
    } finally {
      writing.current = undefined;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return { state, loading, busy, error, feedback, load, submit };
}

function Panel({ label, resource, children, heading }: {
  label: string;
  resource: Pick<ReturnType<typeof useParticipation>, "state" | "loading" | "busy" | "error" | "feedback" | "load">;
  children: ReactNode;
  heading?: ReactNode;
}) {
  const { state, loading, busy, error, feedback, load } = resource;
  if (!state) return loading ? <PageState kind="loading" message={`正在读取${label}`} /> :
    <PageState kind="error" title={`${label}暂时无法读取`} message={error} retry={() => void load()} />;
  return (
    <section className={`special-panel activity-panel${heading ? " poll-panel" : ""}`} aria-label={label} aria-busy={busy}>
      {heading ?? <header className="special-heading">
        <h2>{state.config.topic}</h2>
        <p>{state.closed ? "已截止" : "开放参与"}{state.config.closesAt ? ` · ${fullDate(state.config.closesAt)} 截止` : ""}</p>
      </header>}
      {children}
      {!state.participation.allowed ? <p className="muted">
        {state.participation.signInRequired ? <button type="button" className="secondary-button" onClick={openLogin}>登录后参与</button>
          : state.participation.reason}
      </p> : null}
      {error ? <div className="special-actions">
        <p className="form-error" role="alert">{error}</p>
        <button type="button" className="text-button" disabled={busy || loading} onClick={() => void load()}>重新读取</button>
      </div> : null}
      {feedback ? <p role="status">{feedback}</p> : null}
    </section>
  );
}

function CommentChoice({ permission, checked, change }: {
  permission: InteractionPermission; checked: boolean; change: (checked: boolean) => void;
}) {
  return (
    <label className="special-checkbox">
      <input type="checkbox" checked={permission.allowed && checked} disabled={!permission.allowed}
        onChange={(event) => change(event.target.checked)} /> 同时发布一条评论
      {!permission.allowed ? <span className="muted">{permission.reason}</span> : null}
    </label>
  );
}

export function PollParticipation(props: ParticipationProps) {
  const resource = useParticipation(props, pollApi);
  const [draft, setDraft] = useState<number[] | null>(null);
  const [alsoComment, setAlsoComment] = useState(false);
  const state = resource.state;
  const selected = draft ?? state?.myOptionIds ?? [];
  const multiple = state?.config.mode === "MULTIPLE";
  const changed = selected.length !== state?.myOptionIds.length || selected.some((id) => !state?.myOptionIds.includes(id));

  return (
    <Panel label="投票" resource={resource} heading={state && <PollHeading topic={state.config.topic}
      status={state.closed ? "已截止" : "进行中"}
      rules={`${multiple ? "多选" : "单选"} · ${state.config.allowChange ? "截止前可修改" : "提交后不可修改"} · ${pollVisibilityLabels[state.config.resultsVisibility]}`}
      timing={state.config.closesAt && <time dateTime={state.config.closesAt}>{fullDate(state.config.closesAt)} 截止</time>} />}>
      {state ? (
        <>
          <form className="poll-form" onSubmit={async (event) => {
            event.preventDefault();
            if (await resource.submit({ optionIds: selected, alsoComment: state.comment.allowed && alsoComment })) {
              setDraft(null);
              setAlsoComment(false);
            }
          }}>
            <fieldset className="poll-options" aria-label="选择投票选项" disabled={!state.participation.allowed || resource.busy || resource.loading}>
              {state.config.options.map(({ id, label }) => {
                const votes = state.summary?.options.find(({ optionId }) => optionId === id)?.votes ?? 0;
                return <PollOption key={id} label={label} multiple={multiple} selected={selected.includes(id)} mine={state.myOptionIds.includes(id)}
                  count={state.summary ? votes : undefined} participants={state.summary?.voters}
                  onChange={(checked) => setDraft(multiple ? checked ? [...selected, id] : selected.filter((current) => current !== id) : [id])} />;
              })}
            </fieldset>
            <div className="poll-actions">
              <p className="poll-actions__total">{state.summary ? `${state.summary.voters} 人投票` : "当前结果未公开"}</p>
              {state.participation.allowed && <fieldset className="poll-actions__submit" disabled={resource.busy || resource.loading}>
                <CommentChoice permission={state.comment} checked={alsoComment} change={setAlsoComment} />
                <button type="submit" className="primary-button" disabled={!selected.length || !changed}>提交投票</button>
              </fieldset>}
            </div>
          </form>
        </>
      ) : null}
    </Panel>
  );
}

export function ScoreParticipation(props: ParticipationProps) {
  const resource = useParticipation(props, scoreApi);
  const { state } = resource;
  return <Panel label="多对象打分" resource={resource} heading={state && <ActivityHeading kind="score" topic={state.config.topic}
    status={state.closed ? "已截止" : "进行中"} open={!state.closed}
    rules={`每颗星 2 分，满分 10 分 · ${state.config.allowChange ? "截止前可改分" : "打分后不可修改"}`}
    timing={state.config.closesAt && <time dateTime={state.config.closesAt}>{fullDate(state.config.closesAt)} 截止</time>} />}>
    {state && <>
      {state.config.instructions ? <p className="activity-note">{state.config.instructions}</p> : null}
      <ScoreCards postId={props.postId} context={props.attachedComment}
        preview={{ participants: state.summary.participants, targets: state.config.targets.map(({ id, label }) => {
          const result = state.summary.targets.find(({ targetId }) => targetId === id);
          return { id, label, average: result?.average ?? null, count: result?.count ?? 0 };
        }) }}
        myScores={state.myScores} commentedScores={state.commentedScores} distributions={state.summary.targets} allowChange={state.config.allowChange}
        canRate={state.participation.allowed} busy={resource.busy || resource.loading}
        onRate={(rating) => { void resource.submit({ scores: [rating], alsoComment: false }); }} onComment={props.onComment} />
    </>}
  </Panel>;
}

function useSimpleState<T>(postId: number, get: (id: number, signal: AbortSignal) => Promise<T>) {
  const [state, setState] = useState<T>(); const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController>();
  const load = useCallback(async () => { controller.current?.abort(); const next = new AbortController(); controller.current = next; setError("");
    try { const value = await get(postId, next.signal); if (!next.signal.aborted) setState(value); } catch (err) { if (!next.signal.aborted) setError(err instanceof Error ? err.message : "互动信息暂时无法读取"); }
  }, [postId, get]);
  useEffect(() => { void load(); return () => controller.current?.abort(); }, [load]);
  return { state, error, busy, setBusy, load, setState };
}

export function QaParticipation({ postId }: ParticipationProps) {
  const resource = useSimpleState(postId, qaApi.get); const state = resource.state as QaState | undefined;
  const [body, setBody] = useState(""); const [actionError, setActionError] = useState(""); const [answering, setAnswering] = useState(false);
  if (!state) return resource.error ? <p className="form-error" role="alert">{resource.error}</p> : <PageState kind="loading" message="正在读取问答" />;
  const submitAnswer = async () => { if (!body.trim() || resource.busy) return; resource.setBusy(true); setActionError(""); try { const result = await qaApi.answer(postId, { body }, new AbortController().signal); resource.setState(result.state); setBody(""); setAnswering(false); } catch (err) { setActionError(err instanceof Error ? err.message : "回答提交失败"); } finally { resource.setBusy(false); } };
  const accept = async (answerId: number) => { try { const result = await qaApi.accept(postId, { answerId }, new AbortController().signal); resource.setState(result.state); } catch (err) { setActionError(err instanceof Error ? err.message : "采纳失败"); } };
  const answers = [...state.answers].sort((a, b) => Number(b.accepted) - Number(a.accepted));
  const solved = state.acceptedAnswerId !== null || state.answers.some(({ accepted }) => accepted);
  return <section className="special-panel activity-panel qa-panel" aria-label="问答" aria-busy={resource.busy}>
    <ActivityHeading kind="qa" topic={state.config.topic} open={!state.closed && !solved}
      status={state.closed ? "已截止" : solved ? "已解决" : "等待回答"}
      rules={`${state.answers.length} 个回答 · 提问者可采纳一个最佳回答`}
      timing={state.config.closesAt && <time dateTime={state.config.closesAt}>{fullDate(state.config.closesAt)} 截止</time>} />
    {answers.length ? <ol className="qa-answers" aria-label="回答">
      {answers.map((answer) => <li className="qa-answer" data-accepted={answer.accepted} key={answer.id}>
        <Avatar name={answer.author.displayName} size="small" />
        <div className="qa-answer__body">
          <p className="qa-answer__meta">
            <strong>{answer.author.displayName}</strong>
            <time dateTime={answer.createdAt}>{relativeTime(answer.createdAt)}</time>
            {answer.accepted ? <span className="qa-answer__accepted"><CircleCheck size={13} aria-hidden="true" />已采纳</span> : null}
          </p>
          <p className="qa-answer__text">{answer.body}</p>
        </div>
        {state.accept.allowed && answer.status === "PUBLISHED" && !answer.accepted ? <button type="button" className="secondary-button qa-answer__accept"
          onClick={() => void accept(answer.id)}>采纳</button> : null}
      </li>)}
    </ol> : <p className="qa-empty">还没有回答，来做第一个回答的人。</p>}
    {state.participation.allowed ? answering ? <div className="qa-compose">
      <textarea className="text-area" value={body} onChange={(event) => setBody(event.target.value)} placeholder="写下你的回答" autoFocus />
      <div className="qa-compose__actions">
        <button type="button" className="text-button" onClick={() => setAnswering(false)}>取消</button>
        <button type="button" className="primary-button" onClick={() => void submitAnswer()} disabled={!body.trim()}>提交回答</button>
      </div>
    </div> : <button type="button" className="primary-button activity-cta" onClick={() => setAnswering(true)}>回答问题</button>
      : <p className="muted">{state.participation.reason}</p>}
    {actionError ? <p className="form-error" role="alert">{actionError}</p> : null}
  </section>;
}

export function PredictionParticipation({ postId, attachedComment, onComment }: ParticipationProps) {
  const resource = useSimpleState(postId, predictionApi.get);
  const { state } = resource;
  const [selected, setSelected] = useState<number>();
  const [result, setResult] = useState<number>();
  const [error, setError] = useState("");
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!state || state.closed) return;
    const start = performance.now();
    const server = Date.parse(state.serverTime);
    const nextBoundary = [state.config.opensAt, state.config.closesAt].filter((x): x is string => !!x)
      .map(Date.parse).filter((time) => time > server).sort((a, b) => a - b)[0];
    if (!nextBoundary) return;
    setNow(server);
    const timer = window.setInterval(() => {
      const time = server + performance.now() - start;
      setNow(time);
      if (time >= nextBoundary) { clearInterval(timer); void resource.load(); }
    }, 1000);
    return () => clearInterval(timer);
  }, [state, resource.load]);
  if (resource.error) return <PageState kind="error" title="竞猜暂时无法读取" message={resource.error} retry={resource.load} />;
  if (!state) return <PageState kind="loading" message="正在读取竞猜" />;
  const beforeOpen = !!state.config.opensAt && Date.parse(state.config.opensAt) > Date.parse(state.serverTime);
  const end = beforeOpen ? state.config.opensAt : state.config.closesAt;
  const remaining = end ? Math.max(0, Math.ceil((Date.parse(end) - Math.max(now, Date.parse(state.serverTime))) / 1000)) : null;
  const participants = state.summary?.reduce((total, option) => total + option.predictions, 0);
  const myOption = state.config.options.find(({ id }) => id === state.myOptionId);
  async function submit(optionId: number | undefined, publish: boolean) {
    if (optionId === undefined || resource.busy) return;
    resource.setBusy(true);
    setError("");
    try {
      const operation = publish ? predictionApi.publishResult : predictionApi.submit;
      const reply = await operation(postId, { optionId }, new AbortController().signal);
      resource.setState(reply.state);
      setSelected(undefined);
    } catch (err) { setError(err instanceof Error ? err.message : "提交失败"); }
    finally { resource.setBusy(false); }
  }
  const countdown = remaining !== null ? activityRemaining(new Date(Date.parse(state.serverTime) + remaining * 1000).toISOString(), Date.parse(state.serverTime)) : null;
  return <section className="special-panel activity-panel poll-panel" aria-label="竞猜" aria-busy={resource.busy}>
    <PollHeading topic={state.config.topic} prediction
      status={state.resultOptionId !== null ? "已公布" : state.closed ? "已截止" : beforeOpen ? "未开始" : "进行中"}
      rules={predictionRules(state.config.allowChange, state.config.resultsVisibility)}
      timing={<>
        {!state.closed && countdown && <ActivityTimer label={beforeOpen ? "距开始" : "距截止"}>{countdown.label}</ActivityTimer>}
        {state.config.opensAt && <time dateTime={state.config.opensAt}>{fullDate(state.config.opensAt)} 开始</time>}
        {state.config.closesAt && <time dateTime={state.config.closesAt}>{fullDate(state.config.closesAt)} 截止</time>}
      </>} />
    {state.closed && state.resultOptionId === null && <p className="muted">已截止，等待公布答案</p>}
    <div className="poll-form">
      <fieldset className="poll-options" aria-label="选择预测" disabled={!state.participation.allowed || resource.busy}>
        {state.config.options.map(({ id, label }) => <PollOption key={id} label={label} prediction name={`prediction-${postId}`}
          selected={(selected ?? state.myOptionId) === id} mine={state.myOptionId === id} correct={state.resultOptionId === id}
          count={state.summary ? state.summary.find((row) => row.optionId === id)?.predictions ?? 0 : undefined} participants={participants}
          onChange={() => setSelected(id)} />)}
      </fieldset>
      <div className="poll-actions">
        <p className="poll-actions__total">{participants === undefined ? "当前结果未公开" : `${participants} 人参与`}</p>
        {state.participation.allowed && <button type="button" className="primary-button"
          disabled={resource.busy || selected === undefined || selected === state.myOptionId}
          onClick={() => void submit(selected, false)}>提交预测</button>}
      </div>
    </div>
    {myOption && attachedComment.permission.allowed && <PredictionComment postId={postId}
      option={{ optionId: myOption.id, label: myOption.label }} context={attachedComment} onSaved={onComment} />}
    {!state.closed && !beforeOpen && !state.participation.allowed && state.myOptionId === null && state.participation.reason && <p className="muted">{state.participation.reason}</p>}
    {state.publishResult.allowed && state.closed && state.resultOptionId === null && <div className="poll-management">
      <label>正确选项<DropdownSelect
        label="正确选项"
        value={result ?? ""}
        options={[
          { value: "", label: "选择正确结果", disabled: true },
          ...(state.config.options.map((option) => ({ value: option.id, label: option.label }))),
        ]}
        onChange={(nextValue) => setResult(Number(nextValue))}
      /></label>
      <button type="button" className="secondary-button" disabled={!result || resource.busy} onClick={() => void submit(result, true)}>公布结果</button>
    </div>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>;
}

export function LotteryParticipation({ postId }: ParticipationProps) {
  const resource = useSimpleState(postId, lotteryApi.get);
  const { state } = resource;
  const [actionError, setActionError] = useState("");
  useEffect(() => {
    if (!state || state.closed || state.outcome !== "PENDING" || !state.config.closesAt) return;
    const delay = Date.parse(state.config.closesAt) - Date.parse(state.serverTime);
    const timer = window.setTimeout(resource.load, Math.min(Math.max(0, delay) + 100, 2_000_000_000));
    return () => window.clearTimeout(timer);
  }, [state, resource.load]);
  if (resource.error) return <PageState kind="error" title="抽奖暂时无法读取" message={resource.error} retry={resource.load} />;
  if (!state) return <PageState kind="loading" message="正在读取抽奖" />;
  const note = state.config.eligibility?.trim();
  async function submit(draw: boolean) {
    if (resource.busy) return;
    resource.setBusy(true);
    setActionError("");
    try {
      const signal = new AbortController().signal;
      const updated = draw ? await lotteryApi.draw(postId, signal) : (await lotteryApi.enter(postId, {}, signal)).state;
      resource.setState(updated);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "提交失败");
    } finally {
      resource.setBusy(false);
    }
  }

  const status = state.outcome === "CANCELLED" ? "已取消" : state.outcome !== "PENDING" ? "已开奖" : state.closed ? "报名已截止" : "正在报名";
  const closesAt = state.config.closesAt;
  const countdown = !state.closed && closesAt ? activityRemaining(closesAt, Date.parse(state.serverTime)) : null;
  return <section className="special-panel activity-panel lottery-panel" aria-label="抽奖" aria-busy={resource.busy}>
    <ActivityHeading kind="lottery" topic={state.config.topic} status={status} open={!state.closed}
      timing={closesAt && <>
        {countdown && <ActivityTimer label="距报名截止">{countdown.label}</ActivityTimer>}
        <time dateTime={closesAt}>{fullDate(closesAt)} 截止</time>
      </>} />
    <div className="lottery-prize">
      <span className="lottery-prize__eyebrow">本次奖品</span>
      <strong>{state.config.prize}</strong>
    </div>
    <dl className="lottery-facts">
      <div><dt><Users size={15} aria-hidden="true" />报名</dt><dd><strong>{state.participantCount}</strong> 人已报名</dd></div>
      <div><dt><Trophy size={15} aria-hidden="true" />名额</dt><dd><strong>{state.config.winnerCount}</strong> 人中奖</dd></div>
      {state.config.minParticipants && state.config.minParticipants > state.config.winnerCount ? <div><dt>开奖条件</dt><dd>满 <strong>{state.config.minParticipants}</strong> 人</dd></div> : null}
    </dl>
    <p className="lottery-rule"><ShieldCheck size={15} aria-hidden="true" />登录后可报名 · 每人可报名一次</p>
    {note && <p className="lottery-note"><span>活动说明：</span>{note}</p>}
    {state.myResult && <p className="lottery-result" data-winner={state.myResult === "WINNER"} role="status"><Trophy size={16} aria-hidden="true" />{state.myResult === "WINNER" ? "你中奖了" : "本次未中奖"}</p>}
    {state.outcome === "INSUFFICIENT" && <p className="lottery-result" role="status">参与人数不足，活动未开奖</p>}
    {state.winners.length > 0 && <p className="muted">中奖成员编号：{state.winners.join("、")}</p>}
    {state.resultAt && <p className="muted">结果公布时间 {fullDate(state.resultAt)}</p>}
    {state.participation.allowed ? <button type="button" className="primary-button activity-cta"
      disabled={state.participated || resource.busy} onClick={() => void submit(false)}>
      {state.participated ? "已报名" : "立即报名"}
    </button> : state.outcome === "PENDING" ? <p className="muted">{state.participation.reason}</p> : null}
    {state.draw.allowed && state.outcome === "PENDING" && <button type="button" className="secondary-button"
      disabled={!state.closed || resource.busy} onClick={() => void submit(true)}>公布抽奖结果</button>}
    {actionError && <p className="form-error" role="alert">{actionError}</p>}
  </section>;
}
