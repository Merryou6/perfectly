import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type {
  CommentWriteResult, InteractionPermission, PollState, ScoreState, SpecialParticipationResult,
} from "@perfectly/contracts";
import { PageState } from "@/components/PageState";
import { openLogin } from "@/services/navigation";
import { pollApi, scoreApi } from "@/services/special-posts";
import { fullDate } from "@/utils/date";
import { pollVisibilityLabels } from "./DraftFields";

export interface ParticipationProps {
  postId: number;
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

function Panel({ label, resource, children }: {
  label: string;
  resource: Pick<ReturnType<typeof useParticipation>, "state" | "loading" | "busy" | "error" | "feedback" | "load">;
  children: ReactNode;
}) {
  const { state, loading, busy, error, feedback, load } = resource;
  if (!state) return loading ? <PageState kind="loading" message={`正在读取${label}`} /> :
    <PageState kind="error" title={`${label}暂时无法读取`} message={error} retry={() => void load()} />;
  return (
    <section className="special-panel" aria-label={label} aria-busy={busy}>
      <header className="special-heading">
        <h2>{state.config.topic}</h2>
        <p>{state.closed ? "已截止" : "开放参与"}{state.config.closesAt ? ` · ${fullDate(state.config.closesAt)} 截止` : ""}</p>
      </header>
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
    <Panel label="投票" resource={resource}>
      {state ? (
        <>
          <p className="muted">{multiple ? "多选" : "单选"} · {pollVisibilityLabels[state.config.resultsVisibility]}</p>
          {state.summary ? <p className="special-total" aria-label="投票汇总">{state.summary.voters} 人投票</p>
            : <p className="muted">当前结果未公开</p>}
          <form onSubmit={async (event) => {
            event.preventDefault();
            if (await resource.submit({ optionIds: selected, alsoComment: state.comment.allowed && alsoComment })) {
              setDraft(null);
              setAlsoComment(false);
            }
          }}>
            <fieldset className="special-options" disabled={!state.participation.allowed || resource.busy || resource.loading}>
              <legend>选择投票选项</legend>
              {state.config.options.map(({ id, label }) => {
                const votes = state.summary?.options.find(({ optionId }) => optionId === id)?.votes ?? 0;
                return <label key={id} className="special-option">
                  <input type={multiple ? "checkbox" : "radio"} name="poll-option" checked={selected.includes(id)}
                    onChange={(event) => setDraft(multiple ? event.target.checked ? [...selected, id]
                      : selected.filter((current) => current !== id) : [id])} />
                  <span>{label}</span>
                  {state.summary ? <span className="special-count">{votes} 票</span> : null}
                </label>;
              })}
              {state.participation.allowed ? <>
                <CommentChoice permission={state.comment} checked={alsoComment} change={setAlsoComment} />
                <button type="submit" className="primary-button" disabled={!selected.length || !changed}>提交投票</button>
              </> : null}
            </fieldset>
          </form>
        </>
      ) : null}
    </Panel>
  );
}

export function ScoreParticipation(props: ParticipationProps) {
  const resource = useParticipation(props, scoreApi);
  const [draft, setDraft] = useState<Record<number, string>>({});
  const [alsoComment, setAlsoComment] = useState(false);
  const state = resource.state;
  const previous = new Map(state?.myScores.map(({ targetId, score }) => [targetId, score]));
  const changes = Object.entries(draft).flatMap(([key, value]) => {
    const targetId = Number(key);
    const score = Number(value);
    return value && previous.get(targetId) !== score ? [{ targetId, score }] : [];
  });

  return (
    <Panel label="多对象打分" resource={resource}>
      {state ? (
        <>
          <p className="muted">评分范围 {state.config.minScore}–{state.config.maxScore} 分
            {state.config.instructions ? ` · ${state.config.instructions}` : ""}</p>
          <p className="special-total" aria-label="评分汇总">{state.summary.participants} 人参与</p>
          <form onSubmit={async (event) => {
            event.preventDefault();
            if (await resource.submit({ scores: changes, alsoComment: state.comment.allowed && alsoComment })) {
              setDraft({});
              setAlsoComment(false);
            }
          }}>
            <fieldset className="special-options" disabled={!state.participation.allowed || resource.busy || resource.loading}>
              <legend>逐项打分</legend>
              {state.config.targets.map(({ id, label }) => {
                const result = state.summary.targets.find(({ targetId }) => targetId === id);
                return <div className="special-score-item" key={id}>
                  <label>{label}
                    <select className="text-input" aria-label={label} value={draft[id] ?? previous.get(id)?.toString() ?? ""}
                      disabled={previous.has(id) && !state.config.allowChange}
                      onChange={(event) => setDraft({ ...draft, [id]: event.target.value })}>
                      {!previous.has(id) ? <option value="">暂不评分</option> : null}
                      {Array.from({ length: state.config.maxScore - state.config.minScore + 1 }, (_, index) => {
                        const score = state.config.minScore + index;
                        return <option key={score} value={score}>{score} 分</option>;
                      })}
                    </select>
                  </label>
                  {result?.count ? <div>
                    <p>{result.average} 分 · {result.count} 人评分</p>
                    <ul className="special-distribution" aria-label={`${label}评分分布`}>
                      {result.distribution.map(({ score, count }) => <li key={score}>{score} 分 · {count} 人</li>)}
                    </ul>
                  </div> : <p className="muted">暂无评分</p>}
                </div>;
              })}
              {state.participation.allowed ? <>
                <CommentChoice permission={state.comment} checked={alsoComment} change={setAlsoComment} />
                <button type="submit" className="primary-button" disabled={!changes.length}>提交打分</button>
              </> : null}
            </fieldset>
          </form>
        </>
      ) : null}
    </Panel>
  );
}
